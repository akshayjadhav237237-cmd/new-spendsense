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
  /** Who paid, as read from the SMS: a name or a UPI address. */
  merchant: string | null;
}

function remainingOf(l: LendingWithDetails): number {
  return typeof l.remaining_amount === 'number' ? l.remaining_amount : l.amount - (l.total_paid ?? 0);
}

const TITLES = /^(?:mr|mrs|ms|miss|dr|shri|smt|sri)$/;
const BUSINESS =
  /^(?:traders?|stores?|enterprises?|shop|mart|pvt|private|ltd|limited|llp|foods?|agency|agencies|services?|solutions|industries|hotel|cafe|bank|finance|medicals?|textiles?|electronics?|co|company|inc)$/;

/** Whole lower-case words, without a leading "Mr" or "Dr". */
function words(text: string): string[] {
  const list = text
    .toLowerCase()
    .split(/[^\p{L}\p{M}]+/u)
    .filter(Boolean);
  while (list.length > 1 && TITLES.test(list[0])) list.shift();
  return list;
}

/**
 * True when the payer is this person. Whole words only: "Raj" is not "RAJESH KUMAR", and
 * "Ravi Kumar" is not "RAVI SHARMA". A first name alone or with initials ("RAVI", "RAVI K")
 * is accepted for a longer name.
 */
function nameMatches(credit: CreditLike, borrowerName: string | undefined): boolean {
  const name = words(borrowerName || '');
  const compact = name.join('');
  if (compact.length <= 2) return false;
  const merchant = credit.merchant || '';
  const at = merchant.indexOf('@');
  const payer = words(at >= 0 ? merchant.slice(0, at) : merchant);
  if (payer.length === 0 || payer.some((w) => BUSINESS.test(w))) return false;
  if (payer.join('') === compact) return true;
  // "Ravi" in the app, "RAVI KUMAR" in the SMS
  if (name.length === 1) return payer[0] === name[0];
  if (name.every((w) => payer.includes(w))) return true;
  // "Ravi Kumar" in the app, "RAVI" or "RAVI K" in the SMS
  return (
    payer[0] === name[0] &&
    name[0].length >= 4 &&
    payer.slice(1).every((w) => w.length === 1 && name.slice(1).some((n) => n.startsWith(w)))
  );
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
