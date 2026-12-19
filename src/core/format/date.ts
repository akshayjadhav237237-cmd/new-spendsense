/**
 * Indian Date & Time Formatting Helpers for SpendSense v2
 * Standards: DD/MM/YY, 12-hour AM/PM, and April-March Indian Financial Year
 */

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

export const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export type IndianDateFormat = 'short' | 'medium' | 'long' | 'relative';

/**
 * Safely converts string, number, or Date input to a valid Date object.
 * Avoids timezone displacement on "YYYY-MM-DD" strings by interpreting as local date.
 */
export function toSafeDate(date: Date | number | string | null | undefined): Date {
  if (!date) return new Date();

  if (date instanceof Date) {
    return isNaN(date.getTime()) ? new Date() : date;
  }

  if (typeof date === 'number') {
    const d = new Date(date);
    return isNaN(d.getTime()) ? new Date() : d;
  }

  if (typeof date === 'string') {
    const trimmed = date.trim();
    // Prevent UTC shift for plain YYYY-MM-DD
    const isoDateMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (isoDateMatch) {
      const year = Number(isoDateMatch[1]);
      const month = Number(isoDateMatch[2]) - 1;
      const day = Number(isoDateMatch[3]);
      return new Date(year, month, day);
    }

    const parsed = new Date(trimmed);
    return isNaN(parsed.getTime()) ? new Date() : parsed;
  }

  return new Date();
}

/**
 * Format a date in standard Indian formats
 * 
 * @param date Date, timestamp, or date string
 * @param format 'short' | 'medium' | 'long' | 'relative' (default: 'medium')
 * 
 * @example
 * formatIndianDate(new Date(2026, 10, 21), 'short') => '21/11/26'
 * formatIndianDate(new Date(2026, 10, 21), 'medium') => '21 Nov 2026'
 * formatIndianDate(new Date(2026, 10, 21), 'long') => 'Saturday, 21 November 2026'
 * formatIndianDate(Date.now(), 'relative') => 'Today'
 */
export function formatIndianDate(
  date: Date | number | string,
  format: IndianDateFormat = 'medium'
): string {
  const d = toSafeDate(date);
  const day = d.getDate();
  const month = d.getMonth();
  const year = d.getFullYear();
  const weekday = WEEKDAY_NAMES[d.getDay()];

  switch (format) {
    case 'short': {
      const dd = String(day).padStart(2, '0');
      const mm = String(month + 1).padStart(2, '0');
      const yy = String(year % 100).padStart(2, '0');
      return `${dd}/${mm}/${yy}`;
    }

    case 'medium': {
      return `${day} ${SHORT_MONTH_NAMES[month]} ${year}`;
    }

    case 'long': {
      return `${weekday}, ${day} ${MONTH_NAMES[month]} ${year}`;
    }

    case 'relative': {
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
      target.setHours(0, 0, 0, 0);

      const diffTime = today.getTime() - target.getTime();
      const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));

      if (diffDays === 0) return 'Today';
      if (diffDays === 1) return 'Yesterday';
      if (diffDays === -1) return 'Tomorrow';
      if (diffDays > 1 && diffDays <= 7) return `${diffDays} days ago`;
      if (diffDays < -1 && diffDays >= -7) return `In ${Math.abs(diffDays)} days`;

      // Fall back to medium format for older/future dates
      return `${day} ${SHORT_MONTH_NAMES[month]} ${year}`;
    }

    default:
      return `${day} ${SHORT_MONTH_NAMES[month]} ${year}`;
  }
}

/**
 * Format time in 12-hour format with AM/PM (e.g. '04:30 PM')
 * 
 * @example
 * formatIndianTime(new Date(2026, 10, 21, 16, 30)) => '04:30 PM'
 */
export function formatIndianTime(date: Date | number | string): string {
  const d = toSafeDate(date);
  let hours = d.getHours();
  const minutes = d.getMinutes();
  const ampm = hours >= 12 ? 'PM' : 'AM';

  hours = hours % 12;
  hours = hours ? hours : 12; // 0 becomes 12

  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');

  return `${hh}:${mm} ${ampm}`;
}

/**
 * Combined Indian Date and Time (e.g. '21 Nov 2026, 04:30 PM')
 * 
 * @example
 * formatDateTime(new Date(2026, 10, 21, 16, 30)) => '21 Nov 2026, 04:30 PM'
 */
export function formatDateTime(date: Date | number | string): string {
  return `${formatIndianDate(date, 'medium')}, ${formatIndianTime(date)}`;
}

/**
 * Returns full name of a month. Supports 0-indexed month (0 = January ... 10 = November, 11 = December),
 * Date objects, or 1-indexed month if configured.
 * 
 * @example
 * getMonthName(10) => 'November' (0-indexed default)
 * getMonthName(new Date(2026, 10, 21)) => 'November'
 * getMonthName(11, { oneIndexed: true }) => 'November'
 */
export function getMonthName(
  monthIndexOrDate: number | Date,
  options?: { oneIndexed?: boolean }
): string {
  if (monthIndexOrDate instanceof Date) {
    return MONTH_NAMES[monthIndexOrDate.getMonth()] || '';
  }

  // If oneIndexed or if 12 is passed (outside 0-11)
  let idx = options?.oneIndexed ? monthIndexOrDate - 1 : monthIndexOrDate;
  if (monthIndexOrDate === 12 && !options?.oneIndexed) {
    idx = 11;
  }

  return MONTH_NAMES[idx] || '';
}

/**
 * Indian Financial Year (starts April 1 and ends March 31).
 * 
 * @example
 * getFinancialYear(new Date(2026, 10, 21)) => 'FY 2026-27'
 * getFinancialYear(new Date(2027, 2, 31)) => 'FY 2026-27'
 * getFinancialYear(new Date(2026, 0, 15)) => 'FY 2025-26'
 */
export function getFinancialYear(date?: Date | number | string): string {
  const d = date ? toSafeDate(date) : new Date();
  const year = d.getFullYear();
  const month = d.getMonth(); // 0-based: 0 = Jan, 3 = Apr

  // If month is April (3) or later, FY starts this calendar year.
  // If month is Jan-Mar (0-2), FY started in previous calendar year.
  const startYear = month >= 3 ? year : year - 1;
  const endYearShort = String((startYear + 1) % 100).padStart(2, '0');

  return `FY ${startYear}-${endYearShort}`;
}

/**
 * Check if a date is today
 */
export function isToday(date: Date | number | string): boolean {
  const d = toSafeDate(date);
  const today = new Date();
  return (
    d.getDate() === today.getDate() &&
    d.getMonth() === today.getMonth() &&
    d.getFullYear() === today.getFullYear()
  );
}

/**
 * Check if a date was yesterday
 */
export function isYesterday(date: Date | number | string): boolean {
  const d = toSafeDate(date);
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  return (
    d.getDate() === yesterday.getDate() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getFullYear() === yesterday.getFullYear()
  );
}

/**
 * Format Month and Year (e.g. 'November 2026')
 */
export function formatMonthYear(date: Date | number | string): string {
  const d = toSafeDate(date);
  return `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`;
}

/**
 * YYYY-MM-DD in the phone's own time zone, for <input type="date">.
 * toISOString() would use UTC and show yesterday between midnight and 5:30 am in India.
 */
export function toLocalDateInputValue(date: Date | number | string = new Date()): string {
  const d = toSafeDate(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
