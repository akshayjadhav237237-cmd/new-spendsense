import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { getDb, runInTransaction, settingsRepo, recurringRepo } from '../src/db';
import { runMigrations } from '../src/db/migrations';
import { addPaymentsWithTx, loadPaymentHistory } from '../src/core/data/usePayments';
import { calculateSplit } from '../src/features/split/splitEngine';
import { checkAndProcessRecurring } from '../src/features/settings/recurringEngine';
import { pendingRecurringTotal } from '../src/features/recurring/recurringCatchUp';
import { smsInboxRepo } from '../src/features/sms/smsInboxRepo';
import { parseSms } from '../src/features/sms/parser/smsParser';
import { MAX_BACKUP_BYTES } from '../src/features/data/backupLimits';
import { csvCell, generateBackupPayload, importDataFromString, importDataFromFile,
  validateBackupPayload } from '../src/features/data/exportImport';

test('Odd-cent percentages with a zero payer conserve money', () => {
  for (const total of [0.01, 3.99, 113.75]) {
    const split = calculateSplit(total, 'percentage', [0, 50, 50].map((percentage, i) =>
      ({ percentage, isPayer: !i, borrowerId: String(i), name: String(i) })));
    assert.equal(split.isValid, true);
    assert.equal(split.payerShare.amountPaise, 0);
    assert.equal(split.sumPaise, Math.round(total * 100));
  }
});

test('Grouped partial payments settle exactly, roll back as a unit, and include history past 100', async () => {
  const db = await getDb();
  await db.run("INSERT INTO borrowers(id,name,created_at,updated_at) VALUES('friend','Demo',1,1)");
  await db.run("INSERT INTO lendings(id,borrower_id,amount,type,created_at,updated_at) VALUES('a','friend',0.30,'lent',1,1)");
  await addPaymentsWithTx([{ lending_id: 'a', amount: 0.10 }]);
  await assert.rejects(() => addPaymentsWithTx([{ lending_id: 'a', amount: 0.20 }, { lending_id: 'missing', amount: 2 }]));
  assert.equal((await loadPaymentHistory()).length, 1);
  await addPaymentsWithTx([{ lending_id: 'a', amount: 0.20 }]);
  assert.equal((await db.query("SELECT status FROM lendings WHERE id='a'")).values?.[0].status, 'settled');
  await db.run("INSERT INTO lendings(id,borrower_id,amount,type,created_at,updated_at) VALUES('b','friend',200,'lent',1,1)");
  await addPaymentsWithTx(Array.from({ length: 100 }, () => ({ lending_id: 'b', amount: 1 })));
  assert.equal((await loadPaymentHistory()).length, 102);
});

test('Recurring catches up once at actual dates, reserves all future occurrences', async () => {
  const first = new Date();
  first.setDate(first.getDate() - 2);
  first.setHours(0, 0, 0, 0);
  const rule = await recurringRepo.create({ account_id: 'acc_default_cash', category_id: 'cat_food',
    amount: 5.55, frequency: 'daily', next_due_date: first.getTime() });
  const end = new Date(first);
  end.setDate(first.getDate() + 2);
  assert.equal(pendingRecurringTotal([rule], first.getTime(), end.getTime()), 16.65);
  const run = await checkAndProcessRecurring();
  assert.deepEqual(run.createdExpenses.map(e => e.date), [0, 1, 2].map(offset => {
    const d = new Date(first);
    d.setDate(d.getDate() + offset);
    return d.getTime();
  }));
  assert.equal((await checkAndProcessRecurring()).processedCount, 0);
});

test('SMS body stays out of SQLite and a pending row can only be approved once', async () => {
  const parsed = parseSms({ sender: 'AX-HDFCBK', body: 'Rs.100 debited from a/c XX1234 to SWIGGY', date: Date.now() });
  await runInTransaction(async tx => {
    assert.equal(await smsInboxRepo.insert(parsed, 'pending', tx), true);
    assert.equal((await smsInboxRepo.getById(parsed.id, tx))?.raw_body, '');
    assert.equal(await smsInboxRepo.claimPending(parsed.id, 'debit', tx), true);
    assert.equal(await smsInboxRepo.claimPending(parsed.id, 'debit', tx), false);
    await smsInboxRepo.updateStatus(parsed.id, 'rejected', tx);
    assert.equal((await smsInboxRepo.getById(parsed.id, tx))?.status, 'approved');
  });
});

test('Split shares and subscriptions round-trip while SMS device state stays local', async () => {
  const db = await getDb();
  const expense = (await db.query('SELECT id FROM expenses LIMIT 1')).values![0].id;
  await db.run("INSERT INTO split_groups VALUES('g',?,5.55,'equal',123)", [expense]);
  await db.run("INSERT INTO split_shares VALUES('s','g','user',2.78,null,123)");
  await db.run("INSERT INTO subscriptions VALUES('sub','Demo',100,30,123,'active',null,1,1)");
  await settingsRepo.set('sms_auto_add','1');
  const payload = await generateBackupPayload();
  await db.execute('DELETE FROM split_shares; DELETE FROM split_groups; DELETE FROM subscriptions;');
  await settingsRepo.set('sms_auto_add','0');
  await importDataFromString(JSON.stringify(payload));
  assert.equal(await settingsRepo.get('sms_auto_add'), '0');
  assert.equal((await db.query('SELECT share FROM split_shares s JOIN split_groups g ON g.id=s.group_id')).values?.[0].share, 2.78);
  assert.equal((await db.query('SELECT merchant FROM subscriptions')).values?.[0].merchant, 'Demo');
  assert.equal(validateBackupPayload({ ...payload, data: { payments: [{ amount: 'money' }] } }).isValid, false);
  assert.equal(validateBackupPayload({ ...payload, receiptRefs: [{ sha256: 'bad' }] }).isValid, false);
  await assert.rejects(() => importDataFromString(JSON.stringify({ ...payload, checksum: 'broken' })), /checksum/i);
  await assert.rejects(() => importDataFromFile({ size: MAX_BACKUP_BYTES + 1 } as File), /limit/);
  assert.equal(csvCell(' =total'), "' =total");
  assert.equal(csvCell('one,two'), '"one,two"');
});

test('Do not execute migrations without a transaction', async () => {
  const db = await getDb();
  let executed = false;
  const blocked = new Proxy(db, { get(target, key) {
    if (key === 'beginTransaction') return async () => { throw new Error('busy'); };
    return Reflect.get(target, key);
  }});
  await assert.rejects(() => runMigrations(blocked, { migrations: [
    { version: 3, name: 'test', up: async () => { executed = true; } }
  ] }), /busy/);
  assert.equal(executed, false);
});

test('Recurring rows and payment actions honor currency and privacy', () => {
  const read = (name: string) => readFileSync('src/features/' + name + '.tsx', 'utf8');
  assert.match(read('settings/RecurringSection'), /<Money amount=\{item.amount\}/);
  assert.match(read('settings/RecurringFormSheet'), /isAmountsHidden .*formatINR\(acc.balance/);
  assert.match(read('lend/PaymentHistory'), /aria-label="Delete payment"/);
  assert.match(read('lend/PaymentSheet'), /Math.round\(remainingBalance \* 100\) \/ 2/);
});
