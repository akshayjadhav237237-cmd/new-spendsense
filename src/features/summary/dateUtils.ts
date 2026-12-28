/**
 * SpendSense v2 - Summary Date Utilities
 */

import { MONTH_NAMES } from '../../core/format/date';
import type { PeriodDateRange, SummaryPeriod } from './types';

/** End of the given day, or of the month's last day when the month is shorter. */
function sameDayBefore(year: number, month: number, day: number): number {
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(day, daysInMonth), 23, 59, 59, 999).getTime();
}

/** "November" when all of it is compared, else the days: "1–3 November". */
function monthStretchLabel(endDate: number): string {
  const end = new Date(endDate);
  const month = MONTH_NAMES[end.getMonth()];
  const day = end.getDate();
  if (day === new Date(end.getFullYear(), end.getMonth() + 1, 0).getDate()) return month;
  return day === 1 ? `1 ${month}` : `1–${day} ${month}`;
}

/** "2025" when all of it is compared, else the days: "1 Jan–3 Dec 2025". */
function yearStretchLabel(endDate: number): string {
  const end = new Date(endDate);
  if (end.getMonth() === 11 && end.getDate() === 31) return String(end.getFullYear());
  return `1 Jan–${end.getDate()} ${MONTH_NAMES[end.getMonth()].slice(0, 3)} ${end.getFullYear()}`;
}

/**
 * Returns the exact millisecond timestamps and labels for selected period
 * as well as its comparison previous period.
 */
export function getPeriodDateRange(period: SummaryPeriod, referenceDate = new Date()): PeriodDateRange {
  const currentYear = referenceDate.getFullYear();
  const currentMonth = referenceDate.getMonth(); // 0-indexed

  if (period === 'this-month') {
    const startDate = new Date(currentYear, currentMonth, 1, 0, 0, 0, 0).getTime();
    const endDate = new Date(currentYear, currentMonth + 1, 0, 23, 59, 59, 999).getTime();

    // Previous month
    const prevStartDate = new Date(currentYear, currentMonth - 1, 1, 0, 0, 0, 0).getTime();
    // Same number of days as this month so far, so a part month isn't compared with a whole one.
    const prevEndDate = sameDayBefore(currentYear, currentMonth - 1, referenceDate.getDate());

    const prevLabel = monthStretchLabel(prevEndDate);

    return {
      startDate,
      endDate,
      prevStartDate,
      prevEndDate,
      label: 'This month',
      prevLabel,
    };
  }

  if (period === 'last-month') {
    const startDate = new Date(currentYear, currentMonth - 1, 1, 0, 0, 0, 0).getTime();
    const endDate = new Date(currentYear, currentMonth, 0, 23, 59, 59, 999).getTime();

    // Two months ago
    const prevStartDate = new Date(currentYear, currentMonth - 2, 1, 0, 0, 0, 0).getTime();
    const prevEndDate = new Date(currentYear, currentMonth - 1, 0, 23, 59, 59, 999).getTime();

    const prevMonthIdx = new Date(prevStartDate).getMonth();
    const prevLabel = MONTH_NAMES[prevMonthIdx];

    return {
      startDate,
      endDate,
      prevStartDate,
      prevEndDate,
      label: 'Last month',
      prevLabel,
    };
  }

  // this-year: always the current calendar year
  const targetYear = currentYear;
  const startDate = new Date(targetYear, 0, 1, 0, 0, 0, 0).getTime();
  const endDate = new Date(targetYear, 11, 31, 23, 59, 59, 999).getTime();

  // Comparison: the same stretch of the previous year
  const prevStartDate = new Date(targetYear - 1, 0, 1, 0, 0, 0, 0).getTime();
  const prevEndDate = sameDayBefore(targetYear - 1, currentMonth, referenceDate.getDate());

  return {
    startDate,
    endDate,
    prevStartDate,
    prevEndDate,
    label: String(targetYear),
    prevLabel: yearStretchLabel(prevEndDate),
  };
}
