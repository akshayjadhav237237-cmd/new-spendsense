/**
 * What a loan's due date means today: overdue, due soon, or just a date.
 * Counted in whole calendar days, so "due today" stays true all day.
 */

export type DueTone = 'danger' | 'warning' | 'muted';

export interface DueInfo {
  label: string;
  tone: DueTone;
  /** Negative when overdue. */
  daysLeft: number;
}

const DAY = 24 * 60 * 60 * 1000;

function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function getDueInfo(dueDate: number | null | undefined, settled: boolean, now = Date.now()): DueInfo | null {
  if (!dueDate || settled) return null;
  const daysLeft = Math.round((startOfDay(dueDate) - startOfDay(now)) / DAY);
  if (daysLeft < 0) {
    const late = -daysLeft;
    return { label: late === 1 ? 'Overdue by 1 day' : `Overdue by ${late} days`, tone: 'danger', daysLeft };
  }
  if (daysLeft === 0) return { label: 'Due today', tone: 'warning', daysLeft };
  if (daysLeft === 1) return { label: 'Due tomorrow', tone: 'warning', daysLeft };
  if (daysLeft <= 7) return { label: `Due in ${daysLeft} days`, tone: 'warning', daysLeft };
  const sameYear = new Date(dueDate).getFullYear() === new Date(now).getFullYear();
  const date = new Date(dueDate).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
  return { label: `Due ${date}`, tone: 'muted', daysLeft };
}

export const DUE_TONE_CLASS: Record<DueTone, string> = {
  danger: 'text-[var(--semantic-expense-fg)]',
  warning: 'text-[var(--semantic-warning-fg)]',
  muted: 'text-[var(--text-tertiary)]',
};
