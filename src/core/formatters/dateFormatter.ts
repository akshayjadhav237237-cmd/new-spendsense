/**
 * SpendSense v2 - Date Boundary & Timezone Anomaly Formatter
 * Handles:
 * - Month-end transitions: Jan 31 -> Feb 28/29, Mar 31 -> Apr 30, etc.
 * - Leap year calculations: Feb 29 in 2024 vs Feb 28 in 2026.
 * - Year-end transitions: Dec 31 23:59:59 -> Jan 1 00:00:00.
 * - Timezone jumps (UTC-12 to UTC+14) and clock backward anomalies.
 */

export const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/**
 * Checks whether a given Gregorian year is a leap year.
 */
export function isLeapYear(year: number): boolean {
  if (year % 400 === 0) return true;
  if (year % 100 === 0) return false;
  return year % 4 === 0;
}

/**
 * Returns the exact number of days in a given month (0-indexed: 0 = Jan, 1 = Feb, ..., 11 = Dec).
 */
export function getDaysInMonth(year: number, month: number): number {
  // Normalize month into 0-11 range with year wrapping
  const adjustedYear = year + Math.floor(month / 12);
  const adjustedMonth = ((month % 12) + 12) % 12;

  if (adjustedMonth === 1) {
    return isLeapYear(adjustedYear) ? 29 : 28;
  }
  return DAYS_IN_MONTH[adjustedMonth];
}

/**
 * Advances a date by a given number of months while preserving the target day of month
 * clamped to the destination month's maximum days.
 * E.g. Jan 31 + 1 month in 2026 -> Feb 28, 2026.
 *      Jan 31 + 1 month in 2024 -> Feb 29, 2024.
 *      Jan 31 + 2 months in 2026 -> Mar 31, 2026 (restores 31!).
 *      Jan 31 + 3 months in 2026 -> Apr 30, 2026.
 */
export function advanceMonthClamped(
  year: number,
  month: number,
  targetDay: number,
  monthsToAdd: number = 1
): { year: number; month: number; day: number } {
  const totalMonths = month + monthsToAdd;
  const newYear = year + Math.floor(totalMonths / 12);
  const newMonth = ((totalMonths % 12) + 12) % 12;
  const maxDays = getDaysInMonth(newYear, newMonth);
  const clampedDay = Math.min(targetDay, maxDays);

  return {
    year: newYear,
    month: newMonth,
    day: clampedDay,
  };
}

/**
 * Validates whether a given year, month (1-12 or 0-11), and day represent a real calendar date.
 * E.g. 2024-02-29 is valid, but 2026-02-29 is invalid.
 */
export function isValidCalendarDate(year: number, monthZeroIndexed: number, day: number): boolean {
  if (monthZeroIndexed < 0 || monthZeroIndexed > 11) return false;
  const maxDays = getDaysInMonth(year, monthZeroIndexed);
  return day >= 1 && day <= maxDays;
}

/**
 * Checks whether a timestamp or date transition crosses a year-end boundary (Dec 31 -> Jan 1).
 */
export function isYearEndTransition(prevTimestamp: number, nextTimestamp: number): boolean {
  const d1 = new Date(prevTimestamp);
  const d2 = new Date(nextTimestamp);
  return d1.getFullYear() !== d2.getFullYear();
}

/**
 * Detects device clock backward anomaly (time moving backwards).
 */
export function isClockSetBackward(lastKnownTimestamp: number, currentTimestamp: number): boolean {
  // Allow up to 2 seconds of system timer jitter
  return currentTimestamp < lastKnownTimestamp - 2000;
}

/**
 * Converts a UTC timestamp to a local calendar YYYY-MM-DD representation across extreme timezones
 * (from UTC-12 [Baker Island] to UTC+14 [Kiritimati/Line Islands]).
 */
export function formatTimezoneAdjustedDate(
  utcTimestamp: number,
  timezoneOffsetMinutes?: number
): string {
  let targetDate: Date;

  if (typeof timezoneOffsetMinutes === 'number') {
    // Invert offset: JS getTimezoneOffset() returns positive for west of UTC, negative for east
    const targetOffsetMs = timezoneOffsetMinutes * 60 * 1000;
    targetDate = new Date(utcTimestamp + targetOffsetMs);
    const y = targetDate.getUTCFullYear();
    const m = String(targetDate.getUTCMonth() + 1).padStart(2, '0');
    const d = String(targetDate.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  targetDate = new Date(utcTimestamp);
  const y = targetDate.getFullYear();
  const m = String(targetDate.getMonth() + 1).padStart(2, '0');
  const d = String(targetDate.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
