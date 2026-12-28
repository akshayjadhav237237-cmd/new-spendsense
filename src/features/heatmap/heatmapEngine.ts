/**
 * SpendSense v2 - Spend Heatmap Engine
 * 
 * Computes daily spend aggregates, 5-level intensity quantiles,
 * full Monday-Sunday padded calendar grid data, and accessible summaries.
 */

import { formatINR } from '@/core/format/currency';
import { spentAmount } from '@/core/format/spent';
import type { ExpenseWithDetails, Expense } from '@/db/types';

export type HeatmapIntensity = 0 | 1 | 2 | 3 | 4;

export interface HeatmapDay {
  date: Date;
  dateString: string; // 'YYYY-MM-DD'
  dayOfMonth: number; // 1..31
  month: number; // 0..11
  year: number;
  weekday: number; // 0 (Mon) .. 6 (Sun)
  isCurrentMonth: boolean;
  isToday: boolean;
  isFuture: boolean;
  totalSpend: number;
  intensity: HeatmapIntensity;
  expenseCount: number;
  expenses: ExpenseWithDetails[];
}

export interface IntensityThresholds {
  q1: number; // 25th percentile
  q2: number; // 50th percentile (median)
  q3: number; // 75th percentile
  min: number;
  max: number;
  count: number;
}

export interface WeeklySummary {
  weekIndex: number; // 0..5
  weekNumber: number; // 1-based (1..6)
  weekLabel: string; // 'Week 1', 'Week 2', etc.
  totalSpend: number;
  startDate: string;
  endDate: string;
  activeSpendingDays: number;
}

export interface PeakSpendDay {
  dateString: string;
  dayOfMonth: number;
  monthName: string;
  amount: number;
  weekdayName: string;
}

export interface HeatmapAccessibleSummary {
  year: number;
  month: number;
  monthName: string;
  totalMonthSpend: number;
  activeSpendingDaysCount: number;
  totalDaysInMonth: number;
  dailyAverageSpend: number;
  dailyActiveAverageSpend: number;
  peakSpendDay: PeakSpendDay | null;
  weeklySummaries: WeeklySummary[];
  summaryText: string;
}

export interface MonthGridResult {
  year: number;
  month: number;
  monthName: string;
  weeks: HeatmapDay[][];
  allDays: HeatmapDay[];
  monthDays: HeatmapDay[];
  thresholds: IntensityThresholds;
  summary: HeatmapAccessibleSummary;
}

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export const SHORT_MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export const WEEKDAY_LABELS = [
  { short: 'M', medium: 'Mon', full: 'Monday' },
  { short: 'T', medium: 'Tue', full: 'Tuesday' },
  { short: 'W', medium: 'Wed', full: 'Wednesday' },
  { short: 'T', medium: 'Thu', full: 'Thursday' },
  { short: 'F', medium: 'Fri', full: 'Friday' },
  { short: 'S', medium: 'Sat', full: 'Saturday' },
  { short: 'S', medium: 'Sun', full: 'Sunday' },
] as const;

/**
 * Checks whether a given year is a leap year according to the Gregorian calendar.
 * Rule: Divisible by 4, except end-of-century years unless divisible by 400.
 */
export function isLeapYear(year: number): boolean {
  if (typeof year !== 'number' || isNaN(year)) return false;
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Returns the exact number of days in a given month of a given year (1..31).
 * @param year e.g. 2026
 * @param month 0-indexed (0 = January, 11 = December)
 */
export function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}

/**
 * Converts a standard Date getDay() (where 0 is Sunday, 1 is Monday ... 6 is Saturday)
 * into a Monday-first 0-based weekday index (0 = Monday, 1 = Tuesday ... 6 = Sunday).
 */
export function getMondayFirstWeekday(date: Date): number {
  const day = date.getDay();
  return (day + 6) % 7;
}

/**
 * Formats year, month (0-indexed), and day into a local 'YYYY-MM-DD' string key.
 */
export function formatDateKey(year: number, month: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(month + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Formats a Date object into a local 'YYYY-MM-DD' string key.
 */
export function dateToKey(date: Date): string {
  return formatDateKey(date.getFullYear(), date.getMonth(), date.getDate());
}

/**
 * Safely parses an expense date value (timestamp in seconds/ms, Date object, or ISO string)
 * into a valid local Date instance without UTC date displacement.
 */
export function parseExpenseDate(val: number | string | Date | null | undefined): Date {
  if (!val) return new Date();

  if (val instanceof Date) {
    return isNaN(val.getTime()) ? new Date() : val;
  }

  if (typeof val === 'number') {
    // If timestamp is in seconds (unix epoch seconds are < 10 billion), convert to ms
    const ms = val > 0 && val < 10_000_000_000 ? val * 1000 : val;
    const d = new Date(ms);
    return isNaN(d.getTime()) ? new Date() : d;
  }

  if (typeof val === 'string') {
    const trimmed = val.trim();
    const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      const y = Number(match[1]);
      const m = Number(match[2]) - 1;
      const d = Number(match[3]);
      return new Date(y, m, d);
    }
    const parsed = new Date(trimmed);
    return isNaN(parsed.getTime()) ? new Date() : parsed;
  }

  return new Date();
}

/**
 * Computes daily spend aggregates for a specified calendar month from an expense list.
 * Excludes income items and amounts <= 0.
 */
export function computeDailySpendAggregates(
  year: number,
  month: number,
  expenses: (ExpenseWithDetails | Expense)[]
): Map<string, { totalSpend: number; expenses: ExpenseWithDetails[] }> {
  const map = new Map<string, { totalSpend: number; expenses: ExpenseWithDetails[] }>();

  if (!expenses || !Array.isArray(expenses)) {
    return map;
  }

  for (const item of expenses) {
    // Exclude income entries
    const catType = (item as ExpenseWithDetails).category_type;
    if (catType === 'income') continue;

    const amount = spentAmount(item as ExpenseWithDetails);
    if (isNaN(amount) || amount <= 0) continue;

    const d = parseExpenseDate(item.date);
    if (d.getFullYear() === year && d.getMonth() === month) {
      const key = dateToKey(d);
      const existing = map.get(key);
      const fullItem = item as ExpenseWithDetails;
      if (existing) {
        existing.totalSpend += amount;
        existing.expenses.push(fullItem);
      } else {
        map.set(key, {
          totalSpend: amount,
          expenses: [fullItem],
        });
      }
    }
  }

  return map;
}

/**
 * Computes the p-th percentile from a sorted array using linear interpolation.
 * p is in [0, 1].
 */
export function quantile(sortedValues: number[], p: number): number {
  const len = sortedValues.length;
  if (len === 0) return 0;
  if (len === 1) return sortedValues[0];
  if (p <= 0) return sortedValues[0];
  if (p >= 1) return sortedValues[len - 1];

  const idx = p * (len - 1);
  const low = Math.floor(idx);
  const high = Math.ceil(idx);
  if (low === high) return sortedValues[low];

  const weight = idx - low;
  return sortedValues[low] + weight * (sortedValues[high] - sortedValues[low]);
}

/**
 * Determines intensity quantiles (Q1: 25%, Q2: 50%, Q3: 75%) from positive daily spend amounts.
 */
export function computeIntensityQuantiles(positiveSpends: number[]): IntensityThresholds {
  const valid = (positiveSpends || []).filter((v) => typeof v === 'number' && !isNaN(v) && v > 0);
  if (valid.length === 0) {
    return { q1: 0, q2: 0, q3: 0, min: 0, max: 0, count: 0 };
  }

  const sorted = [...valid].sort((a, b) => a - b);
  const count = sorted.length;
  const min = sorted[0];
  const max = sorted[count - 1];

  const q1 = quantile(sorted, 0.25);
  const q2 = quantile(sorted, 0.5);
  const q3 = quantile(sorted, 0.75);

  return { q1, q2, q3, min, max, count };
}

/**
 * Maps a daily spend amount to a 5-level intensity scale (0: ₹0, 1: low, 2: med, 3: high, 4: max).
 */
export function getIntensityLevel(spend: number, thresholds: IntensityThresholds): HeatmapIntensity {
  if (typeof spend !== 'number' || isNaN(spend) || spend <= 0) {
    return 0;
  }

  // If no thresholds or invalid max
  if (thresholds.count === 0 || thresholds.max <= 0) {
    return 1;
  }

  // When all active spend amounts are identical
  if (thresholds.min === thresholds.max) {
    return 3;
  }

  // When quantiles collapse due to identical values
  if (thresholds.q1 === thresholds.q3) {
    if (spend >= thresholds.max) return 4;
    if (spend >= thresholds.q2) return 3;
    return 2;
  }

  // Standard 4-tier positive quartile mapping
  if (spend <= thresholds.q1) {
    return 1;
  }
  if (spend <= thresholds.q2) {
    return 2;
  }
  if (spend <= thresholds.q3) {
    return 3;
  }
  return 4;
}

/**
 * Generates natural language accessibility summary for screen-readers.
 */
export function generateHeatmapSummary(
  year: number,
  month: number,
  monthDays: HeatmapDay[],
  weeks: HeatmapDay[][],
  _thresholds?: IntensityThresholds
): HeatmapAccessibleSummary {
  const monthName = MONTH_NAMES[month] ?? `Month ${month + 1}`;
  const totalDaysInMonth = monthDays.length;

  let totalMonthSpend = 0;
  let activeSpendingDaysCount = 0;
  let peakSpendDay: PeakSpendDay | null = null;

  for (const day of monthDays) {
    const spend = day.totalSpend;
    totalMonthSpend += spend;
    if (spend > 0) {
      activeSpendingDaysCount++;
      if (!peakSpendDay || spend > peakSpendDay.amount) {
        const weekdayInfo = WEEKDAY_LABELS[day.weekday];
        peakSpendDay = {
          dateString: day.dateString,
          dayOfMonth: day.dayOfMonth,
          monthName,
          amount: spend,
          weekdayName: weekdayInfo ? weekdayInfo.full : '',
        };
      }
    }
  }

  const dailyAverageSpend = totalDaysInMonth > 0 ? Math.round(totalMonthSpend / totalDaysInMonth) : 0;
  const dailyActiveAverageSpend =
    activeSpendingDaysCount > 0 ? Math.round(totalMonthSpend / activeSpendingDaysCount) : 0;

  // Build weekly summaries
  const weeklySummaries: WeeklySummary[] = weeks.map((week, index) => {
    const monthDaysInWeek = week.filter((d) => d.isCurrentMonth);
    const weekSpend = monthDaysInWeek.reduce((sum, d) => sum + d.totalSpend, 0);
    const activeDays = monthDaysInWeek.filter((d) => d.totalSpend > 0).length;
    const startDate = monthDaysInWeek[0]?.dateString ?? week[0].dateString;
    const endDate = monthDaysInWeek[monthDaysInWeek.length - 1]?.dateString ?? week[6].dateString;

    return {
      weekIndex: index,
      weekNumber: index + 1,
      weekLabel: `Week ${index + 1}`,
      totalSpend: weekSpend,
      startDate,
      endDate,
      activeSpendingDays: activeDays,
    };
  });

  // Construct readable summary sentence
  const money = (n: number) => formatINR(n, { showDecimals: false });
  const formattedTotal = money(totalMonthSpend);
  const formattedAvg = money(dailyAverageSpend);

  let summaryText = `${monthName} ${year}: total spending of ${formattedTotal} across ${activeSpendingDaysCount} active spending days (out of ${totalDaysInMonth} days). Daily average was ${formattedAvg}.`;

  if (peakSpendDay && peakSpendDay.amount > 0) {
    const formattedPeak = money(peakSpendDay.amount);
    summaryText += ` Peak spending occurred on ${peakSpendDay.weekdayName}, ${peakSpendDay.dayOfMonth} ${monthName} with ${formattedPeak}.`;
  } else {
    summaryText += ' No expenses were recorded for this month.';
  }

  const weeklyParts = weeklySummaries
    .filter((w) => w.totalSpend > 0)
    .map((w) => `${w.weekLabel}: ${money(w.totalSpend)}`);

  if (weeklyParts.length > 0) {
    summaryText += ` Weekly breakdown: ${weeklyParts.join(', ')}.`;
  }

  return {
    year,
    month,
    monthName,
    totalMonthSpend,
    activeSpendingDaysCount,
    totalDaysInMonth,
    dailyAverageSpend,
    dailyActiveAverageSpend,
    peakSpendDay,
    weeklySummaries,
    summaryText,
  };
}

export interface GenerateMonthGridOptions {
  year: number;
  month: number; // 0-indexed (0 = Jan, 11 = Dec)
  expenses?: (ExpenseWithDetails | Expense)[];
  referenceDate?: Date; // Defaults to new Date()
}

/**
 * Generates the full calendar month grid with 7-column Monday..Sunday layout,
 * padded with adjacent month days to complete partial start and end weeks.
 */
export function generateMonthGrid(options: GenerateMonthGridOptions): MonthGridResult {
  const { year, month, expenses = [], referenceDate = new Date() } = options;

  const monthName = MONTH_NAMES[month] ?? `Month ${month + 1}`;
  const daysInMonth = getDaysInMonth(year, month);

  // Today reference normalized to midnight local time
  const todayYear = referenceDate.getFullYear();
  const todayMonth = referenceDate.getMonth();
  const todayDate = referenceDate.getDate();

  // 1. Compute aggregates for all days in this month
  const aggregatesMap = computeDailySpendAggregates(year, month, expenses);

  // 2. Collect positive daily spends to compute intensity scale
  const positiveSpends: number[] = [];
  aggregatesMap.forEach((data) => {
    if (data.totalSpend > 0) {
      positiveSpends.push(data.totalSpend);
    }
  });

  const thresholds = computeIntensityQuantiles(positiveSpends);

  // 3. Leading days padding (Monday-first)
  const firstDayOfMonth = new Date(year, month, 1);
  const leadingDaysCount = getMondayFirstWeekday(firstDayOfMonth); // 0 (Mon) .. 6 (Sun)

  const allDays: HeatmapDay[] = [];
  const monthDays: HeatmapDay[] = [];

  // Previous month padding days
  for (let i = leadingDaysCount; i > 0; i--) {
    const padDate = new Date(year, month, 1 - i);
    const dateString = dateToKey(padDate);
    const weekday = getMondayFirstWeekday(padDate);

    allDays.push({
      date: padDate,
      dateString,
      dayOfMonth: padDate.getDate(),
      month: padDate.getMonth(),
      year: padDate.getFullYear(),
      weekday,
      isCurrentMonth: false,
      isToday: false,
      isFuture: false,
      totalSpend: 0,
      intensity: 0,
      expenseCount: 0,
      expenses: [],
    });
  }

  // Current month days
  for (let d = 1; d <= daysInMonth; d++) {
    const dayDate = new Date(year, month, d);
    const dateString = formatDateKey(year, month, d);
    const weekday = getMondayFirstWeekday(dayDate);

    const isToday = year === todayYear && month === todayMonth && d === todayDate;
    const isFuture =
      year > todayYear ||
      (year === todayYear && month > todayMonth) ||
      (year === todayYear && month === todayMonth && d > todayDate);

    const agg = aggregatesMap.get(dateString);
    const totalSpend = agg ? agg.totalSpend : 0;
    const dayExpenses = agg ? agg.expenses : [];
    const intensity = getIntensityLevel(totalSpend, thresholds);

    const dayObj: HeatmapDay = {
      date: dayDate,
      dateString,
      dayOfMonth: d,
      month,
      year,
      weekday,
      isCurrentMonth: true,
      isToday,
      isFuture,
      totalSpend,
      intensity,
      expenseCount: dayExpenses.length,
      expenses: dayExpenses,
    };

    allDays.push(dayObj);
    monthDays.push(dayObj);
  }

  // Trailing days padding (to complete the last Sunday)
  const lastDayOfMonth = new Date(year, month, daysInMonth);
  const lastWeekday = getMondayFirstWeekday(lastDayOfMonth); // 0 (Mon) .. 6 (Sun)
  const trailingDaysCount = (6 - lastWeekday) % 7;

  for (let i = 1; i <= trailingDaysCount; i++) {
    const padDate = new Date(year, month + 1, i);
    const dateString = dateToKey(padDate);
    const weekday = getMondayFirstWeekday(padDate);

    allDays.push({
      date: padDate,
      dateString,
      dayOfMonth: padDate.getDate(),
      month: padDate.getMonth(),
      year: padDate.getFullYear(),
      weekday,
      isCurrentMonth: false,
      isToday: false,
      isFuture: true,
      totalSpend: 0,
      intensity: 0,
      expenseCount: 0,
      expenses: [],
    });
  }

  // Chunk allDays into 7-day weeks
  const weeks: HeatmapDay[][] = [];
  for (let i = 0; i < allDays.length; i += 7) {
    weeks.push(allDays.slice(i, i + 7));
  }

  // 4. Generate accessible summary
  const summary = generateHeatmapSummary(year, month, monthDays, weeks, thresholds);

  return {
    year,
    month,
    monthName,
    weeks,
    allDays,
    monthDays,
    thresholds,
    summary,
  };
}

/**
 * Checks if advancing to next month is disabled (clamps future months).
 */
export function isNextMonthDisabled(year: number, month: number, maxDate = new Date()): boolean {
  const maxYear = maxDate.getFullYear();
  const maxMonth = maxDate.getMonth();
  if (year > maxYear) return true;
  if (year === maxYear && month >= maxMonth) return true;
  return false;
}

/**
 * Returns previous month's { year, month }.
 */
export function getPreviousMonth(year: number, month: number): { year: number; month: number } {
  if (month === 0) {
    return { year: year - 1, month: 11 };
  }
  return { year, month: month - 1 };
}

/**
 * Returns next month's { year, month }, clamped by maxDate if provided.
 */
export function getNextMonth(
  year: number,
  month: number,
  maxDate = new Date()
): { year: number; month: number } {
  if (isNextMonthDisabled(year, month, maxDate)) {
    return { year, month };
  }
  if (month === 11) {
    return { year: year + 1, month: 0 };
  }
  return { year, month: month + 1 };
}

/**
 * Clamps a year and month to not exceed maxDate.
 */
export function clampToMaxMonth(
  year: number,
  month: number,
  maxDate = new Date()
): { year: number; month: number } {
  const maxYear = maxDate.getFullYear();
  const maxMonth = maxDate.getMonth();

  if (year > maxYear || (year === maxYear && month > maxMonth)) {
    return { year: maxYear, month: maxMonth };
  }
  return { year, month };
}
