/**
 * SpendSense v2 - Summary Date Utilities
 */

import { MONTH_NAMES } from '../../core/format/date';
import type { PeriodDateRange, SummaryPeriod } from './types';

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
    const prevEndDate = new Date(currentYear, currentMonth, 0, 23, 59, 59, 999).getTime();

    const prevMonthIdx = new Date(prevStartDate).getMonth();
    const prevLabel = MONTH_NAMES[prevMonthIdx];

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

  // Comparison: previous year
  const prevStartDate = new Date(targetYear - 1, 0, 1, 0, 0, 0, 0).getTime();
  const prevEndDate = new Date(targetYear - 1, 11, 31, 23, 59, 59, 999).getTime();

  return {
    startDate,
    endDate,
    prevStartDate,
    prevEndDate,
    label: String(targetYear),
    prevLabel: String(targetYear - 1),
  };
}
