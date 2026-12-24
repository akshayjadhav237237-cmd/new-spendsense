/**
 * SpendSense v2 - Native SMS Queue Drain & Telephony Inbox Sync
 *
 * Bridges SmsReceiver's PII-free SharedPreferences queue and SmsReaderPlugin's
 * Telephony inbox scan into SQLite `sms_inbox` with:
 * - Atomic post-commit acknowledgment (queue entries are only removed AFTER SQLite COMMIT).
 * - Hash & cross-source deduplication (idempotent retries on crash/kill/reboot).
 * - Strict PII-free metadata normalization (never stores raw SMS body in queue).
 * - In-flight serialization to prevent concurrent mount/resume races.
 */

import { Capacitor, registerPlugin } from '@capacitor/core';
import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { hashSms } from './parser/hash';
import { identifyBank, inferCategory } from './parser/patterns';
import { parseSmsBatch } from './parser/smsParser';
import type {
  ParsedSmsResult,
  QueuedSmsMetadata,
  RawSmsMessage,
  SmsDirection,
  SmsQueueAckResult,
} from './parser/types';
import type { DuplicateCheckCandidate } from './smsInboxRepo';
import type { Account, Category, LendingWithDetails, SmsInboxItem, SmsStatus } from '../../db/types';
import { SMS_PAYMENT_NOTE } from '../statement/ledgerCalculator';
import { autoRepaymentTarget } from './repaymentMatch';

export const SMS_LAST_SCAN_SETTING_KEY = 'sms_last_scan_ts';
export const SMS_AUTO_ADD_SINCE_SETTING_KEY = 'sms_auto_add_since';
export const DEFAULT_SCAN_LOOKBACK_MS = 30 * 24 * 60 * 60 * 1000;
export const INCREMENTAL_SCAN_OVERLAP_MS = 5 * 60 * 1000;

const LEGACY_CATEGORY_MAP: Record<string, string> = {
  food: 'cat_food',
  transport: 'cat_transport',
  shopping: 'cat_shopping',
  groceries: 'cat_shopping',
  entertainment: 'cat_entertainment',
  health: 'cat_health',
  utilities: 'cat_utilities',
  recharge: 'cat_recharge',
  study: 'cat_study',
  rent: 'cat_rent',
  gym: 'cat_gym',
  coffee: 'cat_coffee',
  general: 'cat_other',
};

const DISALLOWED_RAW_KEYS = [
  'body',
  'raw_body',
  'rawBody',
  'displayMessageBody',
  'messageBody',
  'rawText',
  'text',
  'message',
] as const;

export interface SmsReaderPluginNative {
  checkSmsPermission(): Promise<{ granted: boolean; readGranted?: boolean; receiveGranted?: boolean }>;
  /** Built into every Capacitor plugin; shows the Android prompt for the declared alias. */
  requestPermissions(options?: { permissions: string[] }): Promise<{ sms?: string }>;
  getMessages(options: { since?: number; limit?: number }): Promise<{ messages: RawSmsMessage[] }>;
  getPendingQueue(): Promise<{ items: Array<Record<string, unknown>>; count?: number }>;
  ackPendingQueue(options: { ids?: string[]; hashes?: string[] }): Promise<SmsQueueAckResult>;
}

export interface SmsNativeBridge {
  isNativeAvailable(): boolean;
  checkReadPermission(): Promise<boolean>;
  getPendingQueue(): Promise<Array<Record<string, unknown>>>;
  ackPendingQueue(ids: string[], hashes?: string[]): Promise<SmsQueueAckResult>;
  getInboxMessages(since: number, limit?: number): Promise<RawSmsMessage[]>;
}

export interface SmsSyncRepoLike {
  findDuplicate(candidate: DuplicateCheckCandidate, txDb?: SQLiteDBConnection): Promise<SmsInboxItem | null>;
  insert(parsed: ParsedSmsResult, status?: SmsStatus, txDb?: SQLiteDBConnection): Promise<boolean>;
}

export interface SmsSyncDependencies {
  bridge: SmsNativeBridge;
  smsInboxRepo: SmsSyncRepoLike;
  expensesRepo: {
    create(
      input: {
        account_id: string;
        category_id: string;
        amount: number;
        note: string;
        date: number;
        payment_mode: 'upi' | 'cash' | 'card' | 'netbanking' | string;
      },
      txDb?: SQLiteDBConnection
    ): Promise<unknown>;
  };
  accountsRepo: {
    getAll(txDb?: SQLiteDBConnection): Promise<Account[]>;
  };
  categoriesRepo: {
    getAll(txDb?: SQLiteDBConnection): Promise<Category[]>;
  };
  settingsRepo: {
    get(key: string, txDb?: SQLiteDBConnection): Promise<string | null>;
    set(key: string, value: string, txDb?: SQLiteDBConnection): Promise<void>;
  };
  /** Optional: when given, auto-add also records money received from someone who owes you. */
  lendingsRepo?: {
    getAll(status?: 'pending', txDb?: SQLiteDBConnection): Promise<LendingWithDetails[]>;
  };
  paymentsRepo?: {
    create(
      input: { lending_id: string; amount: number; payment_date: number; note?: string | null },
      txDb?: SQLiteDBConnection
    ): Promise<unknown>;
  };
  runInTransaction<T>(fn: (txDb: SQLiteDBConnection) => Promise<T>): Promise<T>;
  emitDataChange(
    event: 'expenses:changed' | 'accounts:changed' | 'lendings:changed' | 'payments:changed',
    payload?: unknown
  ): void;
}

export interface DrainQueueResult {
  drained: number;
  inserted: number;
  duplicates: number;
  discarded: number;
  autoAdded: number;
  /** Repayments recorded automatically from credit SMS. */
  autoRepaid: number;
  ackedIds: string[];
}

export interface ScanInboxResult {
  scanned: number;
  inserted: number;
  duplicates: number;
  autoAdded: number;
  autoRepaid: number;
}

export interface SyncNativeSmsResult {
  drained: number;
  scanned: number;
  inserted: number;
  duplicates: number;
  autoAdded: number;
  autoRepaid: number;
}

/** Fired once per sync that added something on its own, so the app can say so. */
export const SMS_AUTO_ADDED_EVENT = 'spendsense:sms-auto-added';
export interface SmsAutoAddedDetail {
  expenses: number;
  repayments: number;
}

const SmsReaderNative = registerPlugin<SmsReaderPluginNative>('SmsReader');

export type SmsAccessResult = 'granted' | 'denied' | 'blocked';

/**
 * Shows the Android SMS permission prompt. Call this only after the user has
 * seen the in-app disclosure and tapped Continue.
 * 'blocked' means Android won't show the prompt again; send them to Settings.
 */
export async function requestSmsReadAccess(): Promise<SmsAccessResult> {
  if (!capacitorSmsBridge.isNativeAvailable()) return 'granted';
  try {
    if (await capacitorSmsBridge.checkReadPermission()) return 'granted';
    const res = await SmsReaderNative.requestPermissions({ permissions: ['sms'] });
    if (res?.sms === 'granted') return 'granted';
    return res?.sms === 'denied' ? 'blocked' : 'denied';
  } catch {
    return 'denied';
  }
}

export const capacitorSmsBridge: SmsNativeBridge = {
  isNativeAvailable(): boolean {
    try {
      return typeof Capacitor?.isNativePlatform === 'function' && Capacitor.isNativePlatform();
    } catch {
      return false;
    }
  },

  async checkReadPermission(): Promise<boolean> {
    if (!this.isNativeAvailable()) return false;
    try {
      const res = await SmsReaderNative.checkSmsPermission();
      return Boolean(res?.granted ?? res?.readGranted);
    } catch {
      return false;
    }
  },

  async getPendingQueue(): Promise<Array<Record<string, unknown>>> {
    if (!this.isNativeAvailable()) return [];
    const res = await SmsReaderNative.getPendingQueue();
    return Array.isArray(res?.items) ? res.items : [];
  },

  async ackPendingQueue(ids: string[], hashes?: string[]): Promise<SmsQueueAckResult> {
    if (!this.isNativeAvailable() || (ids.length === 0 && (!hashes || hashes.length === 0))) {
      return { removed: 0, remaining: 0 };
    }
    return SmsReaderNative.ackPendingQueue({ ids, hashes });
  },

  async getInboxMessages(since: number, limit = 200): Promise<RawSmsMessage[]> {
    if (!this.isNativeAvailable()) return [];
    const res = await SmsReaderNative.getMessages({ since, limit });
    return Array.isArray(res?.messages) ? res.messages : [];
  },
};

export function normalizeCategoryId(rawCategory: unknown, merchant: string | null): string {
  if (typeof rawCategory === 'string' && rawCategory.trim()) {
    const trimmed = rawCategory.trim();
    if (trimmed.startsWith('cat_')) {
      return trimmed;
    }
    const mapped = LEGACY_CATEGORY_MAP[trimmed.toLowerCase()];
    if (mapped) return mapped;
  }
  return inferCategory(merchant, '');
}

/**
 * Strips any raw SMS text fields from queued metadata objects to enforce PII-free storage.
 */
export function sanitizeQueuedMetadataForStorage(
  raw: Record<string, unknown>
): Record<string, unknown> {
  const sanitized: Record<string, unknown> = {};
  const allowedKeys = [
    'queue_id',
    'hash',
    'sender',
    'amount',
    'direction',
    'merchant',
    'last4',
    'account_last4',
    'timestamp',
    'date',
    'category',
    'referenceNumber',
  ] as const;

  for (const key of allowedKeys) {
    if (raw[key] !== undefined && !(DISALLOWED_RAW_KEYS as readonly string[]).includes(key)) {
      sanitized[key] = raw[key];
    }
  }
  return sanitized;
}

export function normalizeQueuedMetadataItem(
  raw: Record<string, unknown>,
  fallbackIndex = 0
): QueuedSmsMetadata | null {
  const sender = typeof raw.sender === 'string' && raw.sender.trim() ? raw.sender.trim() : 'UNKNOWN';

  const rawAmount =
    typeof raw.amount === 'number'
      ? raw.amount
      : typeof raw.amount === 'string'
      ? parseFloat(raw.amount)
      : NaN;

  const rawDirection = typeof raw.direction === 'string' ? raw.direction.toLowerCase().trim() : '';
  const direction: SmsDirection = rawDirection === 'credit' ? 'credit' : 'debit';

  const rawTs = Number(raw.timestamp ?? raw.date ?? 0);
  const timestamp = Number.isFinite(rawTs) && rawTs > 0 ? rawTs : Date.now();

  const rawLast4 = String(raw.last4 ?? raw.account_last4 ?? '').trim();
  const last4 = /^\d{4}$/.test(rawLast4) ? rawLast4 : null;

  const merchant =
    typeof raw.merchant === 'string' && raw.merchant.trim().length > 0
      ? raw.merchant.trim()
      : null;

  const category = normalizeCategoryId(raw.category, merchant);

  const referenceNumber =
    typeof raw.referenceNumber === 'string' && raw.referenceNumber.trim().length > 0
      ? raw.referenceNumber.trim()
      : null;

  const rawHash = typeof raw.hash === 'string' ? raw.hash.trim() : '';
  const hash =
    rawHash ||
    hashSms(
      sender,
      `queued|${rawAmount}|${direction}|${last4 || ''}|${merchant || ''}|${category}`,
      timestamp
    );

  const rawQueueId = typeof raw.queue_id === 'string' ? raw.queue_id.trim() : '';
  const queue_id = rawQueueId || `legacy_${hash}_${fallbackIndex}`;

  if (!Number.isFinite(rawAmount) || rawAmount <= 0 || (rawDirection !== 'debit' && rawDirection !== 'credit')) {
    // Still return queue_id carrier? No — caller extracts queue_id to discard poison pills cleanly.
    return null;
  }

  return {
    queue_id,
    hash,
    sender,
    amount: rawAmount,
    direction,
    merchant,
    last4,
    account_last4: last4,
    timestamp,
    date: timestamp,
    category,
    referenceNumber,
  };
}

export function queuedMetadataToParsedResult(item: QueuedSmsMetadata): ParsedSmsResult {
  const bank = identifyBank(item.sender, item.merchant || '');
  const accountLast4 = item.last4 ?? item.account_last4 ?? null;
  const categoryHint = normalizeCategoryId(item.category, item.merchant);

  let confidence = 0.85;
  if (item.amount > 0) confidence += 0.05;
  if (accountLast4) confidence += 0.05;
  if (item.merchant) confidence += 0.05;

  return {
    id: item.hash,
    hash: item.hash,
    sender: item.sender,
    body: '', // PII-free queue never holds raw SMS text
    amount: item.amount,
    direction: item.direction,
    merchant: item.merchant,
    accountLast4,
    date: item.timestamp,
    bank,
    referenceNumber: item.referenceNumber ?? null,
    isIgnored: false,
    ignoreReason: null,
    isRepaymentCandidate: item.direction === 'credit',
    categoryHint,
    confidence: Math.min(1.0, confidence),
  };
}

/**
 * Loans open for automatic repayment matching, loaded once per transaction and kept
 * up to date as payments are recorded, so two SMS in one batch can't overpay a loan.
 */
class OpenLoans {
  private list: LendingWithDetails[] | null = null;
  constructor(private deps: SmsSyncDependencies, private txDb: SQLiteDBConnection) {}

  get enabled(): boolean {
    return Boolean(this.deps.lendingsRepo && this.deps.paymentsRepo);
  }

  async target(item: ParsedSmsResult): Promise<LendingWithDetails | null> {
    if (!this.enabled) return null;
    if (!this.list) this.list = await this.deps.lendingsRepo!.getAll('pending', this.txDb);
    return autoRepaymentTarget(
      { amount: item.amount, merchant: item.merchant, body: item.body },
      this.list
    );
  }

  async record(item: ParsedSmsResult, lending: LendingWithDetails): Promise<void> {
    await this.deps.paymentsRepo!.create(
      { lending_id: lending.id, amount: item.amount, payment_date: item.date, note: SMS_PAYMENT_NOTE },
      this.txDb
    );
    lending.total_paid = (lending.total_paid ?? 0) + item.amount;
    lending.remaining_amount = Math.max(0, (lending.remaining_amount ?? lending.amount) - item.amount);
  }
}

function emitAutoAddChanges(deps: SmsSyncDependencies, autoAdded: number, autoRepaid: number): void {
  if (autoAdded > 0) {
    deps.emitDataChange('expenses:changed');
    deps.emitDataChange('accounts:changed');
  }
  if (autoRepaid > 0) {
    deps.emitDataChange('lendings:changed');
    deps.emitDataChange('payments:changed');
  }
}

function resolveAccountId(accountLast4: string | null, accounts: Account[]): string {
  if (accountLast4) {
    const matched = accounts.find((a) => a.name.includes(accountLast4));
    if (matched) return matched.id;
  }
  const defaultAcc = accounts.find((a) => a.is_default === 1) || accounts[0];
  return defaultAcc?.id || 'acc_default_cash';
}

function resolveCategoryId(
  categoryHint: string | null,
  merchant: string | null,
  categories: Category[]
): string {
  const candidate = categoryHint || inferCategory(merchant, '');
  if (candidate) {
    const matched = categories.find((c) => c.id === candidate);
    if (matched) return matched.id;
    if (categories.length === 0) return candidate;
  }
  return categories[0]?.id || 'cat_other';
}

async function resolveAutoAddCutoff(
  deps: SmsSyncDependencies,
  autoAddSetting: string | null,
  autoAddSinceRaw: string | null,
  now: number,
  txDb: SQLiteDBConnection
): Promise<{ isAutoAdd: boolean; autoAddSinceTs: number }> {
  const isAutoAdd = autoAddSetting === '1' || autoAddSetting === 'true';
  let autoAddSinceTs = autoAddSinceRaw ? parseInt(autoAddSinceRaw, 10) : NaN;
  if (isAutoAdd && (!Number.isFinite(autoAddSinceTs) || autoAddSinceTs <= 0)) {
    autoAddSinceTs = now;
    await deps.settingsRepo.set(SMS_AUTO_ADD_SINCE_SETTING_KEY, String(now), txDb);
  }
  return { isAutoAdd, autoAddSinceTs };
}

/**
 * Imports queued PII-free SMS metadata from SharedPreferences into SQLite inside a
 * single transaction, then atomically acknowledges ONLY committed items AFTER commit.
 */
export async function drainPendingSmsQueue(
  deps: SmsSyncDependencies,
  options: { nowMs?: number } = {}
): Promise<DrainQueueResult> {
  if (!deps.bridge.isNativeAvailable()) {
    return { drained: 0, inserted: 0, duplicates: 0, discarded: 0, autoAdded: 0, autoRepaid: 0, ackedIds: [] };
  }

  const rawQueue = await deps.bridge.getPendingQueue();
  if (!rawQueue || rawQueue.length === 0) {
    return { drained: 0, inserted: 0, duplicates: 0, discarded: 0, autoAdded: 0, autoRepaid: 0, ackedIds: [] };
  }

  const processedQueueIds: string[] = [];
  const processedHashes: string[] = [];
  let inserted = 0;
  let duplicates = 0;
  let discarded = 0;
  let autoAdded = 0;
  let autoRepaid = 0;

  const now = options.nowMs ?? Date.now();
  await deps.runInTransaction(async (txDb) => {
    const openLoans = new OpenLoans(deps, txDb);
    const [autoAddSetting, autoAddSinceRaw, accounts, categories] = await Promise.all([
      deps.settingsRepo.get('sms_auto_add', txDb),
      deps.settingsRepo.get(SMS_AUTO_ADD_SINCE_SETTING_KEY, txDb),
      deps.accountsRepo.getAll(txDb),
      deps.categoriesRepo.getAll(txDb),
    ]);
    const { isAutoAdd, autoAddSinceTs } = await resolveAutoAddCutoff(
      deps,
      autoAddSetting,
      autoAddSinceRaw,
      now,
      txDb
    );

    for (let i = 0; i < rawQueue.length; i++) {
      const rawItem = rawQueue[i] || {};
      const rawQueueId = typeof rawItem.queue_id === 'string' ? rawItem.queue_id.trim() : '';
      const rawHash = typeof rawItem.hash === 'string' ? rawItem.hash.trim() : '';
      const normalized = normalizeQueuedMetadataItem(rawItem, i);

      if (!normalized) {
        discarded++;
        if (rawQueueId) processedQueueIds.push(rawQueueId);
        if (rawHash) processedHashes.push(rawHash);
        continue;
      }

      const parsed = queuedMetadataToParsedResult(normalized);
      const existing = await deps.smsInboxRepo.findDuplicate(
        {
          id: parsed.id,
          hash: parsed.hash,
          sender: parsed.sender,
          amount: parsed.amount,
          direction: parsed.direction,
          accountLast4: parsed.accountLast4,
          merchant: parsed.merchant,
          date: parsed.date,
          referenceNumber: parsed.referenceNumber,
          hasRawBody: false,
        },
        txDb
      );

      if (existing) {
        duplicates++;
        processedQueueIds.push(normalized.queue_id);
        processedHashes.push(parsed.hash);
        continue;
      }

      const canAutoAdd = isAutoAdd && parsed.date >= autoAddSinceTs;
      const repayTo =
        canAutoAdd && parsed.direction === 'credit' ? await openLoans.target(parsed) : null;
      const status: SmsStatus =
        canAutoAdd && (parsed.direction === 'debit' || repayTo) ? 'auto_added' : 'pending';
      const didInsert = await deps.smsInboxRepo.insert(parsed, status, txDb);

      if (didInsert) {
        inserted++;
        if (repayTo) {
          await openLoans.record(parsed, repayTo);
          autoRepaid++;
        } else if (status === 'auto_added') {
          const accId = resolveAccountId(parsed.accountLast4, accounts);
          const catId = resolveCategoryId(parsed.categoryHint, parsed.merchant, categories);
          await deps.expensesRepo.create(
            {
              account_id: accId,
              category_id: catId,
              amount: parsed.amount,
              note: parsed.merchant ? `Auto-added SMS: ${parsed.merchant}` : 'Auto-added from SMS',
              date: parsed.date,
              payment_mode: 'upi',
            },
            txDb
          );
          autoAdded++;
        }
      } else {
        duplicates++;
      }

      processedQueueIds.push(normalized.queue_id);
      processedHashes.push(parsed.hash);
    }
  });

  // SQLite commit succeeded — now atomically acknowledge processed items from SharedPreferences
  if (processedQueueIds.length > 0 || processedHashes.length > 0) {
    await deps.bridge.ackPendingQueue(processedQueueIds, processedHashes);
  }

  emitAutoAddChanges(deps, autoAdded, autoRepaid);

  return {
    drained: rawQueue.length,
    inserted,
    duplicates,
    discarded,
    autoAdded,
    autoRepaid,
    ackedIds: processedQueueIds,
  };
}

/**
 * Scans the Android Telephony inbox (`content://sms/inbox`) for any missed messages
 * (e.g. Force-Stopped app, OEM background restriction, or pre-existing SMS) and
 * inserts them idempotently, deduplicating against queue-imported entries.
 */
export async function scanNativeSmsInbox(
  deps: SmsSyncDependencies,
  options: { forceFullWindow?: boolean; nowMs?: number } = {}
): Promise<ScanInboxResult> {
  if (!deps.bridge.isNativeAvailable()) {
    return { scanned: 0, inserted: 0, duplicates: 0, autoAdded: 0, autoRepaid: 0 };
  }

  const hasPermission = await deps.bridge.checkReadPermission();
  if (!hasPermission) {
    return { scanned: 0, inserted: 0, duplicates: 0, autoAdded: 0, autoRepaid: 0 };
  }

  const now = options.nowMs ?? Date.now();
  const lastScanRaw = await deps.settingsRepo.get(SMS_LAST_SCAN_SETTING_KEY);
  const lastScanTs = lastScanRaw ? parseInt(lastScanRaw, 10) : NaN;

  const since =
    options.forceFullWindow || !Number.isFinite(lastScanTs) || lastScanTs <= 0
      ? Math.max(0, now - DEFAULT_SCAN_LOOKBACK_MS)
      : Math.max(0, lastScanTs - INCREMENTAL_SCAN_OVERLAP_MS);

  const rawMessages = await deps.bridge.getInboxMessages(since, 200);
  // Keep the real message arrival time (body dates without a time default to 12:00 local).
  const receivedTsById = new Map<string, number>();
  const valid: ParsedSmsResult[] = [];
  for (const rawMsg of rawMessages) {
    const parsedOne = parseSmsBatch([rawMsg])[0];
    if (!parsedOne || parsedOne.isIgnored) continue;
    const rawTs =
      typeof rawMsg.date === 'number'
        ? rawMsg.date
        : typeof rawMsg.timestamp === 'number'
        ? rawMsg.timestamp
        : parsedOne.date;
    receivedTsById.set(parsedOne.id, rawTs);
    valid.push(parsedOne);
  }

  let inserted = 0;
  let duplicates = 0;
  let autoAdded = 0;
  let autoRepaid = 0;

  await deps.runInTransaction(async (txDb) => {
    const openLoans = new OpenLoans(deps, txDb);
    const [autoAddSetting, autoAddSinceRaw, accounts, categories] = await Promise.all([
      deps.settingsRepo.get('sms_auto_add', txDb),
      deps.settingsRepo.get(SMS_AUTO_ADD_SINCE_SETTING_KEY, txDb),
      deps.accountsRepo.getAll(txDb),
      deps.categoriesRepo.getAll(txDb),
    ]);
    const { isAutoAdd, autoAddSinceTs } = await resolveAutoAddCutoff(
      deps,
      autoAddSetting,
      autoAddSinceRaw,
      now,
      txDb
    );

    for (const item of valid) {
      // A body date without a time is parsed as noon. Match the queue using the
      // actual arrival time while retaining the parsed transaction date for display.
      const msgTs = receivedTsById.get(item.id) ?? item.date;
      const existing = await deps.smsInboxRepo.findDuplicate(
        {
          id: item.id,
          hash: item.hash,
          sender: item.sender,
          amount: item.amount,
          direction: item.direction,
          accountLast4: item.accountLast4,
          merchant: item.merchant,
          date: msgTs,
          referenceNumber: item.referenceNumber,
          hasRawBody: true,
        },
        txDb
      );

      if (existing) {
        duplicates++;
        continue;
      }

      const canAutoAdd = isAutoAdd && msgTs >= autoAddSinceTs;
      const repayTo =
        canAutoAdd && item.direction === 'credit' ? await openLoans.target(item) : null;
      const status: SmsStatus =
        canAutoAdd && (item.direction === 'debit' || repayTo) ? 'auto_added' : 'pending';
      const didInsert = await deps.smsInboxRepo.insert(item, status, txDb);

      if (didInsert) {
        inserted++;
        if (repayTo) {
          await openLoans.record(item, repayTo);
          autoRepaid++;
        } else if (status === 'auto_added') {
          const accId = resolveAccountId(item.accountLast4, accounts);
          const catId = resolveCategoryId(item.categoryHint, item.merchant, categories);
          await deps.expensesRepo.create(
            {
              account_id: accId,
              category_id: catId,
              amount: item.amount,
              note: item.merchant ? `Auto-added SMS: ${item.merchant}` : 'Auto-added from SMS',
              date: item.date,
              payment_mode: 'upi',
            },
            txDb
          );
          autoAdded++;
        }
      } else {
        duplicates++;
      }
    }

    let maxMsgTs = now;
    for (const m of rawMessages) {
      const ts =
        typeof m.date === 'number'
          ? m.date
          : typeof m.timestamp === 'number'
          ? m.timestamp
          : 0;
      if (ts > maxMsgTs) maxMsgTs = ts;
    }
    await deps.settingsRepo.set(SMS_LAST_SCAN_SETTING_KEY, String(maxMsgTs), txDb);
  });

  emitAutoAddChanges(deps, autoAdded, autoRepaid);

  return {
    scanned: rawMessages.length,
    inserted,
    duplicates,
    autoAdded,
    autoRepaid,
  };
}

let inFlightSyncPromise: Promise<SyncNativeSmsResult> | null = null;

/**
 * Serializes queue drain + native inbox scan so mount/resume/StrictMode calls
 * never race each other.
 */
export function syncNativeSms(
  deps: SmsSyncDependencies,
  options: { forceFullWindow?: boolean; serializeGlobal?: boolean; nowMs?: number } = {}
): Promise<SyncNativeSmsResult> {
  const execute = async (): Promise<SyncNativeSmsResult> => {
    const drainRes = await drainPendingSmsQueue(deps, { nowMs: options.nowMs });
    const scanRes = await scanNativeSmsInbox(deps, {
      forceFullWindow: options.forceFullWindow,
      nowMs: options.nowMs,
    });
    const result: SyncNativeSmsResult = {
      drained: drainRes.drained,
      scanned: scanRes.scanned,
      inserted: drainRes.inserted + scanRes.inserted,
      duplicates: drainRes.duplicates + scanRes.duplicates,
      autoAdded: drainRes.autoAdded + scanRes.autoAdded,
      autoRepaid: drainRes.autoRepaid + scanRes.autoRepaid,
    };
    if (result.autoAdded + result.autoRepaid > 0 && typeof window !== 'undefined') {
      const detail: SmsAutoAddedDetail = { expenses: result.autoAdded, repayments: result.autoRepaid };
      window.dispatchEvent(new CustomEvent(SMS_AUTO_ADDED_EVENT, { detail }));
    }
    return result;
  };

  if (options.serializeGlobal === false) {
    return execute();
  }

  if (inFlightSyncPromise) {
    return inFlightSyncPromise;
  }

  inFlightSyncPromise = execute().finally(() => {
    inFlightSyncPromise = null;
  });
  return inFlightSyncPromise;
}

const RESUME_SYNC_DELAY_MS = 1500;
const RESUME_SYNC_COOLDOWN_MS = 10_000;
let resumeTimer: ReturnType<typeof setTimeout> | null = null;
let resumeWaiters: Array<{ resolve: (r: SyncNativeSmsResult | null) => void; reject: (e: unknown) => void }> = [];
let lastSyncFinishedAt = 0;

/**
 * Sync for app open / return to foreground. Returning to the app fires several events
 * at once (visibilitychange, resume, appStateChange) from more than one hook, at the exact
 * moment the WebView has to repaint. This waits until the screen has painted, merges all of
 * those triggers into one run, and skips it if a sync finished a few seconds ago.
 * Resolves null when skipped.
 */
export function syncNativeSmsAfterResume(deps: SmsSyncDependencies): Promise<SyncNativeSmsResult | null> {
  return new Promise((resolve, reject) => {
    resumeWaiters.push({ resolve, reject });
    if (resumeTimer) return;
    resumeTimer = setTimeout(() => {
      resumeTimer = null;
      const waiters = resumeWaiters;
      resumeWaiters = [];
      if (Date.now() - lastSyncFinishedAt < RESUME_SYNC_COOLDOWN_MS) {
        waiters.forEach((w) => w.resolve(null));
        return;
      }
      syncNativeSms(deps, { forceFullWindow: false })
        .then((res) => {
          lastSyncFinishedAt = Date.now();
          waiters.forEach((w) => w.resolve(res));
        })
        .catch((err) => waiters.forEach((w) => w.reject(err)));
    }, RESUME_SYNC_DELAY_MS);
  });
}
