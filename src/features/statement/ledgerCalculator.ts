/**
 * SpendSense v2 - Statement Ledger Calculator
 * Transforms raw lending records and payment transactions into a sorted,
 * running-balance itemized ledger with summaries.
 */

import { getActiveCurrencySymbol, roundMoney } from '../../core/format/currency';
import type { Lending, LendingWithDetails, Payment } from '../../db/types';
import type {
  StatementBorrower,
  StatementData,
  StatementEntry,
  StatementSummary,
} from './types';

export interface BuildStatementDataInput {
  borrower: StatementBorrower;
  lendings: (Lending | LendingWithDetails)[];
  payments?: Payment[];
  statementDate?: number;
  customNote?: string;
  currencySymbol?: string;
}

/**
 * Builds a complete StatementData object from borrower, loans, and payments.
 */

/** Note stored on a payment recorded from a bank SMS. Shown as an SMS icon, never as text. */
export const SMS_PAYMENT_NOTE = '[sms]';

/** True for payments recorded from a bank SMS, including ones saved before the marker existed. */
export function isSmsPaymentNote(note?: string | null): boolean {
  const n = (note || '').trim();
  return n === SMS_PAYMENT_NOTE || /^auto-recorded repayment from sms/i.test(n);
}

/** Old import labels meant nothing to people; they read as a plain "paid back". */
export function cleanPaymentNote(note?: string | null): string {
  const n = (note || '').trim();
  if (!n) return '';
  if (isSmsPaymentNote(n)) return '';
  if (/from v1$/i.test(n) || /^migrated payment/i.test(n) || /^full settlement$/i.test(n) || /^paid back$/i.test(n)) return '';
  return n;
}

export function buildStatementData({
  borrower,
  lendings,
  payments = [],
  statementDate = Date.now(),
  customNote,
  currencySymbol = getActiveCurrencySymbol(),
}: BuildStatementDataInput): StatementData {
  const rawEntries: Array<{
    id: string;
    date: number;
    type: 'loan' | 'payment';
    description: string;
    referenceId?: string;
    amount: number;
  }> = [];

  // 1. Process lent loans only so borrowed entries never skew totalLent / runningBalance
  const lentLoans = lendings.filter((loan) => loan.type !== 'borrowed');
  const lentLoanIds = new Set<string>();
  for (const loan of lentLoans) {
    lentLoanIds.add(loan.id);
    const desc = loan.note ? loan.note : 'Loan Disbursed';

    rawEntries.push({
      id: loan.id,
      date: loan.created_at || statementDate,
      type: 'loan',
      description: desc,
      referenceId: loan.id,
      amount: Number(loan.amount) || 0,
    });
  }

  // 2. Process payments for the included lent loans only. Say which loan a payment was for, and hide the
  // old import labels ("Full settlement from v1") that meant nothing to people.
  const loanNoteById = new Map<string, string>();
  for (const loan of lentLoans) {
    if (loan.note) loanNoteById.set(loan.id, loan.note);
  }
  for (const pmt of payments) {
    if (!lentLoanIds.has(pmt.lending_id)) continue;
    const own = cleanPaymentNote(pmt.note);
    const forWhat = loanNoteById.get(pmt.lending_id);
    const desc = own || (forWhat ? `Paid back for ${forWhat}` : 'Paid back');
    rawEntries.push({
      id: pmt.id,
      date: pmt.payment_date || pmt.created_at || statementDate,
      type: 'payment',
      description: desc,
      referenceId: pmt.lending_id,
      amount: Number(pmt.amount) || 0,
    });
  }

  // 3. Sort chronologically ascending.
  // If timestamps match, loans precede payments.
  rawEntries.sort((a, b) => {
    if (a.date !== b.date) {
      return a.date - b.date;
    }
    if (a.type !== b.type) {
      return a.type === 'loan' ? -1 : 1;
    }
    return a.id.localeCompare(b.id);
  });

  // 4. Calculate running balance and totals
  let runningBalance = 0;
  let totalLent = 0;
  let totalPaid = 0;

  const items: StatementEntry[] = rawEntries.map((raw) => {
    let lentAmount = 0;
    let paidAmount = 0;

    if (raw.type === 'loan') {
      lentAmount = raw.amount;
      totalLent = roundMoney(totalLent + lentAmount);
      runningBalance = roundMoney(runningBalance + lentAmount);
    } else {
      paidAmount = raw.amount;
      totalPaid = roundMoney(totalPaid + paidAmount);
      runningBalance = roundMoney(runningBalance - paidAmount);
    }

    return {
      id: raw.id,
      date: raw.date,
      type: raw.type,
      description: raw.description,
      referenceId: raw.referenceId,
      lentAmount,
      paidAmount,
      runningBalance,
    };
  });

  const outstandingBalance = Math.max(0, runningBalance);

  // 5. Determine settlement status
  let hasOverdue = false;
  const now = Date.now();
  for (const loan of lentLoans) {
    if (loan.status === 'overdue') {
      hasOverdue = true;
      break;
    }
    if (loan.due_date && loan.due_date < now && loan.status !== 'settled') {
      hasOverdue = true;
      break;
    }
  }

  const settlementStatus: StatementSummary['settlementStatus'] =
    lentLoans.length === 0
      ? 'none'
      : outstandingBalance <= 0
      ? 'settled'
      : hasOverdue
      ? 'overdue'
      : 'pending';

  // 6. Generate friendly settlement note
  let settlementNote = customNote;
  if (!settlementNote) {
    if (settlementStatus === 'none') {
      settlementNote = 'No money lent, so there is nothing to show here.';
    } else if (settlementStatus === 'settled') {
      settlementNote =
        "Everything's been paid back and we're fully settled. Thanks.";
    } else if (settlementStatus === 'overdue') {
      settlementNote =
        "Some of this is past the date we agreed on. Let me know when you can send the balance. Thanks.";
    } else {
      settlementNote =
        'Here is everything so far. If anything looks off, just tell me.';
    }
  }

  return {
    borrower,
    statementDate,
    items,
    summary: {
      totalLent,
      totalPaid,
      outstandingBalance,
      settlementStatus,
    },
    settlementNote,
    currency: currencySymbol,
  };
}
