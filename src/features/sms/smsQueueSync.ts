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
import { parseSms } from './parser/smsParser';
import { currencyCodeForSymbol, isForeignAmount, withForeignLabel } from './foreignCurrency';
import { PASTED_SENDER, type SameAmountExpense } from './smsInboxRepo';
import type {
  ParsedSmsResult,
  QueuedSmsMetadata,
  RawSmsMessage,
  SmsDirection,
  SmsQueueAckResult,
} from './parser/types';
import type { DuplicateCheckCandidate } from './smsInboxRepo';
import type { Account, Category, LendingWithDetails, SmsInboxItem, SmsLinkedType, SmsStatus } from '../../db/types';
import { SMS_PAYMENT_NOTE } from '../statement/ledgerCalculator';
import { autoRepaymentTarget, looksLikePersonTransfer } from './repaymentMatch';

export const SMS_LAST_SCAN_SETTING_KEY = 'sms_last_scan_ts';
export const SMS_ENABLED_AT_SETTING_KEY = 'sms_enabled_at';
export const SMS_AUTO_ADD_SINCE_SETTING_KEY = 'sms_auto_add_since';
export const DEFAULT_SCAN_LOOKBACK_MS = 30 * 24 * 60 * 60 * 1000;
export const INCREMENTAL_SCAN_OVERLAP_MS = 5 * 60 * 1000;
/** Messages are read in pages; the cap only matters for an inbox with 10,000 new SMS. */
export const SCAN_PAGE_SIZE = 200;
export const MAX_SCAN_PAGES = 50;

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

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
  getMessages(options: { since?: number; before?: number; limit?: number }): Promise<{ messages: RawSmsMessage[] }>;
  getPendingQueue(): Promise<{ items: Array<Record<string, unknown>>; count?: number }>;
  ackPendingQueue(options: { ids?: string[]; hashes?: string[] }): Promise<SmsQueueAckResult>;
}

export interface SmsNativeBridge {
  isNativeAvailable(): boolean;
  checkReadPermission(): Promise<boolean>;
  getPendingQueue(): Promise<Array<Record<string, unknown>>>;
  ackPendingQueue(ids: string[], hashes?: string[]): Promise<SmsQueueAckResult>;
  /** Newest first, received between `since` and `before` (both inclusive). */
  getInboxMessages(since: number, limit?: number, before?: number): Promise<RawSmsMessage[]>;
}

export interface SmsSyncRepoLike {
  findDuplicate(candidate: DuplicateCheckCandidate, txDb?: SQLiteDBConnection): Promise<SmsInboxItem | null>;
  updateStatus(id: string, status: SmsStatus, txDb?: SQLiteDBConnection): Promise<void>;
  setLink?(
    id: string,
    status: SmsStatus,
    linkedType: SmsLinkedType | null,
    linkedId: string | null,
    txDb?: SQLiteDBConnection
  ): Promise<void>;
  insert(parsed: ParsedSmsResult, status?: SmsStatus, txDb?: SQLiteDBConnection): Promise<boolean>;
  findSameAmount(
    amount: number,
    direction: SmsDirection,
    from: number,
    to: number,
    txDb?: SQLiteDBConnection
  ): Promise<SmsInboxItem[]>;
  findSameAmountExpenses(
    amount: number,
    from: number,
    to: number,
    txDb?: SQLiteDBConnection
  ): Promise<SameAmountExpense[]>;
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
  /** Optional: when given, debits to known people in Lend are sent to Needs review. */
  borrowersRepo?: {
    getAll(txDb?: SQLiteDBConnection): Promise<Array<{ id: string; name: string }>>;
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
    getByLendingId?(
      lendingId: string,
      txDb?: SQLiteDBConnection
    ): Promise<Array<{ amount: number; payment_date: number; note?: string | null }>>;
  };
  runInTransaction<T>(fn: (txDb: SQLiteDBConnection) => Promise<T>): Promise<T>;
  emitDataChange(
    event: 'expenses:changed' | 'accounts:changed' | 'lendings:changed' | 'payments:changed' | 'sms:changed',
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
  autoAddedIds?: string[];
  autoRepaidIds?: string[];
  ackedIds: string[];
}

export interface ScanInboxResult {
  scanned: number;
  inserted: number;
  duplicates: number;
  autoAdded: number;
  autoRepaid: number;
  autoAddedIds?: string[];
  autoRepaidIds?: string[];
}

export interface SyncNativeSmsResult {
  drained: number;
  scanned: number;
  inserted: number;
  duplicates: number;
  autoAdded: number;
  autoRepaid: number;
  autoAddedIds?: string[];
  autoRepaidIds?: string[];
}

/** Fired once per sync that added something on its own, so the app can say so. */
export const SMS_AUTO_ADDED_EVENT = 'spendsense:sms-auto-added';
export interface SmsAutoAddedDetail {
  expenses: number;
  repayments: number;
  highlightIds?: string[];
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

  async getInboxMessages(since: number, limit = SCAN_PAGE_SIZE, before?: number): Promise<RawSmsMessage[]> {
    if (!this.isNativeAvailable()) return [];
    const res = await SmsReaderNative.getMessages(before ? { since, limit, before } : { since, limit });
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
    'received_at',
    'currency',
    'needs_review',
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

  const rawReceived = Number(raw.received_at ?? 0);
  const received_at = Number.isFinite(rawReceived) && rawReceived > 0 ? rawReceived : null;
  const currency =
    typeof raw.currency === 'string' && /^[A-Z]{3}$/.test(raw.currency) ? raw.currency : null;
  // Items queued by an older version carry no verdict, so the user decides.
  const needs_review = raw.needs_review !== false;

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
    received_at,
    currency,
    needs_review,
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
    currency: item.currency ?? null,
    direction: item.direction,
    merchant: item.merchant,
    accountLast4,
    date: item.timestamp,
    receivedAt: item.received_at ?? null,
    hasSentTime: true,
    bank,
    referenceNumber: item.referenceNumber ?? null,
    isIgnored: false,
    ignoreReason: null,
    needsReview: item.needs_review !== false,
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
    return autoRepaymentTarget({ amount: item.amount, merchant: item.merchant }, this.list);
  }

  /** Whether this repayment looks like one that is already recorded against the loan. */
  async match(item: ParsedSmsResult, lending: LendingWithDetails): Promise<'none' | 'maybe' | 'recorded'> {
    const payments = (await this.deps.paymentsRepo?.getByLendingId?.(lending.id, this.txDb)) ?? [];
    const near = payments.filter(
      (p) => Math.abs(p.amount - item.amount) < 0.01 && Math.abs(p.payment_date - item.date) <= DAY_MS
    );
    if (near.some((p) => p.note === SMS_PAYMENT_NOTE && Math.abs(p.payment_date - item.date) <= 2 * MINUTE_MS)) {
      return 'recorded';
    }
    return near.length > 0 ? 'maybe' : 'none';
  }

  async record(item: ParsedSmsResult, lending: LendingWithDetails): Promise<string | null> {
    const created = (await this.deps.paymentsRepo!.create(
      { lending_id: lending.id, amount: item.amount, payment_date: item.date, note: SMS_PAYMENT_NOTE },
      this.txDb
    )) as { id?: string } | null | undefined;
    lending.total_paid = (lending.total_paid ?? 0) + item.amount;
    lending.remaining_amount = Math.max(0, (lending.remaining_amount ?? lending.amount) - item.amount);
    return created && typeof created.id === 'string' ? created.id : null;
  }
}

function emitImportChanges(
  deps: SmsSyncDependencies,
  { inserted, autoAdded, autoRepaid }: { inserted: number; autoAdded: number; autoRepaid: number }
): void {
  if (inserted > 0) deps.emitDataChange('sms:changed');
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

/** Notes the app writes on expenses it makes from an SMS. */
const SMS_EXPENSE_NOTE = /^(?:Auto-added SMS\b|Auto-added from SMS|SMS: |Auto-parsed from SMS|Bulk approved from SMS)/;

function isLocalNoon(ts: number): boolean {
  const d = new Date(ts);
  return d.getHours() === 12 && d.getMinutes() === 0 && d.getSeconds() === 0;
}

function isSameLocalDay(a: number, b: number): boolean {
  return new Date(a).toDateString() === new Date(b).toDateString();
}

/** Different bank references mean different payments, however alike they look. */
function haveDifferentRefs(item: ParsedSmsResult, row: SmsInboxItem): boolean {
  return Boolean(item.referenceNumber && row.sms_id && item.referenceNumber !== row.sms_id);
}

type LedgerMatch = { kind: 'none' } | { kind: 'maybe' } | { kind: 'recorded'; date: number };

/**
 * Whether this payment may already be in the user's expenses.
 * - recorded: the app added it from this SMS before (e.g. a restored backup, which has
 *   expenses but no SMS list). Nothing to do.
 * - maybe: a hand-typed or recurring expense for the same amount, or a second SMS about
 *   one payment (bank and payment app). Only the user can tell.
 */
async function matchLedger(
  deps: SmsSyncDependencies,
  item: ParsedSmsResult,
  txDb: SQLiteDBConnection
): Promise<LedgerMatch> {
  const from = item.date - 3 * DAY_MS;
  const to = item.date + 3 * DAY_MS;
  const [expenses, rows] = await Promise.all([
    deps.smsInboxRepo.findSameAmountExpenses(item.amount, from, to, txDb),
    deps.smsInboxRepo.findSameAmount(item.amount, 'debit', from, to, txDb),
  ]);

  // An expense that belongs to another SMS in the list is accounted for.
  const free = [...expenses];
  for (const row of rows) {
    if (row.status !== 'auto_added' && row.status !== 'approved') continue;
    const at = free.findIndex((e) => Math.abs(e.date - row.parsed_at) < 1000);
    if (at >= 0) free.splice(at, 1);
  }

  for (const e of free) {
    const note = e.note || '';
    if (!SMS_EXPENSE_NOTE.test(note)) continue;
    // Older versions saved date-only messages as 12:00.
    const sameTime =
      Math.abs(e.date - item.date) <= 2 * MINUTE_MS ||
      (isLocalNoon(e.date) && isSameLocalDay(e.date, item.date));
    if (!sameTime) continue;
    if (item.merchant && note.includes(':') && !note.toLowerCase().includes(item.merchant.toLowerCase())) continue;
    return { kind: 'recorded', date: e.date };
  }

  const maybeTyped = free.some(
    (e) => e.is_recurring === 1 || Math.abs(e.date - item.date) <= DAY_MS
  );
  const maybeSecondSms = rows.some((row) => {
    if (row.status === 'rejected' || haveDifferentRefs(item, row)) return false;
    const gap = Math.abs(row.parsed_at - item.date);
    if (gap <= 10 * MINUTE_MS) return true;
    // The inbox didn't say when this was sent, so it may be a late copy of a message
    // the background receiver already saw.
    return !item.hasSentTime && row.raw_body == null && row.sender === item.sender && gap <= DAY_MS;
  });
  return { kind: maybeTyped || maybeSecondSms ? 'maybe' : 'none' };
}

/** Adds parsed messages to the inbox, and to expenses or loans when that is safe. One per transaction. */
class SmsImporter {
  inserted = 0;
  duplicates = 0;
  autoAdded = 0;
  autoRepaid = 0;
  autoAddedIds: string[] = [];
  autoRepaidIds: string[] = [];
  private openLoans: OpenLoans;
  private knownPeople: Array<{ id: string; name: string }> | null = null;

  private constructor(
    private deps: SmsSyncDependencies,
    private txDb: SQLiteDBConnection,
    private accounts: Account[],
    private categories: Category[],
    private isAutoAdd: boolean,
    private autoAddSinceTs: number,
    private currency: string
  ) {
    this.openLoans = new OpenLoans(deps, txDb);
  }

  static async open(deps: SmsSyncDependencies, txDb: SQLiteDBConnection, now: number): Promise<SmsImporter> {
    const [autoAddSetting, autoAddSinceRaw, symbol, accounts, categories] = await Promise.all([
      deps.settingsRepo.get('sms_auto_add', txDb),
      deps.settingsRepo.get(SMS_AUTO_ADD_SINCE_SETTING_KEY, txDb),
      deps.settingsRepo.get('currency_symbol', txDb),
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
    return new SmsImporter(
      deps,
      txDb,
      accounts,
      categories,
      isAutoAdd,
      autoAddSinceTs,
      currencyCodeForSymbol(symbol)
    );
  }

  private async getKnownPeople(): Promise<Array<{ id: string; name: string }>> {
    if (this.knownPeople) return this.knownPeople;
    const people: Array<{ id: string; name: string }> = [];
    const seen = new Set<string>();
    if (this.deps.borrowersRepo) {
      const borrowers = await this.deps.borrowersRepo.getAll(this.txDb);
      for (const b of borrowers) {
        if (!seen.has(b.id) && b.name) {
          seen.add(b.id);
          people.push({ id: b.id, name: b.name });
        }
      }
    }
    if (this.deps.lendingsRepo) {
      const lendings = await this.deps.lendingsRepo.getAll(undefined, this.txDb);
      for (const l of lendings) {
        if (!seen.has(l.borrower_id) && l.borrower_name) {
          seen.add(l.borrower_id);
          people.push({ id: l.borrower_id, name: l.borrower_name });
        }
      }
    }
    this.knownPeople = people;
    return people;
  }

  async add(parsed: ParsedSmsResult): Promise<void> {
    const { deps, txDb } = this;
    const existing = await deps.smsInboxRepo.findDuplicate(duplicateCandidate(parsed), txDb);
    if (existing) {
      this.duplicates++;
      return;
    }

    let item = parsed;
    const isForeign = isForeignAmount(parsed, this.currency);
    if (isForeign) {
      item = { ...parsed, merchant: withForeignLabel(parsed.merchant, parsed.amount, parsed.currency) };
    }

    const ledger: LedgerMatch =
      item.direction === 'debit' ? await matchLedger(deps, item, txDb) : { kind: 'none' };
    if (ledger.kind === 'recorded') {
      await deps.smsInboxRepo.insert({ ...item, date: ledger.date }, 'approved', txDb);
      this.duplicates++;
      return;
    }

    // Money to a person may be a loan, so only clear shop payments are added on their own.
    const maybePerson =
      item.direction === 'debit' &&
      looksLikePersonTransfer(item.merchant, await this.getKnownPeople()).isPerson;

    // The arrival time decides, not the date in the text: a message that was already on
    // the phone when auto-add was switched on is never added on its own.
    const canAutoAdd =
      this.isAutoAdd &&
      !item.needsReview &&
      !isForeign &&
      !maybePerson &&
      ledger.kind === 'none' &&
      item.receivedAt !== null &&
      item.receivedAt >= this.autoAddSinceTs;
    let repayTo =
      canAutoAdd && item.direction === 'credit' ? await this.openLoans.target(item) : null;
    if (repayTo) {
      const known = await this.openLoans.match(item, repayTo);
      if (known === 'recorded') {
        await deps.smsInboxRepo.insert(item, 'approved', txDb);
        this.duplicates++;
        return;
      }
      if (known === 'maybe') repayTo = null;
    }
    const status: SmsStatus =
      canAutoAdd && (item.direction === 'debit' || repayTo) ? 'auto_added' : 'pending';

    if (!(await deps.smsInboxRepo.insert(item, status, txDb))) {
      this.duplicates++;
      return;
    }
    this.inserted++;

    if (repayTo) {
      const paymentId = await this.openLoans.record(item, repayTo);
      if (paymentId && deps.smsInboxRepo.setLink) {
        await deps.smsInboxRepo.setLink(item.id, 'auto_added', 'payment', paymentId, txDb);
      }
      this.autoRepaid++;
      this.autoRepaidIds.push(item.id);
    } else if (status === 'auto_added') {
      const created = (await deps.expensesRepo.create(
        {
          account_id: resolveAccountId(item.accountLast4, this.accounts),
          category_id: resolveCategoryId(item.categoryHint, item.merchant, this.categories),
          amount: item.amount,
          note: item.merchant ? `Auto-added SMS: ${item.merchant}` : 'Auto-added from SMS',
          date: item.date,
          payment_mode: 'upi',
        },
        txDb
      )) as { id?: string } | null | undefined;
      const expenseId = created && typeof created.id === 'string' ? created.id : null;
      if (expenseId && deps.smsInboxRepo.setLink) {
        await deps.smsInboxRepo.setLink(item.id, 'auto_added', 'expense', expenseId, txDb);
      }
      this.autoAdded++;
      this.autoAddedIds.push(item.id);
    }
  }
}

function duplicateCandidate(item: ParsedSmsResult): DuplicateCheckCandidate {
  return {
    id: item.id,
    hash: item.hash,
    legacyHash: item.legacyHash,
    sender: item.sender,
    amount: item.amount,
    direction: item.direction,
    accountLast4: item.accountLast4,
    merchant: item.merchant,
    date: item.date,
    referenceNumber: item.referenceNumber,
    hasRawBody: Boolean(item.body),
  };
}

export type PasteResult =
  | { status: 'added' }
  /** Already in the review list, or already turned into an expense or repayment. */
  | { status: 'duplicate'; reviewed: boolean }
  | { status: 'not_found' };

/**
 * Checks one message the user pasted in and puts it in the review list. Needs no SMS
 * permission, never adds an expense by itself and doesn't keep the text.
 */
export async function importPastedSms(
  deps: SmsSyncDependencies,
  text: string,
  nowMs: number = Date.now()
): Promise<PasteResult> {
  const body = text.trim().slice(0, 2000);
  if (!body) return { status: 'not_found' };
  const read = parseSms({ sender: PASTED_SENDER, body, date: nowMs });
  if (read.isIgnored) return { status: 'not_found' };
  // The same text always gives the same id, whenever it is pasted.
  const hash = hashSms(PASTED_SENDER, body, 0);
  const parsed: ParsedSmsResult = { ...read, id: hash, hash, legacyHash: undefined };

  const result = await deps.runInTransaction(async (txDb): Promise<PasteResult> => {
    const existing = await deps.smsInboxRepo.findDuplicate(duplicateCandidate(parsed), txDb);
    if (existing) {
      if (existing.status !== 'rejected') {
        return { status: 'duplicate', reviewed: existing.status !== 'pending' };
      }
      // Dismissed earlier; pasting it says they want it after all.
      await deps.smsInboxRepo.updateStatus(existing.id, 'pending', txDb);
      return { status: 'added' };
    }
    const symbol = await deps.settingsRepo.get('currency_symbol', txDb);
    const item = isForeignAmount(parsed, currencyCodeForSymbol(symbol))
      ? { ...parsed, merchant: withForeignLabel(parsed.merchant, parsed.amount, parsed.currency) }
      : parsed;
    await deps.smsInboxRepo.insert(item, 'pending', txDb);
    return { status: 'added' };
  });
  if (result.status === 'added') deps.emitDataChange('sms:changed');
  return result;
}

/** Imports messages handed over directly (tests and the browser preview's samples). */
export async function importRawMessages(
  deps: SmsSyncDependencies,
  messages: RawSmsMessage[],
  options: { nowMs?: number } = {}
): Promise<{ inserted: number; autoAdded: number; autoRepaid: number }> {
  const valid = messages.map((m) => parseSms(m)).filter((p) => !p.isIgnored);
  const importer = await deps.runInTransaction(async (txDb) => {
    const imp = await SmsImporter.open(deps, txDb, options.nowMs ?? Date.now());
    for (const item of valid) await imp.add(item);
    return imp;
  });
  emitImportChanges(deps, importer);
  return importer;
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
  let discarded = 0;

  const now = options.nowMs ?? Date.now();
  const { inserted, duplicates, autoAdded, autoRepaid, autoAddedIds, autoRepaidIds } =
    await deps.runInTransaction(async (txDb) => {
    const importer = await SmsImporter.open(deps, txDb, now);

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

      await importer.add(queuedMetadataToParsedResult(normalized));
      processedQueueIds.push(normalized.queue_id);
      processedHashes.push(normalized.hash);
    }
    return importer;
  });

  // SQLite commit succeeded — now atomically acknowledge processed items from SharedPreferences
  if (processedQueueIds.length > 0 || processedHashes.length > 0) {
    await deps.bridge.ackPendingQueue(processedQueueIds, processedHashes);
  }

  emitImportChanges(deps, { inserted, autoAdded, autoRepaid });

  return {
    drained: rawQueue.length,
    inserted,
    duplicates,
    discarded,
    autoAdded,
    autoRepaid,
    autoAddedIds,
    autoRepaidIds,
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
    return { scanned: 0, inserted: 0, duplicates: 0, autoAdded: 0, autoRepaid: 0, autoAddedIds: [], autoRepaidIds: [] };
  }

  const hasPermission = await deps.bridge.checkReadPermission();
  if (!hasPermission) {
    return { scanned: 0, inserted: 0, duplicates: 0, autoAdded: 0, autoRepaid: 0, autoAddedIds: [], autoRepaidIds: [] };
  }

  const now = options.nowMs ?? Date.now();
  const [lastScanRaw, enabledAtRaw] = await Promise.all([
    deps.settingsRepo.get(SMS_LAST_SCAN_SETTING_KEY),
    deps.settingsRepo.get(SMS_ENABLED_AT_SETTING_KEY),
  ]);
  const lastScanTs = lastScanRaw ? parseInt(lastScanRaw, 10) : NaN;
  const enabledAtTs = enabledAtRaw ? parseInt(enabledAtRaw, 10) : NaN;
  const hasLastScan = Number.isFinite(lastScanTs) && lastScanTs > 0;
  const hasEnabledAt = Number.isFinite(enabledAtTs) && enabledAtTs > 0;

  // First time SMS import runs after install: start from now instead of pulling 30 days of old messages.
  if (!hasLastScan && !hasEnabledAt) {
    await deps.runInTransaction(async (txDb) => {
      await deps.settingsRepo.set(SMS_ENABLED_AT_SETTING_KEY, String(now), txDb);
      await deps.settingsRepo.set(SMS_LAST_SCAN_SETTING_KEY, String(now), txDb);
    });
    return { scanned: 0, inserted: 0, duplicates: 0, autoAdded: 0, autoRepaid: 0, autoAddedIds: [], autoRepaidIds: [] };
  }

  const baseSince = options.forceFullWindow
    ? Math.max(0, now - DEFAULT_SCAN_LOOKBACK_MS)
    : Math.max(0, (hasLastScan ? lastScanTs : enabledAtTs) - INCREMENTAL_SCAN_OVERLAP_MS);
  const since = hasEnabledAt ? Math.max(baseSince, enabledAtTs) : baseSince;

  // Pages run newest to oldest. The next page starts at the oldest time seen so far, and
  // ids drop the messages that share it.
  const valid: ParsedSmsResult[] = [];
  const seen = new Set<string>();
  let scanned = 0;
  let maxMsgTs = now;
  let before: number | undefined;
  for (let page = 0; page < MAX_SCAN_PAGES; page++) {
    const messages = await deps.bridge.getInboxMessages(since, SCAN_PAGE_SIZE, before);
    let oldest = Infinity;
    let fresh = 0;
    for (const message of messages) {
      const ts = Number(message.date ?? message.timestamp ?? 0) || 0;
      const key = message.id || `${ts}|${message.sender}|${message.body}`;
      if (ts > 0) oldest = Math.min(oldest, ts);
      if (seen.has(key)) continue;
      seen.add(key);
      fresh++;
      if (ts > maxMsgTs) maxMsgTs = ts;
      const parsed = parseSms(message);
      if (!parsed.isIgnored) valid.push(parsed);
    }
    scanned += fresh;
    if (messages.length < SCAN_PAGE_SIZE || fresh === 0 || !Number.isFinite(oldest)) break;
    before = oldest;
  }
  valid.reverse(); // oldest first

  const { inserted, duplicates, autoAdded, autoRepaid, autoAddedIds, autoRepaidIds } =
    await deps.runInTransaction(async (txDb) => {
    const importer = await SmsImporter.open(deps, txDb, now);
    for (const item of valid) await importer.add(item);
    await deps.settingsRepo.set(SMS_LAST_SCAN_SETTING_KEY, String(maxMsgTs), txDb);
    return importer;
  });

  emitImportChanges(deps, { inserted, autoAdded, autoRepaid });

  return {
    scanned,
    inserted,
    duplicates,
    autoAdded,
    autoRepaid,
    autoAddedIds,
    autoRepaidIds,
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
    const autoAddedIds = [...(drainRes.autoAddedIds || []), ...(scanRes.autoAddedIds || [])];
    const autoRepaidIds = [...(drainRes.autoRepaidIds || []), ...(scanRes.autoRepaidIds || [])];
    const result: SyncNativeSmsResult = {
      drained: drainRes.drained,
      scanned: scanRes.scanned,
      inserted: drainRes.inserted + scanRes.inserted,
      duplicates: drainRes.duplicates + scanRes.duplicates,
      autoAdded: drainRes.autoAdded + scanRes.autoAdded,
      autoRepaid: drainRes.autoRepaid + scanRes.autoRepaid,
      autoAddedIds,
      autoRepaidIds,
    };
    if (result.autoAdded + result.autoRepaid > 0 && typeof window !== 'undefined') {
      const detail: SmsAutoAddedDetail = {
        expenses: result.autoAdded,
        repayments: result.autoRepaid,
        highlightIds: [...autoAddedIds, ...autoRepaidIds],
      };
      window.dispatchEvent(new CustomEvent(SMS_AUTO_ADDED_EVENT, { detail }));
    }
    return result;
  };

  if (options.serializeGlobal === false) {
    return execute();
  }

  if (inFlightSyncPromise) {
    // A quick sync already running doesn't answer a request to read the whole window
    // (Rescan, or the first read right after SMS access is allowed).
    if (options.forceFullWindow) {
      return inFlightSyncPromise.then(
        () => syncNativeSms(deps, options),
        () => syncNativeSms(deps, options)
      );
    }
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
