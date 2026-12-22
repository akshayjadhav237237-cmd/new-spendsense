/**
 * SpendSense v2 - Borrower Analytics Engine
 *
 * Deterministic analytics and scoring engine computing:
 * 1. Financial statistics: Total lent, total returned, and outstanding balance.
 * 2. Repayment velocity: Average days to repay loans.
 * 3. On-time performance: Percentage of loans settled before or on due date.
 * 4. Deterministic Reliability Score (out of 100):
 *    - Base score: 100 points
 *    - Penalize: -10 points per overdue day across all loans
 *    - Bonus: +5 points per on-time settled loan
 *    - Penalize: -15 points per unpaid overdue loan
 *    - Clamped strictly between 0 and 100
 *
 * Full formula is documented here and presented in the UI info tooltip.
 */

import type { Borrower, Lending, LendingWithDetails, Payment } from '../../db/types';
import type {
  BorrowerStats,
  ReliabilityBreakdown,
  ReliabilityGrade,
  BorrowerTimelineEvent,
  BorrowerStatement,
} from './types';
import { formatIndianDate } from '../../core/format/date';
import { cleanPaymentNote } from '../statement/ledgerCalculator';
import { formatINR, roundMoney } from '../../core/format/currency';
import { SOVANE_CREDIT } from '../../core/format/credit';

export const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export const RELIABILITY_FORMULA = {
  BASE_SCORE: 100,
  PENALTY_PER_OVERDUE_DAY: 10,
  BONUS_PER_ON_TIME_SETTLEMENT: 5,
  PENALTY_PER_UNPAID_OVERDUE_LOAN: 15,
  MIN_SCORE: 0,
  MAX_SCORE: 100,
} as const;

/**
 * Calculates when a loan was fully settled and whether it was on-time.
 */
interface LoanSettlementAnalysis {
  isSettled: boolean;
  settlementDate: number | null;
  isOnTime: boolean;
  overdueDays: number;
  isUnpaidOverdue: boolean;
}

/**
 * Internal helper to analyze a single loan's settlement status and overdue days.
 */
export function analyzeLoanSettlement(
  loan: Lending | LendingWithDetails,
  payments: Payment[],
  now: number = Date.now()
): LoanSettlementAnalysis {
  const loanPayments = payments
    .filter((p) => p.lending_id === loan.id)
    .sort((a, b) => a.payment_date - b.payment_date || a.created_at - b.created_at);

  const totalPaid = loanPayments.reduce((sum, p) => sum + p.amount, 0);
  const isSettledByAmount = loan.amount > 0 && roundMoney(loan.amount - totalPaid) <= 0;
  const isSettledByStatus =
    loan.status === 'settled' || (loan as any).remaining_amount === 0;
  const isSettled = isSettledByAmount || isSettledByStatus;

  let settlementDate: number | null = null;
  if (isSettled) {
    if (loanPayments.length > 0) {
      let accumulated = 0;
      for (const p of loanPayments) {
        accumulated += p.amount;
        if (roundMoney(loan.amount - accumulated) <= 0) {
          settlementDate = p.payment_date;
          break;
        }
      }
      if (!settlementDate) {
        settlementDate = loanPayments[loanPayments.length - 1].payment_date;
      }
    } else {
      settlementDate = loan.updated_at || loan.created_at;
    }
  }

  // Evaluate due date criteria
  const dueDate = loan.due_date;

  if (isSettled) {
    if (!dueDate || !settlementDate) {
      // Settled without a due date deadline -> counted as on-time
      return {
        isSettled: true,
        settlementDate,
        isOnTime: true,
        overdueDays: 0,
        isUnpaidOverdue: false,
      };
    }

    if (settlementDate <= dueDate) {
      return {
        isSettled: true,
        settlementDate,
        isOnTime: true,
        overdueDays: 0,
        isUnpaidOverdue: false,
      };
    } else {
      // Settled after due date
      const daysLate = Math.max(1, Math.floor((settlementDate - dueDate) / ONE_DAY_MS));
      return {
        isSettled: true,
        settlementDate,
        isOnTime: false,
        overdueDays: daysLate,
        isUnpaidOverdue: false,
      };
    }
  }

  // Not settled yet
  if (dueDate && now > dueDate) {
    const daysOverdue = Math.max(1, Math.floor((now - dueDate) / ONE_DAY_MS));
    return {
      isSettled: false,
      settlementDate: null,
      isOnTime: false,
      overdueDays: daysOverdue,
      isUnpaidOverdue: true,
    };
  }

  // Active, not overdue
  return {
    isSettled: false,
    settlementDate: null,
    isOnTime: false,
    overdueDays: 0,
    isUnpaidOverdue: false,
  };
}

/**
 * Computes a detailed breakdown of the borrower's reliability score.
 */
export function calculateReliabilityBreakdown(
  lendings: (Lending | LendingWithDetails)[],
  payments: Payment[],
  now: number = Date.now()
): ReliabilityBreakdown {
  let totalOverdueDays = 0;
  let unpaidOverdueLoansCount = 0;
  let onTimeSettlementsCount = 0;
  let lateSettlementsCount = 0;
  let settledLoansCount = 0;
  let activeLoansCount = 0;

  for (const loan of lendings) {
    const analysis = analyzeLoanSettlement(loan, payments, now);

    if (analysis.isSettled) {
      settledLoansCount++;
      if (analysis.isOnTime) {
        onTimeSettlementsCount++;
      } else {
        lateSettlementsCount++;
        totalOverdueDays += analysis.overdueDays;
      }
    } else {
      activeLoansCount++;
      if (analysis.isUnpaidOverdue) {
        unpaidOverdueLoansCount++;
        totalOverdueDays += analysis.overdueDays;
      }
    }
  }

  const overdueDaysPenalty =
    totalOverdueDays * RELIABILITY_FORMULA.PENALTY_PER_OVERDUE_DAY;
  const unpaidOverduePenalty =
    unpaidOverdueLoansCount * RELIABILITY_FORMULA.PENALTY_PER_UNPAID_OVERDUE_LOAN;
  const onTimeSettlementBonus =
    onTimeSettlementsCount * RELIABILITY_FORMULA.BONUS_PER_ON_TIME_SETTLEMENT;

  return {
    baseScore: RELIABILITY_FORMULA.BASE_SCORE,
    overdueDaysPenalty,
    unpaidOverduePenalty,
    onTimeSettlementBonus,
    totalOverdueDays,
    unpaidOverdueLoansCount,
    onTimeSettlementsCount,
    lateSettlementsCount,
    activeLoansCount,
    settledLoansCount,
    totalLoansCount: lendings.length,
  };
}

/**
 * Calculates the deterministic reliability score for a borrower out of 100.
 *
 * Formula:
 * Start at 100
 * - 10 per overdue day
 * + 5 per on-time settlement
 * - 15 per unpaid overdue loan
 * Clamped between 0 and 100.
 *
 * @param lendings List of loans for this borrower
 * @param payments List of payments for this borrower's loans
 * @param now Reference timestamp (defaults to Date.now())
 * @returns Reliability score integer between 0 and 100
 */
export function calculateBorrowerReliability(
  lendings: (Lending | LendingWithDetails)[],
  payments: Payment[],
  now: number = Date.now()
): number {
  const breakdown = calculateReliabilityBreakdown(lendings, payments, now);
  const rawScore =
    breakdown.baseScore -
    breakdown.overdueDaysPenalty -
    breakdown.unpaidOverduePenalty +
    breakdown.onTimeSettlementBonus;

  return Math.max(
    RELIABILITY_FORMULA.MIN_SCORE,
    Math.min(RELIABILITY_FORMULA.MAX_SCORE, rawScore)
  );
}

/**
 * Maps numeric reliability score to categorical grade.
 * - green: >= 80 (excellent)
 * - yellow: 50 - 79 (fair)
 * - red: < 50 (poor)
 */
export function getReliabilityGrade(score: number): ReliabilityGrade {
  if (score >= 80) return 'excellent';
  if (score >= 50) return 'fair';
  return 'poor';
}

/**
 * Computes comprehensive borrower statistics including total lent, returned,
 * outstanding, average days to repay, on-time percentage, and reliability score.
 */
export function calculateBorrowerStats(
  borrower: Borrower,
  lendings: (Lending | LendingWithDetails)[],
  payments: Payment[],
  now: number = Date.now()
): BorrowerStats {
  // Filter lendings specifically for this borrower if mixed list passed
  const allLoans = lendings.filter(
    (l) => !l.borrower_id || l.borrower_id === borrower.id
  );
  // Money you borrowed from them is a debt of yours, so it stays out of what they owe.
  const borrowerLendings = allLoans.filter(isLent);
  const borrowedFromThem = allLoans.filter((l) => !isLent(l));
  const lendingIds = new Set(borrowerLendings.map((l) => l.id));
  const borrowerPayments = payments.filter((p) => lendingIds.has(p.lending_id));

  // 1. Total lent & returned
  const totalLent = roundMoney(borrowerLendings.reduce((sum, l) => sum + (Number(l.amount) || 0), 0));
  const totalReturned = roundMoney(borrowerPayments.reduce(
    (sum, p) => sum + (Number(p.amount) || 0),
    0
  ));
  const outstandingBalance = Math.max(0, roundMoney(totalLent - totalReturned));
  const youOwe = roundMoney(
    borrowedFromThem.reduce((sum, l) => {
      if (l.status === 'settled') return sum;
      const paid = payments.reduce((s, p) => (p.lending_id === l.id ? s + (Number(p.amount) || 0) : s), 0);
      return sum + Math.max(0, (Number(l.amount) || 0) - paid);
    }, 0)
  );

  // 2. Average days to repay for settled loans
  let totalDaysToRepay = 0;
  let settledWithRepaymentDurationCount = 0;

  for (const loan of borrowerLendings) {
    const analysis = analyzeLoanSettlement(loan, borrowerPayments, now);
    if (analysis.isSettled && analysis.settlementDate) {
      const days = Math.max(
        0,
        Math.round((analysis.settlementDate - loan.created_at) / ONE_DAY_MS)
      );
      totalDaysToRepay += days;
      settledWithRepaymentDurationCount++;
    }
  }

  const averageDaysToRepay =
    settledWithRepaymentDurationCount > 0
      ? Math.round(totalDaysToRepay / settledWithRepaymentDurationCount)
      : null;

  // 3. Reliability score and breakdown
  const reliabilityBreakdown = calculateReliabilityBreakdown(
    borrowerLendings,
    borrowerPayments,
    now
  );

  // 4. On-time percentage (settled before or on due date)
  // Evaluates settled loans and unpaid overdue loans
  const totalEvaluated =
    reliabilityBreakdown.settledLoansCount +
    reliabilityBreakdown.unpaidOverdueLoansCount;

  const hasHistory = totalEvaluated > 0;
  const reliabilityScore = hasHistory
    ? Math.max(
        RELIABILITY_FORMULA.MIN_SCORE,
        Math.min(
          RELIABILITY_FORMULA.MAX_SCORE,
          reliabilityBreakdown.baseScore -
            reliabilityBreakdown.overdueDaysPenalty -
            reliabilityBreakdown.unpaidOverduePenalty +
            reliabilityBreakdown.onTimeSettlementBonus
        )
      )
    : null;
  const reliabilityGrade =
    reliabilityScore !== null ? getReliabilityGrade(reliabilityScore) : null;

  const onTimePercentage = hasHistory
    ? Math.round((reliabilityBreakdown.onTimeSettlementsCount / totalEvaluated) * 100)
    : null;

  return {
    totalLent,
    totalReturned,
    outstandingBalance,
    youOwe,
    averageDaysToRepay,
    onTimePercentage,
    reliabilityScore,
    reliabilityGrade,
    reliabilityBreakdown,
  };
}

const isLent = (loan: { type?: string }) => loan.type !== 'borrowed';

/**
 * Builds a unified chronological timeline combining all loan creations
 * and payment installments with running remaining balance.
 * Returns events in descending order (newest first).
 */
export function buildBorrowerTimeline(
  lendings: (Lending | LendingWithDetails)[],
  payments: Payment[]
): BorrowerTimelineEvent[] {
  const events: BorrowerTimelineEvent[] = [];
  // Only money you lent: borrowed loans would add to a balance they don't owe.
  const lentLoans = lendings.filter(isLent);
  const lentIds = new Set(lentLoans.map((l) => l.id));

  // Add loan creation events
  for (const loan of lentLoans) {
    events.push({
      id: `loan-${loan.id}`,
      type: 'loan',
      date: loan.created_at,
      amount: loan.amount,
      lendingId: loan.id,
      note: loan.note,
      remainingBalance: 0, // Calculated below
      status: loan.status,
      dueDate: loan.due_date,
    });
  }

  // Add payment events
  for (const pmt of payments) {
    if (!lentIds.has(pmt.lending_id)) continue;
    events.push({
      id: `pmt-${pmt.id}`,
      type: 'payment',
      date: pmt.payment_date,
      amount: pmt.amount,
      lendingId: pmt.lending_id,
      note: cleanPaymentNote(pmt.note) || null,
      remainingBalance: 0, // Calculated below
    });
  }

  // Sort chronologically ascending to compute progressive running balance
  events.sort((a, b) => {
    if (a.date !== b.date) {
      return a.date - b.date;
    }
    // If same timestamp, loan event happens before payment
    if (a.type !== b.type) {
      return a.type === 'loan' ? -1 : 1;
    }
    return a.id.localeCompare(b.id);
  });

  let runningBalance = 0;
  for (const event of events) {
    if (event.type === 'loan') {
      runningBalance = roundMoney(runningBalance + event.amount);
    } else {
      runningBalance = Math.max(0, roundMoney(runningBalance - event.amount));
    }
    event.remainingBalance = runningBalance;
  }

  // Return in descending order (newest first) for UI timeline
  return events.reverse();
}

/**
 * Generates an itemized statement object for a borrower.
 */
export function generateBorrowerStatement(
  borrower: Borrower,
  lendings: (Lending | LendingWithDetails)[],
  payments: Payment[],
  now: number = Date.now()
): BorrowerStatement {
  const stats = calculateBorrowerStats(borrower, lendings, payments, now);
  const transactions = buildBorrowerTimeline(lendings, payments);

  return {
    borrower,
    generatedAt: now,
    totalLent: stats.totalLent,
    totalReturned: stats.totalReturned,
    outstandingBalance: stats.outstandingBalance,
    activeLoansCount: stats.reliabilityBreakdown.activeLoansCount,
    settledLoansCount: stats.reliabilityBreakdown.settledLoansCount,
    reliabilityScore: stats.reliabilityScore,
    onTimePercentage: stats.onTimePercentage,
    transactions,
  };
}

/**
 * Formats a borrower statement as shareable formatted plain text for WhatsApp or clipboard.
 */
export function formatStatementAsText(statement: BorrowerStatement): string {
  const {
    borrower,
    generatedAt,
    totalLent,
    totalReturned,
    outstandingBalance,
    reliabilityScore,
    onTimePercentage,
    transactions,
  } = statement;

  const dateStr = formatIndianDate(generatedAt, 'medium');
  const gradeLabel =
    reliabilityScore === null
      ? 'No score yet'
      : reliabilityScore >= 80
      ? 'Excellent'
      : reliabilityScore >= 50
      ? 'Fair'
      : 'Often late';

  const lines: string[] = [
    `*SOVANE ACCOUNT STATEMENT*`,
    `Generated: ${dateStr}`,
    `----------------------------------------`,
    `*Borrower Details:*`,
    `Name: ${borrower.name}`,
  ];

  if (borrower.phone) {
    lines.push(`Phone: ${borrower.phone}`);
  }
  if (borrower.email) {
    lines.push(`Email: ${borrower.email}`);
  }

  lines.push(
    `----------------------------------------`,
    `*Financial Summary:*`,
    `• Total Lent: ${formatINR(totalLent)}`,
    `• Total Returned: ${formatINR(totalReturned)}`,
    `• Outstanding Balance: ${formatINR(outstandingBalance)}`,
    reliabilityScore !== null
      ? `• Score ${reliabilityScore}/100 (${gradeLabel})`
      : `• Score: No score yet`,
    `• Paid on time: ${onTimePercentage !== null ? `${onTimePercentage}%` : '—'}`,
    `----------------------------------------`,
    `*Transaction History:*`
  );

  if (transactions.length === 0) {
    lines.push(`No history yet.`);
  } else {
    // Show in chronological order for text statement readability
    const chronological = [...transactions].reverse();
    for (const tx of chronological) {
      const txDate = formatIndianDate(tx.date, 'short');
      const action = tx.type === 'loan' ? 'Lent' : 'Paid back';
      const sign = tx.type === 'loan' ? '+' : '-';
      const noteStr = tx.note ? ` (${tx.note})` : '';
      lines.push(
        `• ${txDate}: ${action} ${sign}${formatINR(tx.amount)}${noteStr} | Bal: ${formatINR(
          tx.remainingBalance
        )}`
      );
    }
  }

  lines.push(
    `----------------------------------------`,
    SOVANE_CREDIT
  );

  return lines.join('\n');
}
