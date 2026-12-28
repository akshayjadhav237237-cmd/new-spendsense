/**
 * The monthly budget the user typed in, or null when they haven't set one.
 * There is no default: the app must never show a limit nobody chose.
 */
export function readMonthlyBudget(getSetting: (key: string) => string | undefined): number | null {
  const raw = getSetting('monthly_budget') || getSetting('budget');
  const value = raw ? Number(raw) : NaN;
  return Number.isFinite(value) && value > 0 ? value : null;
}
