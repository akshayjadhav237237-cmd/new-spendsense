/** What goes into a backup, what comes back out, and what an edited file cannot do. */
import assert from 'node:assert/strict';
import { installPhone, check, finish } from './nativeHarness';

async function main() {
  const phone = await installPhone();
  const db = await import('@/db');
  const engine = await import('../backupsEngine');
  const io = await import('../exportImport');
  const { BACKUP_EXTRA_TABLES, TABLES_NOT_BACKED_UP } = await import('../types');
  const { expensesRepo } = await import('@/db/repositories/expenses');
  const { saveReceipt, normalizeReceiptPath } = await import('@/core/files');

  const all = async (sql: string) => (await (await db.getDb()).query(sql)).values || [];
  const one = async (sql: string) => (await all(sql))[0];
  const run = async (sql: string) => void (await (await db.getDb()).run(sql));
  const fresh = async () => {
    await db.closeDatabase();
    phone.disk.clear();
    await db.initDatabase();
  };
  const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));

  const seedAll = async () => {
    await expensesRepo.create({ id: 'e1', account_id: 'acc_default_cash', category_id: 'cat_food', amount: 100, date: 1700000000000 } as any);
    await run("INSERT INTO borrowers (id, name, created_at, updated_at) VALUES ('b1', 'Asha', 1, 1);");
    await run("INSERT INTO lendings (id, borrower_id, amount, type, status, created_at, updated_at) VALUES ('l1', 'b1', 50, 'lent', 'pending', 1, 1);");
    await run("INSERT INTO split_groups VALUES ('g1', 'e1', 100, 'equal', 1);");
    await run("INSERT INTO split_shares VALUES ('s1', 'g1', 'b1', 50, 'l1', 1);");
    await run("INSERT INTO split_shares VALUES ('s2', 'g1', 'user', 50, NULL, 1);");
    await run("INSERT INTO subscriptions VALUES ('sub1', 'Netflix', 199, 30, 1800000000000, 'active', 'cat_entertainment', 1, 1);");
    await run("INSERT INTO merchant_map VALUES ('swiggy', 'cat_food', 4, 10);");
    await run("INSERT INTO reminder_rules (id, lending_id, enabled, weekday, time_hhmm, last_sent_at, consent_confirmed) VALUES ('rr1', 'l1', 1, 3, '09:30', 5, 1);");
    await run("INSERT INTO reminder_log VALUES ('rl1', 'l1', 5, 'sent', 'Hi');");
    await run("INSERT INTO sms_inbox (id, sender, body_hash, amount, parsed_at, status, raw_body) VALUES ('m1', 'HDFC', 'hash1', 100, 1, 'approved', 'Rs 100 debited from A/c XX1234');");
    await run("INSERT INTO sms_inbox (id, sender, body_hash, amount, parsed_at, status, raw_body) VALUES ('m2', 'HDFC', 'hash2', 20, 1, 'pending', NULL);");
  };

  await check('every table is either in the backup or listed as left out', async () => {
    await fresh();
    const payload = await io.generateBackupPayload();
    const covered = new Set([
      ...Object.keys(payload.data).map((k) => (k === 'budgets' ? 'category_budgets' : k)),
      ...Object.keys(TABLES_NOT_BACKED_UP),
    ]);
    const tables = (await all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%';")).map((r: any) => r.name);
    assert.deepEqual(tables.filter((t: string) => !covered.has(t)), []);
    assert.deepEqual([...covered].filter((t) => !tables.includes(t)), []);
  });

  await check('all of it comes back on a new phone, without any message text', async () => {
    await fresh();
    await seedAll();
    const tables = BACKUP_EXTRA_TABLES;
    const before: Record<string, any[]> = {};
    for (const t of tables) before[t] = await all(`SELECT * FROM ${t} ORDER BY 1;`);
    const json = JSON.stringify(await engine.generateChecksummedBackupPayload());
    assert.equal(json.includes('debited from'), false);
    await fresh();
    await engine.restoreBackupFromJsonString(json);
    for (const t of tables) {
      const want = before[t].map((r) => (t === 'sms_inbox' && r.raw_body ? { ...r, raw_body: 'scan' } : r));
      assert.deepEqual(await all(`SELECT * FROM ${t} ORDER BY 1;`), want, t);
    }
    assert.equal((await one("SELECT balance FROM accounts WHERE id = 'acc_default_cash';")).balance, -100);
  });

  await check('a file from before these tables existed still imports', async () => {
    await fresh();
    await seedAll();
    const old: any = copy(await io.generateBackupPayload());
    for (const t of BACKUP_EXTRA_TABLES) delete old.data[t];
    await fresh();
    await io.importDataFromString(JSON.stringify(old));
    assert.equal((await all('SELECT * FROM expenses;')).length, 1);
  });

  await check('an older backup does not bring due dates or balances back in time', async () => {
    await fresh();
    await run("INSERT INTO accounts VALUES ('acc_bank', 'Bank', 'bank', 1000, 'x', 0, 1, 1);");
    await run("INSERT INTO recurring (id, account_id, category_id, amount, frequency, next_due_date, is_active, created_at) VALUES ('rec', 'acc_bank', 'cat_rent', 10, 'monthly', 1700000000000, 1, 1);");
    await expensesRepo.create({ id: 'old', account_id: 'acc_bank', category_id: 'cat_food', amount: 100, date: 1700000000000 } as any);
    await run("INSERT INTO borrowers (id, name, created_at, updated_at) VALUES ('b1', 'Asha', 1, 1);");
    await run("INSERT INTO lendings (id, borrower_id, amount, type, status, created_at, updated_at) VALUES ('l1', 'b1', 50, 'lent', 'pending', 1, 1);");
    const json = JSON.stringify(await engine.generateChecksummedBackupPayload());

    await run("UPDATE recurring SET next_due_date = 1702592000000 WHERE id = 'rec';");
    await expensesRepo.create({ id: 'new', account_id: 'acc_bank', category_id: 'cat_food', amount: 30, date: 1700000100000 } as any);
    await expensesRepo.delete('old');
    await run("INSERT INTO payments (id, lending_id, amount, payment_date, created_at) VALUES ('p', 'l1', 50, 1, 1);");
    await run("UPDATE lendings SET status = 'settled', updated_at = 99 WHERE id = 'l1';");
    await engine.restoreBackupFromJsonString(json);

    assert.equal((await one('SELECT next_due_date AS d FROM recurring;')).d, 1702592000000);
    // 1000 minus both expenses, now that the deleted one is back
    assert.equal((await one("SELECT balance FROM accounts WHERE id = 'acc_bank';")).balance, 870);
    assert.equal((await one('SELECT status FROM lendings;')).status, 'settled');
    await engine.restoreBackupFromJsonString(json);
    assert.equal((await one("SELECT balance FROM accounts WHERE id = 'acc_bank';")).balance, 870, 'restoring twice changes nothing');
    assert.equal((await all('SELECT id FROM accounts WHERE is_default = 1;')).length, 1);
  });

  await check('wallet transfers made since the backup are kept', async () => {
    await fresh();
    const { executeTransfer, getAllTransfers } = await import('@/features/accounts/accountsEngine');
    await run("INSERT INTO accounts VALUES ('acc_bank', 'Bank', 'bank', 1000, 'x', 0, 1, 1);");
    const first = await executeTransfer({ fromAccountId: 'acc_bank', toAccountId: 'acc_default_cash', amount: 100 });
    const json = JSON.stringify(await engine.generateChecksummedBackupPayload());
    const second = await executeTransfer({ fromAccountId: 'acc_bank', toAccountId: 'acc_default_cash', amount: 40 });
    await engine.restoreBackupFromJsonString(json);
    assert.deepEqual((await getAllTransfers()).map((t) => t.id).sort(), [first.id, second.id].sort());
    assert.equal((await one("SELECT balance FROM accounts WHERE id = 'acc_bank';")).balance, 860);
  });

  await check('an edited file cannot switch on automatic adding or plant odd values', async () => {
    await fresh();
    await seedAll();
    const bad: any = copy(await io.generateBackupPayload());
    const sample = bad.data.expenses[0];
    bad.data.settings = [
      { key: 'sms_auto_add', value: '1', updated_at: 1 },
      { key: 'sms_auto_add_since', value: '1', updated_at: 1 },
      { key: 'made_up', value: 'x', updated_at: 1 },
      { key: 'user_name', value: 'Asha', updated_at: 1 },
    ];
    bad.data.expenses = [
      { ...sample, id: 'x1', amount: 'lots' },
      { ...sample, id: 'x2', amount: -5 },
      { ...sample, id: 'x3', amount: 1e300 },
      { ...sample, id: 'x4', date: 9e15 },
      { ...sample, id: 'ok', amount: 7 },
    ];
    bad.data.receipts = [
      { id: 'r1', expense_id: 'ok', file_path: 'receipts/../../databases/spendsense_v2SQLite.db', mime_type: 'image/jpeg', file_size: 1, created_at: 1 },
      { id: 'r2', expense_id: 'nobody', file_path: 'receipts/a.jpg', mime_type: 'image/jpeg', file_size: 1, created_at: 1 },
    ];
    bad.data.payments = [{ id: 'p1', lending_id: 'nobody', amount: 5, payment_date: 1, created_at: 1 }];
    bad.attachments = { receipts: [{ id: 'r1', expense_id: 'ok', file_path: 'x', mime_type: 'image/jpeg', file_size: 1, data: 'file:///data/app/databases/spendsense_v2SQLite.db' }] };
    await fresh();
    const result = await io.importDataFromString(JSON.stringify(bad));
    assert.equal((await one("SELECT value FROM settings WHERE key = 'sms_auto_add';")).value, '0');
    assert.deepEqual((await all("SELECT key FROM settings WHERE key IN ('made_up', 'sms_auto_add_since');")), []);
    assert.equal((await one("SELECT value FROM settings WHERE key = 'user_name';")).value, 'Asha');
    assert.deepEqual((await all('SELECT id FROM expenses;')).map((r: any) => r.id), ['ok']);
    assert.deepEqual((await all('SELECT file_path FROM receipts;')), [{ file_path: 'receipts/spendsense_v2SQLite.db' }]);
    assert.ok((result.skippedCount || 0) >= 6);
  });

  await check('receipt locations never leave the receipts folder', () => {
    assert.equal(normalizeReceiptPath('receipts/../../databases/x.db'), 'receipts/x.db');
    assert.equal(normalizeReceiptPath('idb://receipts/../x.jpg'), 'idb://receipts/x.jpg');
    assert.equal(normalizeReceiptPath('receipts/..'), '');
  });

  await check('a file that is too big is refused before it is read', async () => {
    const huge = { size: 300 * 1024 * 1024, text: () => assert.fail('must not be read') } as any;
    await assert.rejects(engine.restoreBackupFromPickedFile(huge), /too big/);
    await assert.rejects(io.importDataFromFile(huge), /too big/);
  });

  await check('PDF and WebP receipts keep their type, and unreadable photos are counted', async () => {
    await fresh();
    await seedAll();
    const pdf = await saveReceipt(`data:application/pdf;base64,${Buffer.from('%PDF-1').toString('base64')}`, 'e1');
    const webp = await saveReceipt(`data:image/webp;base64,${Buffer.from('RIFFxx').toString('base64')}`, 'e1', { preserveOriginal: true });
    await run(`INSERT INTO receipts VALUES ('pdf', 'e1', '${pdf.filePath}', 'application/pdf', 6, 1);`);
    await run(`INSERT INTO receipts VALUES ('webp', 'e1', '${webp.filePath}', 'image/webp', 6, 1);`);
    await run("INSERT INTO receipts VALUES ('gone', 'e1', 'receipts/gone.jpg', 'image/jpeg', 6, 1);");
    const manifest = await engine.generateChecksummedManifestPayload();
    assert.deepEqual(manifest.receiptRefs!.map((r) => [r.id, r.mime_type]), [['pdf', 'application/pdf'], ['webp', 'image/webp']]);
    assert.equal(manifest.metadata.unreadableReceipts, 1);
    assert.match(io.unreadableReceiptsNote(manifest), /1 receipt photo/);
  });

  await check('a half-written photo in the backup pool is replaced', async () => {
    const pool = phone.list('DATA', 'backups/receipt_pool');
    phone.put('DATA', `backups/receipt_pool/${pool[0]}`, '%');
    await engine.generateChecksummedManifestPayload();
    assert.equal(phone.text('DATA', `backups/receipt_pool/${pool[0]}`)!.length, 6);
  });

  await check('clean-up stops when a backup cannot be read', async () => {
    const saved = (await engine.createManualBackup()).file_path;
    await run('DELETE FROM receipts;');
    const before = phone.list('DATA', 'backups/receipt_pool');
    phone.failReads = [saved];
    assert.equal((await engine.runReceiptPoolGarbageCollection()).deletedCount, 0);
    phone.failReads = [];
    assert.deepEqual(phone.list('DATA', 'backups/receipt_pool'), before);
    assert.equal((await engine.runReceiptPoolGarbageCollection()).deletedCount, 0, 'still used by the backup');
    phone.disk.delete(`/data/app/files/${saved}`);
    assert.equal((await engine.runReceiptPoolGarbageCollection()).deletedCount, before.length);
  });

  await check('copies made for sharing are cleared later', async () => {
    phone.put('DATA', 'backups/share_old.json', '{}');
    phone.put('CACHE', 'share_cache/old.json', '{}');
    for (const f of phone.disk.values()) f.mtime = Date.now() - 2 * 60 * 60 * 1000;
    await engine.shareBackupToDevice('new.json', '{}');
    assert.deepEqual(phone.list('CACHE', 'share_cache'), ['new.json']);
    assert.equal(phone.list('DATA', 'backups').includes('share_old.json'), false);
  });

  await check('a save in progress is in the backup completely or not at all', async () => {
    await fresh();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const saving = db.runInTransaction(async (tx) => {
      await expensesRepo.create({ id: 'half', account_id: 'acc_default_cash', category_id: 'cat_food', amount: 10, date: 1700000000000 } as any, tx);
      await gate;
    });
    const making = io.generateBackupPayload();
    setTimeout(release, 20);
    const [, payload] = await Promise.all([saving, making]);
    assert.equal(payload.data.expenses.length, 1);
    assert.equal(payload.data.accounts[0].balance, -10);
  });

  await check('spreadsheet cells cannot start a formula', async () => {
    await run("UPDATE expenses SET note = '=HYPERLINK(1)';");
    await io.exportExpensesCsv();
    const csv = phone.text('CACHE', `share_cache/${phone.list('CACHE', 'share_cache').find((f) => f.endsWith('.csv'))}`)!;
    assert.ok(csv.includes(",'=HYPERLINK(1)"));
  });

  await check('words like "constructor" are not mistaken for old categories', async () => {
    const { resolveV1CategoryId } = await import('../v1Migration');
    assert.equal(resolveV1CategoryId('constructor'), 'cat_other');
    assert.equal(resolveV1CategoryId('toString'), 'cat_other');
  });

  finish('Backup contents');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
