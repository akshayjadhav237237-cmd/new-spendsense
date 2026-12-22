/**
 * SpendSense v2 - Recap Engine
 * Pure math & business logic for Safe-to-Spend and Weekly Recap computations.
 */

import { spentAmount } from '@/core/format/spent';
import { countOccurrences } from '../recurring/recurringCatchUp';
import type { RecurringTransaction } from '../../db/types';
import type {
  SafeToSpendInput,
  SafeToSpendResult,
  SafeToSpendStatus,
  WeeklyRecapInput,
  WeeklyRecapResult,
  RecapCategorySpend,
  RecapBestDay,
  RecapDailyItem,
} from './types';

export const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const FULL_DAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

/**
 * Checks if a given year is a leap year in the Gregorian calendar.
 */
export function isLeapYear(year: number): boolean {
  if (!Number.isFinite(year)) return false;
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Returns the exact total number of days in a given month.
 * @param year e.g. 2024
 * @param monthIndex 0-indexed month (0 = Jan, 1 = Feb, ..., 11 = Dec)
 */
export function getDaysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

/**
 * Normalizes any date input into a clean JavaScript Date object.
 */
export function normalizeDate(input?: Date | string | number | null): Date {
  if (!input) return new Date();
  if (input instanceof Date) {
    return isNaN(input.getTime()) ? new Date() : new Date(input.getTime());
  }
  if (typeof input === 'string') {
    // Check if format is YYYY-MM-DD to avoid timezone shifting
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.trim());
    if (match) {
      const year = parseInt(match[1], 10);
      const month = parseInt(match[2], 10) - 1;
      const day = parseInt(match[3], 10);
      return new Date(year, month, day);
    }
  }
  const d = new Date(input);
  return isNaN(d.getTime()) ? new Date() : d;
}

/**
 * Formats a date object to local "YYYY-MM-DD".
 */
export function formatLocalDateString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Calculates the number of days remaining in the month including the given day.
 * On the last day of the month, daysRemaining is 1.
 */
export function getDaysRemainingInMonth(currentDateInput?: Date | string | number | null): {
  daysRemaining: number;
  totalDays: number;
  dayOfMonth: number;
  isLeap: boolean;
} {
  const date = normalizeDate(currentDateInput);
  const year = date.getFullYear();
  const month = date.getMonth();
  const dayOfMonth = date.getDate();
  const totalDays = getDaysInMonth(year, month);
  const isLeap = isLeapYear(year);

  // Including today: if month has 31 days and today is 1st, remaining = 31 - 1 + 1 = 31.
  // If today is 31st, remaining = 31 - 31 + 1 = 1.
  const daysRemaining = Math.max(1, totalDays - dayOfMonth + 1);

  return {
    daysRemaining,
    totalDays,
    dayOfMonth,
    isLeap,
  };
}

/**
 * Safe-to-Spend Today Formula:
 * safe_to_spend_today = max(0, (monthly_budget - spent_so_far - pending_recurring_due_this_month) / days_remaining_in_month)
 *
 * If no budget is set, uses average daily spend from past 30 days as a safe guideline.
 */
export function calculateSafeToSpend(input: SafeToSpendInput): SafeToSpendResult {
  const {
    monthlyBudget,
    spentSoFar,
    pendingRecurringDueThisMonth = 0,
    currentDate,
    past30DaysSpend,
    past30DaysExpenses,
    averageDailySpendFallback,
  } = input;

  const { daysRemaining, totalDays, dayOfMonth } = getDaysRemainingInMonth(currentDate);

  const safeSpent = Math.max(0, spentSoFar || 0);
  const safePending = Math.max(0, pendingRecurringDueThisMonth || 0);

  // Determine if a positive budget is explicitly set
  const isBudgetSet = typeof monthlyBudget === 'number' && monthlyBudget > 0;

  let safeToSpendToday = 0;
  let remainingBudget = 0;
  let idealDailyBudget = 0;
  let averageDailySpendGuideline: number | undefined;
  let status: SafeToSpendStatus = 'comfortable';
  let statusLabel: SafeToSpendResult['statusLabel'] = 'Comfortable';

  if (isBudgetSet) {
    const budgetVal = monthlyBudget;
    idealDailyBudget = totalDays > 0 ? budgetVal / totalDays : 0;
    remainingBudget = budgetVal - safeSpent - safePending;

    if (remainingBudget <= 0) {
      // Budget already exceeded or completely drained by pending recurring
      safeToSpendToday = 0;
      status = 'exceeded';
      statusLabel = 'Exceeded';
    } else {
      // Standard Formula: max(0, remaining / daysRemaining)
      const rawDailyAllowance = remainingBudget / daysRemaining;
      safeToSpendToday = Math.max(0, Math.round(rawDailyAllowance * 100) / 100);

      // Status indicator:
      // If remaining pace is at least 75% of ideal baseline -> Comfortable
      // If remaining pace is below 75% but > 0 -> Tight
      // If 0 or negative -> Exceeded
      if (safeToSpendToday >= idealDailyBudget * 0.75) {
        status = 'comfortable';
        statusLabel = 'Comfortable';
      } else if (safeToSpendToday > 0) {
        status = 'tight';
        statusLabel = 'Tight';
      } else {
        status = 'exceeded';
        statusLabel = 'Exceeded';
      }
    }
  } else {
    // NO BUDGET SET:
    // Use average daily spend from past 30 days as a safe guideline.
    let historical30DaysSum = 0;

    if (typeof past30DaysSpend === 'number' && past30DaysSpend >= 0) {
      historical30DaysSum = past30DaysSpend;
    } else if (past30DaysExpenses && past30DaysExpenses.length > 0) {
      historical30DaysSum = past30DaysExpenses.reduce((sum, item) => {
        if (item.category_type === 'income') return sum;
        return sum + Math.max(0, spentAmount(item));
      }, 0);
    } else if (typeof averageDailySpendFallback === 'number') {
      historical30DaysSum = averageDailySpendFallback * 30;
    }

    const avgDaily = historical30DaysSum > 0 ? historical30DaysSum / 30 : 0;
    averageDailySpendGuideline = Math.round(avgDaily * 100) / 100;
    safeToSpendToday = Math.max(0, averageDailySpendGuideline);
    remainingBudget = 0;
    idealDailyBudget = averageDailySpendGuideline;

    if (safeToSpendToday > 0) {
      status = 'comfortable';
      statusLabel = 'Comfortable';
    } else {
      // Nothing to judge by yet: no budget and no spending to learn from.
      status = 'comfortable';
      statusLabel = 'No budget set';
    }
  }

  return {
    safeToSpendToday,
    daysRemainingInMonth: daysRemaining,
    totalDaysInMonth: totalDays,
    currentDayOfMonth: dayOfMonth,
    status,
    statusLabel,
    monthlyBudget: isBudgetSet ? monthlyBudget : null,
    isBudgetSet,
    spentSoFar: safeSpent,
    pendingRecurringDueThisMonth: safePending,
    remainingBudget,
    idealDailyBudget,
    averageDailySpendGuideline,
  };
}

/**
 * Everything recurring rules will still add this month. A daily or weekly rule
 * counts once for each day it's due, not just the next one.
 */
export function pendingRecurringTotal(
  rules: Array<Pick<RecurringTransaction, 'amount' | 'frequency' | 'next_due_date' | 'is_active'>>,
  from: number,
  to: number
): number {
  return rules
    .filter((r) => r.is_active)
    .reduce(
      (sum, r) => sum + Math.max(0, r.amount || 0) * countOccurrences(r.next_due_date, r.frequency, from, to),
      0
    );
}

/**
 * Calculates percentage change and direction between two periods:
 * % change = ((current - previous) / previous) * 100
 */
export function calculatePercentageChange(
  current: number,
  previous: number
): {
  percentage: number;
  direction: 'up' | 'down' | 'flat';
  diff: number;
} {
  const cur = Math.max(0, current || 0);
  const prev = Math.max(0, previous || 0);
  const diff = cur - prev;

  if (prev === 0) {
    if (cur === 0) {
      return { percentage: 0, direction: 'flat', diff: 0 };
    }
    // Spend jumped from 0 to positive: 100% increase
    return { percentage: 100, direction: 'up', diff };
  }

  const rawPercent = (diff / prev) * 100;
  const roundedPercent = Math.round(rawPercent * 10) / 10;

  let direction: 'up' | 'down' | 'flat' = 'flat';
  if (roundedPercent > 0.1) {
    direction = 'up';
  } else if (roundedPercent < -0.1) {
    direction = 'down';
  }

  return {
    percentage: roundedPercent,
    direction,
    diff,
  };
}

/**
 * Calculates consecutive logging streak count based on recorded expense dates.
 * An active streak continues if logged today or yesterday.
 */
export function calculateStreak(
  dates: Array<Date | string | number | null | undefined>,
  referenceDateInput?: Date | string | number
): number {
  if (!dates || dates.length === 0) return 0;

  const ref = normalizeDate(referenceDateInput);
  const refYear = ref.getFullYear();
  const refMonth = ref.getMonth();
  const refDay = ref.getDate();

  // Create clean set of unique YYYY-MM-DD date strings
  const loggedDateSet = new Set<string>();
  for (const d of dates) {
    if (!d) continue;
    const dateObj = normalizeDate(d);
    loggedDateSet.add(formatLocalDateString(dateObj));
  }

  if (loggedDateSet.size === 0) return 0;

  // Today in local date
  const todayStr = formatLocalDateString(new Date(refYear, refMonth, refDay));

  // Yesterday in local date
  const yesterdayDate = new Date(refYear, refMonth, refDay - 1);
  const yesterdayStr = formatLocalDateString(yesterdayDate);

  let currentCheckDate: Date;
  let streak = 0;

  if (loggedDateSet.has(todayStr)) {
    // Streak includes today
    currentCheckDate = new Date(refYear, refMonth, refDay);
  } else if (loggedDateSet.has(yesterdayStr)) {
    // Streak active up to yesterday (user has not logged yet today)
    currentCheckDate = yesterdayDate;
  } else {
    // No logs today or yesterday, streak is broken
    return 0;
  }

  // Count backwards day by day
  while (true) {
    const checkStr = formatLocalDateString(currentCheckDate);
    if (loggedDateSet.has(checkStr)) {
      streak++;
      // Move 1 day back
      currentCheckDate = new Date(
        currentCheckDate.getFullYear(),
        currentCheckDate.getMonth(),
        currentCheckDate.getDate() - 1
      );
    } else {
      break;
    }
  }

  return streak;
}

/**
 * Computes weekly recap metrics:
 * 1. Total spent this week vs last week (% change and direction)
 * 2. Top spending category
 * 3. Best (lowest spend) day
 * 4. Consecutive logging streak count
 */
export function calculateWeeklyRecap(input: WeeklyRecapInput): WeeklyRecapResult {
  const {
    expenses,
    referenceDate,
    windowType = 'rolling7Days',
    customStreak,
  } = input;

  const ref = normalizeDate(referenceDate);
  const refYear = ref.getFullYear();
  const refMonth = ref.getMonth();
  const refDay = ref.getDate();

  // Define 7-day period ranges
  let thisWeekStart: Date;
  let thisWeekEnd: Date;
  let lastWeekStart: Date;
  let lastWeekEnd: Date;

  if (windowType === 'calendarWeek') {
    // Monday = 1, Sunday = 0
    const dayOfWeek = ref.getDay(); // 0 is Sun, 1 is Mon...
    const distanceToMonday = (dayOfWeek + 6) % 7;
    thisWeekStart = new Date(refYear, refMonth, refDay - distanceToMonday, 0, 0, 0, 0);
    thisWeekEnd = new Date(
      thisWeekStart.getFullYear(),
      thisWeekStart.getMonth(),
      thisWeekStart.getDate() + 6,
      23, 59, 59, 999
    );

    lastWeekStart = new Date(
      thisWeekStart.getFullYear(),
      thisWeekStart.getMonth(),
      thisWeekStart.getDate() - 7,
      0, 0, 0, 0
    );
    lastWeekEnd = new Date(
      lastWeekStart.getFullYear(),
      lastWeekStart.getMonth(),
      lastWeekStart.getDate() + 6,
      23, 59, 59, 999
    );
  } else {
    // Rolling 7-day window ending on reference day: [T-6 .. T]
    thisWeekEnd = new Date(refYear, refMonth, refDay, 23, 59, 59, 999);
    thisWeekStart = new Date(refYear, refMonth, refDay - 6, 0, 0, 0, 0);

    lastWeekEnd = new Date(refYear, refMonth, refDay - 7, 23, 59, 59, 999);
    lastWeekStart = new Date(refYear, refMonth, refDay - 13, 0, 0, 0, 0);
  }

  const thisStartMs = thisWeekStart.getTime();
  const thisEndMs = thisWeekEnd.getTime();
  const lastStartMs = lastWeekStart.getTime();
  const lastEndMs = lastWeekEnd.getTime();

  // Initialize 7 daily buckets for this week
  const dailyBreakdownMap = new Map<string, { date: Date; amount: number }>();
  for (let i = 0; i < 7; i++) {
    const d = new Date(
      thisWeekStart.getFullYear(),
      thisWeekStart.getMonth(),
      thisWeekStart.getDate() + i
    );
    const dateStr = formatLocalDateString(d);
    dailyBreakdownMap.set(dateStr, { date: d, amount: 0 });
  }

  let thisWeekTotal = 0;
  let lastWeekTotal = 0;
  let totalTransactionsThisWeek = 0;

  // Category aggregation for this week
  const categoryMap = new Map<
    string,
    { name: string; amount: number; count: number; icon?: string; color?: string }
  >();

  // Filter and tally expenses
  const allExpenseDates: Date[] = [];

  for (const exp of expenses || []) {
    if (exp.category_type === 'income') continue;

    const expDate = normalizeDate(exp.date);
    const expMs = expDate.getTime();
    const amount = Math.max(0, spentAmount(exp));

    allExpenseDates.push(expDate);

    // Check if within this week
    if (expMs >= thisStartMs && expMs <= thisEndMs) {
      thisWeekTotal += amount;
      totalTransactionsThisWeek++;

      // Daily bucket tally
      const dateStr = formatLocalDateString(expDate);
      const dayBucket = dailyBreakdownMap.get(dateStr);
      if (dayBucket) {
        dayBucket.amount += amount;
      }

      // Category tally
      const catName = exp.category_name || 'General';
      const catKey = exp.category_id || catName;
      const existing = categoryMap.get(catKey);
      if (existing) {
        existing.amount += amount;
        existing.count += 1;
        if (!existing.icon && exp.category_icon) existing.icon = exp.category_icon;
        if (!existing.color && exp.category_color) existing.color = exp.category_color;
      } else {
        categoryMap.set(catKey, {
          name: catName,
          amount,
          count: 1,
          icon: exp.category_icon,
          color: exp.category_color,
        });
      }
    } else if (expMs >= lastStartMs && expMs <= lastEndMs) {
      lastWeekTotal += amount;
    }
  }

  // 1. Percentage change & direction
  const { percentage: percentageChange, direction, diff: changeAmount } =
    calculatePercentageChange(thisWeekTotal, lastWeekTotal);

  // 2. Top category
  let topCategory: RecapCategorySpend | null = null;
  let maxCatSpend = -1;
  for (const item of categoryMap.values()) {
    if (item.amount > maxCatSpend) {
      maxCatSpend = item.amount;
      topCategory = {
        name: item.name,
        amount: Math.round(item.amount * 100) / 100,
        percentage:
          thisWeekTotal > 0
            ? Math.round((item.amount / thisWeekTotal) * 1000) / 10
            : 0,
        count: item.count,
        icon: item.icon,
        color: item.color,
      };
    }
  }

  // 3. Best (lowest spend) day
  const todayLocalDateStr = formatLocalDateString(new Date());
  let lowestSpend = Infinity;
  let bestDayItem: RecapBestDay | null = null;

  const dailyBreakdown: RecapDailyItem[] = [];

  for (const [dateStr, bucket] of dailyBreakdownMap.entries()) {
    const roundedAmt = Math.round(bucket.amount * 100) / 100;
    if (roundedAmt < lowestSpend) {
      lowestSpend = roundedAmt;
      bestDayItem = {
        date: dateStr,
        dayName: FULL_DAYS[bucket.date.getDay()],
        shortDay: SHORT_DAYS[bucket.date.getDay()],
        amount: roundedAmt,
        isZeroSpend: roundedAmt === 0,
      };
    }
  }

  // Finalize daily breakdown list with isBestDay flag
  for (const [dateStr, bucket] of dailyBreakdownMap.entries()) {
    const roundedAmt = Math.round(bucket.amount * 100) / 100;
    const isBest = bestDayItem ? dateStr === bestDayItem.date : false;
    dailyBreakdown.push({
      date: dateStr,
      dayName: FULL_DAYS[bucket.date.getDay()],
      shortDay: SHORT_DAYS[bucket.date.getDay()],
      amount: roundedAmt,
      isBestDay: isBest,
      isZeroSpend: roundedAmt === 0,
      isToday: dateStr === todayLocalDateStr,
    });
  }

  const fallbackBestDay: RecapBestDay = {
    date: formatLocalDateString(thisWeekStart),
    dayName: FULL_DAYS[thisWeekStart.getDay()],
    shortDay: SHORT_DAYS[thisWeekStart.getDay()],
    amount: 0,
    isZeroSpend: true,
  };

  const bestDay = bestDayItem || fallbackBestDay;

  // 4. Consecutive logging streak count
  const streakCount =
    typeof customStreak === 'number'
      ? customStreak
      : calculateStreak(allExpenseDates, ref);

  // Formatted date range: e.g. "15 Nov – 21 Nov 2026"
  const startMonthName = MONTH_NAMES[thisWeekStart.getMonth()];
  const endMonthName = MONTH_NAMES[thisWeekEnd.getMonth()];
  const startDayNum = thisWeekStart.getDate();
  const endDayNum = thisWeekEnd.getDate();
  const endYearNum = thisWeekEnd.getFullYear();

  let dateRangeFormatted: string;
  if (thisWeekStart.getMonth() === thisWeekEnd.getMonth()) {
    dateRangeFormatted = `${startDayNum} – ${endDayNum} ${endMonthName} ${endYearNum}`;
  } else {
    dateRangeFormatted = `${startDayNum} ${startMonthName} – ${endDayNum} ${endMonthName} ${endYearNum}`;
  }

  const averageDailySpendThisWeek =
    Math.round((thisWeekTotal / 7) * 100) / 100;

  return {
    startDate: formatLocalDateString(thisWeekStart),
    endDate: formatLocalDateString(thisWeekEnd),
    dateRangeFormatted,
    thisWeekTotal: Math.round(thisWeekTotal * 100) / 100,
    lastWeekTotal: Math.round(lastWeekTotal * 100) / 100,
    percentageChange,
    direction,
    changeAmount: Math.round(changeAmount * 100) / 100,
    topCategory,
    bestDay,
    streakCount,
    dailyBreakdown,
    totalTransactionsThisWeek,
    averageDailySpendThisWeek,
  };
}
