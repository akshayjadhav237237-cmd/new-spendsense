/**
 * SpendSense v2 - Recap Feature Types & Interfaces
 * Safe-to-Spend & Weekly Recap Engine Types
 */

export type SafeToSpendStatus = 'comfortable' | 'tight' | 'exceeded';

export interface SafeToSpendInput {
  /**
   * Monthly budget limit in currency units (e.g., 25000).
   * If null, undefined, or not set, the engine falls back to 30-day average daily spend.
   */
  monthlyBudget?: number | null;

  /**
   * Total expenses spent so far in the current month.
   */
  spentSoFar: number;

  /**
   * Sum of pending recurring payments due in the current month.
   */
  pendingRecurringDueThisMonth?: number;

  /**
   * Reference date for the calculation (defaults to current system date).
   */
  currentDate?: Date | string | number;

  /**
   * Pre-aggregated total spend over the past 30 days (for no-budget fallback).
   */
  past30DaysSpend?: number;

  /**
   * Raw expenses from the past 30 days (alternative to past30DaysSpend).
   */
  past30DaysExpenses?: Array<{
    amount: number;
    date: Date | string | number;
    category_type?: string;
  }>;

  /**
   * Direct average daily spend override if pre-computed.
   */
  averageDailySpendFallback?: number;
}

export interface SafeToSpendResult {
  /**
   * Max allowable spend today without breaking the monthly budget:
   * max(0, (monthly_budget - spent_so_far - pending_recurring_due_this_month) / days_remaining_in_month)
   * Or 30-day average if no budget set.
   */
  safeToSpendToday: number;

  /**
   * Days remaining in current month including today.
   */
  daysRemainingInMonth: number;

  /**
   * Total number of days in the current month (28, 29, 30, or 31).
   */
  totalDaysInMonth: number;

  /**
   * Current day of month (1-31).
   */
  currentDayOfMonth: number;

  /**
   * Health status of spending pace.
   */
  status: SafeToSpendStatus;

  /**
   * Human readable status label ('Comfortable' | 'Tight' | 'Exceeded').
   */
  statusLabel: 'Comfortable' | 'Tight' | 'Exceeded' | 'No budget set';

  /**
   * Monthly budget configured, or null if no budget is set.
   */
  monthlyBudget: number | null;

  /**
   * Whether a positive budget was configured by the user.
   */
  isBudgetSet: boolean;

  /**
   * Total expenses recorded so far this month.
   */
  spentSoFar: number;

  /**
   * Pending recurring amount deducted from available budget.
   */
  pendingRecurringDueThisMonth: number;

  /**
   * Remaining budget for the month: (monthlyBudget - spentSoFar - pendingRecurring).
   */
  remainingBudget: number;

  /**
   * Ideal baseline daily budget: monthlyBudget / totalDaysInMonth.
   */
  idealDailyBudget: number;

  /**
   * If no budget is set, the 30-day historical daily spend used as guideline.
   */
  averageDailySpendGuideline?: number;
}

export interface RecapCategorySpend {
  name: string;
  amount: number;
  percentage: number;
  count: number;
  icon?: string;
  color?: string;
}

export interface RecapBestDay {
  date: string; // YYYY-MM-DD
  dayName: string; // e.g. "Tuesday"
  shortDay: string; // e.g. "Tue"
  amount: number;
  isZeroSpend: boolean;
}

export interface RecapDailyItem {
  date: string;
  dayName: string;
  shortDay: string;
  amount: number;
  isBestDay: boolean;
  isZeroSpend: boolean;
  isToday: boolean;
}

export interface WeeklyRecapInput {
  /**
   * List of expense records to evaluate.
   */
  expenses: Array<{
    id?: string;
    amount: number;
    date: Date | string | number;
    category_name?: string;
    category_id?: string;
    category_icon?: string;
    category_color?: string;
    category_type?: string;
  }>;

  /**
   * Reference date for the week (defaults to today).
   */
  referenceDate?: Date | string | number;

  /**
   * Calculation window:
   * - 'rolling7Days': Past 7 days [T-6 .. T] vs [T-13 .. T-7]
   * - 'calendarWeek': Current week Monday–Sunday vs previous week Monday–Sunday
   * Defaults to 'rolling7Days'.
   */
  windowType?: 'rolling7Days' | 'calendarWeek';

  /**
   * Optional pre-computed streak count. If omitted, computed from expense dates.
   */
  customStreak?: number;
}

export interface WeeklyRecapResult {
  /**
   * Start date of the analyzed week (YYYY-MM-DD).
   */
  startDate: string;

  /**
   * End date of the analyzed week (YYYY-MM-DD).
   */
  endDate: string;

  /**
   * Formatted date range label (e.g. "15 Nov – 21 Nov 2026").
   */
  dateRangeFormatted: string;

  /**
   * Total money spent in the current week window.
   */
  thisWeekTotal: number;

  /**
   * Total money spent in the previous week window.
   */
  lastWeekTotal: number;

  /**
   * Percentage change from last week to this week (+24.5, -12.0, etc.).
   */
  percentageChange: number;

  /**
   * Spend direction compared to last week:
   * - 'up': spent more this week
   * - 'down': spent less this week (savings win!)
   * - 'flat': no change
   */
  direction: 'up' | 'down' | 'flat';

  /**
   * Absolute change in spend (thisWeekTotal - lastWeekTotal).
   */
  changeAmount: number;

  /**
   * Category where the highest spend occurred this week.
   */
  topCategory: RecapCategorySpend | null;

  /**
   * The day of the week with the lowest spend (or zero spend).
   */
  bestDay: RecapBestDay;

  /**
   * Number of consecutive days the user has recorded expenses.
   */
  streakCount: number;

  /**
   * Day-by-day spend breakdown for the 7 days of the week.
   */
  dailyBreakdown: RecapDailyItem[];

  /**
   * Total number of transactions logged this week.
   */
  totalTransactionsThisWeek: number;

  /**
   * Average daily expenditure during this week.
   */
  averageDailySpendThisWeek: number;
}

export interface RecapShareOptions {
  /**
   * Custom title or user name displayed on share graphic.
   */
  userName?: string;
  /**
   * Currency symbol (defaults to ₹).
   */
  currencySymbol?: string;
}

export interface RecapShareResult {
  success: boolean;
  method: 'capacitor' | 'navigator' | 'download' | 'saved' | 'clipboard' | 'none';
  dataUrl?: string;
  error?: string;
}
