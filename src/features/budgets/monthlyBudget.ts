/**
 * The overall monthly budget, the same everywhere. If the user hasn't set one
 * (or set it to 0) there is no budget: never fall back to a made-up amount.
 */
export function getMonthlyBudget(getSetting: (key: string) => string | undefined): number | null {
  const raw = getSetting('monthly_budget') || getSetting('budget');
  const amount = raw ? Number(raw) : NaN;
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}
