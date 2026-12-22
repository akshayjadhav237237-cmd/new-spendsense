/** The one place that decides how far along a goal is. */

import type { Goal } from '../../db';

type Amounts = Pick<Goal, 'current_amount' | 'target_amount'>;

/** Reached only when all of it is saved, not when it rounds up to 100%. */
export function isGoalReached(goal: Amounts): boolean {
  return goal.current_amount >= goal.target_amount;
}

/** Whole percent, rounded down, so 99.6% never reads as 100%. */
export function goalPercent(goal: Amounts): number {
  if (isGoalReached(goal)) return 100;
  const pct = Math.floor((goal.current_amount / (goal.target_amount || 1)) * 100);
  return Math.min(99, Math.max(0, pct));
}

/** Calendar days from today to the deadline. Rounded, as a day is 23 or 25 hours when clocks change. */
export function daysUntil(deadline: number, now: Date = new Date()): number {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const due = new Date(deadline);
  due.setHours(0, 0, 0, 0);
  return Math.round((due.getTime() - today.getTime()) / 86_400_000);
}
