/**
 * SpendSense - Pure Local-Calendar Logging Streak Calculator
 * Zero XP, level, badge, or database coupling.
 */

export function formatLocalDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Computes consecutive local calendar days with logged expenses (and optional lendings),
 * anchored on today (or yesterday if nothing has been logged yet today).
 * Uses local noon (12:00) when stepping days back to prevent DST transition drift
 * across extreme timezones such as UTC-12 and UTC+14.
 */
export function calculateStreak(
  expenses: Array<{ date?: number | null }>,
  lendings: Array<{ created_at?: number | null }> = [],
  referenceDate: Date = new Date()
): number {
  const loggedDays = new Set<string>();

  const addTimestamp = (ts: number | undefined | null) => {
    if (typeof ts !== 'number' || !Number.isFinite(ts)) return;
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return;
    loggedDays.add(formatLocalDate(d));
  };

  for (const exp of expenses) {
    addTimestamp(exp?.date);
  }
  for (const len of lendings) {
    addTimestamp(len?.created_at);
  }

  if (loggedDays.size === 0) return 0;

  const refYear = referenceDate.getFullYear();
  const refMonth = referenceDate.getMonth();
  const refDay = referenceDate.getDate();

  const todayNoon = new Date(refYear, refMonth, refDay, 12, 0, 0, 0);
  const yesterdayNoon = new Date(refYear, refMonth, refDay - 1, 12, 0, 0, 0);

  let cursor: Date;
  if (loggedDays.has(formatLocalDate(todayNoon))) {
    cursor = todayNoon;
  } else if (loggedDays.has(formatLocalDate(yesterdayNoon))) {
    cursor = yesterdayNoon;
  } else {
    return 0;
  }

  let streak = 0;
  while (loggedDays.has(formatLocalDate(cursor))) {
    streak += 1;
    cursor = new Date(
      cursor.getFullYear(),
      cursor.getMonth(),
      cursor.getDate() - 1,
      12,
      0,
      0,
      0
    );
  }

  return streak;
}
