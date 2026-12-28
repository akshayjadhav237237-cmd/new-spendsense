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

const KNOWN_SHOP_TOKEN =
  /^(?:swiggy|zomato|blinkit|zepto|instamart|bigbasket|amazon|flipkart|myntra|ajio|nykaa|meesho|uber|ola|rapido|irctc|makemytrip|goibibo|redbus|indigo|airindia|vistara|netflix|spotify|hotstar|prime|youtube|apple|google|microsoft|adobe|openai|jio|airtel|vodafone|bsnl|act|bescom|tata|reliance|dmart|croma|decathlon|starbucks|mcdonalds|kfc|dominos|pizzahut|subway|burgerking|haldiram|chai|bakery|petrol|fuel|hpcl|bpcl|iocl|shell|fastag|bookmyshow|district|apollo|pharmeasy|1mg|medplus|urban|cred|razorpay|cashfree|payu|bharatpe|billdesk|bbps|electricity|water|gas|broadband|wifi|insurance|emi|loan|tax|gst|municipal|pos|merchant|ecom|online|retail|supermarket|hypermarket|kirana|traders?|stores?|enterprises?|shop|mart|pvt|private|ltd|limited|llp|foods?|agency|agencies|services?|solutions|industries|hotel|cafe|restaurant|bar|bank|finance|medicals?|pharmacy|hospital|clinic|textiles?|electronics?|motors?|auto|garage|co|company|inc|mall|cinema|theatre|theater|metro|railways?|bus|cab|parking|toll|salon|spa|gym|fitness|club|school|college|university|academy|institute|foundation|trust|labs?|studio|press|books?|stationery|opticals?|jewellers?)$/;

const PERSONAL_UPI_HANDLE =
  /(?:okaxis|okhdfcbank|okicici|oksbi|ybl|ibl|axl|paytm|apl|fbl|waicici|waaxis|wahdfcbank|wasbi|upi|fam|barodampay)$/i;

const MERCHANT_UPI_PREFIX = /^(?:paytmqr|q\d+|bharatpe|gpay-|merchant|pos|pay|bill|care|help|orders?|support|billing|refund|txn|collect|ez|rzp)/i;

export interface PersonTransferSignal {
  isPerson: boolean;
  reason: 'known_person' | 'personal_upi' | 'person_name' | null;
  borrowerId?: string;
  borrowerName?: string;
}

/**
 * Checks whether a debit SMS payee looks like money sent to a person (possible loan
 * or personal transfer) rather than a shop. When unsure, returns isPerson: true so
 * the entry waits in Needs review instead of being silently added as an expense.
 */
export function looksLikePersonTransfer(
  merchant: string | null | undefined,
  knownPeople: ReadonlyArray<{ id: string; name: string }>
): PersonTransferSignal {
  const raw = (merchant || '').trim();
  if (!raw) return { isPerson: false, reason: null };

  // 1. Direct match against anyone in Lend (even if they already settled earlier loans).
  for (const person of knownPeople) {
    if (person.name && nameMatches({ amount: 0, merchant: raw }, person.name)) {
      return {
        isPerson: true,
        reason: 'known_person',
        borrowerId: person.id,
        borrowerName: person.name,
      };
    }
  }

  // 2. UPI ID analysis.
  const at = raw.indexOf('@');
  if (at > 0 && !/\s/.test(raw)) {
    const local = raw.slice(0, at);
    const handle = raw.slice(at + 1);
    if (MERCHANT_UPI_PREFIX.test(local)) return { isPerson: false, reason: null };
    const localTokens = local.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    if (localTokens.some((t) => KNOWN_SHOP_TOKEN.test(t) || BUSINESS.test(t))) {
      return { isPerson: false, reason: null };
    }
    if (PERSONAL_UPI_HANDLE.test(handle)) {
      // Personal UPI handles (name@okaxis, 9876543210@ybl) can be friends or small shops: ask.
      return { isPerson: true, reason: 'personal_upi' };
    }
    return { isPerson: false, reason: null };
  }

  // 3. Plain payee name: contains digits or business/shop tokens -> likely a shop.
  if (/\d/.test(raw)) return { isPerson: false, reason: null };
  const tokens = words(raw);
  if (tokens.length === 0) return { isPerson: false, reason: null };
  if (tokens.some((t) => KNOWN_SHOP_TOKEN.test(t) || BUSINESS.test(t))) {
    return { isPerson: false, reason: null };
  }

  // 2–3 alphabetic words with no shop keywords look like a person's full name ("ROHIT VERMA").
  if (tokens.length >= 2 && tokens.length <= 3 && tokens.every((t) => t.length >= 2 && t.length <= 18)) {
    return { isPerson: true, reason: 'person_name' };
  }

  return { isPerson: false, reason: null };
}
