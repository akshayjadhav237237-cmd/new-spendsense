/**
 * SpendSense v2 - Export & Import Engine
 * 
 * Handles full database export into structured JSON with embedded receipt image attachments,
 * schema validation, transaction-wrapped merging with ID deduplication, local receipt recreation,
 * and event bus emissions for instant reactive UI updates.
 */

import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { getDb, runInTransaction } from '@/db/connection';
import { readReceipt, saveReceipt, exportToDevice } from '@/core/files';
import { dataEvents } from '@/core/data/dataEvents';
import { toast } from '@/ui/useToast';
import { backupActiveReceiptsToPool, restoreReceiptFromPool } from './receiptPool';
import { isV1Payload, migrateV1ToV2Detailed } from './v1Migration';
import type {
  Account,
  Category,
  Expense,
  Receipt,
  Borrower,
  Lending,
  Payment,
  RecurringTransaction,
  Goal,
  ChatMessage,
  SettingItem,
} from '@/db/types';
import type { CategoryBudget } from '@/features/budgets/types';
import {
  MAX_BACKUP_FILE_BYTES,
  isImportableSetting,
  isSaneAmount,
  isSaneDate,
  mergeAccountMetadata,
  mergeTransfers,
  safeReceiptPath,
} from './importRules';
import { ACCOUNTS_METADATA_KEY, TRANSFERS_SETTINGS_KEY } from '@/features/accounts/accountsEngine';
import { SMS_RAW_BODY_MARKER } from '@/db/migrations';
import type {
  SpendSenseExportPayload,
  ExportPayloadReceiptAttachment,
  BackupManifestReceiptRef,
  ImportSummary,
  ImportValidationResult,
  ImportReconciliationSummary,
  MonthlyReconciliationTotal,
  BorrowerReconciliationTotal,
  ImportResult,
  BackupExtraTable,
  SpendSenseBackupData,
} from './types';
import { BACKUP_EXTRA_TABLES } from './types';
import { logWarn } from '@/core/logging';

export interface ExportRuntime {
  isNativePlatform?: () => boolean;
  filesystem?: {
    writeFile: typeof Filesystem.writeFile;
    appendFile?: typeof Filesystem.appendFile;
    getUri?: typeof Filesystem.getUri;
  };
  sharePlugin?: {
    share: typeof Share.share;
  };
  exportToDevice?: typeof exportToDevice;
  generatePayload?: () => Promise<SpendSenseExportPayload>;
  navigatorShare?: {
    share: (data: ShareData) => Promise<void>;
    canShare?: (data: ShareData) => boolean;
  };
}

/**
 * Helper to format byte counts into human-readable strings (B, KB, MB, GB).
 */
export function formatBytes(bytes: number, decimals: number = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

/**
 * Counts what the user entered. Default categories, the starter Cash wallet and settings exist in
 * every fresh database, so a backup holding only those is an empty one.
 */
export function countUserRecords(data: Partial<SpendSenseBackupData> | undefined): number {
  if (!data) return 0;
  const rows = (key: keyof SpendSenseBackupData): any[] =>
    Array.isArray(data[key]) ? (data[key] as any[]) : [];
  const always: Array<keyof SpendSenseBackupData> = [
    'expenses', 'receipts', 'borrowers', 'lendings', 'payments', 'recurring', 'goals', 'chat', 'budgets',
    'split_groups', 'split_shares', 'subscriptions', 'reminder_rules',
  ];
  return (
    always.reduce((sum, key) => sum + rows(key).length, 0) +
    rows('accounts').filter((a) => a?.id !== 'acc_default_cash' || Number(a?.balance || 0) !== 0).length +
    rows('categories').filter((c) => !c?.is_default).length
  );
}

/** Reads a picked backup file, refusing files far larger than any real backup. */
export async function readBackupFileText(file: File): Promise<string> {
  if (file.size > MAX_BACKUP_FILE_BYTES) {
    throw new Error('That file is too big to be a Sovane backup.');
  }
  return await file.text();
}

/**
 * Computes UTF-8 byte length of a string without duplicating large strings in a Blob.
 */
export function getUtf8ByteLength(text: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text).byteLength;
  }
  if (typeof Buffer !== 'undefined') {
    return Buffer.byteLength(text, 'utf8');
  }
  return new Blob([text]).size;
}

/**
 * Serializes a SpendSense backup payload, automatically switching to compact JSON
 * on large datasets (>1000 records or >5 embedded receipts) to avoid memory/bridge bloat.
 */
export function serializeBackupPayload(
  payload: SpendSenseExportPayload,
  options?: { pretty?: boolean }
): string {
  const totalRecords = payload.metadata?.totalRecords ?? 0;
  const attachmentsCount = payload.attachments?.receipts?.length ?? 0;
  const usePretty =
    options?.pretty !== undefined
      ? options.pretty
      : totalRecords <= 1000 && attachmentsCount <= 5;
  return usePretty ? JSON.stringify(payload, null, 2) : JSON.stringify(payload);
}

/**
 * Resolves a receipt file path to a base64 Data URL (data:image/...;base64,...).
 */
async function resolveReceiptToDataUrl(filePath: string): Promise<string | null> {
  if (!filePath) return null;

  try {
    const resolvedUrl = await readReceipt(filePath);
    if (!resolvedUrl) return null;

    if (resolvedUrl.startsWith('data:')) {
      return resolvedUrl;
    }

    const response = await fetch(resolvedUrl);
    const blob = await response.blob();

    if (typeof FileReader !== 'undefined') {
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          if (typeof reader.result === 'string') {
            resolve(reader.result);
          } else {
            reject(new Error("Couldn't read blob as data URL string"));
          }
        };
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    } else {
      const buffer = await blob.arrayBuffer();
      const base64 = Buffer.from(buffer).toString('base64');
      const mime = blob.type || 'image/png';
      return `data:${mime};base64,${base64}`;
    }
  } catch (err) {
    void logWarn('APP', `[Export] Failed to resolve receipt image for "${filePath}":`, { where: 'exportImport.resolveReceiptToDataUrl' });
    return null;
  }
}

/**
 * Generates the full structured backup JSON payload from the active SQLite database.
 * If mode === 'manifest', backs up active receipts into the deduplicated receipt pool
 * and emits lightweight references (reducing snapshot size from ~80 MB to ~50 KB).
 * If mode === 'bundle', embeds base64 data URLs for self-contained off-device export.
 */
export async function generateBackupPayload(options?: {
  mode?: 'manifest' | 'bundle';
}): Promise<SpendSenseExportPayload> {
  const mode = options?.mode || 'bundle';
  // Every table is read inside one transaction, so a save happening at the same moment is either
  // in the backup completely or not at all. Receipt files are read afterwards.
  const tables = await runInTransaction(async (db) => {
    const read = async <T>(table: string): Promise<T[]> =>
      ((await db.query(`SELECT * FROM ${table};`)).values || []) as T[];
    const present = new Set(
      ((await db.query("SELECT name FROM sqlite_master WHERE type='table';")).values || []).map((r: any) =>
        String(r.name)
      )
    );
    const extras: Partial<Record<BackupExtraTable, Array<Record<string, unknown>>>> = {};
    for (const table of BACKUP_EXTRA_TABLES) {
      if (present.has(table)) extras[table] = await read<Record<string, unknown>>(table);
    }
    return {
      settings: await read<SettingItem>('settings'),
      accounts: await read<Account>('accounts'),
      categories: await read<Category>('categories'),
      expenses: await read<Expense>('expenses'),
      receipts: await read<Receipt>('receipts'),
      borrowers: await read<Borrower>('borrowers'),
      lendings: await read<Lending>('lendings'),
      payments: await read<Payment>('payments'),
      recurring: await read<RecurringTransaction>('recurring'),
      goals: await read<Goal>('goals'),
      chat: await read<ChatMessage>('chat'),
      budgets: present.has('category_budgets') ? await read<CategoryBudget>('category_budgets') : [],
      ...extras,
    };
  });
  const { settings, accounts, categories, expenses, receipts, borrowers, lendings, payments, recurring, goals, chat, budgets } = tables;
  const extraTables: Partial<Record<BackupExtraTable, Array<Record<string, unknown>>>> = {};
  const extraCounts: Partial<Record<BackupExtraTable, number>> = {};
  for (const table of BACKUP_EXTRA_TABLES) {
    const rows = tables[table];
    if (!rows) continue;
    // The text of a message never leaves the phone, only the fact that one was scanned
    extraTables[table] =
      table === 'sms_inbox'
        ? rows.map((r) => ({ ...r, raw_body: r.raw_body == null ? null : SMS_RAW_BODY_MARKER }))
        : rows;
    extraCounts[table] = rows.length;
  }

  let unreadableReceipts = 0;
  let receiptAttachments: ExportPayloadReceiptAttachment[] = [];
  let receiptRefs: BackupManifestReceiptRef[] | undefined = undefined;

  if (mode === 'manifest') {
    // Deduplicated receipt pool storage
    receiptRefs = await backupActiveReceiptsToPool(receipts);
    unreadableReceipts = receipts.filter((r) => r.file_path).length - receiptRefs.length;
  } else {
    // Read and encode all receipt attachments as base64 (standalone bundle)
    for (const rcpt of receipts) {
      if (rcpt.file_path) {
        const dataUrl = await resolveReceiptToDataUrl(rcpt.file_path);
        if (dataUrl) {
          receiptAttachments.push({
            id: rcpt.id,
            expense_id: rcpt.expense_id,
            file_path: rcpt.file_path,
            mime_type: rcpt.mime_type || 'image/jpeg',
            file_size: rcpt.file_size || 0,
            data: dataUrl,
          });
        } else {
          unreadableReceipts++;
        }
      }
    }
  }

  const exportTimestamp = Date.now();
  const totalRecords =
    settings.length +
    accounts.length +
    categories.length +
    expenses.length +
    receipts.length +
    borrowers.length +
    lendings.length +
    payments.length +
    recurring.length +
    goals.length +
    chat.length +
    budgets.length +
    Object.values(extraCounts).reduce((sum, n) => sum + n, 0);

  const payload: SpendSenseExportPayload = {
    version: 2,
    app: 'SpendSense',
    signature: 'SPENDSENSE_V2_BACKUP',
    exportedAt: exportTimestamp,
    metadata: {
      version: 2,
      appName: 'Sovane v2',
      exportTimestamp,
      totalRecords,
      recordCounts: {
        settings: settings.length,
        accounts: accounts.length,
        categories: categories.length,
        expenses: expenses.length,
        receipts: receipts.length,
        borrowers: borrowers.length,
        lendings: lendings.length,
        payments: payments.length,
        recurring: recurring.length,
        goals: goals.length,
        chat: chat.length,
        budgets: budgets.length,
        ...extraCounts,
      },
      ...(unreadableReceipts > 0 ? { unreadableReceipts } : {}),
    },
    data: {
      settings,
      accounts,
      categories,
      expenses,
      receipts,
      borrowers,
      lendings,
      payments,
      recurring,
      goals,
      chat,
      budgets,
      ...extraTables,
    },
    receiptRefs,
    attachments: {
      receipts: receiptAttachments,
    },
  };

  return payload;
}

/** Tells the user when some receipt photos could not be read and are missing from the file. */
export function unreadableReceiptsNote(payload: SpendSenseExportPayload): string {
  const n = payload.metadata.unreadableReceipts || 0;
  if (n === 0) return '';
  return `. ${n} receipt ${n === 1 ? "photo couldn't be read and isn't" : "photos couldn't be read and aren't"} included`;
}

/**
 * Generates a lightweight backup manifest payload for on-device backups.
 */
export async function generateManifestPayload(): Promise<SpendSenseExportPayload> {
  return await generateBackupPayload({ mode: 'manifest' });
}

function sanitizeExportFilename(filename?: string): string {
  const dateStr = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const raw = (filename || `sovane_backup_${dateStr}.json`)
    .split(/[\\/]/)
    .pop() || `sovane_backup_${dateStr}.json`;
  const dotIdx = raw.lastIndexOf('.');
  const rawStem = dotIdx > 0 ? raw.slice(0, dotIdx) : raw;
  const safeStem =
    rawStem
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '') || `sovane_backup_${dateStr}`;
  return `${safeStem}.json`;
}

const NATIVE_WRITE_CHUNK_CHARS = 512 * 1024;

async function writeUtf8FileSafe(
  filesystem: NonNullable<ExportRuntime['filesystem']>,
  path: string,
  directory: Directory,
  content: string
): Promise<string> {
  if (content.length > NATIVE_WRITE_CHUNK_CHARS && typeof filesystem.appendFile === 'function') {
    const firstChunk = content.slice(0, NATIVE_WRITE_CHUNK_CHARS);
    const writeRes = await filesystem.writeFile({
      path,
      data: firstChunk,
      directory,
      encoding: Encoding.UTF8,
      recursive: true,
    });

    for (let offset = NATIVE_WRITE_CHUNK_CHARS; offset < content.length; offset += NATIVE_WRITE_CHUNK_CHARS) {
      await filesystem.appendFile({
        path,
        data: content.slice(offset, offset + NATIVE_WRITE_CHUNK_CHARS),
        directory,
        encoding: Encoding.UTF8,
      });
    }

    if (writeRes?.uri && writeRes.uri.startsWith('file://')) {
      return writeRes.uri;
    }
    if (typeof filesystem.getUri === 'function') {
      const uriRes = await filesystem.getUri({ path, directory });
      if (uriRes?.uri) return uriRes.uri;
    }
    return writeRes?.uri || path;
  }

  const res = await filesystem.writeFile({
    path,
    data: content,
    directory,
    encoding: Encoding.UTF8,
    recursive: true,
  });

  if (res?.uri && res.uri.startsWith('file://')) {
    return res.uri;
  }
  if (typeof filesystem.getUri === 'function') {
    const uriRes = await filesystem.getUri({ path, directory });
    if (uriRes?.uri) return uriRes.uri;
  }
  return res?.uri || path;
}

/**
 * W1-17: Export All Data JSON.
 * Packages all tables and receipt attachments into a structured JSON file,
 * saves to device storage (chunked UTF-8 Filesystem + @capacitor/share on native Android/iOS,
 * or Web Share / Blob download on browser), and displays a toast notification.
 */
export async function exportAllData(options?: {
  filename?: string;
  share?: boolean;
  mode?: 'manifest' | 'bundle';
  pretty?: boolean;
  runtime?: ExportRuntime;
}): Promise<{
  filename: string;
  size: number;
  payload: SpendSenseExportPayload;
  uri?: string;
  shared?: boolean;
  method?: 'capacitor' | 'navigator' | 'filesystem' | 'download';
}> {
  try {
    const payload = options?.runtime?.generatePayload
      ? await options.runtime.generatePayload()
      : await generateBackupPayload({ mode: options?.mode });
    const jsonString = serializeBackupPayload(payload, { pretty: options?.pretty });
    const sizeInBytes = getUtf8ByteLength(jsonString);
    const filename = sanitizeExportFilename(options?.filename);

    const isNative = options?.runtime?.isNativePlatform
      ? options.runtime.isNativePlatform()
      : Capacitor.isNativePlatform();
    const filesystem = options?.runtime?.filesystem ?? Filesystem;
    const sharePlugin =
      options?.runtime?.sharePlugin ?? (Capacitor as any).Plugins?.Share ?? Share;

    if (isNative) {
      let savedUri: string | undefined;
      let savedInCache = false;
      let savedInData = false;
      const targets: Array<{ directory: Directory; path: string; isCache?: boolean; isData?: boolean }> = [
        { directory: Directory.Documents, path: filename },
        { directory: Directory.Data, path: `backups/${filename}`, isData: true },
        { directory: Directory.Cache, path: `share_cache/${filename}`, isCache: true },
      ];

      let lastErr: unknown;
      for (const target of targets) {
        try {
          savedUri = await writeUtf8FileSafe(filesystem, target.path, target.directory, jsonString);
          savedInCache = Boolean(target.isCache);
          savedInData = Boolean(target.isData);
          break;
        } catch (err) {
          lastErr = err;
          void logWarn('APP', `[Export] Native JSON write failed for ${target.directory}/${target.path}:`, { where: 'exportImport.exportAllData' });
        }
      }

      if (!savedUri) {
        throw lastErr instanceof Error
          ? lastErr
          : new Error("Couldn't write backup JSON to device storage.");
      }

      let shared = false;
      if (options?.share !== false && sharePlugin && typeof sharePlugin.share === 'function') {
        try {
          const shareUri = savedInCache
            ? savedUri
            : await writeUtf8FileSafe(filesystem, `share_cache/${filename}`, Directory.Cache, jsonString).catch(
                () =>
                  savedInData
                    ? savedUri!
                    : writeUtf8FileSafe(filesystem, `backups/${filename}`, Directory.Data, jsonString)
              );
          await sharePlugin.share({
            title: 'Sovane data backup',
            text: `Sovane JSON backup (${formatBytes(sizeInBytes)})`,
            files: [shareUri],
            dialogTitle: 'Export Sovane Backup',
          });
          shared = true;
        } catch (shareErr: any) {
          const msg = String(shareErr?.message || '');
          if (!/cancel|abort|dismiss/i.test(msg)) {
            void logWarn('APP', '[Export] Native Share sheet failed after saving backup:', { where: 'exportImport.exportAllData' });
          }
        }
      }

      toast.success(`Exported ${filename} (${formatBytes(sizeInBytes)})${unreadableReceiptsNote(payload)}`);
      return {
        filename,
        size: sizeInBytes,
        payload,
        uri: savedUri,
        shared,
        method: shared ? 'capacitor' : 'filesystem',
      };
    }

    // Web Share API (if explicitly requested and file sharing is supported)
    const navShare =
      options?.runtime?.navigatorShare ??
      (typeof navigator !== 'undefined' && typeof navigator.share === 'function'
        ? {
            share: (data: ShareData) => navigator.share(data),
            canShare:
              typeof navigator.canShare === 'function'
                ? (data: ShareData) => navigator.canShare(data)
                : undefined,
          }
        : undefined);

    if (
      options?.share === true &&
      navShare &&
      typeof File !== 'undefined' &&
      typeof navShare.canShare === 'function'
    ) {
      const file = new File([jsonString], filename, { type: 'application/json' });
      if (navShare.canShare({ files: [file] })) {
        try {
          await navShare.share({
            title: 'Sovane data backup',
            text: `Sovane JSON backup (${formatBytes(sizeInBytes)})`,
            files: [file],
          });
          toast.success(`Exported ${filename} (${formatBytes(sizeInBytes)})${unreadableReceiptsNote(payload)}`);
          return {
            filename,
            size: sizeInBytes,
            payload,
            shared: true,
            method: 'navigator',
          };
        } catch (err: any) {
          if (err?.name === 'AbortError') {
            return {
              filename,
              size: sizeInBytes,
              payload,
              shared: false,
              method: 'navigator',
            };
          }
        }
      }
    }

    const exportFn = options?.runtime?.exportToDevice ?? exportToDevice;
    await exportFn(filename, jsonString, 'application/json');

    toast.success(`Exported ${filename} (${formatBytes(sizeInBytes)})${unreadableReceiptsNote(payload)}`);

    return {
      filename,
      size: sizeInBytes,
      payload,
      shared: false,
      method: 'download',
    };
  } catch (err: any) {
    const errorMsg = err?.message || "Couldn't export data.";
    toast.error(`Export failed: ${errorMsg}`);
    throw err;
  }
}

const IGNORED_V2_XP_TABLE_KEYS = new Set(['xp', 'badges', 'rewards', 'achievements']);
function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function yieldEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function formatYearMonth(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function computePayloadReconciliation(
  payload: SpendSenseExportPayload
): ImportReconciliationSummary {
  const data = payload.data;
  const monthMap = new Map<string, { count: number; total: number }>();
  let totalExpensesAmount = 0;

  for (const exp of data.expenses || []) {
    const amt = Number(exp?.amount || 0);
    if (!Number.isFinite(amt)) continue;
    totalExpensesAmount += amt;
    const ts = Number(exp?.date || exp?.created_at || 0);
    if (ts > 0) {
      const ym = formatYearMonth(ts);
      const cur = monthMap.get(ym) || { count: 0, total: 0 };
      cur.count += 1;
      cur.total += amt;
      monthMap.set(ym, cur);
    }
  }

  const byMonth: MonthlyReconciliationTotal[] = Array.from(monthMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([month, info]) => ({
      month,
      expenseCount: info.count,
      expenseTotal: round2(info.total),
    }));

  const borrowerNameById = new Map<string, string>();
  for (const b of data.borrowers || []) {
    if (b?.id) borrowerNameById.set(b.id, b.name || 'Borrower');
  }

  const paidByLending = new Map<string, number>();
  let totalPaymentsAmount = 0;
  for (const p of data.payments || []) {
    const amt = Number(p?.amount || 0);
    if (!Number.isFinite(amt)) continue;
    totalPaymentsAmount += amt;
    if (p?.lending_id) {
      paidByLending.set(p.lending_id, (paidByLending.get(p.lending_id) || 0) + amt);
    }
  }

  const borrowerAgg = new Map<
    string,
    {
      lendingCount: number;
      principalTotal: number;
      paidTotal: number;
      directions: Set<'lent' | 'borrowed'>;
    }
  >();
  let totalLendingsPrincipal = 0;

  for (const len of data.lendings || []) {
    const principal = Number(len?.amount || 0);
    if (!Number.isFinite(principal)) continue;
    totalLendingsPrincipal += principal;
    const name = borrowerNameById.get(len.borrower_id) || len.borrower_id || 'Borrower';
    const paid = len?.id ? paidByLending.get(len.id) || 0 : 0;
    const cur = borrowerAgg.get(name) || {
      lendingCount: 0,
      principalTotal: 0,
      paidTotal: 0,
      directions: new Set<'lent' | 'borrowed'>(),
    };
    cur.lendingCount += 1;
    cur.principalTotal += principal;
    cur.paidTotal += Math.min(principal, paid);
    cur.directions.add(len?.type === 'borrowed' ? 'borrowed' : 'lent');
    borrowerAgg.set(name, cur);
  }

  const byBorrower: BorrowerReconciliationTotal[] = Array.from(borrowerAgg.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([borrowerName, agg]) => ({
      borrowerName,
      lendingCount: agg.lendingCount,
      principalTotal: round2(agg.principalTotal),
      paidTotal: round2(agg.paidTotal),
      remainingTotal: round2(Math.max(0, agg.principalTotal - agg.paidTotal)),
      directions: Array.from(agg.directions),
    }));

  return {
    totalExpensesAmount: round2(totalExpensesAmount),
    totalLendingsPrincipal: round2(totalLendingsPrincipal),
    totalPaymentsAmount: round2(totalPaymentsAmount),
    byMonth,
    byBorrower,
  };
}

function computePayloadDateRange(
  payload: SpendSenseExportPayload
): { min: number; max: number } | null {
  const timestamps: number[] = [];
  for (const exp of payload.data.expenses || []) {
    if (typeof exp?.date === 'number' && exp.date > 0) timestamps.push(exp.date);
  }
  for (const len of payload.data.lendings || []) {
    if (typeof len?.created_at === 'number' && len.created_at > 0) timestamps.push(len.created_at);
  }
  for (const pay of payload.data.payments || []) {
    if (typeof pay?.payment_date === 'number' && pay.payment_date > 0) timestamps.push(pay.payment_date);
  }
  if (timestamps.length === 0) {
    for (const g of payload.data.goals || []) {
      if (typeof g?.created_at === 'number' && g.created_at > 0) timestamps.push(g.created_at);
    }
  }
  if (timestamps.length === 0) return null;
  let min = timestamps[0];
  let max = timestamps[0];
  for (const ts of timestamps) {
    if (ts < min) min = ts;
    if (ts > max) max = ts;
  }
  return { min, max };
}

/**
 * Validates a parsed backup payload before importing.
 * Checks schema structure, signature, version, and summarizes item counts.
 */
export function validateBackupPayload(
  raw: unknown,
  inheritedMeta?: {
    detectedFormat: 'v1_legacy' | 'v2_backup';
    warnings: string[];
    unmappableFields: string[];
  }
): ImportValidationResult {
  if (!raw || typeof raw !== 'object') {
    return { isValid: false, error: 'Backup file is empty or not a valid JSON object.' };
  }

  if (Array.isArray(raw)) {
    return { isValid: false, error: 'Backup file is an array, expected a Sovane backup object.' };
  }

  const rawRecord = raw as Record<string, unknown>;
  const topKeys = Object.keys(rawRecord).slice(0, 12);

  // Check if payload is a legacy v1 localStorage export
  if (!inheritedMeta && isV1Payload(raw)) {
    const detailed = migrateV1ToV2Detailed(raw as any);
    return validateBackupPayload(detailed.payload, {
      detectedFormat: 'v1_legacy',
      warnings: [...detailed.warnings],
      unmappableFields: [...detailed.unmappableFields],
    });
  }

  const payload = raw as Partial<SpendSenseExportPayload>;

  const rawVersion = rawRecord.version;
  if (typeof rawVersion === 'number' && rawVersion !== 1 && rawVersion !== 2) {
    return {
      isValid: false,
      error: `Unsupported backup format version "${rawVersion}" (top-level keys: ${topKeys.join(', ') || 'none'}). Update Sovane or share this header with app diagnostics.`,
    };
  }

  if (!payload.data || typeof payload.data !== 'object' || Array.isArray(payload.data)) {
    return {
      isValid: false,
      error: `Unrecognized backup format (keys found: ${topKeys.join(', ') || 'none'}). Expected Sovane v2 "data" tables or v1 keys ("ss_expenses", "ss_lendings", "ss_settings"). Send the version and top-level key names if troubleshooting an older export.`,
    };
  }

  const data = payload.data as Partial<SpendSenseExportPayload['data']> & Record<string, unknown>;

  // Validate table data types if present
  const tableKeys = [
    'settings',
    'accounts',
    'categories',
    'expenses',
    'receipts',
    'borrowers',
    'lendings',
    'payments',
    'recurring',
    'goals',
    'chat',
    'budgets',
    ...BACKUP_EXTRA_TABLES,
  ] as const;

  const hasRecognizedSignature =
    payload.app === 'SpendSense' || payload.signature === 'SPENDSENSE_V2_BACKUP';
  const hasAnyKnownTable = tableKeys.some((key) => data[key] !== undefined);

  if (!hasRecognizedSignature && !hasAnyKnownTable) {
    return {
      isValid: false,
      error: `Unrecognized backup structure (keys: ${topKeys.join(', ') || 'none'}). This file does not appear to be a valid Sovane backup.`,
    };
  }

  for (const tableKey of tableKeys) {
    if (data[tableKey] !== undefined && !Array.isArray(data[tableKey])) {
      return {
        isValid: false,
        error: `Invalid backup structure: table "${tableKey}" must be an array of records.`,
      };
    }
  }

  const warnings: string[] = [...(inheritedMeta?.warnings || [])];
  const unmappableFields: string[] = [...(inheritedMeta?.unmappableFields || [])];
  const knownTableSet = new Set<string>(tableKeys);
  const ignoredXpTables: string[] = [];

  for (const k of Object.keys(data)) {
    if (IGNORED_V2_XP_TABLE_KEYS.has(k)) {
      ignoredXpTables.push(k);
    } else if (!knownTableSet.has(k) && !unmappableFields.includes(k)) {
      unmappableFields.push(`data.${k}`);
    }
  }
  if (ignoredXpTables.length > 0 && !warnings.some((w) => w.includes('XP/rewards'))) {
    warnings.push(`Ignored removed XP/rewards fields: ${ignoredXpTables.join(', ')}`);
  }
  if (!inheritedMeta && unmappableFields.length > 0) {
    warnings.push(`Unmappable fields preserved for notice: ${unmappableFields.join(', ')}`);
  }

  const settingsCount = Array.isArray(data.settings) ? data.settings.length : 0;
  const accountsCount = Array.isArray(data.accounts) ? data.accounts.length : 0;
  const categoriesCount = Array.isArray(data.categories) ? data.categories.length : 0;
  const expensesCount = Array.isArray(data.expenses) ? data.expenses.length : 0;
  const receiptsCount = Array.isArray(data.receipts) ? data.receipts.length : 0;
  const borrowersCount = Array.isArray(data.borrowers) ? data.borrowers.length : 0;
  const lendingsCount = Array.isArray(data.lendings) ? data.lendings.length : 0;
  const paymentsCount = Array.isArray(data.payments) ? data.payments.length : 0;
  const recurringCount = Array.isArray(data.recurring) ? data.recurring.length : 0;
  const goalsCount = Array.isArray(data.goals) ? data.goals.length : 0;
  const chatCount = Array.isArray(data.chat) ? data.chat.length : 0;
  const budgetsCount = Array.isArray(data.budgets) ? data.budgets.length : 0;
  const attachmentsCount = Array.isArray(payload.attachments?.receipts)
    ? payload.attachments!.receipts.length
    : 0;
  const receiptRefsCount = Array.isArray(payload.receiptRefs)
    ? payload.receiptRefs.length
    : 0;

  const totalRecords =
    settingsCount +
    accountsCount +
    categoriesCount +
    expensesCount +
    receiptsCount +
    borrowersCount +
    lendingsCount +
    paymentsCount +
    recurringCount +
    goalsCount +
    chatCount +
    budgetsCount;

  const extraCount = BACKUP_EXTRA_TABLES.reduce((sum, t) => sum + (data[t]?.length || 0), 0);

  const typedPayload = payload as SpendSenseExportPayload;
  const reconciliation = computePayloadReconciliation(typedPayload);
  const dateRange = computePayloadDateRange(typedPayload);
  const detectedFormat = inheritedMeta?.detectedFormat || 'v2_backup';

  const summary: ImportSummary = {
    version: payload.version || 2,
    exportedAt: payload.exportedAt || payload.metadata?.exportTimestamp || Date.now(),
    totalRecords: totalRecords + extraCount,
    settingsCount,
    accountsCount,
    categoriesCount,
    expensesCount,
    receiptsCount,
    borrowersCount,
    lendingsCount,
    paymentsCount,
    recurringCount,
    goalsCount,
    chatCount,
    budgetsCount,
    attachmentsCount: attachmentsCount + receiptRefsCount,
    receiptRefsCount,
    detectedFormat,
    dateRange,
    warnings,
    unmappableFields,
    reconciliation,
  };

  return {
    isValid: true,
    detectedFormat,
    warnings,
    unmappableFields,
    summary,
    payload: typedPayload,
  };
}

/**
 * Inspects a validated payload against the active database to determine
 * how many primary records already exist (will be deduplicated/merged safely).
 */
export async function inspectImportPreview(
  validation: ImportValidationResult
): Promise<ImportValidationResult> {
  if (!validation.isValid || !validation.payload || !validation.summary) {
    return validation;
  }

  try {
    const db = await getDb();
    const d = validation.payload.data;
    let duplicatesCount = 0;

    const countExisting = async (table: string, col: string, ids: string[]) => {
      if (ids.length === 0) return 0;
      try {
        const res = await db.query(`SELECT ${col} AS pk FROM ${table};`);
        const existing = new Set<string>(
          (res.values || []).map((r: any) => String(r?.pk ?? ''))
        );
        let hits = 0;
        for (const id of ids) {
          if (existing.has(id)) hits++;
        }
        return hits;
      } catch {
        return 0;
      }
    };

    duplicatesCount += await countExisting(
      'expenses',
      'id',
      (d.expenses || []).map((e) => e.id).filter(Boolean)
    );
    duplicatesCount += await countExisting(
      'lendings',
      'id',
      (d.lendings || []).map((l) => l.id).filter(Boolean)
    );
    duplicatesCount += await countExisting(
      'payments',
      'id',
      (d.payments || []).map((p) => p.id).filter(Boolean)
    );
    duplicatesCount += await countExisting(
      'borrowers',
      'id',
      (d.borrowers || []).map((b) => b.id).filter(Boolean)
    );
    duplicatesCount += await countExisting(
      'recurring',
      'id',
      (d.recurring || []).map((r) => r.id).filter(Boolean)
    );
    duplicatesCount += await countExisting(
      'goals',
      'id',
      (d.goals || []).map((g) => g.id).filter(Boolean)
    );
    duplicatesCount += await countExisting(
      'accounts',
      'id',
      (d.accounts || []).map((a) => a.id).filter(Boolean)
    );
    duplicatesCount += await countExisting(
      'categories',
      'id',
      (d.categories || []).map((c) => c.id).filter(Boolean)
    );
    duplicatesCount += await countExisting(
      'category_budgets',
      'id',
      (d.budgets || []).map((b) => b.id).filter(Boolean)
    );

    return {
      ...validation,
      summary: {
        ...validation.summary,
        duplicatesCount,
      },
    };
  } catch {
    return validation;
  }
}

/**
 * Merges backup payload data into SQLite inside an atomic transaction.
 * Deduplicates records by primary key (ID) and recreates receipt files locally.
 */
export async function mergeImportData(
  payload: SpendSenseExportPayload,
  options?: {
    onProgress?: (processed: number, total: number) => void;
  }
): Promise<{
  restoredCount: number;
  skippedDuplicates: number;
  autoCreatedCategories: number;
  /** Rows left out because a value made no sense or the record they belong to is missing. */
  skippedInvalid: number;
  /** Receipt photos the backup mentions that could not be brought back. */
  missingReceipts: number;
}> {
  const receiptPathMap = new Map<string, string>(); // old receipt ID -> new local filePath

  let missingReceipts = 0;

  // 1a. Re-create local receipt image files from deduplicated pool if manifest references exist
  if (payload.receiptRefs && Array.isArray(payload.receiptRefs) && payload.receiptRefs.length > 0) {
    const attachedIds = new Set((payload.attachments?.receipts || []).map((a) => a?.id));
    for (const ref of payload.receiptRefs) {
      try {
        const restored = await restoreReceiptFromPool(ref);
        if (restored.success) {
          receiptPathMap.set(ref.id, restored.filePath);
        }
      } catch (err) {
        if (!attachedIds.has(ref.id)) missingReceipts++;
        void logWarn('APP', `[Import] Failed to restore receipt "${ref.id}" from pool:`, { where: 'exportImport.mergeImportData' });
      }
    }
  }

  // 1b. Re-create local receipt image files from encoded attachments (standalone bundle)
  if (payload.attachments?.receipts && Array.isArray(payload.attachments.receipts)) {
    for (const att of payload.attachments.receipts) {
      // Only embedded data is accepted: a path or web address here would be read from the phone or fetched
      if (typeof att?.data === 'string' && att.data.startsWith('data:') && att.expense_id) {
        try {
          const saved = await saveReceipt(att.data, String(att.expense_id), { preserveOriginal: true });
          receiptPathMap.set(att.id, saved.filePath);
        } catch (err) {
          missingReceipts++;
          void logWarn('APP', `[Import] Failed to re-create receipt file "${att.id}":`, { where: 'exportImport.mergeImportData' });
        }
      }
    }
  }

  let skippedDuplicates = 0;
  let autoCreatedCategories = 0;
  let skippedInvalid = 0;
  const totalWork =
    (payload.data.settings?.length || 0) +
    (payload.data.accounts?.length || 0) +
    (payload.data.categories?.length || 0) +
    (payload.data.borrowers?.length || 0) +
    (payload.data.expenses?.length || 0) +
    (payload.data.receipts?.length || 0) +
    (payload.data.lendings?.length || 0) +
    (payload.data.payments?.length || 0) +
    (payload.data.recurring?.length || 0) +
    (payload.data.goals?.length || 0) +
    (payload.data.chat?.length || 0) +
    (payload.data.budgets?.length || 0) +
    BACKUP_EXTRA_TABLES.reduce((sum, t) => sum + (payload.data[t]?.length || 0), 0);
  let processed = 0;

  const maybeYield = async () => {
    processed++;
    if (processed % 500 === 0) {
      options?.onProgress?.(processed, totalWork);
      await yieldEventLoop();
    }
  };

  // 2. Perform single atomic SQLite merge in dependency order
  await runInTransaction(async (db) => {
    const loadExistingSet = async (table: string, col: string = 'id'): Promise<Set<string>> => {
      try {
        const r = await db.query(`SELECT ${col} AS k FROM ${table};`);
        return new Set<string>((r.values || []).map((row: any) => String(row?.k ?? '')));
      } catch {
        return new Set<string>();
      }
    };

    const existingAccounts = await loadExistingSet('accounts');
    const existingCategories = await loadExistingSet('categories');
    const existingBorrowers = await loadExistingSet('borrowers');
    const existingExpenses = await loadExistingSet('expenses');
    const existingLendings = await loadExistingSet('lendings');
    const existingPayments = await loadExistingSet('payments');
    const existingRecurring = await loadExistingSet('recurring');
    const existingGoals = await loadExistingSet('goals');

    const spentByAccount = async (): Promise<Map<string, number>> => {
      const r = await db.query('SELECT account_id AS id, SUM(amount) AS total FROM expenses GROUP BY account_id;');
      return new Map((r.values || []).map((row: any) => [String(row.id), Number(row.total) || 0]));
    };
    const readSetting = async (key: string): Promise<string | null> => {
      const r = await db.query('SELECT value FROM settings WHERE key = ?;', [key]);
      return r.values?.[0]?.value ?? null;
    };

    // What the phone holds before the merge. A wallet balance is a running total, so it can only be
    // corrected by what the merge changes; copying the older total over it would be wrong.
    const accountsBefore = new Map<string, any>(
      ((await db.query('SELECT * FROM accounts;')).values || []).map((a: any) => [String(a.id), a])
    );
    const spentBefore = await spentByAccount();
    const transfersBefore = await readSetting(TRANSFERS_SETTINGS_KEY);
    const metadataBefore = await readSetting(ACCOUNTS_METADATA_KEY);
    const isStarterDatabase =
      existingExpenses.size === 0 &&
      existingLendings.size === 0 &&
      [...accountsBefore.values()].every((a) => a.id === 'acc_default_cash' && Number(a.balance) === 0);
    const defaultBefore = [...accountsBefore.values()].find((a) => a.is_default)?.id;

    // 2.1 Settings (only known ones, and never the permission to add messages on its own)
    if (Array.isArray(payload.data.settings)) {
      for (const item of payload.data.settings) {
        if (!item?.key || !isImportableSetting(item.key)) continue;
        await db.run(
          `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
          [item.key, String(item.value ?? ''), item.updated_at || Date.now()]
        );
        await maybeYield();
      }
    }

    // 2.2 Accounts (parent for expenses & recurring)
    if (Array.isArray(payload.data.accounts)) {
      for (const acc of payload.data.accounts) {
        if (!acc?.id) continue;
        if (existingAccounts.has(acc.id)) skippedDuplicates++;
        existingAccounts.add(acc.id);
        await db.run(
          `INSERT INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             type = excluded.type,
             currency = excluded.currency,
             is_default = excluded.is_default,
             created_at = excluded.created_at,
             updated_at = excluded.updated_at;`,
          [
            acc.id,
            acc.name || 'Account',
            acc.type || 'cash',
            Number.isFinite(Number(acc.balance)) ? Number(acc.balance) : 0,
            acc.currency || '₹',
            acc.is_default ? 1 : 0,
            acc.created_at || Date.now(),
            acc.updated_at || Date.now(),
          ]
        );
        await maybeYield();
      }
    }

    // 2.3 Categories (parent for expenses, recurring, budgets)
    if (Array.isArray(payload.data.categories)) {
      for (const cat of payload.data.categories) {
        if (!cat?.id) continue;
        if (existingCategories.has(cat.id)) skippedDuplicates++;
        existingCategories.add(cat.id);
        await db.run(
          `INSERT INTO categories (id, name, icon, color, type, is_default, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             icon = excluded.icon,
             color = excluded.color,
             type = excluded.type,
             is_default = excluded.is_default,
             sort_order = excluded.sort_order;`,
          [
            cat.id,
            cat.name || 'Category',
            cat.icon || 'tag',
            cat.color || '#10B981',
            cat.type || 'expense',
            cat.is_default ? 1 : 0,
            cat.sort_order ?? 0,
          ]
        );
        await maybeYield();
      }
    }

    const ensureAccountExists = async (accountId: string) => {
      if (existingAccounts.has(accountId)) return;
      existingAccounts.add(accountId);
      const now = Date.now();
      await db.run(
        `INSERT OR IGNORE INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at)
         VALUES (?, ?, 'cash', 0, '₹', 0, ?, ?);`,
        [accountId, accountId === 'acc_default_cash' ? 'Cash' : accountId.replace(/^acc_|^v1_acc_/, ''), now, now]
      );
    };

    const ensureCategoryExists = async (categoryId: string) => {
      if (existingCategories.has(categoryId)) return;
      existingCategories.add(categoryId);
      autoCreatedCategories++;
      const pretty = categoryId
        .replace(/^cat_legacy_|^cat_/, '')
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase())
        .trim();
      await db.run(
        `INSERT OR IGNORE INTO categories (id, name, icon, color, type, is_default, sort_order)
         VALUES (?, ?, 'Tag', '#64748B', 'expense', 0, 120);`,
        [categoryId, pretty || 'Imported Category']
      );
    };

    // 2.4 Borrowers (parent for lendings)
    if (Array.isArray(payload.data.borrowers)) {
      for (const b of payload.data.borrowers) {
        if (!b?.id) continue;
        if (existingBorrowers.has(b.id)) skippedDuplicates++;
        existingBorrowers.add(b.id);
        await db.run(
          `INSERT INTO borrowers (id, name, phone, email, notes, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             phone = excluded.phone,
             email = excluded.email,
             notes = excluded.notes,
             created_at = excluded.created_at,
             updated_at = excluded.updated_at;`,
          [
            b.id,
            b.name || 'Contact',
            b.phone ?? null,
            b.email ?? null,
            b.notes ?? null,
            b.created_at || Date.now(),
            b.updated_at || Date.now(),
          ]
        );
        await maybeYield();
      }
    }

    // 2.5 Expenses
    if (Array.isArray(payload.data.expenses)) {
      for (const exp of payload.data.expenses) {
        if (!exp?.id || !exp.account_id || !exp.category_id) continue;
        if (!isSaneAmount(exp.amount) || !isSaneDate(exp.date)) {
          skippedInvalid++;
          continue;
        }
        await ensureAccountExists(exp.account_id);
        await ensureCategoryExists(exp.category_id);
        if (existingExpenses.has(exp.id)) skippedDuplicates++;
        existingExpenses.add(exp.id);
        await db.run(
          `INSERT INTO expenses (id, account_id, category_id, amount, note, date, payment_mode, is_recurring, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             account_id = excluded.account_id,
             category_id = excluded.category_id,
             amount = excluded.amount,
             note = excluded.note,
             date = excluded.date,
             payment_mode = excluded.payment_mode,
             is_recurring = excluded.is_recurring,
             created_at = excluded.created_at,
             updated_at = excluded.updated_at;`,
          [
            exp.id,
            exp.account_id,
            exp.category_id,
            Number(exp.amount),
            exp.note ?? null,
            Number(exp.date),
            exp.payment_mode || 'cash',
            exp.is_recurring ? 1 : 0,
            exp.created_at || exp.date,
            exp.updated_at || exp.date,
          ]
        );
        await maybeYield();
      }
    }

    // 2.6 Receipts
    if (Array.isArray(payload.data.receipts)) {
      for (const rcpt of payload.data.receipts) {
        if (!rcpt?.id || !rcpt.expense_id) continue;
        const localFilePath = receiptPathMap.get(rcpt.id) || safeReceiptPath(rcpt.file_path);
        if (!existingExpenses.has(rcpt.expense_id) || !localFilePath) {
          skippedInvalid++;
          continue;
        }
        await db.run(
          `INSERT INTO receipts (id, expense_id, file_path, mime_type, file_size, created_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             expense_id = excluded.expense_id,
             file_path = excluded.file_path,
             mime_type = excluded.mime_type,
             file_size = excluded.file_size,
             created_at = excluded.created_at;`,
          [
            rcpt.id,
            rcpt.expense_id,
            localFilePath,
            rcpt.mime_type || 'image/jpeg',
            rcpt.file_size || 0,
            rcpt.created_at || Date.now(),
          ]
        );
        await maybeYield();
      }
    }

    // 2.7 Lendings
    if (Array.isArray(payload.data.lendings)) {
      for (const lend of payload.data.lendings) {
        if (!lend?.id || !lend.borrower_id) continue;
        if (!isSaneAmount(lend.amount) || !existingBorrowers.has(lend.borrower_id)) {
          skippedInvalid++;
          continue;
        }
        if (existingLendings.has(lend.id)) skippedDuplicates++;
        existingLendings.add(lend.id);
        await db.run(
          `INSERT INTO lendings (id, borrower_id, amount, type, due_date, status, note, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             borrower_id = excluded.borrower_id,
             amount = excluded.amount,
             type = excluded.type,
             due_date = excluded.due_date,
             status = CASE WHEN lendings.updated_at > excluded.updated_at THEN lendings.status ELSE excluded.status END,
             note = excluded.note,
             created_at = excluded.created_at,
             updated_at = excluded.updated_at;`,
          [
            lend.id,
            lend.borrower_id,
            Number(lend.amount),
            lend.type || 'lent',
            lend.due_date ?? null,
            lend.status || 'pending',
            lend.note ?? null,
            lend.created_at || Date.now(),
            lend.updated_at || Date.now(),
          ]
        );
        await maybeYield();
      }
    }

    // 2.8 Payments
    if (Array.isArray(payload.data.payments)) {
      for (const pay of payload.data.payments) {
        if (!pay?.id || !pay.lending_id) continue;
        if (!isSaneAmount(pay.amount) || !existingLendings.has(pay.lending_id)) {
          skippedInvalid++;
          continue;
        }
        if (existingPayments.has(pay.id)) skippedDuplicates++;
        existingPayments.add(pay.id);
        await db.run(
          `INSERT INTO payments (id, lending_id, amount, payment_date, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             lending_id = excluded.lending_id,
             amount = excluded.amount,
             payment_date = excluded.payment_date,
             note = excluded.note,
             created_at = excluded.created_at;`,
          [
            pay.id,
            pay.lending_id,
            Number(pay.amount),
            pay.payment_date || Date.now(),
            pay.note ?? null,
            pay.created_at || Date.now(),
          ]
        );
        await maybeYield();
      }
    }

    // 2.9 Recurring Transactions
    if (Array.isArray(payload.data.recurring)) {
      for (const rec of payload.data.recurring) {
        if (!rec?.id || !rec.account_id || !rec.category_id) continue;
        if (!isSaneAmount(rec.amount)) {
          skippedInvalid++;
          continue;
        }
        await ensureAccountExists(rec.account_id);
        await ensureCategoryExists(rec.category_id);
        if (existingRecurring.has(rec.id)) skippedDuplicates++;
        existingRecurring.add(rec.id);
        await db.run(
          `INSERT INTO recurring (id, account_id, category_id, amount, frequency, next_due_date, is_active, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             account_id = excluded.account_id,
             category_id = excluded.category_id,
             amount = excluded.amount,
             frequency = excluded.frequency,
             next_due_date = MAX(recurring.next_due_date, excluded.next_due_date),
             is_active = excluded.is_active,
             note = excluded.note,
             created_at = excluded.created_at;`,
          [
            rec.id,
            rec.account_id,
            rec.category_id,
            rec.amount,
            rec.frequency || 'monthly',
            isSaneDate(rec.next_due_date) ? Number(rec.next_due_date) : Date.now(),
            rec.is_active ? 1 : 0,
            rec.note ?? null,
            rec.created_at || Date.now(),
          ]
        );
        await maybeYield();
      }
    }

    // 2.10 Goals
    if (Array.isArray(payload.data.goals)) {
      for (const g of payload.data.goals) {
        if (!g?.id) continue;
        if (!isSaneAmount(g.target_amount) || !isSaneAmount(g.current_amount ?? 0)) {
          skippedInvalid++;
          continue;
        }
        if (existingGoals.has(g.id)) skippedDuplicates++;
        existingGoals.add(g.id);
        await db.run(
          `INSERT INTO goals (id, name, target_amount, current_amount, deadline, color, icon, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             target_amount = excluded.target_amount,
             current_amount = excluded.current_amount,
             deadline = excluded.deadline,
             color = excluded.color,
             icon = excluded.icon,
             status = excluded.status,
             created_at = excluded.created_at;`,
          [
            g.id,
            g.name || 'Goal',
            g.target_amount,
            g.current_amount ?? 0,
            g.deadline ?? null,
            g.color ?? null,
            g.icon ?? null,
            g.status || 'active',
            g.created_at || Date.now(),
          ]
        );
        await maybeYield();
      }
    }

    // 2.11 Chat
    if (Array.isArray(payload.data.chat)) {
      for (const c of payload.data.chat) {
        if (!c?.id) continue;
        await db.run(
          `INSERT INTO chat (id, role, content, metadata, created_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             role = excluded.role,
             content = excluded.content,
             metadata = excluded.metadata,
             created_at = excluded.created_at;`,
          [
            c.id,
            c.role || 'user',
            c.content || '',
            c.metadata ?? null,
            c.created_at || Date.now(),
          ]
        );
        await maybeYield();
      }
    }

    // 2.12 Budgets (category_budgets table)
    if (Array.isArray(payload.data.budgets) && payload.data.budgets.length > 0) {
      await db.execute(
        `CREATE TABLE IF NOT EXISTS category_budgets (
          id TEXT PRIMARY KEY,
          category_id TEXT NOT NULL,
          period TEXT NOT NULL DEFAULT 'monthly',
          "limit" REAL NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );`,
        false
      );
      const existingBudgets = await loadExistingSet('category_budgets');
      for (const b of payload.data.budgets) {
        if (!b?.id || !b.category_id) continue;
        if (!isSaneAmount(b.limit)) {
          skippedInvalid++;
          continue;
        }
        await ensureCategoryExists(b.category_id);
        if (existingBudgets.has(b.id)) skippedDuplicates++;
        existingBudgets.add(b.id);
        await db.run(
          `INSERT INTO category_budgets (id, category_id, period, "limit", created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             category_id = excluded.category_id,
             period = excluded.period,
             "limit" = excluded."limit",
             created_at = excluded.created_at,
             updated_at = excluded.updated_at;`,
          [
            b.id,
            b.category_id,
            b.period === 'weekly' ? 'weekly' : 'monthly',
            b.limit,
            b.created_at || Date.now(),
            b.updated_at || Date.now(),
          ]
        );
        await maybeYield();
      }
    }

    // 2.13 Tables added after the first release (parents before children)
    const existingSplitGroups = await loadExistingSet('split_groups');
    const extraRules: Record<
      BackupExtraTable,
      { onConflict: string; accept: (row: any) => boolean; adjust?: (row: any) => any }
    > = {
      split_groups: {
        onConflict: 'ON CONFLICT(id) DO UPDATE SET total = excluded.total, mode = excluded.mode',
        accept: (r) => existingExpenses.has(r.expense_id) && isSaneAmount(r.total),
      },
      split_shares: {
        onConflict:
          'ON CONFLICT(id) DO UPDATE SET borrower_id = excluded.borrower_id, share = excluded.share, lending_id = excluded.lending_id',
        accept: (r) => existingSplitGroups.has(r.group_id) && isSaneAmount(r.share),
        adjust: (r) => (r.lending_id && !existingLendings.has(r.lending_id) ? { ...r, lending_id: null } : r),
      },
      subscriptions: {
        onConflict:
          'ON CONFLICT(id) DO UPDATE SET merchant = excluded.merchant, amount = excluded.amount, interval_days = excluded.interval_days, next_due = MAX(subscriptions.next_due, excluded.next_due), status = CASE WHEN subscriptions.updated_at > excluded.updated_at THEN subscriptions.status ELSE excluded.status END, category_id = excluded.category_id',
        accept: (r) => isSaneAmount(r.amount) && isSaneDate(r.next_due) && Number(r.interval_days ?? 30) > 0,
      },
      merchant_map: {
        onConflict:
          'ON CONFLICT(token) DO UPDATE SET category_id = excluded.category_id, hits = excluded.hits, last_used = excluded.last_used WHERE excluded.last_used > merchant_map.last_used',
        accept: (r) => existingCategories.has(r.category_id),
      },
      reminder_rules: {
        onConflict:
          'ON CONFLICT(id) DO UPDATE SET enabled = excluded.enabled, weekday = excluded.weekday, time_hhmm = excluded.time_hhmm, consent_confirmed = excluded.consent_confirmed, last_sent_at = MAX(COALESCE(reminder_rules.last_sent_at, 0), COALESCE(excluded.last_sent_at, 0))',
        accept: (r) => existingLendings.has(r.lending_id) && /^([01]\d|2[0-3]):[0-5]\d$/.test(String(r.time_hhmm ?? '10:00')),
      },
      reminder_log: { onConflict: 'ON CONFLICT DO NOTHING', accept: (r) => existingLendings.has(r.lending_id) },
      sms_inbox: {
        // Also keyed by body_hash, and what the user already decided about a message stands
        onConflict: 'ON CONFLICT DO NOTHING',
        accept: (r) => isSaneAmount(r.amount) && typeof r.body_hash === 'string',
        adjust: (r) => {
          const validType =
            r.linked_type === 'expense' || r.linked_type === 'lending' || r.linked_type === 'payment'
              ? r.linked_type
              : null;
          const validId = validType && typeof r.linked_id === 'string' && r.linked_id.trim() ? r.linked_id : null;
          return {
            ...r,
            raw_body: r.raw_body == null ? null : SMS_RAW_BODY_MARKER,
            linked_type: validId ? validType : null,
            linked_id: validId,
          };
        },
      },
    };
    for (const table of BACKUP_EXTRA_TABLES) {
      const rows = payload.data[table];
      if (!Array.isArray(rows) || rows.length === 0) continue;
      // Only columns this version knows, so files from other versions still import
      const columns = ((await db.query(`PRAGMA table_info('${table}');`)).values || []) as Array<{
        name: string;
        notnull: number;
        dflt_value: unknown;
        pk: number;
      }>;
      if (columns.length === 0) continue;
      const rule = extraRules[table];
      for (const raw of rows) {
        const row = raw && typeof raw === 'object' && rule.accept(raw) ? (rule.adjust?.(raw) ?? raw) : null;
        const usable =
          row &&
          columns.every((c) => row[c.name] != null || ((!c.notnull || c.dflt_value != null) && !c.pk));
        if (!usable) {
          skippedInvalid++;
          continue;
        }
        const present = columns.map((c) => c.name).filter((name) => row[name] != null);
        await db.run(
          `INSERT INTO ${table} (${present.join(', ')}) VALUES (${present.map(() => '?').join(', ')}) ${rule.onConflict};`,
          present.map((name) => (typeof row[name] === 'object' ? JSON.stringify(row[name]) : row[name]))
        );
        if (table === 'split_groups') existingSplitGroups.add(row.id);
        await maybeYield();
      }
    }

    // 2.14 Payments made since the backup still settle their loans
    await db.run(
      `UPDATE lendings SET status = 'settled'
       WHERE status <> 'settled' AND amount > 0
         AND (SELECT COALESCE(SUM(p.amount), 0) FROM payments p WHERE p.lending_id = lendings.id) >= amount;`
    );

    // 2.15 Wallet transfers and balances
    const transfers = mergeTransfers(transfersBefore, await readSetting(TRANSFERS_SETTINGS_KEY));
    if (transfersBefore && transfers.json) {
      await db.run('UPDATE settings SET value = ? WHERE key = ?;', [transfers.json, TRANSFERS_SETTINGS_KEY]);
    }
    if (metadataBefore) {
      const merged = mergeAccountMetadata(metadataBefore, await readSetting(ACCOUNTS_METADATA_KEY));
      await db.run('UPDATE settings SET value = ? WHERE key = ?;', [merged, ACCOUNTS_METADATA_KEY]);
    }
    const spentAfter = await spentByAccount();
    for (const acc of payload.data.accounts || []) {
      const before = acc?.id ? accountsBefore.get(acc.id) : undefined;
      if (!before) continue;
      // A wallet with no activity on this phone has no running total of its own to protect
      const isUnused = !spentBefore.has(acc.id) && !transfers.usedOnPhone.has(acc.id);
      const balance = isUnused
        ? Number(acc.balance) || 0
        : (Number(before.balance) || 0) -
          ((spentAfter.get(acc.id) || 0) - (spentBefore.get(acc.id) || 0)) +
          (transfers.addedByAccount.get(acc.id) || 0);
      await db.run('UPDATE accounts SET balance = ? WHERE id = ?;', [round2(balance), acc.id]);
    }
    const defaults = ((await db.query('SELECT id FROM accounts WHERE is_default = 1;')).values || []).map(
      (r: any) => String(r.id)
    );
    const keepDefault =
      (!isStarterDatabase && defaultBefore) ||
      (payload.data.accounts || []).find((a) => a?.is_default)?.id ||
      defaultBefore;
    if (keepDefault && (defaults.length !== 1 || defaults[0] !== keepDefault)) {
      await db.run('UPDATE accounts SET is_default = CASE WHEN id = ? THEN 1 ELSE 0 END;', [keepDefault]);
    }
  });

  // 3. Emit reactive data change events ONLY after transaction commits
  dataEvents.emit('settings:changed');
  dataEvents.emit('accounts:changed');
  dataEvents.emit('expenses:changed');
  dataEvents.emit('lendings:changed');
  dataEvents.emit('payments:changed');
  dataEvents.emit('recurring:changed');
  dataEvents.emit('goals:changed');
  dataEvents.emit('chat:changed');

  return {
    restoredCount: receiptPathMap.size,
    skippedDuplicates,
    autoCreatedCategories,
    skippedInvalid,
    missingReceipts,
  };
}

/**
 * Escapes a single CSV cell per RFC 4180.
 */
function csvCell(value: unknown): string {
  let str = value === null || value === undefined ? '' : String(value);
  // Spreadsheet apps run a cell that starts with one of these as a formula
  if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`;
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Exports all expenses as a CSV spreadsheet (UTF-8, RFC 4180).
 * Shares via the OS sheet on native platforms or downloads in browser.
 */
export async function exportExpensesCsv(): Promise<{ filename: string; count: number; size: number }> {
  const db = await getDb();
  const res = await db.query(`
    SELECT e.date, e.amount, e.payment_mode, e.note, c.name AS category_name, a.name AS wallet_name
    FROM expenses e
    LEFT JOIN categories c ON c.id = e.category_id
    LEFT JOIN accounts a ON a.id = e.account_id
    ORDER BY e.date DESC;
  `);
  const rows = (res.values || []) as Array<{
    date: number;
    amount: number;
    payment_mode?: string;
    note?: string;
    category_name?: string;
    wallet_name?: string;
  }>;

  const header = ['Date', 'Category', 'Amount', 'Payment mode', 'Wallet', 'Note'].join(',');
  const lines = rows.map((r) => {
    const dt = new Date(Number(r.date) || 0);
    const yyyy = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const dd = String(dt.getDate()).padStart(2, '0');
    const dateStr = `${yyyy}-${mm}-${dd}`;
    const amt = Number.isFinite(Number(r.amount)) ? Number(r.amount).toFixed(2) : '0.00';
    return [
      csvCell(dateStr),
      csvCell(r.category_name || 'Other'),
      csvCell(amt),
      csvCell(r.payment_mode || ''),
      csvCell(r.wallet_name || ''),
      csvCell(r.note || ''),
    ].join(',');
  });

  const csvContent = [header, ...lines].join('\r\n');
  const size = getUtf8ByteLength(csvContent);
  const stamp = new Date().toISOString().slice(0, 10);
  const filename = `sovane_expenses_${stamp}.csv`;

  if (Capacitor.isNativePlatform()) {
    const sharePlugin = (Capacitor as any).Plugins?.Share ?? Share;
    const savedUri = await writeUtf8FileSafe(
      Filesystem,
      `share_cache/${filename}`,
      Directory.Cache,
      csvContent
    );
    if (sharePlugin && typeof sharePlugin.share === 'function') {
      try {
        await sharePlugin.share({
          title: 'Sovane expenses CSV',
          text: `Sovane expenses spreadsheet (${rows.length} expenses)`,
          files: [savedUri],
          dialogTitle: 'Export expenses CSV',
        });
      } catch (shareErr: any) {
        const msg = String(shareErr?.message || '');
        if (!/cancel|abort|dismiss/i.test(msg)) {
          void logWarn('APP', '[Export] Native CSV Share sheet failed:', { where: 'exportImport.exportExpensesCsv' });
        }
      }
    }
  } else {
    await exportToDevice(filename, csvContent, 'text/csv;charset=utf-8');
  }

  toast.success(`Exported ${rows.length} ${rows.length === 1 ? 'expense' : 'expenses'} as CSV`);
  return { filename, count: rows.length, size };
}

/**
 * W1-17: Imports data from a raw JSON string.
 * Validates payload schema, performs atomic merge, and emits UI update events.
 */
export async function importDataFromString(jsonStr: string): Promise<ImportResult> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    const errorMsg = "Couldn't parse JSON backup: Invalid file format.";
    toast.error(errorMsg);
    throw new Error(errorMsg);
  }

  const validation = validateBackupPayload(parsed);
  if (!validation.isValid || !validation.payload || !validation.summary) {
    const errorMsg = validation.error || 'Invalid backup payload format.';
    toast.error(errorMsg);
    throw new Error(errorMsg);
  }

  try {
    const { restoredCount, skippedInvalid, missingReceipts } = await mergeImportData(validation.payload);
    toast.success('Imported');
    const problems: string[] = [];
    if (skippedInvalid > 0) {
      problems.push(`${skippedInvalid} damaged ${skippedInvalid === 1 ? 'item was' : 'items were'} skipped`);
    }
    if (missingReceipts > 0) {
      problems.push(`${missingReceipts} receipt ${missingReceipts === 1 ? 'photo' : 'photos'} couldn't be brought back`);
    }
    if (problems.length > 0) toast.info(`${problems.join('. ')}.`);
    return {
      success: true,
      importedAt: Date.now(),
      summary: validation.summary,
      restoredReceiptsCount: restoredCount,
      skippedCount: skippedInvalid,
      missingReceiptsCount: missingReceipts,
    };
  } catch (err: any) {
    const errorMsg = err?.message || 'Database error occurred during import.';
    toast.error(`Import failed: ${errorMsg}`);
    throw err;
  }
}

/**
 * W1-17: Imports data from a user-selected File object.
 */
export async function importDataFromFile(file: File): Promise<ImportResult> {
  try {
    return await importDataFromString(await readBackupFileText(file));
  } catch (err: any) {
    const errorMsg = err?.message || "Couldn't read backup file.";
    toast.error(errorMsg);
    throw err;
  }
}
