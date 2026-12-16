/**
 * SpendSense Pure Streak Rules Engine
 *
 * Guarantees single source of truth for consecutive day logging streak:
 * - Streak increments only if calendar dates are consecutive ending Today or Yesterday
 * - Multiple logs on a single calendar day only count once toward the streak
 */

import { formatLocalDate, calculateStreak } from '../../core/streak/streakCalculator';

export interface StreakDateResult {
  streak: number;
  uniqueDaysLogged: string[];
}

/**
 * Pure calculator for consecutive logging streak across all local calendar days.
 */
export function calculateConsistentStreak(
  expenses: Array<{ date?: number | null }>,
  lendings: Array<{ created_at?: number | null }> = [],
  referenceDate: Date = new Date()
): StreakDateResult {
  const dates = new Set<string>();

  const addDate = (timestamp: number | undefined | null) => {
    if (!timestamp || typeof timestamp !== 'number') return;
    const d = new Date(timestamp);
    if (isNaN(d.getTime())) return;
    dates.add(formatLocalDate(d));
  };

  expenses.forEach((e) => addDate(e?.date));
  lendings.forEach((l) => addDate(l?.created_at));

  const streak = calculateStreak(expenses, lendings, referenceDate);

  return {
    streak,
    uniqueDaysLogged: Array.from(dates).sort(),
  };
}
