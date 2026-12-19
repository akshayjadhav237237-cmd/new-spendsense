/**
 * How much of an expense was really the user's own spending.
 * When a bill is split, the friends' shares become money they owe (Lend),
 * so totals and the expenses list count only the user's share.
 */
export function spentAmount(e: { amount: number | string; my_share?: number | null }): number {
  const full = Number(e.amount) || 0;
  const share = e.my_share;
  if (share === null || share === undefined) return full;
  const n = Number(share);
  return Number.isFinite(n) && n >= 0 && n <= full ? n : full;
}
