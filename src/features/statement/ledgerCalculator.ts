/**
 * SpendSense v2 - Statement Ledger Calculator
 * Transforms raw lending records and payment transactions into a sorted,
 * running-balance itemized ledger with summaries.
 */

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
export function buildStatementData({
  borrower,
  lendings,
  payments = [],
  statementDate = Date.now(),
  customNote,
  currencySymbol = '₹',
}: BuildStatementDataInput): StatementData {
  const rawEntries: Array<{
    id: string;
    date: number;
    type: 'loan' | 'payment';
    description: string;
    referenceId?: string;
    amount: number;
  }> = [];

  // 1. Process all loans
  for (const loan of lendings) {
    const isLent = loan.type === 'lent';
    const desc = loan.note
      ? loan.note
      : isLent
      ? 'Loan Disbursed'
      : 'Funds Borrowed';

    rawEntries.push({
      id: loan.id,
      date: loan.created_at || statementDate,
      type: 'loan',
      description: desc,
      referenceId: loan.id,
      amount: Number(loan.amount) || 0,
    });
  }

  // 2. Process all payments
  for (const pmt of payments) {
    const desc = pmt.note ? pmt.note : 'Repayment Received';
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
      totalLent += lentAmount;
      runningBalance += lentAmount;
    } else {
      paidAmount = raw.amount;
      totalPaid += paidAmount;
      runningBalance -= paidAmount;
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
  for (const loan of lendings) {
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
    outstandingBalance <= 0
      ? 'settled'
      : hasOverdue
      ? 'overdue'
      : 'pending';

  // 6. Generate friendly settlement note
  let settlementNote = customNote;
  if (!settlementNote) {
    if (settlementStatus === 'settled') {
      settlementNote =
        'All loans and repayments have been fully settled. Thank you for keeping our finances transparent and honoring all commitments!';
    } else if (settlementStatus === 'overdue') {
      settlementNote =
        'Kindly review the outstanding balance above. One or more items are past the agreed due date. Please let me know when we can settle this balance. Thank you!';
    } else {
      settlementNote =
        'Thank you for keeping our transactions clear and transparent! If you have any questions or notice any discrepancy in this statement, please feel free to reach out.';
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
