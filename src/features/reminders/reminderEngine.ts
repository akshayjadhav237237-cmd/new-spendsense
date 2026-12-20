/**
 * SpendSense v2 - Lending Reminders Engine
 * 
 * Core business logic and SQLite storage layer for lending payment nudges:
 * - Manages `reminder_rules` and `reminder_log` tables in SQLite.
 * - Enforces strict consent gate (consent_confirmed === 1 required).
 * - Enforces quiet hours (21:00 to 09:00).
 * - Enforces cooldown rate limit (max 1 message per borrower per 7 days).
 * - Global kill switch via SQLite settings.
 * - Interpolates Wave 1 itemized message templates.
 * - Opens the user's SMS app (or WhatsApp) with the reminder typed in. The user
 *   always presses Send themselves; SpendSense never sends a text on its own.
 * - Evaluates due reminders and writes audit trail to reminder_log.
 */

import { Capacitor, registerPlugin } from '@capacitor/core';
import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { getDb, saveStoreIfWeb, generateId, settingsRepo } from '../../db';
import type { LendingWithDetails } from '../../db/types';
import { formatIndianDate } from '../../core/format/date';
import { formatINR, getActiveCurrencySymbol } from '../../core/format/currency';
import { emitDataChange } from '../../core/data/dataEvents';
import { openWhatsAppChat } from '../lend/reminders';
import type {
  ReminderRule,
  ReminderLog,
  ReminderTemplateVariables,
  ReminderEvaluationResult,
  ReminderStats,
} from './types';
import { logWarn } from '@/core/logging';

export type {
  ReminderRule,
  ReminderLog,
  ReminderTemplateVariables,
  ReminderEvaluationResult,
  ReminderStats,
};

// ============================================================================
// CONSTANTS & DEFINITIONS
// ============================================================================

export const DAY_MS = 24 * 60 * 60 * 1000;
export const SEVEN_DAYS_MS = 7 * DAY_MS; // 604,800,000 ms
export const QUIET_HOURS_START = 21; // 21:00 (9:00 PM)
export const QUIET_HOURS_END = 9;   // 09:00 (9:00 AM)

export interface QuietHoursRange {
  startHour?: number;
  startMinute?: number;
  endHour?: number;
  endMinute?: number;
  start?: string | number;
  end?: string | number;
}

export const SETTINGS_GLOBAL_KILL_SWITCH_KEY = 'reminders_global_enabled';

/**
 * Standard Wave 1 itemized reminder format.
 */
export const DEFAULT_REMINDER_TEMPLATE =
  "Hi {name}, quick reminder about the {original} for {reason}. You've paid back {repaid} so far, so {remaining} is left. Send it whenever you can. Thanks.";

/** Used instead of the default when nothing has been paid back yet. */
export const DEFAULT_REMINDER_TEMPLATE_UNPAID =
  'Hi {name}, quick reminder about the {remaining} for {reason}. Send it whenever you can. Thanks.';

/**
 * ISO Weekdays (1 = Monday, 7 = Sunday).
 */
export const WEEKDAYS = [
  { value: 1, label: 'Mon', full: 'Monday' },
  { value: 2, label: 'Tue', full: 'Tuesday' },
  { value: 3, label: 'Wed', full: 'Wednesday' },
  { value: 4, label: 'Thu', full: 'Thursday' },
  { value: 5, label: 'Fri', full: 'Friday' },
  { value: 6, label: 'Sat', full: 'Saturday' },
  { value: 7, label: 'Sun', full: 'Sunday' },
] as const;

// ============================================================================
// CAPACITOR SMS SENDER PLUGIN INTERFACE
// ============================================================================

export interface SmsSenderPlugin {
  checkPermission(): Promise<{ granted: boolean }>;
  sendSms(options: {
    phoneNumber: string;
    message: string;
    simIndex?: number;
  }): Promise<{ success: boolean; composed?: boolean; error?: string }>;
}

/**
 * Native Android SmsSender Capacitor plugin.
 */
export const SmsSender = registerPlugin<SmsSenderPlugin>('SmsSender');

// ============================================================================
// SQLITE TABLE MANAGEMENT
// ============================================================================

let ensuredConnections = new WeakSet<object>();
let inFlightEnsure = new WeakMap<object, Promise<void>>();

/**
 * Executes a single SQL statement with `transaction = false` so it never calls
 * `beginTransaction()` inside an already-open transaction or concurrent call.
 */
async function runStatement(
  conn: SQLiteDBConnection,
  statement: string,
  values: any[] = []
) {
  return conn.run(statement, values, false);
}

/**
 * Clears the in-memory table ensured cache (intended for test isolation).
 */
export function resetReminderTablesCache(db?: SQLiteDBConnection): void {
  if (db) {
    const key = db as unknown as object;
    ensuredConnections.delete(key);
    inFlightEnsure.delete(key);
    return;
  }
  ensuredConnections = new WeakSet<object>();
  inFlightEnsure = new WeakMap<object, Promise<void>>();
}

/**
 * Ensures reminder_rules and reminder_log tables exist and schema is up to date.
 * Safe inside open transactions and under concurrent `Promise.all` invocations:
 * - Deduplicates per connection via WeakSet + in-flight WeakMap mutex.
 * - Inspects `sqlite_master` & `PRAGMA table_info` via read-only `query` first.
 * - Passes `transaction = false` to `conn.run` so no nested `beginTransaction` occurs.
 */
export async function ensureReminderTables(db?: SQLiteDBConnection): Promise<void> {
  const conn = db || (await getDb());
  const cacheKey = conn as unknown as object;

  if (ensuredConnections.has(cacheKey)) {
    return;
  }

  const pending = inFlightEnsure.get(cacheKey);
  if (pending) {
    return pending;
  }

  const ensurePromise = (async () => {
    let schemaModified = false;

    const existingTables = new Set<string>();
    const existingIndexes = new Set<string>();
    try {
      const masterRes = await conn.query(
        `SELECT type, name FROM sqlite_master
         WHERE (type = 'table' AND name IN ('reminder_rules', 'reminder_log'))
            OR (type = 'index' AND name IN (
                 'idx_reminder_rules_lending',
                 'idx_reminder_log_lending',
                 'idx_reminder_log_sent_at'
               ));`
      );
      for (const row of masterRes?.values || []) {
        if (row?.type === 'table' && row?.name) existingTables.add(String(row.name));
        if (row?.type === 'index' && row?.name) existingIndexes.add(String(row.name));
      }
    } catch {
      // Minimal test mocks may not implement sqlite_master; fall back to IF NOT EXISTS DDL
    }

    if (!existingTables.has('reminder_rules')) {
      await runStatement(
        conn,
        `CREATE TABLE IF NOT EXISTS reminder_rules (
          id TEXT PRIMARY KEY,
          lending_id TEXT NOT NULL,
          enabled INTEGER NOT NULL DEFAULT 1,
          weekday INTEGER NOT NULL DEFAULT 1,
          time_hhmm TEXT NOT NULL DEFAULT '10:00',
          last_sent_at INTEGER,
          consent_confirmed INTEGER NOT NULL DEFAULT 0,
          template TEXT
        );`
      );
      schemaModified = true;
    } else {
      // Migrate template column only when missing, avoiding redundant failing ALTER statements
      try {
        const pragmaRes = await conn.query("PRAGMA table_info('reminder_rules');");
        const cols = pragmaRes?.values || [];
        if (cols.length > 0 && !cols.some((c: any) => c?.name === 'template')) {
          await runStatement(conn, 'ALTER TABLE reminder_rules ADD COLUMN template TEXT;');
          schemaModified = true;
        }
      } catch {
        // Ignore if PRAGMA is unsupported on mock DB
      }
    }

    if (!existingTables.has('reminder_log')) {
      await runStatement(
        conn,
        `CREATE TABLE IF NOT EXISTS reminder_log (
          id TEXT PRIMARY KEY,
          lending_id TEXT NOT NULL,
          sent_at INTEGER NOT NULL,
          status TEXT NOT NULL,
          message TEXT NOT NULL
        );`
      );
      schemaModified = true;
    }

    if (!existingIndexes.has('idx_reminder_rules_lending')) {
      await runStatement(
        conn,
        'CREATE INDEX IF NOT EXISTS idx_reminder_rules_lending ON reminder_rules(lending_id);'
      );
      schemaModified = true;
    }

    if (!existingIndexes.has('idx_reminder_log_lending')) {
      await runStatement(
        conn,
        'CREATE INDEX IF NOT EXISTS idx_reminder_log_lending ON reminder_log(lending_id);'
      );
      schemaModified = true;
    }

    if (!existingIndexes.has('idx_reminder_log_sent_at')) {
      await runStatement(
        conn,
        'CREATE INDEX IF NOT EXISTS idx_reminder_log_sent_at ON reminder_log(sent_at);'
      );
      schemaModified = true;
    }

    if (!db && schemaModified) {
      await saveStoreIfWeb();
    }

    ensuredConnections.add(cacheKey);
  })();

  inFlightEnsure.set(cacheKey, ensurePromise);
  try {
    await ensurePromise;
  } finally {
    inFlightEnsure.delete(cacheKey);
  }
}

// ============================================================================
// GLOBAL KILL SWITCH
// ============================================================================

/**
 * Checks whether reminders are globally active.
 * Returns true by default unless explicitly disabled in settings.
 */
export async function isGlobalRemindersEnabled(db?: SQLiteDBConnection): Promise<boolean> {
  try {
    const val = await settingsRepo.get(SETTINGS_GLOBAL_KILL_SWITCH_KEY, db);
    if (val === null || val === undefined) return true;
    return val === '1' || val === 'true';
  } catch {
    return true;
  }
}

/**
 * Toggles the global kill switch for reminders.
 */
export async function setGlobalRemindersEnabled(
  enabled: boolean,
  db?: SQLiteDBConnection
): Promise<void> {
  await settingsRepo.set(
    SETTINGS_GLOBAL_KILL_SWITCH_KEY,
    enabled ? '1' : '0',
    db
  );
  emitDataChange('settings:changed');
}

// ============================================================================
// POLICY GUARDS: QUIET HOURS, COOLDOWN, CONSENT
// ============================================================================

const TIME_HHMM_REGEX = /^\s*(\d{1,2})(?::(\d{1,2}))?(?::\d{1,2})?\s*$/;

function parseTimeToHourMinute(value: string): { hour: number; minute: number } | null {
  const match = TIME_HHMM_REGEX.exec(value);
  if (!match) return null;
  const hour = parseInt(match[1], 10);
  const minute = match[2] !== undefined ? parseInt(match[2], 10) : 0;
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

function resolveQuietBoundaryMinutes(
  spec: string | number | undefined,
  explicitHour: number | undefined,
  explicitMinute: number | undefined,
  defaultHour: number,
  defaultMinute = 0
): number {
  if (typeof spec === 'string') {
    const parsed = parseTimeToHourMinute(spec);
    if (parsed) return parsed.hour * 60 + parsed.minute;
  } else if (typeof spec === 'number' && Number.isFinite(spec)) {
    const h = Math.max(0, Math.min(23, Math.trunc(spec)));
    const m =
      explicitMinute !== undefined && Number.isFinite(explicitMinute)
        ? Math.max(0, Math.min(59, Math.trunc(explicitMinute)))
        : defaultMinute;
    return h * 60 + m;
  }

  const h =
    explicitHour !== undefined && Number.isFinite(explicitHour)
      ? Math.max(0, Math.min(23, Math.trunc(explicitHour)))
      : defaultHour;
  const m =
    explicitMinute !== undefined && Number.isFinite(explicitMinute)
      ? Math.max(0, Math.min(59, Math.trunc(explicitMinute)))
      : defaultMinute;
  return h * 60 + m;
}

function formatMinutesHhmm(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function resolveQuietWindow(
  rangeOrStart?: QuietHoursRange | number | string,
  endHourOrStr?: number | string
): { startMinutes: number; endMinutes: number } {
  if (rangeOrStart && typeof rangeOrStart === 'object') {
    return {
      startMinutes: resolveQuietBoundaryMinutes(
        rangeOrStart.start,
        rangeOrStart.startHour,
        rangeOrStart.startMinute,
        QUIET_HOURS_START,
        0
      ),
      endMinutes: resolveQuietBoundaryMinutes(
        rangeOrStart.end,
        rangeOrStart.endHour,
        rangeOrStart.endMinute,
        QUIET_HOURS_END,
        0
      ),
    };
  }

  if (rangeOrStart !== undefined || endHourOrStr !== undefined) {
    return {
      startMinutes: resolveQuietBoundaryMinutes(
        rangeOrStart,
        undefined,
        undefined,
        QUIET_HOURS_START,
        0
      ),
      endMinutes: resolveQuietBoundaryMinutes(
        endHourOrStr,
        undefined,
        undefined,
        QUIET_HOURS_END,
        0
      ),
    };
  }

  return {
    startMinutes: QUIET_HOURS_START * 60,
    endMinutes: QUIET_HOURS_END * 60,
  };
}

/**
 * Checks if a given time, Date, or timestamp falls within Quiet Hours (default 21:00 to 09:00).
 * Supports wrap-around overnight ranges (e.g., 22:00 to 08:00), same-day ranges (e.g., 01:00 to 06:00),
 * and minute-precision boundaries. Mirrors Kotlin `ReminderWorker.isQuietHours`.
 *
 * @param timeOrDate - HH:mm string (e.g. "21:30"), Date instance, timestamp ms, or omitted for current time.
 * @param rangeOrStart - Optional QuietHoursRange object, start hour (0-23), or "HH:mm" string.
 * @param endHourOrStr - Optional end hour (0-23) or "HH:mm" string when passing start directly.
 */
export function isQuietHours(
  timeOrDate?: string | Date | number | null,
  rangeOrStart?: QuietHoursRange | number | string,
  endHourOrStr?: number | string
): boolean {
  let hour: number;
  let minute = 0;

  if (timeOrDate === undefined || timeOrDate === null) {
    const now = new Date();
    hour = now.getHours();
    minute = now.getMinutes();
  } else if (timeOrDate instanceof Date) {
    if (Number.isNaN(timeOrDate.getTime())) return false;
    hour = timeOrDate.getHours();
    minute = timeOrDate.getMinutes();
  } else if (typeof timeOrDate === 'number') {
    if (!Number.isFinite(timeOrDate)) return false;
    const d = new Date(timeOrDate);
    if (Number.isNaN(d.getTime())) return false;
    hour = d.getHours();
    minute = d.getMinutes();
  } else if (typeof timeOrDate === 'string') {
    const parsed = parseTimeToHourMinute(timeOrDate);
    if (!parsed) return false;
    hour = parsed.hour;
    minute = parsed.minute;
  } else {
    return false;
  }

  const currentMinutes = hour * 60 + minute;
  const { startMinutes, endMinutes } = resolveQuietWindow(rangeOrStart, endHourOrStr);

  if (startMinutes === endMinutes) return false;
  if (startMinutes > endMinutes) {
    // Wrap-around overnight range (e.g., 21:00 to 09:00 or 22:00 to 08:00)
    return currentMinutes >= startMinutes || currentMinutes < endMinutes;
  }
  // Same-day range (e.g., 01:00 to 06:00 or 13:00 to 15:00)
  return currentMinutes >= startMinutes && currentMinutes < endMinutes;
}

/**
 * Checks whether the 7-day cooldown is currently active based on last_sent_at.
 * Rule: Max 1 message per borrower per 7 days.
 */
export function isCooldownActive(lastSentAt?: number | null, now = Date.now()): boolean {
  if (!lastSentAt || !Number.isFinite(lastSentAt) || lastSentAt <= 0) return false;
  const elapsed = now - lastSentAt;
  return elapsed < SEVEN_DAYS_MS;
}

/**
 * Computes remaining days in the 7-day cooldown period. Returns 0 if expired.
 */
export function getCooldownRemainingDays(lastSentAt?: number | null, now = Date.now()): number {
  if (!lastSentAt || !Number.isFinite(lastSentAt) || lastSentAt <= 0) return 0;
  const elapsed = now - lastSentAt;
  if (elapsed >= SEVEN_DAYS_MS) return 0;
  const remainingMs = SEVEN_DAYS_MS - elapsed;
  return Math.min(7, Math.max(1, Math.ceil(remainingMs / DAY_MS)));
}

/**
 * Evaluates whether a lending has an active cooldown in reminder_log or reminder_rules.
 */
export async function checkLendingCooldown(
  lendingId: string,
  db?: SQLiteDBConnection,
  now = Date.now()
): Promise<{ inCooldown: boolean; lastSentAt: number | null; daysRemaining: number }> {
  if (!lendingId) {
    return { inCooldown: false, lastSentAt: null, daysRemaining: 0 };
  }
  try {
    const conn = db || (await getDb());
    await ensureReminderTables(conn);

    let lastSentAt: number | null = null;
    const logRes = await conn.query(
      `SELECT MAX(sent_at) as last_sent_at
       FROM reminder_log
       WHERE lending_id = ? AND status IN ('sent', 'delivered');`,
      [lendingId]
    );
    const logVal = logRes.values?.[0]?.last_sent_at;
    if (logVal) lastSentAt = Number(logVal);

    try {
      const ruleRes = await conn.query(
        `SELECT MAX(last_sent_at) as last_sent_at
         FROM reminder_rules
         WHERE lending_id = ? AND last_sent_at IS NOT NULL;`,
        [lendingId]
      );
      const ruleVal = ruleRes.values?.[0]?.last_sent_at;
      if (ruleVal) {
        const ts = Number(ruleVal);
        if (!lastSentAt || ts > lastSentAt) lastSentAt = ts;
      }
    } catch {
      // Optional fallback
    }

    return {
      inCooldown: isCooldownActive(lastSentAt, now),
      lastSentAt,
      daysRemaining: getCooldownRemainingDays(lastSentAt, now),
    };
  } catch (err) {
    void logWarn('APP', '[Reminders] checkLendingCooldown fallback:', { where: 'reminderEngine.checkLendingCooldown' });
    return { inCooldown: false, lastSentAt: null, daysRemaining: 0 };
  }
}

/**
 * Evaluates whether a borrower is in cooldown across all their loans in SQLite.
 */
export async function checkBorrowerCooldown(
  borrowerId: string,
  db?: SQLiteDBConnection,
  now = Date.now()
): Promise<{ inCooldown: boolean; lastSentAt: number | null; daysRemaining: number }> {
  if (!borrowerId) {
    return { inCooldown: false, lastSentAt: null, daysRemaining: 0 };
  }
  try {
    const conn = db || (await getDb());
    await ensureReminderTables(conn);

    let lastSentAt: number | null = null;
    const query = `
      SELECT MAX(rl.sent_at) as last_sent_at
      FROM reminder_log rl
      JOIN lendings l ON rl.lending_id = l.id
      WHERE l.borrower_id = ? AND rl.status IN ('sent', 'delivered');
    `;
    const res = await conn.query(query, [borrowerId]);
    if (res.values?.[0]?.last_sent_at) {
      lastSentAt = Number(res.values[0].last_sent_at);
    }

    try {
      const ruleRes = await conn.query(
        `SELECT MAX(rr.last_sent_at) as last_sent_at
         FROM reminder_rules rr
         JOIN lendings l ON rr.lending_id = l.id
         WHERE l.borrower_id = ? AND rr.last_sent_at IS NOT NULL;`,
        [borrowerId]
      );
      const ruleVal = ruleRes.values?.[0]?.last_sent_at;
      if (ruleVal) {
        const ts = Number(ruleVal);
        if (!lastSentAt || ts > lastSentAt) lastSentAt = ts;
      }
    } catch {
      // Mock DB without lendings/reminder_rules join still uses reminder_log above
    }

    const inCooldown = isCooldownActive(lastSentAt, now);
    const daysRemaining = getCooldownRemainingDays(lastSentAt, now);

    return { inCooldown, lastSentAt, daysRemaining };
  } catch (err) {
    void logWarn('APP', '[Reminders] checkBorrowerCooldown fallback:', { where: 'reminderEngine.checkBorrowerCooldown' });
    return { inCooldown: false, lastSentAt: null, daysRemaining: 0 };
  }
}

/**
 * Validates whether a reminder can be dispatched according to all policy constraints.
 */
export function canSendReminder(
  rule: ReminderRule,
  now: Date = new Date(),
  options?: { quietHours?: QuietHoursRange; borrowerLastSentAt?: number | null }
): { allowed: boolean; reason?: string } {
  // 1. Consent Confirmation Gate (Mandatory)
  if (rule.consent_confirmed !== 1) {
    return {
      allowed: false,
      reason: 'Borrower consent not confirmed. Explicit consent is mandatory.',
    };
  }

  // 2. Rule enabled check
  if (rule.enabled !== 1) {
    return {
      allowed: false,
      reason: 'Reminder rule is disabled for this lending.',
    };
  }

  // 3. Quiet Hours Gate (default 21:00 to 09:00, supports custom ranges)
  if (isQuietHours(now, options?.quietHours)) {
    const { startMinutes, endMinutes } = resolveQuietWindow(options?.quietHours);
    return {
      allowed: false,
      reason: `Quiet hours active (${formatMinutesHhmm(startMinutes)} to ${formatMinutesHhmm(
        endMinutes
      )}). Reminders are paused.`,
    };
  }

  // 4. Cooldown Period (Max 1 message per borrower per 7 days)
  const nowMs = now.getTime();
  const effectiveLastSentAt = Math.max(
    rule.last_sent_at || 0,
    options?.borrowerLastSentAt || 0
  ) || null;
  if (isCooldownActive(effectiveLastSentAt, nowMs)) {
    const days = getCooldownRemainingDays(effectiveLastSentAt, nowMs);
    return {
      allowed: false,
      reason: `Cooldown active. Max 1 message per 7 days (${days} day${days === 1 ? '' : 's'} remaining).`,
    };
  }

  return { allowed: true };
}

// ============================================================================
// TEMPLATE ENGINE (Wave 1 Itemized Format)
// ============================================================================

/**
 * Formats template placeholders with actual borrower & lending values.
 * Supported variables: {name}, {amount}, {remaining}, {original}, {repaid}, {reason}, {date}.
 */
export function formatReminderTemplate(
  template: string,
  vars: ReminderTemplateVariables
): string {
  // People text each other by first name, so use only that.
  const name = vars.name?.trim().split(/\s+/)[0] || 'friend';

  const sym = getActiveCurrencySymbol();
  const formatVal = (val?: number | string) => {
    if (val === undefined || val === null) return formatINR(0, { showDecimals: false });
    if (typeof val === 'number') return formatINR(val, { showDecimals: !Number.isInteger(val) });
    if (typeof val === 'string' && (val.startsWith(sym) || val.startsWith('₹'))) return val;
    return `${sym}${val}`;
  };

  const remainingStr = formatVal(vars.remaining ?? vars.amount);
  const amountStr = formatVal(vars.amount);
  const originalStr = formatVal(vars.original ?? vars.amount);
  const repaidStr = formatVal(vars.repaid ?? 0);
  const reason = vars.reason?.trim() || 'the loan';
  const dateStr = vars.date || 'earlier';

  return template
    .replace(/\{name\}/g, name)
    .replace(/\{amount\}/g, amountStr)
    .replace(/\{remaining\}/g, remainingStr)
    .replace(/\{original\}/g, originalStr)
    .replace(/\{repaid\}/g, repaidStr)
    .replace(/\{reason\}/g, reason)
    .replace(/\{date\}/g, dateStr);
}

/**
 * Builds the complete itemized reminder message from a lending record.
 */
export function buildItemizedReminderMessage(
  lending: LendingWithDetails,
  customTemplate?: string | null
): string {
  const nothingRepaid = !lending.total_paid || lending.total_paid <= 0;
  const usingDefault = !customTemplate?.trim() || customTemplate.trim() === DEFAULT_REMINDER_TEMPLATE;
  const template = usingDefault
    ? nothingRepaid
      ? DEFAULT_REMINDER_TEMPLATE_UNPAID
      : DEFAULT_REMINDER_TEMPLATE
    : customTemplate!.trim();
  const remaining =
    lending.remaining_amount !== undefined
      ? lending.remaining_amount
      : lending.amount;

  return formatReminderTemplate(template, {
    name: lending.borrower_name,
    amount: remaining,
    remaining: remaining,
    original: lending.amount,
    repaid: lending.total_paid || 0,
    reason: lending.note || 'the loan',
    date: formatIndianDate(lending.created_at, 'medium'),
  });
}

// ============================================================================
// PHONE NUMBER UTILITIES & WA LINK GENERATION
// ============================================================================

/**
 * Cleans phone numbers by removing formatting, spaces, dashes, +91, 0091, and leading zero.
 */
export function cleanPhoneNumber(rawPhone?: string | null): string {
  if (!rawPhone) return '';
  let digits = rawPhone.replace(/[\s\-\(\)\.]/g, '').trim();

  if (digits.startsWith('+91')) {
    digits = digits.slice(3);
  } else if (digits.startsWith('0091')) {
    digits = digits.slice(4);
  } else if (digits.startsWith('91') && digits.length === 12) {
    digits = digits.slice(2);
  } else if (digits.startsWith('+')) {
    digits = digits.slice(1);
  }

  if (digits.startsWith('0') && digits.length === 11) {
    digits = digits.slice(1);
  }

  return digits;
}

/**
 * Formats phone number for WhatsApp international standard.
 */
export function formatWhatsAppNumber(phone?: string | null): string {
  const cleaned = cleanPhoneNumber(phone);
  if (!cleaned) return '';
  if (cleaned.length === 10) {
    return `91${cleaned}`;
  }
  return cleaned;
}

/**
 * Constructs direct WhatsApp wa.me URL for the reminder message.
 */
export function getWhatsAppReminderUrl(
  phone?: string | null,
  message?: string
): string {
  const waPhone = formatWhatsAppNumber(phone);
  const encoded = encodeURIComponent(message || '');
  if (!waPhone) {
    return `https://wa.me/?text=${encoded}`;
  }
  return `https://wa.me/${waPhone}?text=${encoded}`;
}

/**
 * Copies text to clipboard with fallback.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (err) {
    void logWarn('APP', '[Reminders] Clipboard API error:', { where: 'reminderEngine.copyToClipboard' });
  }

  try {
    if (typeof document !== 'undefined') {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      textarea.style.left = '-9999px';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      const res = document.execCommand('copy');
      document.body.removeChild(textarea);
      return res;
    }
  } catch {
    // fallback error
  }

  return false;
}

// ============================================================================
// DISPATCH & NATIVE SMS SENDER
// ============================================================================

/**
 * Opens the phone's SMS app with the reminder already typed in. Nothing is
 * sent until the user taps Send in their own messaging app.
 */
export async function sendViaSms(
  phoneNumber: string,
  message: string
): Promise<{ success: boolean; error?: string }> {
  const cleaned = cleanPhoneNumber(phoneNumber);
  if (!cleaned) {
    return { success: false, error: 'Valid phone number is required' };
  }

  try {
    if (!Capacitor.isNativePlatform()) {
      return {
        success: false,
        error: 'SMS only works in the Android app',
      };
    }

    const res = await SmsSender.sendSms({
      phoneNumber: cleaned,
      message,
    });

    return { success: !!res?.success, error: res?.error };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || "Couldn't open your SMS app",
    };
  }
}

/**
 * High-level send reminder function with automatic fallback to WhatsApp / Clipboard.
 * Enforces consent, quiet hours, cooldown, and logs outcome to SQLite.
 */
export async function sendReminder(options: {
  lending: LendingWithDetails;
  rule?: ReminderRule | null;
  customMessage?: string;
  force?: boolean;
  method?: 'auto' | 'sms' | 'whatsapp' | 'clipboard';
  db?: SQLiteDBConnection;
  now?: Date | number;
  quietHours?: QuietHoursRange;
}): Promise<{
  success: boolean;
  channel: 'sms' | 'whatsapp' | 'clipboard';
  status: 'delivered' | 'sent' | 'failed';
  message: string;
  error?: string;
}> {
  const {
    lending,
    rule,
    customMessage,
    force = false,
    method = 'auto',
    db,
    now: nowInput,
    quietHours,
  } = options;
  const conn = db || (await getDb());
  await ensureReminderTables(conn);

  const nowDate =
    nowInput instanceof Date
      ? nowInput
      : nowInput !== undefined
      ? new Date(nowInput)
      : new Date();
  const nowMs = nowDate.getTime();

  // 1. Consent Gate Check (Required unless explicit user-triggered preview/test with override)
  if (rule && rule.consent_confirmed !== 1 && !force) {
    return {
      success: false,
      channel: 'clipboard',
      status: 'failed',
      message: '',
      error: 'Cannot send reminder: Borrower consent has not been confirmed.',
    };
  }

  // 2. Quiet Hours Check (Unless user deliberately triggered force "Send Now")
  if (!force && isQuietHours(nowDate, quietHours)) {
    const { startMinutes, endMinutes } = resolveQuietWindow(quietHours);
    return {
      success: false,
      channel: 'clipboard',
      status: 'failed',
      message: '',
      error: `Cannot send reminder: Quiet hours are active (${formatMinutesHhmm(
        startMinutes
      )} to ${formatMinutesHhmm(endMinutes)}).`,
    };
  }

  // 3. Cooldown Check across rule, lending log, AND borrower loans (Unless forced)
  if (!force) {
    if (rule?.last_sent_at && isCooldownActive(rule.last_sent_at, nowMs)) {
      const days = getCooldownRemainingDays(rule.last_sent_at, nowMs);
      return {
        success: false,
        channel: 'clipboard',
        status: 'failed',
        message: '',
        error: `Cannot send reminder: Cooldown active (${days} day${days === 1 ? '' : 's'} remaining).`,
      };
    }

    const lendingCooldown = await checkLendingCooldown(lending.id, conn, nowMs);
    if (lendingCooldown.inCooldown) {
      return {
        success: false,
        channel: 'clipboard',
        status: 'failed',
        message: '',
        error: `Cannot send reminder: Cooldown active (${lendingCooldown.daysRemaining} day${
          lendingCooldown.daysRemaining === 1 ? '' : 's'
        } remaining).`,
      };
    }

    if (lending.borrower_id) {
      const borrowerCooldown = await checkBorrowerCooldown(lending.borrower_id, conn, nowMs);
      if (borrowerCooldown.inCooldown) {
        return {
          success: false,
          channel: 'clipboard',
          status: 'failed',
          message: '',
          error: `Cannot send reminder: Borrower cooldown active (${borrowerCooldown.daysRemaining} day${
            borrowerCooldown.daysRemaining === 1 ? '' : 's'
          } remaining).`,
        };
      }
    }
  }

  // 4. Build Itemized Message
  const message =
    customMessage?.trim() ||
    buildItemizedReminderMessage(lending, rule?.template);

  const phone = lending.borrower_phone || '';
  let channel: 'sms' | 'whatsapp' | 'clipboard' = 'sms';
  let status: 'delivered' | 'sent' | 'failed' = 'failed';
  let errorMessage: string | undefined;

  // 5. Attempt Send based on method
  if (method === 'sms' || method === 'auto') {
    const smsRes = await sendViaSms(phone, message);
    if (smsRes.success) {
      channel = 'sms';
      status = 'sent';
    } else {
      errorMessage = smsRes.error;
      // Fallback if auto
      if (method === 'auto') {
        if (phone) {
          const opened = await openWhatsAppChat(phone, message);
          await copyToClipboard(message);
          channel = opened ? 'whatsapp' : 'clipboard';
          status = 'sent';
          errorMessage = undefined;
        } else {
          await copyToClipboard(message);
          channel = 'clipboard';
          status = 'sent';
          errorMessage = undefined;
        }
      }
    }
  } else if (method === 'whatsapp') {
    const opened = await openWhatsAppChat(phone, message);
    await copyToClipboard(message);
    channel = opened ? 'whatsapp' : 'clipboard';
    status = 'sent';
  } else if (method === 'clipboard') {
    const copied = await copyToClipboard(message);
    channel = 'clipboard';
    status = copied ? 'sent' : 'failed';
    if (!copied) errorMessage = "Couldn't copy to clipboard";
  }

  // 6. Record in SQLite reminder_log (transaction = false so outer transactions never fail)
  const logId = generateId('remlog');
  await runStatement(
    conn,
    `INSERT INTO reminder_log (id, lending_id, sent_at, status, message)
     VALUES (?, ?, ?, ?, ?);`,
    [logId, lending.id, nowMs, status, message]
  );

  // 7. Update reminder_rules last_sent_at if successful
  if (status !== 'failed') {
    if (rule?.id) {
      await runStatement(
        conn,
        'UPDATE reminder_rules SET last_sent_at = ? WHERE id = ?;',
        [nowMs, rule.id]
      );
    } else {
      await runStatement(
        conn,
        'UPDATE reminder_rules SET last_sent_at = ? WHERE lending_id = ?;',
        [nowMs, lending.id]
      );
    }
  }

  if (!db) {
    await saveStoreIfWeb();
  }

  emitDataChange('lendings:changed');

  return {
    success: status !== 'failed',
    channel,
    status,
    message,
    error: errorMessage,
  };
}

// ============================================================================
// REMINDER RULES REPOSITORY
// ============================================================================

export const reminderRulesRepo = {
  /**
   * Retrieves a reminder rule by lending ID.
   */
  async getByLendingId(
    lendingId: string,
    db?: SQLiteDBConnection
  ): Promise<ReminderRule | null> {
    const conn = db || (await getDb());
    await ensureReminderTables(conn);

    const res = await conn.query(
      'SELECT * FROM reminder_rules WHERE lending_id = ? LIMIT 1;',
      [lendingId]
    );

    if (res.values && res.values.length > 0) {
      const row = res.values[0];
      return {
        id: row.id,
        lending_id: row.lending_id,
        enabled: Number(row.enabled || 0),
        weekday: Number(row.weekday || 1),
        time_hhmm: row.time_hhmm || '10:00',
        last_sent_at: row.last_sent_at ? Number(row.last_sent_at) : null,
        consent_confirmed: Number(row.consent_confirmed || 0),
        template: row.template || null,
      };
    }
    return null;
  },

  /**
   * Retrieves all configured reminder rules.
   */
  async getAll(db?: SQLiteDBConnection): Promise<ReminderRule[]> {
    const conn = db || (await getDb());
    await ensureReminderTables(conn);

    const res = await conn.query('SELECT * FROM reminder_rules;');
    return (res.values || []).map((row: any) => ({
      id: row.id,
      lending_id: row.lending_id,
      enabled: Number(row.enabled || 0),
      weekday: Number(row.weekday || 1),
      time_hhmm: row.time_hhmm || '10:00',
      last_sent_at: row.last_sent_at ? Number(row.last_sent_at) : null,
      consent_confirmed: Number(row.consent_confirmed || 0),
      template: row.template || null,
    }));
  },

  /**
   * Saves or updates a reminder rule.
   * STRICT CONSENT ENFORCEMENT: If consent_confirmed !== 1, rule CANNOT be enabled.
   */
  async save(
    ruleInput: Partial<ReminderRule> & { lending_id: string },
    db?: SQLiteDBConnection
  ): Promise<ReminderRule> {
    const conn = db || (await getDb());
    await ensureReminderTables(conn);

    const existing = await this.getByLendingId(ruleInput.lending_id, conn);

    const id = existing?.id || ruleInput.id || generateId('remrule');
    const lending_id = ruleInput.lending_id;
    const consent_confirmed =
      ruleInput.consent_confirmed !== undefined
        ? Number(ruleInput.consent_confirmed)
        : existing?.consent_confirmed ?? 0;

    // MANDATORY GATE: If consent is not confirmed, force enabled = 0
    let enabled =
      ruleInput.enabled !== undefined
        ? Number(ruleInput.enabled)
        : existing?.enabled ?? 0;

    if (consent_confirmed !== 1) {
      enabled = 0;
    }

    const weekday =
      ruleInput.weekday !== undefined
        ? Number(ruleInput.weekday)
        : existing?.weekday ?? 1;

    const time_hhmm = ruleInput.time_hhmm || existing?.time_hhmm || '10:00';
    const last_sent_at =
      ruleInput.last_sent_at !== undefined
        ? ruleInput.last_sent_at
        : existing?.last_sent_at ?? null;

    const template =
      ruleInput.template !== undefined
        ? ruleInput.template
        : existing?.template ?? null;

    await runStatement(
      conn,
      `INSERT INTO reminder_rules (id, lending_id, enabled, weekday, time_hhmm, last_sent_at, consent_confirmed, template)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         enabled = excluded.enabled,
         weekday = excluded.weekday,
         time_hhmm = excluded.time_hhmm,
         last_sent_at = excluded.last_sent_at,
         consent_confirmed = excluded.consent_confirmed,
         template = excluded.template;`,
      [id, lending_id, enabled, weekday, time_hhmm, last_sent_at, consent_confirmed, template]
    );

    if (!db) {
      await saveStoreIfWeb();
    }

    emitDataChange('lendings:changed');

    return {
      id,
      lending_id,
      enabled,
      weekday,
      time_hhmm,
      last_sent_at,
      consent_confirmed,
      template,
    };
  },

  /**
   * Deletes a reminder rule by ID.
   */
  async delete(id: string, db?: SQLiteDBConnection): Promise<void> {
    const conn = db || (await getDb());
    await ensureReminderTables(conn);
    await runStatement(conn, 'DELETE FROM reminder_rules WHERE id = ?;', [id]);
    if (!db) {
      await saveStoreIfWeb();
    }
    emitDataChange('lendings:changed');
  },
};

// ============================================================================
// REMINDER LOG REPOSITORY
// ============================================================================

export const reminderLogRepo = {
  /**
   * Fetches reminder audit logs with optional filtering.
   */
  async getAll(
    options?: { lendingId?: string; status?: string; limit?: number },
    db?: SQLiteDBConnection
  ): Promise<ReminderLog[]> {
    const conn = db || (await getDb());
    await ensureReminderTables(conn);

    let sql = `
      SELECT rl.*, b.name as borrower_name
      FROM reminder_log rl
      LEFT JOIN lendings l ON rl.lending_id = l.id
      LEFT JOIN borrowers b ON l.borrower_id = b.id
    `;
    const params: any[] = [];
    const conditions: string[] = [];

    if (options?.lendingId) {
      conditions.push('rl.lending_id = ?');
      params.push(options.lendingId);
    }
    if (options?.status && options.status !== 'all') {
      conditions.push('rl.status = ?');
      params.push(options.status);
    }

    if (conditions.length > 0) {
      sql += ' WHERE ' + conditions.join(' AND ');
    }

    sql += ' ORDER BY rl.sent_at DESC';

    if (options?.limit) {
      sql += ' LIMIT ?';
      params.push(options.limit);
    }

    const res = await conn.query(sql, params);
    return (res.values || []).map((row: any) => ({
      id: row.id,
      lending_id: row.lending_id,
      sent_at: Number(row.sent_at),
      status: row.status as 'sent' | 'failed' | 'delivered',
      message: row.message,
      borrower_name: row.borrower_name,
    }));
  },

  /**
   * Inserts a new reminder log entry.
   */
  async create(
    entry: Omit<ReminderLog, 'id'> & { id?: string },
    db?: SQLiteDBConnection
  ): Promise<ReminderLog> {
    const conn = db || (await getDb());
    await ensureReminderTables(conn);

    const id = entry.id || generateId('remlog');
    await runStatement(
      conn,
      `INSERT INTO reminder_log (id, lending_id, sent_at, status, message)
       VALUES (?, ?, ?, ?, ?);`,
      [id, entry.lending_id, entry.sent_at, entry.status, entry.message]
    );

    if (!db) {
      await saveStoreIfWeb();
    }

    return {
      id,
      lending_id: entry.lending_id,
      sent_at: entry.sent_at,
      status: entry.status,
      message: entry.message,
    };
  },

  /**
   * Clears reminder logs, optionally scoped to a lending record.
   */
  async clear(lendingId?: string, db?: SQLiteDBConnection): Promise<void> {
    const conn = db || (await getDb());
    await ensureReminderTables(conn);

    if (lendingId) {
      await runStatement(conn, 'DELETE FROM reminder_log WHERE lending_id = ?;', [lendingId]);
    } else {
      await runStatement(conn, 'DELETE FROM reminder_log;');
    }

    if (!db) {
      await saveStoreIfWeb();
    }
    emitDataChange('lendings:changed');
  },
};

// ============================================================================
// AGGREGATE STATS
// ============================================================================

export async function getReminderStats(db?: SQLiteDBConnection): Promise<ReminderStats> {
  const conn = db || (await getDb());
  await ensureReminderTables(conn);

  const [rules, logs, globalEnabled] = await Promise.all([
    reminderRulesRepo.getAll(conn),
    reminderLogRepo.getAll(undefined, conn),
    isGlobalRemindersEnabled(conn),
  ]);

  const activeRules = rules.filter((r) => r.enabled === 1 && r.consent_confirmed === 1).length;
  const deliveredCount = logs.filter((l) => l.status === 'delivered').length;
  const sentCount = logs.filter((l) => l.status === 'sent').length;
  const failedCount = logs.filter((l) => l.status === 'failed').length;

  return {
    totalRules: rules.length,
    activeRules,
    totalLogs: logs.length,
    deliveredCount,
    sentCount,
    failedCount,
    globalEnabled,
  };
}

// ============================================================================
// EVALUATOR / BACKGROUND CRON SIMULATOR
// ============================================================================

/**
 * Maps JS Date.getDay() (0=Sun, 1=Mon, ..., 6=Sat) to ISO 1-7 (1=Mon, ..., 7=Sun).
 */
export function getIsoWeekday(date: Date = new Date()): number {
  const day = date.getDay();
  return day === 0 ? 7 : day;
}

/**
 * Evaluates all due reminders across the app.
 * Executes automated sends for loans that meet all criteria:
 * - Global kill switch ON
 * - Not inside Quiet Hours (21:00 to 09:00)
 * - Loan is pending and has outstanding balance
 * - Reminder rule enabled === 1 AND consent_confirmed === 1
 * - Scheduled for today's weekday (1-7)
 * - Cooldown satisfied (last sent > 7 days ago)
 */
export async function evaluateDueReminders(
  now: Date = new Date(),
  db?: SQLiteDBConnection,
  options?: { quietHours?: QuietHoursRange }
): Promise<ReminderEvaluationResult[]> {
  const conn = db || (await getDb());
  await ensureReminderTables(conn);

  const results: ReminderEvaluationResult[] = [];

  // 1. Global Kill Switch Gate
  const globalEnabled = await isGlobalRemindersEnabled(conn);
  if (!globalEnabled) {
    return [
      {
        ruleId: 'global',
        lendingId: 'global',
        borrowerName: 'All',
        due: false,
        actionTaken: 'skipped',
        reason: 'Global reminders kill switch is turned OFF.',
      },
    ];
  }

  // 2. Quiet Hours Gate
  if (isQuietHours(now, options?.quietHours)) {
    const { startMinutes, endMinutes } = resolveQuietWindow(options?.quietHours);
    return [
      {
        ruleId: 'quiet_hours',
        lendingId: 'quiet_hours',
        borrowerName: 'All',
        due: false,
        actionTaken: 'skipped',
        reason: `Quiet hours currently active (${formatMinutesHhmm(
          startMinutes
        )} to ${formatMinutesHhmm(endMinutes)}). All automated sends paused.`,
      },
    ];
  }

  // 3. Query all pending lent records joined with rules
  const currentWeekday = getIsoWeekday(now);
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const currentTimeHhmm = formatMinutesHhmm(currentMinutes);
  const nowMs = now.getTime();
  const sentBorrowersThisRun = new Map<string, number>();

  const query = `
    SELECT l.*,
           b.name as borrower_name, b.phone as borrower_phone, b.email as borrower_email,
           COALESCE(SUM(p.amount), 0) as total_paid,
           (l.amount - COALESCE(SUM(p.amount), 0)) as remaining_amount,
           rr.id as rule_id, rr.enabled, rr.weekday, rr.time_hhmm, rr.last_sent_at,
           rr.consent_confirmed, rr.template
    FROM lendings l
    LEFT JOIN borrowers b ON l.borrower_id = b.id
    LEFT JOIN payments p ON l.id = p.lending_id
    JOIN reminder_rules rr ON l.id = rr.lending_id
    WHERE l.type = 'lent' AND l.status != 'settled'
    GROUP BY l.id;
  `;

  const res = await conn.query(query);
  const rows = res.values || [];

  for (const row of rows) {
    const rule: ReminderRule = {
      id: row.rule_id,
      lending_id: row.id,
      enabled: Number(row.enabled || 0),
      weekday: Number(row.weekday || 1),
      time_hhmm: row.time_hhmm || '10:00',
      last_sent_at: row.last_sent_at ? Number(row.last_sent_at) : null,
      consent_confirmed: Number(row.consent_confirmed || 0),
      template: row.template || null,
    };

    const lending: LendingWithDetails = {
      id: row.id,
      borrower_id: row.borrower_id,
      amount: Number(row.amount),
      type: row.type,
      due_date: row.due_date ? Number(row.due_date) : null,
      status: row.status,
      note: row.note,
      created_at: Number(row.created_at),
      updated_at: Number(row.updated_at),
      borrower_name: row.borrower_name,
      borrower_phone: row.borrower_phone,
      borrower_email: row.borrower_email,
      total_paid: Number(row.total_paid || 0),
      remaining_amount: Math.max(0, Number(row.remaining_amount || 0)),
    };

    const borrowerName = lending.borrower_name || 'Someone';

    // Skip if settled or zero balance
    if (lending.remaining_amount !== undefined && lending.remaining_amount <= 0) {
      results.push({
        ruleId: rule.id,
        lendingId: lending.id,
        borrowerName,
        due: false,
        actionTaken: 'skipped',
        reason: 'Loan is already settled.',
      });
      continue;
    }

    // Gather per-lending & per-borrower cooldown timestamps (including earlier sends in this pass)
    const lendingCooldown = await checkLendingCooldown(lending.id, conn, nowMs);
    const borrowerCooldown = lending.borrower_id
      ? await checkBorrowerCooldown(lending.borrower_id, conn, nowMs)
      : { inCooldown: false, lastSentAt: null, daysRemaining: 0 };
    const inRunSentAt = lending.borrower_id
      ? sentBorrowersThisRun.get(lending.borrower_id) || 0
      : 0;
    const effectiveLastSentAt =
      Math.max(
        rule.last_sent_at || 0,
        lendingCooldown.lastSentAt || 0,
        borrowerCooldown.lastSentAt || 0,
        inRunSentAt
      ) || null;

    // Check policy guards
    const guard = canSendReminder(rule, now, {
      quietHours: options?.quietHours,
      borrowerLastSentAt: effectiveLastSentAt,
    });
    if (!guard.allowed) {
      results.push({
        ruleId: rule.id,
        lendingId: lending.id,
        borrowerName,
        due: false,
        actionTaken: 'skipped',
        reason: guard.reason,
      });
      continue;
    }

    // Check weekday schedule
    if (rule.weekday !== currentWeekday) {
      results.push({
        ruleId: rule.id,
        lendingId: lending.id,
        borrowerName,
        due: false,
        actionTaken: 'skipped',
        reason: `Scheduled for weekday ${rule.weekday}, today is ${currentWeekday}.`,
      });
      continue;
    }

    // Check time schedule (must be at or past configured time, compared numerically in minutes)
    const parsedSchedule = parseTimeToHourMinute(rule.time_hhmm);
    const scheduledMinutes = parsedSchedule
      ? parsedSchedule.hour * 60 + parsedSchedule.minute
      : 10 * 60;
    if (currentMinutes < scheduledMinutes) {
      results.push({
        ruleId: rule.id,
        lendingId: lending.id,
        borrowerName,
        due: false,
        actionTaken: 'skipped',
        reason: `Scheduled for ${rule.time_hhmm}, current time is ${currentTimeHhmm}.`,
      });
      continue;
    }

    // Due. SpendSense can't send texts by itself, so we only report it and
    // the user sends it from the reminder sheet (prefilled SMS or WhatsApp).
    if (lending.borrower_id) {
      sentBorrowersThisRun.set(lending.borrower_id, nowMs);
    }
    results.push({
      ruleId: rule.id,
      lendingId: lending.id,
      borrowerName,
      due: true,
      actionTaken: 'due',
      message: buildItemizedReminderMessage(lending, rule.template),
    });
  }

  return results;
}
