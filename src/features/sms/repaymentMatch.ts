/**
 * SpendSense v2 - Matching money received (credit SMS) to loans you gave.
 *
 * Used twice: to suggest a repayment in the SMS inbox, and to record one
 * automatically when auto-add is on. Auto-recording is stricter: the sender's
 * name must match exactly one person with an open loan, and the amount must
 * fit inside what they still owe.
 */

import type { LendingWithDetails } from '../../db/types';

export type RepaymentMatchStrength = 'exact' | 'name' | 'amount';

export interface RepaymentMatch {
  lending: LendingWithDetails;
  strength: RepaymentMatchStrength;
}

export interface CreditLike {
  amount: number;
  merchant: string | null;
  raw_body?: string | null;
  body?: string | null;
}

function remainingOf(l: LendingWithDetails): number {
  return typeof l.remaining_amount === 'number' ? l.remaining_amount : l.amount - (l.total_paid ?? 0);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function nameMatches(credit: CreditLike, borrowerName: string | undefined): boolean {
  const name = (borrowerName || '').trim().toLowerCase();
  if (name.length <= 2) return false;
  const merchant = (credit.merchant || '').toLowerCase();
  const raw = (credit.raw_body || credit.body || '').toLowerCase();
  if (merchant.includes(name) || raw.includes(name)) return true;
  // "Ravi Kumar" in the app, "RAVI" in the SMS: match on the first name when it is distinctive.
  const first = name.split(/\s+/)[0];
  if (first && first.length >= 4 && first !== name) {
    const re = new RegExp('\\b' + escapeRegExp(first) + '\\b', 'i');
    return re.test(merchant) || re.test(raw);
  }
  return false;
}

/** Best single suggestion for the inbox (looser: a matching amount alone is enough for ₹200+). */
export function suggestRepayment(credit: CreditLike, lendings: LendingWithDetails[]): RepaymentMatch | null {
  const open = lendings.filter((l) => l.type === 'lent' && remainingOf(l) > 0.009);
  let byName: RepaymentMatch | null = null;
  let byAmount: RepaymentMatch | null = null;
  for (const lending of open) {
    const named = nameMatches(credit, lending.borrower_name);
    const sameAmount =
      Math.abs(lending.amount - credit.amount) < 0.01 || Math.abs(remainingOf(lending) - credit.amount) < 0.01;
    if (named && sameAmount) return { lending, strength: 'exact' };
    if (named && !byName) byName = { lending, strength: 'name' };
    if (sameAmount && credit.amount >= 200 && !byAmount) byAmount = { lending, strength: 'amount' };
  }
  return byName ?? byAmount;
}

/**
 * The loan to record an automatic repayment against, or null when it isn't certain.
 * Needs a name match to one person only; with several loans to that person, the
 * oldest open one that the amount fits in.
 */
export function autoRepaymentTarget(credit: CreditLike, lendings: LendingWithDetails[]): LendingWithDetails | null {
  const named = lendings.filter(
    (l) => l.type === 'lent' && remainingOf(l) > 0.009 && nameMatches(credit, l.borrower_name)
  );
  if (named.length === 0) return null;
  const people = new Set(named.map((l) => l.borrower_id));
  if (people.size !== 1) return null;
  const fits = named
    .filter((l) => credit.amount <= remainingOf(l) + 0.0001)
    .sort((a, b) => a.created_at - b.created_at);
  return fits[0] ?? null;
}
