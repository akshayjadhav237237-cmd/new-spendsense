/**
 * Sovane - SMS activity, person-transfer guard, atomic move/undo & backup link tests
 */

import assert from 'node:assert/strict';
import { looksLikePersonTransfer } from '../repaymentMatch';
import {
  moveSmsEntryToExpense,
  moveSmsEntryToLending,
  moveSmsEntryToRepayment,
  resolveLinkedRecord,
  SmsActionError,
  undoSmsEntry,
  type SmsActivityDeps,
} from '../smsActivityService';
import { importPastedSms, importRawMessages, type SmsSyncDependencies } from '../smsQueueSync';
import type { SmsInboxItem, SmsLinkedType, SmsStatus } from '../../../db/types';

function makeStore() {
  let seq = 0;
  const nextId = (p: string) => `${p}_${++seq}`;
  const sms = new Map<string, SmsInboxItem>();
  const expenses = new Map<string, { id: string; amount: number; date: number; note: string; is_recurring: number }>();
  const borrowers = new Map<string, { id: string; name: string }>();
  const lendings = new Map<string, { id: string; borrower_id: string; amount: number; type: string; created_at: number }>();
  const payments = new Map<string, { id: string; lending_id: string; amount: number; payment_date: number; note?: string | null }>();
  const settings = new Map<string, string>([
    ['sms_auto_add', '1'],
    ['sms_auto_add_since', '1000'],
    ['currency_symbol', '₹'],
  ]);
  const events: string[] = [];

  const smsInboxRepo = {
    async findDuplicate(c: { hash: string }) {
      return [...sms.values()].find((r) => r.body_hash === c.hash) ?? null;
    },
    async getById(id: string) {
      return sms.get(id) ?? null;
    },
    async updateStatus(id: string, status: SmsStatus) {
      const row = sms.get(id);
      if (row) row.status = status;
    },
    async setLink(id: string, status: SmsStatus, linkedType: SmsLinkedType | null, linkedId: string | null) {
      const row = sms.get(id);
      if (row) {
        row.status = status;
        row.linked_type = linkedType;
        row.linked_id = linkedId;
      }
    },
    async insert(parsed: any, status: SmsStatus = 'pending') {
      if (sms.has(parsed.id)) return false;
      sms.set(parsed.id, {
        id: parsed.id,
        sms_id: parsed.referenceNumber ?? null,
        sender: parsed.sender,
        body_hash: parsed.hash,
        amount: parsed.amount,
        merchant: parsed.merchant,
        direction: parsed.direction,
        parsed_at: parsed.date,
        status,
        raw_body: null,
        account_last4: parsed.accountLast4 ?? null,
        linked_type: null,
        linked_id: null,
      });
      return true;
    },
    async findSameAmount(amount: number, direction: string, from: number, to: number) {
      return [...sms.values()].filter(
        (r) => Math.abs(r.amount - amount) < 0.01 && r.direction === direction && r.parsed_at >= from && r.parsed_at <= to
      );
    },
    async findSameAmountExpenses(amount: number, from: number, to: number) {
      return [...expenses.values()].filter(
        (e) => Math.abs(e.amount - amount) < 0.01 && e.date >= from && e.date <= to
      );
    },
  };

  const expensesRepo = {
    async create(input: any) {
      const rec = { id: nextId('exp'), amount: input.amount, date: input.date, note: input.note, is_recurring: 0 };
      expenses.set(rec.id, rec);
      return rec;
    },
    async delete(id: string) {
      expenses.delete(id);
    },
  };

  const borrowersRepo = {
    async getAll() {
      return [...borrowers.values()];
    },
    async create(input: { name: string }) {
      const rec = { id: nextId('bor'), name: input.name };
      borrowers.set(rec.id, rec);
      return rec;
    },
  };

  const lendingsRepo = {
    async getAll() {
      return [...lendings.values()].map((l) => ({
        ...l,
        borrower_name: borrowers.get(l.borrower_id)?.name || '',
        due_date: null,
        status: 'pending' as const,
        note: null,
        updated_at: l.created_at,
        total_paid: 0,
        remaining_amount: l.amount,
      })) as any;
    },
    async create(input: any) {
      const rec = {
        id: nextId('len'),
        borrower_id: input.borrower_id,
        amount: input.amount,
        type: input.type,
        created_at: input.created_at ?? Date.now(),
      };
      lendings.set(rec.id, rec);
      return rec;
    },
    async getById(id: string) {
      return (lendings.get(id) as any) ?? null;
    },
    async delete(id: string) {
      lendings.delete(id);
    },
  };

  const paymentsRepo = {
    async create(input: any) {
      const rec = { id: nextId('pay'), ...input };
      payments.set(rec.id, rec);
      return rec;
    },
    async getByLendingId(id: string) {
      return [...payments.values()].filter((p) => p.lending_id === id);
    },
    async delete(id: string) {
      payments.delete(id);
    },
  };

  const syncDeps: SmsSyncDependencies = {
    bridge: {
      isNativeAvailable: () => false,
      checkReadPermission: async () => false,
      getPendingQueue: async () => [],
      ackPendingQueue: async () => ({ removed: 0, remaining: 0 }),
      getInboxMessages: async () => [],
    },
    smsInboxRepo,
    expensesRepo,
    accountsRepo: { getAll: async () => [{ id: 'acc_1', name: 'HDFC 1234', type: 'bank', balance: 0, currency: '₹', is_default: 1, created_at: 1, updated_at: 1 }] },
    borrowersRepo,
    categoriesRepo: { getAll: async () => [{ id: 'cat_food', name: 'Food', icon: 'utensils', color: '#000', type: 'expense', is_default: 1, sort_order: 1 }] },
    settingsRepo: {
      get: async (k) => settings.get(k) ?? null,
      set: async (k, v) => { settings.set(k, v); },
    },
    lendingsRepo,
    paymentsRepo,
    runInTransaction: (fn) => fn({} as any),
    emitDataChange: (ev) => { events.push(ev); },
  };

  const activityDeps: SmsActivityDeps = {
    smsInboxRepo,
    expensesRepo,
    borrowersRepo,
    lendingsRepo,
    paymentsRepo,
    runInTransaction: (fn) => fn({} as any),
    emitDataChange: (ev) => { events.push(ev); },
  };

  return { sms, expenses, borrowers, lendings, payments, events, syncDeps, activityDeps };
}

async function run() {
  console.log('--- Testing SMS Activity & Person Transfer Guard ---');
  let passed = 0;

  const check = (cond: boolean, label: string) => {
    assert.ok(cond, label);
    console.log(`  ✓ ${label}`);
    passed++;
  };

  // 1. looksLikePersonTransfer heuristics
  const people = [{ id: 'b1', name: 'Rohan Kulkarni' }];
  check(looksLikePersonTransfer('ROHAN KULKARNI', people).reason === 'known_person', 'Flags known Lend contact name');
  check(looksLikePersonTransfer('rohan@okaxis', people).isPerson === true, 'Flags personal UPI ID');
  // A payee is only a shop when something says so; everything else is asked about.
  const asks = [
    'MEERA NAIR', 'RAHUL', 'S KUMAR', 'A K SHARMA', 'ANITA DEVI RAM PRASAD', 'NICOLAS PAUL', 'BILLU SINGH', 'CARINA ROY',
    'payal@okaxis', 'billu.k@ybl', 'meera@icici', 'rohan@sbi', '9876543210@ptsbi', 'nicolas@kotak', '9876543210', '', null,
  ];
  for (const payee of asks) check(looksLikePersonTransfer(payee, people).isPerson, `Asks about ${payee || 'a missing payee'}`);
  const shops = [
    'SWIGGY', 'ZOMATO LTD', 'UBER INDIA', 'AMAZON PAY', 'RELIANCE DIGITAL', 'SHARMA KIRANA STORE', 'BLUE TOKAI', 'APOLLO PHARMACY', 'Corner Grocers', 'GUPTA AND SONS',
    'paytmqr281005@paytm', 'q123456789@ybl', 'swiggystores@icici', 'bharatpe.90012@fbpe', 'airtel.payments@icici',
  ];
  for (const payee of shops) check(!looksLikePersonTransfer(payee, people).isPerson, `Adds ${payee} on its own`);

  // 2. Debit to known person is NOT auto-added; debit to shop IS auto-added & linked
  const st = makeStore();
  st.borrowers.set('b_rohan', { id: 'b_rohan', name: 'Rohan Kulkarni' });
  const ts = Date.parse('2026-12-20T10:00:00Z');
  await importRawMessages(
    st.syncDeps,
    [
      {
        sender: 'VM-HDFCBK',
        body: 'Rs. 1500.00 debited from A/c **1234 to ROHAN KULKARNI via UPI/111222333444 on 20-Dec-26.',
        date: ts,
      },
      {
        sender: 'VM-HDFCBK',
        body: 'Rs. 450.00 debited from A/c **1234 to SWIGGY via UPI/555666777888 on 20-Dec-26.',
        date: ts + 60_000,
      },
    ],
    { nowMs: ts + 120_000 }
  );

  const rohanSms = [...st.sms.values()].find((r) => /rohan/i.test(r.merchant || ''));
  const swiggySms = [...st.sms.values()].find((r) => /swiggy/i.test(r.merchant || ''));
  check(rohanSms?.status === 'pending', 'Debit to known person waits in Needs review');
  check(swiggySms?.status === 'auto_added', 'Debit to shop SWIGGY is auto-added');
  check(swiggySms?.linked_type === 'expense' && Boolean(swiggySms.linked_id), 'Auto-added shop expense is linked');
  check(st.expenses.size === 1, 'Exactly 1 expense created (not 2)');

  // 3. Move auto-added expense -> Lend removes expense and creates loan atomically
  const moved = await moveSmsEntryToLending(
    swiggySms!.id,
    { type: 'lent', borrowerName: 'Kabir Shah' },
    st.activityDeps
  );
  check(st.expenses.size === 0, 'Moving expense to Lend removes the expense (no double counting)');
  check(st.lendings.has(moved.lendingId), 'Moving expense to Lend creates the loan');
  check(st.sms.get(swiggySms!.id)?.linked_type === 'lending', 'SMS link updated to lending');

  // 4. Undo removes linked loan and returns SMS row to pending
  await undoSmsEntry(swiggySms!.id, st.activityDeps);
  check(st.lendings.size === 0, 'Undo removes linked loan');
  check(st.sms.get(swiggySms!.id)?.status === 'pending', 'Undo sets SMS back to pending');
  check(st.sms.get(swiggySms!.id)?.linked_id === null, 'Undo clears linked_id');

  // 5. Money out: an expense, a loan you gave or paying back one you took
  const refuses = async (run: () => Promise<unknown>, label: string) => {
    const before = JSON.stringify([[...st.expenses], [...st.lendings], [...st.payments], [...st.sms]]);
    await assert.rejects(run, SmsActionError, label);
    check(JSON.stringify([[...st.expenses], [...st.lendings], [...st.payments], [...st.sms]]) === before, label);
  };
  const loan = (id: string, type: string) =>
    st.lendings.set(id, { id, borrower_id: 'b_rohan', amount: 5000, type, created_at: 1 });
  loan('gave', 'lent');
  loan('took', 'borrowed');
  const expRes = await moveSmsEntryToExpense(rohanSms!.id, { accountId: 'acc_1', categoryId: 'cat_food' }, st.activityDeps);
  check(st.expenses.has(expRes.expenseId), 'Move to Expense creates expense');
  await refuses(() => moveSmsEntryToRepayment(rohanSms!.id, 'gave', st.activityDeps), 'Money out never pays back a loan you gave');
  await refuses(
    () => moveSmsEntryToLending(rohanSms!.id, { type: 'borrowed', borrowerId: 'b_rohan' }, st.activityDeps),
    'Money out is never saved as borrowed'
  );
  const repayRes = await moveSmsEntryToRepayment(rohanSms!.id, 'took', st.activityDeps);
  check(st.expenses.size === 0 && st.payments.has(repayRes.paymentId), 'Paying back a loan replaces the expense');
  await undoSmsEntry(rohanSms!.id, st.activityDeps);
  check(st.payments.size === 0, 'Undo removes the repayment');

  // Money in: never an expense and never lent
  const row = (id: string, over: Partial<SmsInboxItem>) =>
    st.sms.set(id, {
      id, sms_id: null, sender: 'VM-HDFCBK', body_hash: id, amount: 700, merchant: 'ROHAN KULKARNI',
      direction: 'credit', parsed_at: ts, status: 'pending', linked_type: null, linked_id: null, ...over,
    });
  row('in', {});
  await refuses(
    () => moveSmsEntryToExpense('in', { accountId: 'acc_1', categoryId: 'cat_food' }, st.activityDeps),
    'Money received is never an expense'
  );
  await refuses(
    () => moveSmsEntryToLending('in', { type: 'lent', borrowerId: 'b_rohan' }, st.activityDeps),
    'Money received is never saved as lent'
  );
  await refuses(() => moveSmsEntryToRepayment('in', 'took', st.activityDeps), 'Money in never pays back a loan you took');
  await moveSmsEntryToRepayment('in', 'gave', st.activityDeps);
  check(st.payments.size === 1, 'Money received pays back a loan you gave');

  // A loan with repayments is the user's own record by now
  row('out', { direction: 'debit' });
  const lentRes = await moveSmsEntryToLending('out', { type: 'lent', borrowerId: 'b_rohan' }, st.activityDeps);
  st.payments.set('p1', { id: 'p1', lending_id: lentRes.lendingId, amount: 100, payment_date: ts });
  await refuses(() => undoSmsEntry('out', st.activityDeps), 'Undo keeps a loan that has repayments');

  // 45 dollars is not 45 rupees
  row('usd', { direction: 'debit', amount: 45, merchant: 'OPENAI (USD 45.00)' });
  await refuses(
    () => moveSmsEntryToExpense('usd', { accountId: 'acc_1', categoryId: 'cat_food' }, st.activityDeps),
    'A foreign payment needs the amount charged'
  );
  await refuses(
    () => moveSmsEntryToLending('usd', { type: 'lent', borrowerId: 'b_rohan' }, st.activityDeps),
    'A foreign loan needs the amount charged'
  );
  const usd = await moveSmsEntryToExpense('usd', { accountId: 'acc_1', categoryId: 'cat_food', amount: 3990 }, st.activityDeps);
  check(st.expenses.get(usd.expenseId)?.amount === 3990, 'A foreign payment saves the amount charged');

  // Added by an older version, with nothing to point at: undoing could count it twice
  row('old', { status: 'auto_added' });
  await refuses(() => undoSmsEntry('old', st.activityDeps), 'Undo refuses when it cannot find what was added');

  // The screens refresh when a message arrives or is pasted
  st.events.length = 0;
  await importPastedSms(st.syncDeps, 'Rs. 90.00 debited from A/c **1234 to ANIL via UPI/999888777666 on 20-Dec-26.', ts);
  check(st.events.includes('sms:changed'), 'A new message tells the screens');

  // 6. Legacy unlinked row resolution (exact single match vs ambiguous)
  const legacyItem: SmsInboxItem = {
    id: 'leg_1',
    sms_id: null,
    sender: 'VM-HDFCBK',
    body_hash: 'h_leg',
    amount: 300,
    merchant: 'Chai',
    direction: 'debit',
    parsed_at: ts,
    status: 'auto_added',
    linked_type: null,
    linked_id: null,
  };
  st.expenses.set('old_exp_1', { id: 'old_exp_1', amount: 300, date: ts, note: 'Auto-added SMS: Chai', is_recurring: 0 });
  const r1 = await resolveLinkedRecord(legacyItem, st.activityDeps);
  check(r1.kind === 'legacy' && r1.id === 'old_exp_1', 'Legacy row resolves unique matching expense');
  st.expenses.set('old_exp_2', { id: 'old_exp_2', amount: 300, date: ts + 1000, note: 'Auto-added SMS: Chai', is_recurring: 0 });
  const r2 = await resolveLinkedRecord(legacyItem, st.activityDeps);
  check(r2.kind === 'ambiguous', 'Legacy row returns ambiguous when two expenses match');

  console.log(`\nResults: ${passed} passed, 0 failed.`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
