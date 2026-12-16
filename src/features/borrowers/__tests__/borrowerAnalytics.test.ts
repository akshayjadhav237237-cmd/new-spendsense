/**
 * SpendSense v2 - Borrower Analytics Engine Unit Tests
 * Testing reliability score calculations, edge cases (no loans, partial payments, all overdue),
 * clamping, repayment velocity, on-time percentage, and chronological timeline.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateBorrowerReliability,
  calculateReliabilityBreakdown,
  calculateBorrowerStats,
  buildBorrowerTimeline,
  generateBorrowerStatement,
  formatStatementAsText,
  ONE_DAY_MS,
  RELIABILITY_FORMULA,
} from '../borrowerAnalytics';
import type { Borrower, Lending, Payment } from '../../../db/types';

describe('Borrower Analytics & Reliability Engine', () => {
  const dummyBorrower: Borrower = {
    id: 'bor-1',
    name: 'Rahul Sharma',
    phone: '9876543210',
    email: 'rahul@example.com',
    notes: 'Colleague',
    created_at: 1000000,
    updated_at: 1000000,
  };

  it('exports canonical formula constants matching specification', () => {
    assert.strictEqual(RELIABILITY_FORMULA.BASE_SCORE, 100);
    assert.strictEqual(RELIABILITY_FORMULA.PENALTY_PER_OVERDUE_DAY, 10);
    assert.strictEqual(RELIABILITY_FORMULA.BONUS_PER_ON_TIME_SETTLEMENT, 5);
    assert.strictEqual(RELIABILITY_FORMULA.PENALTY_PER_UNPAID_OVERDUE_LOAN, 15);
    assert.strictEqual(RELIABILITY_FORMULA.MIN_SCORE, 0);
    assert.strictEqual(RELIABILITY_FORMULA.MAX_SCORE, 100);
  });

  it('Edge Case: returns base score 100 when borrower has no loans', () => {
    const lendings: Lending[] = [];
    const payments: Payment[] = [];

    const score = calculateBorrowerReliability(lendings, payments);
    assert.strictEqual(score, 100);

    const stats = calculateBorrowerStats(dummyBorrower, lendings, payments);
    assert.strictEqual(stats.totalLent, 0);
    assert.strictEqual(stats.totalReturned, 0);
    assert.strictEqual(stats.outstandingBalance, 0);
    assert.strictEqual(stats.averageDaysToRepay, null);
    assert.strictEqual(stats.onTimePercentage, 100);
    assert.strictEqual(stats.reliabilityScore, 100);
    assert.strictEqual(stats.reliabilityGrade, 'excellent');
  });

  it('awards +5 per on-time settlement and clamps at 100', () => {
    const baseTime = 10_000_000;
    const loan: Lending = {
      id: 'l-1',
      borrower_id: dummyBorrower.id,
      amount: 5000,
      type: 'lent',
      due_date: baseTime + 10 * ONE_DAY_MS,
      status: 'settled',
      note: 'Advance',
      created_at: baseTime,
      updated_at: baseTime + 5 * ONE_DAY_MS,
    };
    const payment: Payment = {
      id: 'p-1',
      lending_id: 'l-1',
      amount: 5000,
      payment_date: baseTime + 5 * ONE_DAY_MS, // Paid 5 days before due date
      note: 'Returned full',
      created_at: baseTime + 5 * ONE_DAY_MS,
    };

    const breakdown = calculateReliabilityBreakdown([loan], [payment]);
    assert.strictEqual(breakdown.onTimeSettlementsCount, 1);
    assert.strictEqual(breakdown.onTimeSettlementBonus, 5);
    assert.strictEqual(breakdown.totalOverdueDays, 0);
    assert.strictEqual(breakdown.unpaidOverdueLoansCount, 0);

    // Raw score is 105, clamped to 100
    const score = calculateBorrowerReliability([loan], [payment]);
    assert.strictEqual(score, 100);
  });

  it('treats settlement on the exact due date as on-time', () => {
    const baseTime = 10_000_000;
    const dueDate = baseTime + 7 * ONE_DAY_MS;
    const loan: Lending = {
      id: 'l-exact',
      borrower_id: dummyBorrower.id,
      amount: 4000,
      type: 'lent',
      due_date: dueDate,
      status: 'settled',
      note: 'Same day settlement',
      created_at: baseTime,
      updated_at: dueDate,
    };
    const payment: Payment = {
      id: 'p-exact',
      lending_id: 'l-exact',
      amount: 4000,
      payment_date: dueDate, // Paid exactly on due date
      note: 'On time',
      created_at: dueDate,
    };

    const breakdown = calculateReliabilityBreakdown([loan], [payment]);
    assert.strictEqual(breakdown.onTimeSettlementsCount, 1);
    assert.strictEqual(breakdown.totalOverdueDays, 0);
    assert.strictEqual(calculateBorrowerReliability([loan], [payment]), 100);
  });

  it('treats loan settled without a due date as on-time', () => {
    const baseTime = 10_000_000;
    const loan: Lending = {
      id: 'l-nodue',
      borrower_id: dummyBorrower.id,
      amount: 2500,
      type: 'lent',
      due_date: null,
      status: 'settled',
      note: 'No deadline loan',
      created_at: baseTime,
      updated_at: baseTime + 3 * ONE_DAY_MS,
    };
    const payment: Payment = {
      id: 'p-nodue',
      lending_id: 'l-nodue',
      amount: 2500,
      payment_date: baseTime + 3 * ONE_DAY_MS,
      note: 'Settled',
      created_at: baseTime + 3 * ONE_DAY_MS,
    };

    const breakdown = calculateReliabilityBreakdown([loan], [payment]);
    assert.strictEqual(breakdown.onTimeSettlementsCount, 1);
    assert.strictEqual(breakdown.totalOverdueDays, 0);
    assert.strictEqual(calculateBorrowerReliability([loan], [payment]), 100);
  });

  it('penalizes -10 per overdue day when loan is settled late', () => {
    const baseTime = 10_000_000;
    const dueDate = baseTime + 5 * ONE_DAY_MS;
    const settleDate = dueDate + 2 * ONE_DAY_MS; // 2 days late

    const loan: Lending = {
      id: 'l-2',
      borrower_id: dummyBorrower.id,
      amount: 2000,
      type: 'lent',
      due_date: dueDate,
      status: 'settled',
      note: 'Dinner split',
      created_at: baseTime,
      updated_at: settleDate,
    };
    const payment: Payment = {
      id: 'p-2',
      lending_id: 'l-2',
      amount: 2000,
      payment_date: settleDate,
      note: 'Settled late',
      created_at: settleDate,
    };

    const breakdown = calculateReliabilityBreakdown([loan], [payment]);
    assert.strictEqual(breakdown.lateSettlementsCount, 1);
    assert.strictEqual(breakdown.totalOverdueDays, 2);
    assert.strictEqual(breakdown.overdueDaysPenalty, 20); // 2 * 10
    assert.strictEqual(breakdown.onTimeSettlementsCount, 0);
    assert.strictEqual(breakdown.unpaidOverdueLoansCount, 0);

    // Score: 100 - 20 = 80
    const score = calculateBorrowerReliability([loan], [payment]);
    assert.strictEqual(score, 80);
    assert.strictEqual(calculateBorrowerStats(dummyBorrower, [loan], [payment]).reliabilityGrade, 'excellent');
  });

  it('penalizes -15 for unpaid overdue loan plus -10 per overdue day', () => {
    const baseTime = 10_000_000;
    const dueDate = baseTime + 5 * ONE_DAY_MS;
    const currentTime = dueDate + 3 * ONE_DAY_MS; // 3 days overdue currently

    const loan: Lending = {
      id: 'l-3',
      borrower_id: dummyBorrower.id,
      amount: 10000,
      type: 'lent',
      due_date: dueDate,
      status: 'pending',
      note: 'Emergency cash',
      created_at: baseTime,
      updated_at: baseTime,
    };

    const breakdown = calculateReliabilityBreakdown([loan], [], currentTime);
    assert.strictEqual(breakdown.unpaidOverdueLoansCount, 1);
    assert.strictEqual(breakdown.unpaidOverduePenalty, 15);
    assert.strictEqual(breakdown.totalOverdueDays, 3);
    assert.strictEqual(breakdown.overdueDaysPenalty, 30); // 3 * 10

    // Score: 100 - 15 - 30 = 55
    const score = calculateBorrowerReliability([loan], [], currentTime);
    assert.strictEqual(score, 55);

    const stats = calculateBorrowerStats(dummyBorrower, [loan], [], currentTime);
    assert.strictEqual(stats.reliabilityScore, 55);
    assert.strictEqual(stats.reliabilityGrade, 'fair');
    assert.strictEqual(stats.outstandingBalance, 10000);
    assert.strictEqual(stats.onTimePercentage, 0); // 0 out of 1 evaluated
  });

  it('Edge Case: handles partial payments on overdue loan without clearing overdue penalty', () => {
    const baseTime = 10_000_000;
    const dueDate = baseTime + 5 * ONE_DAY_MS;
    const currentTime = dueDate + 4 * ONE_DAY_MS; // 4 days overdue

    const loan: Lending = {
      id: 'l-4',
      borrower_id: dummyBorrower.id,
      amount: 10000,
      type: 'lent',
      due_date: dueDate,
      status: 'pending',
      note: 'Project advance',
      created_at: baseTime,
      updated_at: baseTime,
    };
    const partialPayment: Payment = {
      id: 'p-4',
      lending_id: 'l-4',
      amount: 4000, // Only 4000 of 10000 paid
      payment_date: dueDate - 1 * ONE_DAY_MS,
      note: 'Partial installment',
      created_at: dueDate - 1 * ONE_DAY_MS,
    };

    const breakdown = calculateReliabilityBreakdown([loan], [partialPayment], currentTime);
    assert.strictEqual(breakdown.unpaidOverdueLoansCount, 1);
    assert.strictEqual(breakdown.totalOverdueDays, 4);

    // Score: 100 - 15 - (4 * 10) = 45 (< 50 => poor)
    const score = calculateBorrowerReliability([loan], [partialPayment], currentTime);
    assert.strictEqual(score, 45);

    const stats = calculateBorrowerStats(dummyBorrower, [loan], [partialPayment], currentTime);
    assert.strictEqual(stats.outstandingBalance, 6000);
    assert.strictEqual(stats.totalReturned, 4000);
    assert.strictEqual(stats.totalLent, 10000);
    assert.strictEqual(stats.reliabilityGrade, 'poor');
  });

  it('accumulates installments and accurately identifies final settlement date', () => {
    const baseTime = 10_000_000;
    const dueDate = baseTime + 10 * ONE_DAY_MS;

    const loan: Lending = {
      id: 'l-install',
      borrower_id: dummyBorrower.id,
      amount: 6000,
      type: 'lent',
      due_date: dueDate,
      status: 'settled',
      note: 'Installment loan',
      created_at: baseTime,
      updated_at: baseTime + 8 * ONE_DAY_MS,
    };

    // 3 installments of 2000 each:
    // Installment 1: Day 2 (balance remaining 4000)
    // Installment 2: Day 5 (balance remaining 2000)
    // Installment 3: Day 8 (balance reaches 0 -> settled on Day 8, before due date Day 10)
    const payments: Payment[] = [
      {
        id: 'p-inst-1',
        lending_id: 'l-install',
        amount: 2000,
        payment_date: baseTime + 2 * ONE_DAY_MS,
        note: 'Part 1',
        created_at: baseTime + 2 * ONE_DAY_MS,
      },
      {
        id: 'p-inst-2',
        lending_id: 'l-install',
        amount: 2000,
        payment_date: baseTime + 5 * ONE_DAY_MS,
        note: 'Part 2',
        created_at: baseTime + 5 * ONE_DAY_MS,
      },
      {
        id: 'p-inst-3',
        lending_id: 'l-install',
        amount: 2000,
        payment_date: baseTime + 8 * ONE_DAY_MS,
        note: 'Part 3 (final)',
        created_at: baseTime + 8 * ONE_DAY_MS,
      },
    ];

    const breakdown = calculateReliabilityBreakdown([loan], payments);
    assert.strictEqual(breakdown.settledLoansCount, 1);
    assert.strictEqual(breakdown.onTimeSettlementsCount, 1);
    assert.strictEqual(breakdown.lateSettlementsCount, 0);
    assert.strictEqual(breakdown.totalOverdueDays, 0);

    const stats = calculateBorrowerStats(dummyBorrower, [loan], payments);
    assert.strictEqual(stats.outstandingBalance, 0);
    assert.strictEqual(stats.averageDaysToRepay, 8); // 8 days from creation
    assert.strictEqual(stats.onTimePercentage, 100);
    assert.strictEqual(stats.reliabilityScore, 100);
  });

  it('Edge Case: clamps score at minimum 0 when loans are heavily overdue', () => {
    const baseTime = 10_000_000;
    const dueDate = baseTime + 2 * ONE_DAY_MS;
    const currentTime = dueDate + 30 * ONE_DAY_MS; // 30 days overdue

    const loan1: Lending = {
      id: 'l-5',
      borrower_id: dummyBorrower.id,
      amount: 20000,
      type: 'lent',
      due_date: dueDate,
      status: 'pending',
      note: 'Loan 1',
      created_at: baseTime,
      updated_at: baseTime,
    };
    const loan2: Lending = {
      id: 'l-6',
      borrower_id: dummyBorrower.id,
      amount: 15000,
      type: 'lent',
      due_date: dueDate,
      status: 'pending',
      note: 'Loan 2',
      created_at: baseTime,
      updated_at: baseTime,
    };

    // Unpaid overdue penalty: 2 * 15 = 30
    // Overdue days: 60 * 10 = 600
    // Raw score: 100 - 30 - 600 = -530 => clamped to 0
    const score = calculateBorrowerReliability([loan1, loan2], [], currentTime);
    assert.strictEqual(score, 0);

    const stats = calculateBorrowerStats(dummyBorrower, [loan1, loan2], [], currentTime);
    assert.strictEqual(stats.reliabilityScore, 0);
    assert.strictEqual(stats.reliabilityGrade, 'poor');
  });

  it('calculates average days to repay across multiple settled loans', () => {
    const baseTime = 10_000_000;

    // Loan 1: Repaid in 4 days
    const loan1: Lending = {
      id: 'l-rep-1',
      borrower_id: dummyBorrower.id,
      amount: 3000,
      type: 'lent',
      due_date: baseTime + 10 * ONE_DAY_MS,
      status: 'settled',
      note: 'Loan 1',
      created_at: baseTime,
      updated_at: baseTime + 4 * ONE_DAY_MS,
    };
    const pmt1: Payment = {
      id: 'p-rep-1',
      lending_id: 'l-rep-1',
      amount: 3000,
      payment_date: baseTime + 4 * ONE_DAY_MS,
      note: 'Full',
      created_at: baseTime + 4 * ONE_DAY_MS,
    };

    // Loan 2: Repaid in 10 days
    const loan2: Lending = {
      id: 'l-rep-2',
      borrower_id: dummyBorrower.id,
      amount: 5000,
      type: 'lent',
      due_date: baseTime + 15 * ONE_DAY_MS,
      status: 'settled',
      note: 'Loan 2',
      created_at: baseTime,
      updated_at: baseTime + 10 * ONE_DAY_MS,
    };
    const pmt2: Payment = {
      id: 'p-rep-2',
      lending_id: 'l-rep-2',
      amount: 5000,
      payment_date: baseTime + 10 * ONE_DAY_MS,
      note: 'Full',
      created_at: baseTime + 10 * ONE_DAY_MS,
    };

    const stats = calculateBorrowerStats(dummyBorrower, [loan1, loan2], [pmt1, pmt2]);
    // Average days: (4 + 10) / 2 = 7 days
    assert.strictEqual(stats.averageDaysToRepay, 7);
    assert.strictEqual(stats.onTimePercentage, 100);
    assert.strictEqual(stats.outstandingBalance, 0);
    assert.strictEqual(stats.totalLent, 8000);
    assert.strictEqual(stats.totalReturned, 8000);
  });

  it('builds a unified chronological timeline with accurate progressive running balance', () => {
    const t0 = 10_000_000;
    const t1 = t0 + 1 * ONE_DAY_MS;
    const t2 = t0 + 3 * ONE_DAY_MS;
    const t3 = t0 + 5 * ONE_DAY_MS;

    const loan1: Lending = {
      id: 'l-tl-1',
      borrower_id: dummyBorrower.id,
      amount: 10000,
      type: 'lent',
      due_date: null,
      status: 'pending',
      note: 'First loan',
      created_at: t0,
      updated_at: t0,
    };
    const payment1: Payment = {
      id: 'p-tl-1',
      lending_id: 'l-tl-1',
      amount: 3000,
      payment_date: t1,
      note: 'Part 1',
      created_at: t1,
    };
    const loan2: Lending = {
      id: 'l-tl-2',
      borrower_id: dummyBorrower.id,
      amount: 5000,
      type: 'lent',
      due_date: null,
      status: 'pending',
      note: 'Second loan',
      created_at: t2,
      updated_at: t2,
    };
    const payment2: Payment = {
      id: 'p-tl-2',
      lending_id: 'l-tl-1',
      amount: 7000,
      payment_date: t3,
      note: 'Part 2',
      created_at: t3,
    };

    // Timeline is returned descending (newest first):
    // 1. t3: payment2 7000 -> balance becomes 5000
    // 2. t2: loan2 5000 -> balance was 12000
    // 3. t1: payment1 3000 -> balance was 7000
    // 4. t0: loan1 10000 -> balance was 10000
    const timeline = buildBorrowerTimeline([loan1, loan2], [payment1, payment2]);
    assert.strictEqual(timeline.length, 4);

    assert.strictEqual(timeline[0].id, 'pmt-p-tl-2');
    assert.strictEqual(timeline[0].remainingBalance, 5000);

    assert.strictEqual(timeline[1].id, 'loan-l-tl-2');
    assert.strictEqual(timeline[1].remainingBalance, 12000);

    assert.strictEqual(timeline[2].id, 'pmt-p-tl-1');
    assert.strictEqual(timeline[2].remainingBalance, 7000);

    assert.strictEqual(timeline[3].id, 'loan-l-tl-1');
    assert.strictEqual(timeline[3].remainingBalance, 10000);
  });

  it('generates borrower statement and formatted text with summary', () => {
    const baseTime = 10_000_000;
    const loan: Lending = {
      id: 'l-stmt',
      borrower_id: dummyBorrower.id,
      amount: 15000,
      type: 'lent',
      due_date: baseTime + 10 * ONE_DAY_MS,
      status: 'pending',
      note: 'Equipment purchase',
      created_at: baseTime,
      updated_at: baseTime,
    };
    const payment: Payment = {
      id: 'p-stmt',
      lending_id: 'l-stmt',
      amount: 5000,
      payment_date: baseTime + 3 * ONE_DAY_MS,
      note: 'First installment',
      created_at: baseTime + 3 * ONE_DAY_MS,
    };

    const statement = generateBorrowerStatement(
      dummyBorrower,
      [loan],
      [payment],
      baseTime + 4 * ONE_DAY_MS
    );
    assert.strictEqual(statement.borrower.name, 'Rahul Sharma');
    assert.strictEqual(statement.totalLent, 15000);
    assert.strictEqual(statement.totalReturned, 5000);
    assert.strictEqual(statement.outstandingBalance, 10000);
    assert.strictEqual(statement.transactions.length, 2);

    const text = formatStatementAsText(statement);
    assert.ok(text.includes('SPENDSENSE ACCOUNT STATEMENT'));
    assert.ok(text.includes('Rahul Sharma'));
    assert.ok(text.includes('Outstanding Balance: ₹10,000'));
    assert.ok(text.includes('Equipment purchase'));
  });
});
