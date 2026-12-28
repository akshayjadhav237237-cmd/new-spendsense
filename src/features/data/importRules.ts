/**
 * What a backup file is allowed to bring in. A backup is an ordinary file that anyone could have
 * edited, so values are checked before they reach the database.
 */

import { normalizeReceiptPath } from '@/core/files';
import type { AccountTransferRecord } from '@/features/accounts/types';

/** Real backups with photos stay far below this. Reading more could crash the app. */
export const MAX_BACKUP_FILE_BYTES = 200 * 1024 * 1024;

/**
 * Settings a backup may change. Left out on purpose: adding bank messages on its own
 * (sms_auto_add), which only the user may switch on, and this phone's message scan positions.
 */
const IMPORTABLE_SETTINGS = new Set([
  'appearance',
  'auto_backup_frequency',
  'budget',
  'currency',
  'currency_symbol',
  'haptics_on',
  'has_completed_onboarding',
  'hide_amounts',
  'monthly_budget',
  'name',
  'ocr_enabled',
  'receipt_preserve_original',
  'reminders_global_enabled',
  'screenshot_safe',
  'sms_review_mode',
  'spendsense_account_transfers_v2',
  'spendsense_accounts_metadata_v2',
  'user_name',
  'voice_lang',
]);

export function isImportableSetting(key: unknown): boolean {
  return typeof key === 'string' && IMPORTABLE_SETTINGS.has(key);
}

const MAX_AMOUNT = 1e12;
const MAX_DATE = Date.UTC(2100, 0, 1);

function isNumeric(value: unknown): boolean {
  return (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) && Number.isFinite(Number(value));
}

export function isSaneAmount(value: unknown): boolean {
  return isNumeric(value) && Number(value) >= 0 && Number(value) <= MAX_AMOUNT;
}

export function isSaneDate(value: unknown): boolean {
  return isNumeric(value) && Number(value) > 0 && Number(value) < MAX_DATE;
}

/** Reduces any stored receipt location to a file inside the receipts folder, or null. */
export function safeReceiptPath(filePath: unknown): string | null {
  if (typeof filePath !== 'string' || !filePath) return null;
  const inFolder = normalizeReceiptPath(filePath);
  if (inFolder.startsWith('receipts/') || inFolder.startsWith('idb://receipts/')) return inFolder;
  const name = filePath.split(/[?#]/)[0].split(/[\\/]/).pop() || '';
  return name && name !== '.' && name !== '..' ? `receipts/${name}` : null;
}

function parseTransfers(json: string | null): AccountTransferRecord[] {
  try {
    const parsed = JSON.parse(json || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((t) => t && typeof t.id === 'string' && isSaneAmount(t.amount));
  } catch {
    return [];
  }
}

/**
 * Joins the wallet transfers of the phone and the backup. For a transfer known to both, the phone
 * wins. Also returns how much the transfers only the backup had change each wallet.
 */
export function mergeTransfers(
  onPhone: string | null,
  inBackup: string | null
): { json: string | null; addedByAccount: Map<string, number>; usedOnPhone: Set<string> } {
  const current = parseTransfers(onPhone);
  const known = new Set(current.map((t) => t.id));
  const added = parseTransfers(inBackup).filter((t) => !known.has(t.id));
  const addedByAccount = new Map<string, number>();
  for (const t of added) {
    if (t.status !== 'completed') continue;
    const amount = Number(t.amount);
    addedByAccount.set(t.from_account_id, (addedByAccount.get(t.from_account_id) || 0) - amount);
    addedByAccount.set(t.to_account_id, (addedByAccount.get(t.to_account_id) || 0) + amount);
  }
  const all = [...current, ...added];
  return {
    json: all.length > 0 ? JSON.stringify(all) : null,
    addedByAccount,
    usedOnPhone: new Set(current.flatMap((t) => [t.from_account_id, t.to_account_id])),
  };
}

/** Joins the wallet details (colour, icon, opening balance). What the phone has now wins. */
export function mergeAccountMetadata(onPhone: string, inBackup: string | null): string {
  const read = (json: string | null): Record<string, unknown> => {
    try {
      const parsed = JSON.parse(json || '{}');
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  };
  return JSON.stringify({ ...read(inBackup), ...read(onPhone) });
}
