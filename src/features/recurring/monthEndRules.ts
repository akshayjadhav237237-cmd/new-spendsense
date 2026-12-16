/**
 * SpendSense v2 - Month-End Recurring Scheduling Rules
 * Correctly calculates next due dates for rules scheduled on the 31st (or 29th/30th),
 * clamping to shorter months (Feb 28/29, Apr 30, Jun 30, Sep 30, Nov 30) while preserving
 * the original anchor day for subsequent 31-day months.
 */

import { getDaysInMonth, isLeapYear } from '../../core/formatters/dateFormatter';

/**
 * Calculates the next due date for a monthly rule starting from an anchor day of month.
 * When scheduled for the 31st, it executes on:
 * - Jan 31
 * - Feb 28 (or 29 in leap year)
 * - Mar 31
 * - Apr 30
 * - May 31
 * - Jun 30
 * - Jul 31
 * - Aug 31
 * - Sep 30
 * - Oct 31
 * - Nov 30
 * - Dec 31
 *
 * It prevents the classic JS date drift bug where advancing from Feb 28 causes March 28 instead of March 31.
 */
export function getNextMonthlyOccurrence(
  currentDueDate: number,
  anchorDayOfMonth: number = 31
): number {
  const current = new Date(currentDueDate);
  let nextYear = current.getFullYear();
  let nextMonth = current.getMonth() + 1; // 0-based month + 1

  if (nextMonth > 11) {
    nextYear += Math.floor(nextMonth / 12);
    nextMonth = nextMonth % 12;
  }

  const maxDays = getDaysInMonth(nextYear, nextMonth);
  const clampedDay = Math.min(anchorDayOfMonth, maxDays);

  const nextDate = new Date(
    nextYear,
    nextMonth,
    clampedDay,
    current.getHours(),
    current.getMinutes(),
    current.getSeconds(),
    current.getMilliseconds()
  );

  return nextDate.getTime();
}

/**
 * Calculates all monthly occurrences for a rule across a span of N months starting from a start date.
 */
export function generateMonthlySchedule(
  startDate: Date | number,
  monthsCount: number,
  anchorDayOfMonth?: number
): Array<{ date: Date; day: number; monthName: string; isLeap?: boolean }> {
  const d = new Date(startDate);
  const anchor = anchorDayOfMonth ?? d.getDate();
  const schedule: Array<{ date: Date; day: number; monthName: string; isLeap?: boolean }> = [];

  const MONTH_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  let currentTimestamp = d.getTime();

  for (let i = 0; i < monthsCount; i++) {
    const curDate = new Date(currentTimestamp);
    schedule.push({
      date: curDate,
      day: curDate.getDate(),
      monthName: MONTH_NAMES[curDate.getMonth()],
      isLeap: curDate.getMonth() === 1 ? isLeapYear(curDate.getFullYear()) : undefined,
    });

    currentTimestamp = getNextMonthlyOccurrence(currentTimestamp, anchor);
  }

  return schedule;
}
