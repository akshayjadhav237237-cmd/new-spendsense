/** Small money rules from the audit that need no database. */

import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatFit, formatFitShort, formatINR, roundMoney, setActiveCurrencySymbol } from '../../../core/format/currency';
import { hideAmountsInText } from '../../../core/format/hideAmounts';
import { PLAY_STORE_URL } from '../../../core/format/credit';
import { syncWidgetTotals } from '../../../core/data/dataEvents';
import { calculateBudgetStatus, checkExpensePushingOverBudget } from '../budgetsEngine';
import { getMonthlyBudget } from '../monthlyBudget';
import { calculateSplit } from '../../split/splitEngine';
import { calculateBorrowerStats, buildBorrowerTimeline, formatStatementAsText, generateBorrowerStatement } from '../../borrowers/borrowerAnalytics';
import { buildStatementData } from '../../statement/ledgerCalculator';
import { buildStatementShareText, formatCurrencyString } from '../../statement/statementGenerator';
import { generatePdfStatement } from '../../statement/pdfGenerator';
import { getPeriodDateRange } from '../../summary/dateUtils';
import { daysUntil, goalPercent, isGoalReached } from '../../summary/goalProgress';
import { pendingRecurringTotal } from '../../recap/recapEngine';
import { generateHeatmapSummary } from '../../heatmap/heatmapEngine';
import { buildPersonReminder } from '../../lend/personReminder';
import { replaceExpenseReceipts } from '../../expenses/replaceReceipt';
import type { Borrower, LendingWithDetails, Payment, Receipt } from '../../../db/types';

afterEach(() => {
  setActiveCurrencySymbol('₹');
});

const day = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();
const asha = { id: 'b1', name: 'Asha', phone: null, email: null, notes: null, created_at: 0, updated_at: 0 } as unknown as Borrower;
const loan = (id: string, type: 'lent' | 'borrowed', amount: number) =>
  ({ id, borrower_id: 'b1', borrower_name: 'Asha', type, amount, status: 'pending', created_at: day(2026, 1, 1), due_date: null, note: null }) as unknown as LendingWithDetails;
const pay = (id: string, lending_id: string, amount: number, d = 2) =>
  ({ id, lending_id, amount, payment_date: day(2026, 1, d), note: null, created_at: 0 }) as unknown as Payment;

describe('Formatting', () => {
  it('moves up a unit instead of showing 100K, and never shows -0.00', () => {
    assert.equal(formatINR(99_999, { compact: true }), '₹1L');
    assert.equal(formatINR(9_999_999, { compact: true }), '₹1Cr');
    assert.equal(formatINR(-0.001), '₹0.00');
    assert.equal(roundMoney(0.1 + 0.2), 0.3);
  });
  it('shortens only what would not fit', () => {
    assert.equal(formatFit(1234.5), '₹1,234.50');
    assert.equal(formatFitShort(124_000), '₹1,24,000');
    assert.equal(formatFitShort(12_345_678), '₹1.23Cr');
  });
  it('puts the minus before the symbol on statements', () => {
    assert.equal(formatCurrencyString(-2000, '₹'), '-₹2,000.00');
  });
  it('masks amounts inside ready-made text', () => {
    assert.equal(hideAmountsInText('You owe ₹1,200.50 since May 5'), 'You owe ₹•••• since May 5');
  });
});

describe('Budgets', () => {
  it('is not set when empty, zero or nonsense', () => {
    for (const v of [undefined, '', '0', 'abc']) assert.equal(getMonthlyBudget(() => v), null);
    assert.equal(getMonthlyBudget((k) => (k === 'budget' ? '9000' : undefined)), 9000);
  });
  it('spending exactly the limit is not over it', () => {
    const spent = 33.4 + 33.3 + 33.3 + 0.1 + 0.2 - 0.3;
    assert.equal(calculateBudgetStatus(0.1 + 0.2, 0.3).isOverBudget, false);
    assert.equal(calculateBudgetStatus(spent, 100).isOverBudget, false);
    assert.equal(checkExpensePushingOverBudget(0.1, 0.2, 0.3).isOverBudget, false);
  });
});

describe('Percent splits', () => {
  const parts = (you: number, a: number, b: number) => [
    { borrowerId: 'user', name: 'You', isPayer: true, percentage: you },
    { borrowerId: 'a', name: 'Asha', percentage: a },
    { borrowerId: 'b', name: 'Bala', percentage: b },
  ];
  it('gives the odd paisa to a friend when you pay nothing', () => {
    const r = calculateSplit(100.01, 'percentage', parts(0, 50, 50));
    assert.equal(r.isValid, true);
    assert.equal(r.payerShare.amount, 0);
    assert.equal(r.sum, 100.01);
  });
  it('never makes your share negative', () => {
    const r = calculateSplit(0.03, 'percentage', parts(0, 50, 50));
    assert.ok(r.shares.every((s) => s.amount >= 0));
    assert.equal(r.sum, 0.03);
  });
});

describe('Money you borrowed', () => {
  const loans = [loan('l1', 'lent', 1000), loan('l2', 'borrowed', 5000)];
  it("isn't added to what they owe you", () => {
    const s = calculateBorrowerStats(asha, loans, [pay('p1', 'l1', 400), pay('p2', 'l2', 1000)]);
    assert.equal(s.totalLent, 1000);
    assert.equal(s.totalReturned, 400);
    assert.equal(s.outstandingBalance, 600);
    assert.equal(s.youOwe, 4000);
    assert.equal(buildBorrowerTimeline(loans, [pay('p2', 'l2', 1000)]).length, 1);
  });
  it('never makes a "fully settled" statement', () => {
    const data = buildStatementData({ borrower: asha, lendings: [loans[1]], payments: [] });
    assert.equal(data.summary.settlementStatus, 'none');
    assert.doesNotMatch(data.settlementNote, /settled/i);
  });
  it('leaves no stray paise in a running balance', () => {
    const data = buildStatementData({ borrower: asha, lendings: [loan('l3', 'lent', 100.1)], payments: [pay('p1', 'l3', 33.37), pay('p2', 'l3', 66.73, 3)] });
    assert.equal(data.summary.outstandingBalance, 0);
    assert.equal(data.summary.settlementStatus, 'settled');
  });
});

describe('Made with Sovane', () => {
  const data = buildStatementData({ borrower: asha, lendings: [loan('l1', 'lent', 1000)], payments: [] });
  it('is on the statement text and PDF', async () => {
    assert.ok(buildStatementShareText(data).endsWith(PLAY_STORE_URL));
    const pdf = await generatePdfStatement(data).blob.text();
    assert.ok(pdf.includes(`/URI (${PLAY_STORE_URL})`));
    const text = formatStatementAsText(generateBorrowerStatement(asha, [loan('l1', 'lent', 1000)], []));
    assert.ok(text.includes(PLAY_STORE_URL));
  });
  it("isn't on reminders to friends", () => {
    for (const length of ['short', 'detailed'] as const)
      assert.doesNotMatch(buildPersonReminder('Asha', [loan('l1', 'lent', 1000)], 'friendly' as never, length as never), /Sovane|play\.google/);
  });
});

describe('Comparing with the last period', () => {
  it('uses the same number of days', () => {
    const r = getPeriodDateRange('this-month', new Date(2026, 11, 3, 10));
    assert.equal(new Date(r.prevEndDate).getDate(), 3);
    assert.equal(r.prevLabel, '1–3 November');
  });
  it('uses the whole month when this one is longer', () => {
    const r = getPeriodDateRange('this-month', new Date(2026, 2, 31, 10));
    assert.equal(new Date(r.prevEndDate).getDate(), 28);
    assert.equal(r.prevLabel, 'February');
  });
});

describe('Goals', () => {
  it('is reached only when all of it is saved', () => {
    const g = { current_amount: 9960, target_amount: 10000 };
    assert.equal(isGoalReached(g), false);
    assert.equal(goalPercent(g), 99);
    assert.equal(goalPercent({ current_amount: 10000, target_amount: 10000 }), 100);
  });
  it('counts calendar days', () => {
    assert.equal(daysUntil(day(2026, 12, 5, 23), new Date(2026, 11, 1, 1)), 4);
  });
});

describe('Safe to spend', () => {
  it('takes off every weekly bill left this month', () => {
    const rule = { amount: 100, frequency: 'weekly' as const, next_due_date: day(2026, 12, 4), is_active: 1 };
    assert.equal(pendingRecurringTotal([rule], day(2026, 12, 1), day(2026, 12, 31, 23)), 400);
    assert.equal(pendingRecurringTotal([{ ...rule, is_active: 0 }], day(2026, 12, 1), day(2026, 12, 31)), 0);
  });
});

describe('Currency', () => {
  it('follows Settings in the calendar summary', () => {
    setActiveCurrencySymbol('$');
    const text = generateHeatmapSummary(2026, 11, [], []).summaryText;
    assert.ok(text.includes('$0'));
    assert.doesNotMatch(text, /₹/);
  });
  it("counts only your share of a split on the widget", async () => {
    const now = new Date(2026, 11, 3, 12);
    const sum = await syncWidgetTotals(
      { queryMonthExpenses: async () => [{ amount: 900, my_share: 300, date: now.getTime() }], pushToWidget: async () => true },
      now
    );
    assert.equal(sum?.spentToday, 300);
  });
});

describe('Replacing a receipt', () => {
  const old = { id: 'r1', expense_id: 'e1', file_path: 'old.jpg' } as Receipt;
  const run = async (save: () => Promise<Receipt>) => {
    const calls: string[] = [];
    const result = replaceExpenseReceipts('e1', 'new.jpg', {
      list: async () => [old],
      save: async () => {
        calls.push('save');
        return save();
      },
      deleteFile: async (p) => void calls.push(`file ${p}`),
      deleteRow: async (id) => void calls.push(`row ${id}`),
    });
    return { calls, result };
  };
  it('saves the new one before touching the old one', async () => {
    const { calls, result } = await run(async () => ({ ...old, id: 'r2', file_path: 'new.jpg' }));
    await result;
    assert.deepEqual(calls, ['save', 'row r1', 'file old.jpg']);
  });
  it('keeps the old one when saving fails', async () => {
    const { calls, result } = await run(async () => {
      throw new Error('no space');
    });
    await assert.rejects(result);
    assert.deepEqual(calls, ['save']);
  });
});
