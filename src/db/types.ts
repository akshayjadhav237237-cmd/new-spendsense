/**
 * SpendSense v2 - Database Types
 */

export type AccountType = 'cash' | 'bank' | 'wallet' | 'credit';

export interface Account {
  id: string;
  name: string;
  type: AccountType | string;
  balance: number;
  currency: string;
  is_default: number; // 0 or 1
  created_at: number;
  updated_at: number;
}

export interface CreateAccountInput {
  id?: string;
  name: string;
  type?: AccountType | string;
  balance?: number;
  currency?: string;
  is_default?: number | boolean;
  created_at?: number;
  updated_at?: number;
}

export interface UpdateAccountInput {
  id: string;
  name?: string;
  type?: AccountType | string;
  balance?: number;
  currency?: string;
  is_default?: number | boolean;
  updated_at?: number;
}

export type CategoryType = 'expense' | 'income';

export interface Category {
  id: string;
  name: string;
  icon: string;
  color: string;
  type: CategoryType | string;
  is_default: number; // 0 or 1
  sort_order: number;
}

export interface CreateCategoryInput {
  id?: string;
  name: string;
  icon: string;
  color: string;
  type?: CategoryType | string;
  is_default?: number | boolean;
  sort_order?: number;
}

export interface UpdateCategoryInput {
  id: string;
  name?: string;
  icon?: string;
  color?: string;
  type?: CategoryType | string;
  is_default?: number | boolean;
  sort_order?: number;
}

export type PaymentMode = 'upi' | 'cash' | 'card' | 'netbanking' | string;

export interface Expense {
  id: string;
  account_id: string;
  category_id: string;
  amount: number;
  note: string | null;
  date: number;
  payment_mode: PaymentMode;
  is_recurring: number; // 0 or 1
  created_at: number;
  updated_at: number;
}

export interface ExpenseWithDetails extends Expense {
  category_name?: string;
  category_icon?: string;
  category_color?: string;
  category_type?: string;
  account_name?: string;
  account_type?: string;
  receipt_count?: number;
  split_count?: number;
  /** The user's own share when the expense is split; null otherwise. */
  my_share?: number | null;
}

export interface CreateExpenseInput {
  id?: string;
  account_id: string;
  category_id: string;
  amount: number;
  note?: string | null;
  date?: number;
  payment_mode?: PaymentMode;
  is_recurring?: number | boolean;
  created_at?: number;
  updated_at?: number;
}

export interface UpdateExpenseInput {
  id: string;
  account_id?: string;
  category_id?: string;
  amount?: number;
  note?: string | null;
  date?: number;
  payment_mode?: PaymentMode;
  is_recurring?: number | boolean;
  updated_at?: number;
}

export interface ExpenseFilters {
  startDate?: number;
  endDate?: number;
  categoryId?: string;
  accountId?: string;
  paymentMode?: string;
  isRecurring?: boolean;
  query?: string;
  limit?: number;
  offset?: number;
}

export interface CategoryMonthlyStat {
  categoryId: string;
  categoryName: string;
  categoryIcon: string;
  categoryColor: string;
  total: number;
  count: number;
}

export interface MonthlyStats {
  total: number;
  count: number;
  byCategory: CategoryMonthlyStat[];
}

export interface Receipt {
  id: string;
  expense_id: string;
  file_path: string;
  mime_type: string;
  file_size: number;
  created_at: number;
}

export interface CreateReceiptInput {
  id?: string;
  expense_id: string;
  file_path: string;
  mime_type: string;
  file_size: number;
  created_at?: number;
}

export interface Borrower {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  notes: string | null;
  created_at: number;
  updated_at: number;
}

export interface CreateBorrowerInput {
  id?: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
  created_at?: number;
  updated_at?: number;
}

export interface UpdateBorrowerInput {
  id: string;
  name?: string;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
  updated_at?: number;
}

export type LendingType = 'lent' | 'borrowed';

/**
 * Canonical Database Status Enum
 * DB always stores 'pending', 'settled', or 'overdue'.
 */
export const LENDING_DB_STATUS = {
  PENDING: 'pending',
  SETTLED: 'settled',
  OVERDUE: 'overdue',
} as const;

export type LendingDbStatus = (typeof LENDING_DB_STATUS)[keyof typeof LENDING_DB_STATUS];

/**
 * Backwards compatibility alias for LendingDbStatus.
 */
export type LendingStatus = LendingDbStatus;

/**
 * Canonical UI Display Status Enum
 * UI presentation uses 'pending', 'partial', 'returned', or 'overdue'.
 */
export const LENDING_UI_STATUS = {
  PENDING: 'pending',
  PARTIAL: 'partial',
  RETURNED: 'returned',
  OVERDUE: 'overdue',
} as const;

export type LendingUiStatus = (typeof LENDING_UI_STATUS)[keyof typeof LENDING_UI_STATUS];

/**
 * Checks whether a lending status or record is considered settled / returned.
 * Returns true if status is 'settled' (DB) or 'returned' (UI),
 * or if passed a lending record whose remaining balance <= 0.
 */
export function isLendingSettled(
  status: string | undefined
): boolean;
export function isLendingSettled(
  lending: { status?: string; remaining_amount?: number; amount?: number; total_paid?: number }
): boolean;
export function isLendingSettled(
  statusOrLending:
    | string
    | undefined
    | null
    | { status?: string; remaining_amount?: number; amount?: number; total_paid?: number }
): boolean {
  if (!statusOrLending) return false;
  if (typeof statusOrLending === 'string') {
    return (
      statusOrLending === LENDING_DB_STATUS.SETTLED ||
      statusOrLending === LENDING_UI_STATUS.RETURNED
    );
  }
  if (
    statusOrLending.status === LENDING_DB_STATUS.SETTLED ||
    statusOrLending.status === LENDING_UI_STATUS.RETURNED
  ) {
    return true;
  }
  if (statusOrLending.remaining_amount !== undefined) {
    return statusOrLending.remaining_amount <= 0;
  }
  if (
    statusOrLending.amount !== undefined &&
    statusOrLending.total_paid !== undefined &&
    statusOrLending.amount > 0
  ) {
    return statusOrLending.total_paid >= statusOrLending.amount;
  }
  return false;
}

/**
 * Computes canonical UI display status based on database status and repayment progress.
 */
export function getLendingUiStatus(lending: {
  status: string;
  remaining_amount?: number;
  amount: number;
  total_paid?: number;
  due_date?: number | null;
}): LendingUiStatus {
  if (isLendingSettled(lending.status)) {
    return LENDING_UI_STATUS.RETURNED;
  }

  const remaining =
    lending.remaining_amount !== undefined
      ? lending.remaining_amount
      : Math.max(0, lending.amount - (lending.total_paid || 0));

  if (remaining <= 0 && lending.amount > 0) {
    return LENDING_UI_STATUS.RETURNED;
  }

  if (lending.status === LENDING_DB_STATUS.OVERDUE) {
    return LENDING_UI_STATUS.OVERDUE;
  }

  const paid = lending.total_paid || (lending.amount - remaining);
  if (paid > 0 && remaining > 0) {
    return LENDING_UI_STATUS.PARTIAL;
  }

  return LENDING_UI_STATUS.PENDING;
}

/**
 * Maps a canonical UI display status to human-readable label.
 * maps 'returned' -> 'Returned', 'partial' -> 'Partial', 'pending' -> 'Pending', 'overdue' -> 'Overdue'
 */
export function formatLendingStatusLabel(uiStatus: LendingUiStatus): string {
  switch (uiStatus) {
    case LENDING_UI_STATUS.RETURNED:
      return 'Returned';
    case LENDING_UI_STATUS.PARTIAL:
      return 'Partial';
    case LENDING_UI_STATUS.OVERDUE:
      return 'Overdue';
    case LENDING_UI_STATUS.PENDING:
    default:
      return 'Pending';
  }
}

/**
 * Bidirectional Mapping: UI Status -> DB Status
 * ('returned' -> 'settled', 'partial' -> 'pending', 'pending' -> 'pending', 'overdue' -> 'overdue')
 */
export function mapUiStatusToDbStatus(uiStatus: LendingUiStatus): LendingDbStatus {
  switch (uiStatus) {
    case LENDING_UI_STATUS.RETURNED:
      return LENDING_DB_STATUS.SETTLED;
    case LENDING_UI_STATUS.OVERDUE:
      return LENDING_DB_STATUS.OVERDUE;
    case LENDING_UI_STATUS.PARTIAL:
    case LENDING_UI_STATUS.PENDING:
    default:
      return LENDING_DB_STATUS.PENDING;
  }
}

/**
 * Bidirectional Mapping: DB Status -> UI Status
 * ('settled' -> 'returned', 'overdue' -> 'overdue', 'pending' -> 'pending')
 */
export function mapDbStatusToUiStatus(dbStatus: LendingDbStatus): LendingUiStatus {
  switch (dbStatus) {
    case LENDING_DB_STATUS.SETTLED:
      return LENDING_UI_STATUS.RETURNED;
    case LENDING_DB_STATUS.OVERDUE:
      return LENDING_UI_STATUS.OVERDUE;
    case LENDING_DB_STATUS.PENDING:
    default:
      return LENDING_UI_STATUS.PENDING;
  }
}

export interface Lending {
  id: string;
  borrower_id: string;
  amount: number;
  type: LendingType;
  due_date: number | null;
  status: LendingStatus;
  note: string | null;
  created_at: number;
  updated_at: number;
}

export interface LendingWithDetails extends Lending {
  borrower_name?: string;
  borrower_phone?: string | null;
  borrower_email?: string | null;
  total_paid?: number;
  remaining_amount?: number;
}

export interface CreateLendingInput {
  id?: string;
  borrower_id: string;
  amount: number;
  type: LendingType;
  due_date?: number | null;
  status?: LendingStatus;
  note?: string | null;
  created_at?: number;
  updated_at?: number;
}

export interface UpdateLendingInput {
  id: string;
  borrower_id?: string;
  amount?: number;
  type?: LendingType;
  due_date?: number | null;
  status?: LendingStatus;
  note?: string | null;
  updated_at?: number;
}

export interface LendingSummary {
  totalLent: number;
  totalBorrowed: number;
  pendingLent: number;
  pendingBorrowed: number;
}

export interface Payment {
  id: string;
  lending_id: string;
  amount: number;
  payment_date: number;
  note: string | null;
  created_at: number;
}

export interface CreatePaymentInput {
  id?: string;
  lending_id: string;
  amount: number;
  payment_date?: number;
  note?: string | null;
  created_at?: number;
}

export type RecurringFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface RecurringTransaction {
  id: string;
  account_id: string;
  category_id: string;
  amount: number;
  frequency: RecurringFrequency;
  next_due_date: number;
  is_active: number; // 0 or 1
  note: string | null;
  created_at: number;
}

export interface CreateRecurringInput {
  id?: string;
  account_id: string;
  category_id: string;
  amount: number;
  frequency: RecurringFrequency;
  next_due_date: number;
  is_active?: number | boolean;
  note?: string | null;
  created_at?: number;
}

export interface UpdateRecurringInput {
  id: string;
  account_id?: string;
  category_id?: string;
  amount?: number;
  frequency?: RecurringFrequency;
  next_due_date?: number;
  is_active?: number | boolean;
  note?: string | null;
}

export type GoalStatus = 'active' | 'achieved' | 'cancelled';

export interface Goal {
  id: string;
  name: string;
  target_amount: number;
  current_amount: number;
  deadline: number | null;
  color: string | null;
  icon: string | null;
  status: GoalStatus;
  created_at: number;
}

export interface CreateGoalInput {
  id?: string;
  name: string;
  target_amount: number;
  current_amount?: number;
  deadline?: number | null;
  color?: string | null;
  icon?: string | null;
  status?: GoalStatus;
  created_at?: number;
}

export interface UpdateGoalInput {
  id: string;
  name?: string;
  target_amount?: number;
  current_amount?: number;
  deadline?: number | null;
  color?: string | null;
  icon?: string | null;
  status?: GoalStatus;
}

export type ChatRole = 'user' | 'assistant' | 'system';

export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  metadata: string | null;
  created_at: number;
}

export interface BackupRecord {
  id: string;
  file_path: string;
  size: number;
  record_count: number;
  status: string;
  created_at: number;
}

export interface CreateBackupInput {
  id?: string;
  file_path: string;
  size: number;
  record_count: number;
  status?: string;
  created_at?: number;
}

export interface SettingItem {
  key: string;
  value: string;
  updated_at: number;
}

export interface MigrationRecord {
  id: number;
  version: number;
  name: string;
  applied_at: number;
}


// ==========================================
// Wave 2 Types
// ==========================================

export type SmsStatus = 'pending' | 'approved' | 'rejected' | 'auto_added';
export type SmsDirection = 'debit' | 'credit';
export type SmsLinkedType = 'expense' | 'lending' | 'payment';

export interface SmsInboxItem {
  id: string;
  sms_id: string | null;
  sender: string;
  body_hash: string;
  amount: number;
  merchant: string | null;
  direction: SmsDirection;
  parsed_at: number;
  status: SmsStatus;
  raw_body?: string | null;
  account_last4?: string | null;
  linked_type?: SmsLinkedType | null;
  linked_id?: string | null;
}

export interface MerchantMapItem {
  token: string;
  category_id: string;
  hits: number;
  last_used: number;
}

export interface ReminderRule {
  id: string;
  lending_id: string;
  enabled: number; // 0 or 1
  weekday: number; // 1-7
  time_hhmm: string;
  last_sent_at: number | null;
  consent_confirmed: number; // 0 or 1
}

export interface ReminderLog {
  id: string;
  lending_id: string;
  sent_at: number;
  status: 'sent' | 'failed' | 'delivered';
  message: string;
}

export interface CategoryBudget {
  id: string;
  category_id: string;
  period: 'monthly' | 'weekly';
  limit: number;
  created_at: number;
  updated_at: number;
}

export interface StreakState {
  id: string;
  xp: number;
  level: number;
  badges_json: string;
  last_log_date: string | null;
  updated_at: number;
}

export type SplitMode = 'equal' | 'custom' | 'percentage' | 'shares';

export interface SplitGroup {
  id: string;
  expense_id: string;
  total: number;
  mode: SplitMode;
  created_at: number;
}

export interface SplitShare {
  id: string;
  group_id: string;
  borrower_id: string;
  share: number;
  lending_id: string | null;
  created_at: number;
}

export type SubscriptionStatus = 'active' | 'paused' | 'cancelled' | 'dismissed';

export interface Subscription {
  id: string;
  merchant: string;
  amount: number;
  interval_days: number;
  next_due: number;
  status: SubscriptionStatus;
  category_id: string | null;
  created_at: number;
  updated_at: number;
}

export interface QuickAddQueueMeta {
  id: string;
  imported_at: number;
  item_count: number;
}
