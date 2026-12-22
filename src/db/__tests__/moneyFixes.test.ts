/**
 * Money bugs found in the audit, against the real repositories
 * on the in-memory database.
 */

import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getDb, runInTransaction, borrowersRepo, expensesRepo, lendingsRepo, paymentsRepo, recurringRepo, accountsRepo } from '../index';
import { SplitAlreadyPaidError } from '../repositories/splits';
import { addPaymentsWithTx } from '../../core/data/usePayments';
import { executeSplit } from '../../features/split/splitEngine';
import { spreadPayment } from '../../features/lend/PaymentSheet';
import { checkAndProcessRecurring } from '../../features/settings/recurringEngine';
import { USER_BORROWER_ID } from '../../features/split/types';

const RealDate = Date;
let offset = 0;
(globalThis as { Date: unknown }).Date = class extends RealDate {
  constructor(...args: unknown[]) {
    if (args.length === 0) super(RealDate.now() + offset);
    else super(...(args as [number]));
  }
  static now() {
    return RealDate.now() + offset;
  }
};
const at = (y: number, m: number, d: number, h = 12) => new RealDate(y, m - 1, d, h).getTime();
const setNow = (y: number, m: number, d: number) => {
  offset = at(y, m, d) - RealDate.now();
};
const ymd = (t: number) => {
  const d = new RealDate(t);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

afterEach(async () => {
  offset = 0;
  const db = await getDb();
  for (const t of ['payments', 'split_shares', 'split_groups', 'lendings', 'expenses', 'recurring']) {
    await db.run(`DELETE FROM ${t};`);
  }
});

const person = (name: string) => borrowersRepo.create({ name });
const loan = (borrower_id: string, amount: number) =>
  lendingsRepo.create({ borrower_id, amount, type: 'lent', status: 'pending' });
const left = async (id: string) => (await lendingsRepo.getAll()).find((l) => l.id === id);

async function expense(amount: number, date = Date.now()) {
  const [acc] = await accountsRepo.getAll();
  return expensesRepo.create({ account_id: acc.id, category_id: 'cat_food', amount, note: 'Dinner', date, payment_mode: 'upi' });
}
async function splitThreeWays(amount: number) {
  const e = await expense(amount);
  const a = await person('Asha');
  const b = await person('Bala');
  await executeSplit({
    expenseId: e.id,
    total: amount,
    mode: 'equal',
    participants: [
      { borrowerId: USER_BORROWER_ID, name: 'You', isPayer: true },
      { borrowerId: a.id, name: 'Asha' },
      { borrowerId: b.id, name: 'Bala' },
    ],
  });
  return { e, a, b };
}
const share = async (id: string) => (await expensesRepo.getAll()).find((x) => x.id === id)?.my_share;

describe('Undoing "Mark as paid"', () => {
  it('takes its own payment back and leaves the real ones', async () => {
    const l = await loan((await person('Asha')).id, 1000);
    await paymentsRepo.create({ lending_id: l.id, amount: 300, payment_date: Date.now() });
    await lendingsRepo.settle(l.id, 'Settled');
    assert.equal((await left(l.id))?.remaining_amount, 0);
    await lendingsRepo.undoSettle(l.id);
    const after = await left(l.id);
    assert.equal(after?.remaining_amount, 700);
    assert.notEqual(after?.status, 'settled');
    assert.deepEqual((await paymentsRepo.getByLendingId(l.id)).map((p) => p.amount), [300]);
  });

  it("won't delete a payment the user recorded", async () => {
    const l = await loan((await person('Asha')).id, 500);
    await paymentsRepo.create({ lending_id: l.id, amount: 500, payment_date: Date.now() });
    await assert.rejects(lendingsRepo.undoSettle(l.id), /Delete a payment/);
    assert.equal((await paymentsRepo.getByLendingId(l.id)).length, 1);
  });
});

describe('Payments with paise', () => {
  it('accepts the last part of an uneven amount and settles the loan', async () => {
    const l = await loan((await person('Asha')).id, 100.1);
    await addPaymentsWithTx([{ lending_id: l.id, amount: 33.37, payment_date: Date.now() }]);
    assert.equal((await left(l.id))?.remaining_amount, 66.73);
    await addPaymentsWithTx([{ lending_id: l.id, amount: 66.73, payment_date: Date.now() }]);
    assert.equal((await left(l.id))?.remaining_amount, 0);
    assert.equal((await left(l.id))?.status, 'settled');
  });

  it('saves a payment across several loans completely or not at all', async () => {
    const p = await person('Asha');
    const one = await loan(p.id, 100);
    const two = await loan(p.id, 50);
    await assert.rejects(
      addPaymentsWithTx([
        { lending_id: one.id, amount: 100, payment_date: Date.now() },
        { lending_id: two.id, amount: 60, payment_date: Date.now() },
      ])
    );
    assert.equal((await left(one.id))?.remaining_amount, 100);
    assert.equal((await left(two.id))?.remaining_amount, 50);
  });

  it('spreads one payment oldest first without losing a paisa', () => {
    assert.deepEqual(spreadPayment([{ id: 'a', remaining: 33.37 }, { id: 'b', remaining: 66.73 }], 50.1), [
      { id: 'a', amount: 33.37 },
      { id: 'b', amount: 16.73 },
    ]);
  });
});

describe('Changing a split expense', () => {
  it("moves the friends' loans with the amount", async () => {
    const { e, a } = await splitThreeWays(900);
    await expensesRepo.update({ id: e.id, amount: 300 });
    assert.deepEqual((await lendingsRepo.getAll()).map((l) => l.amount), [100, 100]);
    assert.equal(await share(e.id), 100);
    await expensesRepo.update({ id: e.id, amount: 1200 });
    assert.deepEqual((await lendingsRepo.getAll()).map((l) => l.amount), [400, 400]);
    assert.equal(await share(e.id), 400);
    assert.ok((await lendingsRepo.getAll()).some((l) => l.borrower_id === a.id));
  });

  it('keeps payments, and refuses a share smaller than what was paid', async () => {
    const { e, a } = await splitThreeWays(900);
    const asha = (await lendingsRepo.getAll()).find((l) => l.borrower_id === a.id)!;
    await paymentsRepo.create({ lending_id: asha.id, amount: 200, payment_date: Date.now() });
    await assert.rejects(runInTransaction((tx) => expensesRepo.update({ id: e.id, amount: 300 }, tx)), SplitAlreadyPaidError);
    assert.equal((await expensesRepo.getAll())[0].amount, 900);
    await expensesRepo.update({ id: e.id, amount: 1200 });
    assert.equal((await left(asha.id))?.remaining_amount, 200);
  });

  it('removes unpaid shares with the expense but keeps loans with payments', async () => {
    const { e, a } = await splitThreeWays(900);
    const asha = (await lendingsRepo.getAll()).find((l) => l.borrower_id === a.id)!;
    await paymentsRepo.create({ lending_id: asha.id, amount: 200, payment_date: Date.now() });
    await expensesRepo.delete(e.id);
    const rest = await lendingsRepo.getAll();
    assert.deepEqual(rest.map((l) => l.id), [asha.id]);
    assert.equal((await paymentsRepo.getByLendingId(asha.id)).length, 1);
    const db = await getDb();
    assert.equal((await db.query('SELECT COUNT(*) AS n FROM split_groups;')).values?.[0].n, 0);
  });

  it('counts only your share in monthly totals, up to a chosen day', async () => {
    setNow(2026, 12, 3);
    await splitThreeWays(900);
    await expense(50, at(2026, 12, 20));
    assert.equal((await expensesRepo.getMonthlyStats(2026, 12)).total, 350);
    assert.equal((await expensesRepo.getMonthlyStats(2026, 12, undefined, 3)).total, 300);
  });
});

describe('Loan date', () => {
  it('can be changed when editing', async () => {
    const l = await loan((await person('Asha')).id, 100);
    await lendingsRepo.update({ id: l.id, created_at: at(2026, 1, 5) });
    assert.equal(ymd((await left(l.id))!.created_at), '2026-1-5');
  });
});

describe('Missed recurring expenses', () => {
  const rule = async (frequency: 'monthly' | 'yearly' | 'daily', due: number) => {
    const [acc] = await accountsRepo.getAll();
    return recurringRepo.create({
      account_id: acc.id, category_id: 'cat_rent', amount: 10000, frequency, next_due_date: due, is_active: 1, note: 'Rent',
    });
  };

  it('adds one expense per missed month on its own date, once, and keeps the 31st', async () => {
    setNow(2026, 8, 1);
    await rule('monthly', at(2026, 8, 31));
    setNow(2026, 12, 1);
    const first = await checkAndProcessRecurring();
    assert.deepEqual(first.createdExpenses.map((e) => ymd(e.date)), ['2026-8-31', '2026-9-30', '2026-10-31', '2026-11-30']);
    assert.equal((await checkAndProcessRecurring()).processedCount, 0);
    assert.equal(ymd((await recurringRepo.getActive())[0].next_due_date), '2026-12-31');
  });

  it('goes back to the 31st after February across separate checks', async () => {
    setNow(2027, 1, 31);
    await rule('monthly', at(2027, 1, 31));
    const seen: string[] = [];
    const next: string[] = [];
    for (const [m, d] of [[1, 31], [2, 28], [3, 31], [4, 30], [5, 31]]) {
      setNow(2027, m, d);
      seen.push(...(await checkAndProcessRecurring()).createdExpenses.map((e) => ymd(e.date)));
      next.push(ymd((await recurringRepo.getActive())[0].next_due_date));
    }
    assert.deepEqual(seen, ['2027-1-31', '2027-2-28', '2027-3-31', '2027-4-30', '2027-5-31']);
    assert.deepEqual(next, ['2027-2-28', '2027-3-31', '2027-4-30', '2027-5-31', '2027-6-30']);
  });
});
