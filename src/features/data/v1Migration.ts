/**
 * SpendSense v2 - v1 Migration Engine
 * 
 * Migrates legacy SpendSense v1 localStorage exports to v2 SQLite schema.
 * Handles legacy localStorage keys:
 * ss_settings, ss_expenses, ss_lendings, ss_recurring, ss_goals, ss_chat, ss_backups.
 * 
 * Invariants & Guarantees:
 * 1. Every v1 expense mapped to v2 schema with correct timestamp and category ID.
 * 2. v1 lendings with partial payments converted properly to v2 lendings + payments rows.
 * 3. Returned history and statuses preserved accurately ('returned' -> 'settled').
 * 4. All original IDs remain stable and unmodified.
 */

import type {
  Account,
  Category,
  Expense,
  Borrower,
  Lending,
  Payment,
  RecurringTransaction,
  Goal,
  ChatMessage,
  SettingItem,
} from '@/db/types';
import type { CategoryBudget } from '@/features/budgets/types';
import type { SpendSenseExportPayload, ImportResult } from './types';
import { mergeImportData } from './exportImport';
import { DEFAULT_CATEGORIES } from '@/db/seeds';

const IGNORED_LEGACY_XP_KEYS = new Set([
  'ss_xp',
  'ss_rewards',
  'ss_badges',
  'ss_achievements',
  'xp',
  'badges',
  'rewards',
  'level',
  'streak_xp',
]);

const KNOWN_V1_TOP_KEYS = new Set([
  'ss_settings',
  'ss_expenses',
  'ss_lendings',
  'ss_recurring',
  'ss_goals',
  'ss_chat',
  'ss_backups',
  'ss_budgets',
  'ss_accounts',
  'budgets',
  'category_budgets',
  'accounts',
  'version',
  'ss_version',
  'exportedAt',
  'exported_at',
  'timestamp',
  'app',
  'format',
]);

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function stableV1Id(
  prefix: string,
  signature: string,
  occurrenceTracker: Map<string, number>
): string {
  const base = `${prefix}_${fnv1aHex(signature)}`;
  const count = occurrenceTracker.get(base) || 0;
  occurrenceTracker.set(base, count + 1);
  return count === 0 ? base : `${base}_${count}`;
}

export function parseV1Amount(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Math.abs(raw) : null;
  }
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/[₹$€£,\s]/g, '').trim();
    if (!cleaned) return null;
    const num = Number(cleaned);
    return Number.isFinite(num) ? Math.abs(num) : null;
  }
  return null;
}

export interface DetailedV1MigrationResult {
  payload: SpendSenseExportPayload;
  warnings: string[];
  unmappableFields: string[];
  autoCreatedCategories: string[];
}

// Category mapping dictionary from v1 labels/names to v2 category IDs
const V1_CATEGORY_MAP: Record<string, string> = {
  // Food
  food: 'cat_food',
  dining: 'cat_food',
  'food & dining': 'cat_food',
  groceries: 'cat_food',
  restaurant: 'cat_food',
  eat: 'cat_food',
  cat_food: 'cat_food',

  // Transport
  transport: 'cat_transport',
  travel: 'cat_transport',
  cab: 'cat_transport',
  auto: 'cat_transport',
  fuel: 'cat_transport',
  petrol: 'cat_transport',
  uber: 'cat_transport',
  ola: 'cat_transport',
  cat_transport: 'cat_transport',

  // Study
  study: 'cat_study',
  education: 'cat_study',
  books: 'cat_study',
  course: 'cat_study',
  tuition: 'cat_study',
  cat_study: 'cat_study',

  // Health
  health: 'cat_health',
  medical: 'cat_health',
  medicine: 'cat_health',
  pharmacy: 'cat_health',
  doctor: 'cat_health',
  cat_health: 'cat_health',

  // Shopping
  shopping: 'cat_shopping',
  clothes: 'cat_shopping',
  clothing: 'cat_shopping',
  electronics: 'cat_shopping',
  amazon: 'cat_shopping',
  flipkart: 'cat_shopping',
  cat_shopping: 'cat_shopping',

  // Entertainment
  entertainment: 'cat_entertainment',
  movies: 'cat_entertainment',
  cinema: 'cat_entertainment',
  games: 'cat_entertainment',
  gaming: 'cat_entertainment',
  netflix: 'cat_entertainment',
  cat_entertainment: 'cat_entertainment',

  // Utilities
  utilities: 'cat_utilities',
  bills: 'cat_utilities',
  electricity: 'cat_utilities',
  water: 'cat_utilities',
  gas: 'cat_utilities',
  wifi: 'cat_utilities',
  broadband: 'cat_utilities',
  cat_utilities: 'cat_utilities',

  // Rent
  rent: 'cat_rent',
  housing: 'cat_rent',
  room: 'cat_rent',
  hostel: 'cat_rent',
  cat_rent: 'cat_rent',

  // Gym
  gym: 'cat_gym',
  fitness: 'cat_gym',
  workout: 'cat_gym',
  sports: 'cat_gym',
  cat_gym: 'cat_gym',

  // Coffee
  coffee: 'cat_coffee',
  cafe: 'cat_coffee',
  tea: 'cat_coffee',
  chai: 'cat_coffee',
  starbucks: 'cat_coffee',
  cat_coffee: 'cat_coffee',

  // Recharge
  recharge: 'cat_recharge',
  phone: 'cat_recharge',
  mobile: 'cat_recharge',
  jio: 'cat_recharge',
  airtel: 'cat_recharge',
  cat_recharge: 'cat_recharge',

  // Other
  other: 'cat_other',
  misc: 'cat_other',
  miscellaneous: 'cat_other',
  general: 'cat_other',
  cat_other: 'cat_other',
};

/**
 * Resolves a v1 category string to a valid v2 category ID.
 */
export function resolveV1CategoryId(rawCategory?: string | null): string {
  if (!rawCategory) return 'cat_other';

  const clean = String(rawCategory).trim().toLowerCase();

  // Direct map check
  if (Object.prototype.hasOwnProperty.call(V1_CATEGORY_MAP, clean)) {
    return V1_CATEGORY_MAP[clean];
  }

  // Check if it directly matches a v2 category ID
  const directMatch = DEFAULT_CATEGORIES.find(
    (c) => c.id.toLowerCase() === clean || c.name.toLowerCase() === clean
  );
  if (directMatch) {
    return directMatch.id;
  }

  // Substring match
  for (const [key, id] of Object.entries(V1_CATEGORY_MAP)) {
    if (clean.includes(key) || key.includes(clean)) {
      return id;
    }
  }

  return 'cat_other';
}

function resolveOrCreateV1CategoryId(
  rawCategory: string | null | undefined,
  categories: Category[],
  customCreatedNames: string[]
): string {
  if (!rawCategory || !String(rawCategory).trim()) {
    return 'cat_other';
  }
  const rawStr = String(rawCategory).trim();
  const clean = rawStr.toLowerCase();

  if (Object.prototype.hasOwnProperty.call(V1_CATEGORY_MAP, clean)) {
    return V1_CATEGORY_MAP[clean];
  }

  const existing = categories.find(
    (c) => c.id.toLowerCase() === clean || c.name.toLowerCase() === clean
  );
  if (existing) {
    return existing.id;
  }

  for (const [key, id] of Object.entries(V1_CATEGORY_MAP)) {
    if (clean.includes(key) || key.includes(clean)) {
      return id;
    }
  }

  // Auto-create missing category instead of silently collapsing to cat_other
  const slug = clean.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || fnv1aHex(clean);
  const newId = clean.startsWith('cat_') ? clean : `cat_legacy_${slug}`;
  if (!categories.some((c) => c.id === newId)) {
    categories.push({
      id: newId,
      name: rawStr,
      icon: 'Tag',
      color: '#64748B',
      type: 'expense',
      is_default: 0,
      sort_order: 100 + categories.length,
    });
    customCreatedNames.push(rawStr);
  }
  return newId;
}

/**
 * Normalizes timestamps from dates, strings, or numbers to epoch milliseconds.
 */
export function normalizeTimestamp(rawDate: unknown, fallback: number = Date.now()): number {
  if (typeof rawDate === 'number' && !isNaN(rawDate) && rawDate > 0) {
    // If in seconds (< 100 billion), convert to milliseconds
    return rawDate < 100000000000 ? rawDate * 1000 : rawDate;
  }
  if (typeof rawDate === 'string') {
    const parsed = Date.parse(rawDate);
    if (!isNaN(parsed) && parsed > 0) {
      return parsed;
    }
    const num = Number(rawDate);
    if (!isNaN(num) && num > 0) {
      return num < 100000000000 ? num * 1000 : num;
    }
  }
  return fallback;
}

export interface V1LocalStorageExport {
  ss_settings?: Record<string, any> | Array<{ key: string; value: any }> | string;
  ss_expenses?: any[] | string;
  ss_lendings?: any[] | string;
  ss_recurring?: any[] | string;
  ss_goals?: any[] | string;
  ss_chat?: any[] | string;
  ss_backups?: any[] | string;
  ss_budgets?: any[] | Record<string, any> | string;
  ss_accounts?: any[] | string;
  budgets?: any[] | Record<string, any> | string;
  category_budgets?: any[] | Record<string, any> | string;
  accounts?: any[] | string;
  [key: string]: any;
}

/**
 * Checks whether an unknown payload represents a v1 localStorage backup export.
 */
export function isV1Payload(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return false;
  }
  const obj = raw as Record<string, any>;
  return (
    'ss_expenses' in obj ||
    'ss_lendings' in obj ||
    'ss_settings' in obj ||
    'ss_recurring' in obj ||
    'ss_goals' in obj ||
    'ss_chat' in obj ||
    'ss_backups' in obj ||
    'ss_budgets' in obj
  );
}

/**
 * Safely parses a potentially stringified field from v1 localStorage export.
 */
function parseV1Field<T>(value: unknown, fallback: T): T {
  if (!value) return fallback;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return fallback;
    }
  }
  return value as T;
}

/**
 * Migrates a v1 localStorage export into a canonical SpendSense v2 export payload,
 * returning structured warnings, auto-created categories, and unmappable field notices.
 */
export function migrateV1ToV2Detailed(v1: V1LocalStorageExport): DetailedV1MigrationResult {
  const deterministicAnchor = normalizeTimestamp(
    v1.exportedAt ?? v1.exported_at ?? v1.timestamp,
    1700000000000
  );
  const exportTimestamp = normalizeTimestamp(
    v1.exportedAt ?? v1.exported_at ?? v1.timestamp,
    Date.now()
  );
  const occurrenceTracker = new Map<string, number>();
  const warnings: string[] = [];
  const unmappableFields: string[] = [];
  const autoCreatedCategories: string[] = [];
  const ignoredXpFields: string[] = [];

  for (const key of Object.keys(v1)) {
    if (IGNORED_LEGACY_XP_KEYS.has(key)) {
      ignoredXpFields.push(key);
    } else if (!KNOWN_V1_TOP_KEYS.has(key)) {
      unmappableFields.push(key);
    }
  }
  if (ignoredXpFields.length > 0) {
    warnings.push(`Ignored removed XP/rewards fields: ${ignoredXpFields.join(', ')}`);
  }
  if (unmappableFields.length > 0) {
    warnings.push(`Unmappable top-level fields: ${unmappableFields.join(', ')}`);
  }

  // 1. Settings (filter out legacy XP/gamification settings)
  const rawSettings = parseV1Field(v1.ss_settings, {} as Record<string, any>);
  const settings: SettingItem[] = [];
  const xpSettingKeys = new Set(['xp', 'ss_xp', 'level', 'user_level', 'badges', 'rewards', 'confetti']);

  if (Array.isArray(rawSettings)) {
    for (const item of rawSettings) {
      if (item && item.key) {
        const keyStr = String(item.key);
        if (xpSettingKeys.has(keyStr.toLowerCase())) {
          if (!ignoredXpFields.includes(keyStr)) ignoredXpFields.push(keyStr);
          continue;
        }
        settings.push({
          key: keyStr,
          value: typeof item.value === 'object' ? JSON.stringify(item.value) : String(item.value ?? ''),
          updated_at: normalizeTimestamp(item.updated_at || item.updatedAt, deterministicAnchor),
        });
      }
    }
  } else if (typeof rawSettings === 'object' && rawSettings !== null) {
    for (const [key, val] of Object.entries(rawSettings)) {
      if (xpSettingKeys.has(key.toLowerCase())) {
        if (!ignoredXpFields.includes(key)) ignoredXpFields.push(key);
        continue;
      }
      settings.push({
        key,
        value: typeof val === 'object' ? JSON.stringify(val) : String(val ?? ''),
        updated_at: deterministicAnchor,
      });
    }
  }

  // 2. Accounts: Ensure default cash account exists + optional v1 accounts
  const accounts: Account[] = [
    {
      id: 'acc_default_cash',
      name: 'Cash',
      type: 'cash',
      balance: 0,
      currency: '₹',
      is_default: 1,
      created_at: deterministicAnchor,
      updated_at: deterministicAnchor,
    },
  ];
  const rawAccounts = parseV1Field<any[]>(v1.ss_accounts ?? v1.accounts, []);
  if (Array.isArray(rawAccounts)) {
    for (const rawAcc of rawAccounts) {
      if (!rawAcc || typeof rawAcc !== 'object') continue;
      const accName = String(rawAcc.name || 'Account').trim();
      const accId = rawAcc.id
        ? String(rawAcc.id)
        : stableV1Id('v1_acc', `${accName}|${rawAcc.type || 'cash'}`, occurrenceTracker);
      if (accounts.some((a) => a.id === accId)) continue;
      const bal = parseV1Amount(rawAcc.balance) ?? 0;
      const signedBal = typeof rawAcc.balance === 'number' && Number.isFinite(rawAcc.balance)
        ? rawAcc.balance
        : bal;
      accounts.push({
        id: accId,
        name: accName,
        type: String(rawAcc.type || 'bank'),
        balance: signedBal,
        currency: String(rawAcc.currency || '₹'),
        is_default: rawAcc.is_default ? 1 : 0,
        created_at: normalizeTimestamp(rawAcc.created_at ?? rawAcc.createdAt, deterministicAnchor),
        updated_at: normalizeTimestamp(rawAcc.updated_at ?? rawAcc.updatedAt, deterministicAnchor),
      });
    }
  }

  // 3. Categories: Seed default 12 categories (custom categories appended automatically below)
  const categories: Category[] = DEFAULT_CATEGORIES.map((c) => ({
    ...c,
  }));

  // 4. Expenses
  const rawExpenses = parseV1Field<any[]>(v1.ss_expenses, []);
  const expenses: Expense[] = [];
  let skippedExpenses = 0;

  if (Array.isArray(rawExpenses)) {
    for (let i = 0; i < rawExpenses.length; i++) {
      const exp = rawExpenses[i];
      if (!exp || typeof exp !== 'object') {
        skippedExpenses++;
        continue;
      }

      const parsedAmount = parseV1Amount(exp.amount);
      if (parsedAmount === null) {
        skippedExpenses++;
        continue;
      }

      const rawCat = exp.categoryId || exp.category_id || exp.category;
      const categoryId = resolveOrCreateV1CategoryId(rawCat, categories, autoCreatedCategories);
      const date = normalizeTimestamp(exp.date ?? exp.timestamp ?? exp.createdAt, deterministicAnchor);
      const note = exp.note !== undefined && exp.note !== null ? String(exp.note) : null;
      const paymentMode = String(exp.paymentMode || exp.payment_mode || 'cash');
      const isRecurring = exp.isRecurring || exp.is_recurring ? 1 : 0;
      const accountId =
        exp.account_id || exp.accountId
          ? String(exp.account_id || exp.accountId)
          : 'acc_default_cash';
      const id = exp.id
        ? String(exp.id)
        : stableV1Id(
            'v1_exp',
            `${date}|${parsedAmount}|${categoryId}|${note || ''}|${paymentMode}|${accountId}`,
            occurrenceTracker
          );
      const createdAt = normalizeTimestamp(exp.createdAt ?? exp.created_at, date);
      const updatedAt = normalizeTimestamp(exp.updatedAt ?? exp.updated_at, date);

      expenses.push({
        id,
        account_id: accountId,
        category_id: categoryId,
        amount: parsedAmount,
        note,
        date,
        payment_mode: paymentMode,
        is_recurring: isRecurring,
        created_at: createdAt,
        updated_at: updatedAt,
      });
    }
  }
  if (skippedExpenses > 0) {
    warnings.push(`Skipped ${skippedExpenses} ${skippedExpenses === 1 ? 'expense' : 'expenses'} that couldn't be read.`);
  }

  // 5. Lendings, Borrowers & Payments
  const rawLendings = parseV1Field<any[]>(v1.ss_lendings, []);
  const borrowersMap = new Map<string, Borrower>(); // normalized name/phone -> Borrower
  const lendings: Lending[] = [];
  const payments: Payment[] = [];
  let skippedLendings = 0;

  if (Array.isArray(rawLendings)) {
    for (let i = 0; i < rawLendings.length; i++) {
      const rawLen = rawLendings[i];
      if (!rawLen || typeof rawLen !== 'object') {
        skippedLendings++;
        continue;
      }

      const parsedAmount = parseV1Amount(rawLen.amount);
      if (parsedAmount === null) {
        skippedLendings++;
        continue;
      }

      const borrowerName = String(
        rawLen.borrowerName ||
          rawLen.borrower_name ||
          rawLen.name ||
          rawLen.person ||
          rawLen.contact ||
          'Borrower'
      ).trim();
      const phone = rawLen.phone || rawLen.borrowerPhone || rawLen.borrower_phone || null;

      // Deduplicate or create borrower deterministically
      const borrowerKey = `${borrowerName.toLowerCase()}_${phone ? String(phone).trim() : ''}`;
      let borrower = borrowersMap.get(borrowerKey);
      if (!borrower) {
        const borrowerId = rawLen.borrower_id || rawLen.borrowerId || `bor_${fnv1aHex(borrowerKey)}`;
        borrower = {
          id: String(borrowerId),
          name: borrowerName,
          phone: phone ? String(phone) : null,
          email: rawLen.email ? String(rawLen.email) : null,
          notes: rawLen.borrowerNotes || rawLen.notes ? String(rawLen.borrowerNotes || rawLen.notes) : null,
          created_at: normalizeTimestamp(rawLen.created_at ?? rawLen.createdAt, deterministicAnchor),
          updated_at: normalizeTimestamp(rawLen.updated_at ?? rawLen.updatedAt, deterministicAnchor),
        };
        borrowersMap.set(borrowerKey, borrower);
      }

      const rawDir = String(rawLen.type ?? rawLen.direction ?? '').toLowerCase().trim();
      const type: 'lent' | 'borrowed' =
        rawLen.isBorrowed === true ||
        ['borrowed', 'received', 'i_borrowed', 'owe', 'owed_by_me'].includes(rawDir)
          ? 'borrowed'
          : 'lent';
      const dueDate = rawLen.dueDate ?? rawLen.due_date ? normalizeTimestamp(rawLen.dueDate ?? rawLen.due_date) : null;
      const createdAt = normalizeTimestamp(rawLen.createdAt ?? rawLen.created_at ?? rawLen.date, deterministicAnchor);
      const updatedAt = normalizeTimestamp(rawLen.updatedAt ?? rawLen.updated_at, createdAt);
      const note = rawLen.note !== undefined && rawLen.note !== null ? String(rawLen.note) : null;

      const lendingId = rawLen.id
        ? String(rawLen.id)
        : stableV1Id(
            'v1_len',
            `${borrower.id}|${type}|${parsedAmount}|${createdAt}|${note || ''}`,
            occurrenceTracker
          );

      // Process partial/full payments
      let totalPaid = 0;
      const rawPayments = Array.isArray(rawLen.payments) ? rawLen.payments : [];

      for (let pIdx = 0; pIdx < rawPayments.length; pIdx++) {
        const rawPmt = rawPayments[pIdx];
        if (!rawPmt) continue;

        const pmtAmount = parseV1Amount(rawPmt.amount);
        if (pmtAmount === null) continue;
        const pmtDate = normalizeTimestamp(rawPmt.paymentDate ?? rawPmt.payment_date ?? rawPmt.date, createdAt);
        const pmtNote = rawPmt.note !== undefined && rawPmt.note !== null ? String(rawPmt.note) : null;
        const pmtCreatedAt = normalizeTimestamp(rawPmt.created_at ?? rawPmt.createdAt, pmtDate);
        const pmtId = rawPmt.id
          ? String(rawPmt.id)
          : stableV1Id('v1_pmt', `${lendingId}|${pIdx}|${pmtAmount}|${pmtDate}|${pmtNote || ''}`, occurrenceTracker);

        payments.push({
          id: pmtId,
          lending_id: lendingId,
          amount: pmtAmount,
          payment_date: pmtDate,
          note: pmtNote,
          created_at: pmtCreatedAt,
        });

        totalPaid += pmtAmount;
      }

      // Check if v1 used a single paidAmount / returnedAmount field instead of payments array
      const legacyPaidAmount =
        parseV1Amount(rawLen.paidAmount ?? rawLen.paid_amount ?? rawLen.returnedAmount ?? rawLen.returned_amount) ?? 0;
      if (rawPayments.length === 0 && legacyPaidAmount > 0) {
        const pmtId = `pmt_${lendingId}_v1_migrated`;
        const pmtDate = normalizeTimestamp(rawLen.returnedAt ?? rawLen.settledAt ?? rawLen.updated_at, updatedAt);
        payments.push({
          id: pmtId,
          lending_id: lendingId,
          amount: legacyPaidAmount,
          payment_date: pmtDate,
          note: 'Paid back',
          created_at: pmtDate,
        });
        totalPaid += legacyPaidAmount;
      }

      // Determine canonical v2 status: 'settled' | 'pending' | 'overdue'
      let status: 'pending' | 'settled' | 'overdue' = 'pending';
      const rawStatus = String(rawLen.status || '').toLowerCase().trim();

      if (rawStatus === 'returned' || rawStatus === 'settled' || totalPaid >= parsedAmount - 0.005) {
        status = 'settled';
        const remainingToSettle = Math.round((parsedAmount - totalPaid) * 100) / 100;
        if (remainingToSettle > 0.005) {
          const pmtId = `pmt_${lendingId}_settlement`;
          const pmtDate = normalizeTimestamp(rawLen.returnedAt ?? rawLen.settledAt ?? rawLen.updated_at, updatedAt);
          payments.push({
            id: pmtId,
            lending_id: lendingId,
            amount: remainingToSettle,
            payment_date: pmtDate,
            note: 'Paid back',
            created_at: pmtDate,
          });
          totalPaid += remainingToSettle;
        }
      } else if (rawStatus === 'overdue') {
        status = 'overdue';
      } else if (rawStatus === 'pending') {
        status = 'pending';
      } else if (dueDate && dueDate < exportTimestamp && totalPaid < parsedAmount) {
        status = 'overdue';
      } else {
        status = 'pending';
      }

      lendings.push({
        id: lendingId,
        borrower_id: borrower.id,
        amount: parsedAmount,
        type,
        due_date: dueDate,
        status,
        note,
        created_at: createdAt,
        updated_at: updatedAt,
      });
    }
  }
  if (skippedLendings > 0) {
    warnings.push(`Skipped ${skippedLendings} ${skippedLendings === 1 ? 'loan' : 'loans'} that couldn't be read.`);
  }

  const borrowers = Array.from(borrowersMap.values());

  // 6. Recurring
  const rawRecurring = parseV1Field<any[]>(v1.ss_recurring, []);
  const recurring: RecurringTransaction[] = [];

  if (Array.isArray(rawRecurring)) {
    for (let i = 0; i < rawRecurring.length; i++) {
      const rawRec = rawRecurring[i];
      if (!rawRec) continue;

      const amount = parseV1Amount(rawRec.amount) ?? 0;
      const categoryId = resolveOrCreateV1CategoryId(
        rawRec.categoryId || rawRec.category_id || rawRec.category,
        categories,
        autoCreatedCategories
      );
      const frequency = ['daily', 'weekly', 'monthly', 'yearly'].includes(rawRec.frequency)
        ? rawRec.frequency
        : 'monthly';
      const nextDueDate = normalizeTimestamp(rawRec.nextDueDate ?? rawRec.next_due_date, deterministicAnchor);
      const isActive = rawRec.isActive !== undefined ? (rawRec.isActive ? 1 : 0) : rawRec.is_active ? 1 : 0;
      const note = rawRec.note !== undefined && rawRec.note !== null ? String(rawRec.note) : null;
      const createdAt = normalizeTimestamp(rawRec.createdAt ?? rawRec.created_at, deterministicAnchor);
      const id = rawRec.id
        ? String(rawRec.id)
        : stableV1Id('v1_rec', `${amount}|${categoryId}|${frequency}|${note || ''}`, occurrenceTracker);

      recurring.push({
        id,
        account_id: 'acc_default_cash',
        category_id: categoryId,
        amount,
        frequency,
        next_due_date: nextDueDate,
        is_active: isActive,
        note,
        created_at: createdAt,
      });
    }
  }

  // 7. Goals
  const rawGoals = parseV1Field<any[]>(v1.ss_goals, []);
  const goals: Goal[] = [];

  if (Array.isArray(rawGoals)) {
    for (let i = 0; i < rawGoals.length; i++) {
      const rawG = rawGoals[i];
      if (!rawG) continue;

      const name = String(rawG.name || rawG.title || `Goal ${i + 1}`);
      const targetAmount = parseV1Amount(rawG.targetAmount ?? rawG.target_amount) ?? 0;
      const currentAmount = parseV1Amount(rawG.currentAmount ?? rawG.current_amount) ?? 0;
      const deadline = rawG.deadline ? normalizeTimestamp(rawG.deadline) : null;
      const color = String(rawG.color || '#3B82F6');
      const icon = String(rawG.icon || rawG.emoji || 'Target');
      const status: 'active' | 'achieved' | 'cancelled' =
        rawG.status === 'achieved' || rawG.isCompleted || rawG.is_completed || (targetAmount > 0 && currentAmount >= targetAmount)
          ? 'achieved'
          : rawG.status === 'cancelled'
          ? 'cancelled'
          : 'active';
      const createdAt = normalizeTimestamp(rawG.createdAt ?? rawG.created_at, deterministicAnchor);
      const id = rawG.id
        ? String(rawG.id)
        : stableV1Id('v1_goal', `${name}|${targetAmount}|${createdAt}`, occurrenceTracker);

      goals.push({
        id,
        name,
        target_amount: targetAmount,
        current_amount: currentAmount,
        deadline,
        color,
        icon,
        status,
        created_at: createdAt,
      });
    }
  }

  // 8. Chat
  const rawChat = parseV1Field<any[]>(v1.ss_chat, []);
  const chat: ChatMessage[] = [];

  if (Array.isArray(rawChat)) {
    for (let i = 0; i < rawChat.length; i++) {
      const rawC = rawChat[i];
      if (!rawC) continue;

      const role: 'user' | 'assistant' | 'system' =
        rawC.role === 'assistant' ? 'assistant' : rawC.role === 'system' ? 'system' : 'user';
      const content = String(rawC.content || rawC.text || rawC.message || '');
      const metadata = rawC.metadata ? (typeof rawC.metadata === 'object' ? JSON.stringify(rawC.metadata) : String(rawC.metadata)) : null;
      const createdAt = normalizeTimestamp(rawC.timestamp ?? rawC.created_at ?? rawC.createdAt, deterministicAnchor);
      const id = rawC.id
        ? String(rawC.id)
        : stableV1Id('v1_chat', `${role}|${createdAt}|${content}`, occurrenceTracker);

      chat.push({
        id,
        role,
        content,
        metadata,
        created_at: createdAt,
      });
    }
  }

  // 9. Budgets (optional legacy ss_budgets / budgets / category_budgets array or map)
  const rawBudgets = parseV1Field<any>(v1.ss_budgets ?? v1.budgets ?? v1.category_budgets, []);
  const budgets: CategoryBudget[] = [];
  const pushBudget = (catRaw: unknown, limitRaw: unknown, periodRaw: unknown, rawItem?: any) => {
    const limit = parseV1Amount(limitRaw);
    if (limit === null || limit <= 0) return;
    const categoryId = resolveOrCreateV1CategoryId(
      catRaw ? String(catRaw) : 'cat_other',
      categories,
      autoCreatedCategories
    );
    const period: 'monthly' | 'weekly' = periodRaw === 'weekly' ? 'weekly' : 'monthly';
    const createdAt = normalizeTimestamp(rawItem?.created_at ?? rawItem?.createdAt, deterministicAnchor);
    const updatedAt = normalizeTimestamp(rawItem?.updated_at ?? rawItem?.updatedAt, createdAt);
    const id = rawItem?.id
      ? String(rawItem.id)
      : stableV1Id('v1_bgt', `${categoryId}|${period}`, occurrenceTracker);
    budgets.push({
      id,
      category_id: categoryId,
      period,
      limit,
      created_at: createdAt,
      updated_at: updatedAt,
    });
  };

  if (Array.isArray(rawBudgets)) {
    for (const item of rawBudgets) {
      if (!item || typeof item !== 'object') continue;
      pushBudget(item.category_id ?? item.categoryId ?? item.category, item.limit ?? item.amount, item.period, item);
    }
  } else if (rawBudgets && typeof rawBudgets === 'object') {
    for (const [catKey, val] of Object.entries(rawBudgets)) {
      if (val && typeof val === 'object') {
        pushBudget(catKey, (val as any).limit ?? (val as any).amount, (val as any).period, val);
      } else {
        pushBudget(catKey, val, 'monthly');
      }
    }
  }

  if (autoCreatedCategories.length > 0) {
    warnings.push(`Auto-created ${autoCreatedCategories.length} missing categories: ${autoCreatedCategories.join(', ')}`);
  }

  const totalRecords =
    settings.length +
    accounts.length +
    categories.length +
    expenses.length +
    borrowers.length +
    lendings.length +
    payments.length +
    recurring.length +
    goals.length +
    chat.length +
    budgets.length;

  const payload: SpendSenseExportPayload = {
    version: 2,
    app: 'SpendSense',
    signature: 'SPENDSENSE_V2_BACKUP',
    exportedAt: exportTimestamp,
    metadata: {
      version: 2,
      appName: 'Sovane v2 (Migrated from v1)',
      exportTimestamp,
      totalRecords,
      recordCounts: {
        settings: settings.length,
        accounts: accounts.length,
        categories: categories.length,
        expenses: expenses.length,
        receipts: 0,
        borrowers: borrowers.length,
        lendings: lendings.length,
        payments: payments.length,
        recurring: recurring.length,
        goals: goals.length,
        chat: chat.length,
        budgets: budgets.length,
      },
    },
    data: {
      settings,
      accounts,
      categories,
      expenses,
      receipts: [],
      borrowers,
      lendings,
      payments,
      recurring,
      goals,
      chat,
      budgets,
    },
    receiptRefs: [],
    attachments: {
      receipts: [],
    },
  };

  return {
    payload,
    warnings,
    unmappableFields,
    autoCreatedCategories,
  };
}

export function migrateV1ToV2(v1: V1LocalStorageExport): SpendSenseExportPayload {
  return migrateV1ToV2Detailed(v1).payload;
}

/**
 * Imports a v1 localStorage export directly into the active SQLite database.
 */
export async function importV1Data(v1PayloadOrJson: unknown): Promise<ImportResult> {
  let v1Object: V1LocalStorageExport;

  if (typeof v1PayloadOrJson === 'string') {
    try {
      v1Object = JSON.parse(v1PayloadOrJson);
    } catch {
      throw new Error("Couldn't parse v1 migration payload: Invalid JSON format.");
    }
  } else if (v1PayloadOrJson && typeof v1PayloadOrJson === 'object') {
    v1Object = v1PayloadOrJson as V1LocalStorageExport;
  } else {
    throw new Error('Invalid v1 migration payload: Must be a JSON string or object.');
  }

  if (!isV1Payload(v1Object)) {
    throw new Error('Payload does not contain valid SpendSense v1 localStorage keys.');
  }

  const v2Payload = migrateV1ToV2(v1Object);
  const { restoredCount } = await mergeImportData(v2Payload);

  return {
    success: true,
    importedAt: Date.now(),
    summary: {
      version: 2,
      exportedAt: v2Payload.exportedAt,
      totalRecords: v2Payload.metadata.totalRecords,
      settingsCount: v2Payload.data.settings.length,
      accountsCount: v2Payload.data.accounts.length,
      categoriesCount: v2Payload.data.categories.length,
      expensesCount: v2Payload.data.expenses.length,
      receiptsCount: v2Payload.data.receipts.length,
      borrowersCount: v2Payload.data.borrowers.length,
      lendingsCount: v2Payload.data.lendings.length,
      paymentsCount: v2Payload.data.payments.length,
      recurringCount: v2Payload.data.recurring.length,
      goalsCount: v2Payload.data.goals.length,
      chatCount: v2Payload.data.chat.length,
      attachmentsCount: 0,
      receiptRefsCount: 0,
    },
    restoredReceiptsCount: restoredCount,
  };
}
