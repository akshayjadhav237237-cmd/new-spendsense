/**
 * Recovery on a phone: which snapshot is chosen, whether a damaged database is really replaced,
 * and that a temporary database never damages the real backups.
 */
import assert from 'node:assert/strict';
import { installPhone, check, finish, DB_FILE } from './nativeHarness';

async function main() {
  const phone = await installPhone();
  const db = await import('@/db');
  const engine = await import('../backupsEngine');
  const { expensesRepo } = await import('@/db/repositories/expenses');

  const addExpense = (id: string, amount = 100) =>
    expensesRepo.create({ id, account_id: 'acc_default_cash', category_id: 'cat_food', amount, date: Date.now() } as any);
  const count = async (table: string) =>
    Number((await (await db.getDb()).query(`SELECT COUNT(*) AS c FROM ${table};`)).values![0].c);
  const damage = async () => {
    await db.closeDatabase();
    phone.disk.set(DB_FILE, { data: new TextEncoder().encode('garbage garbage garbage'), mtime: Date.now() });
  };
  const wipe = async () => {
    await db.closeDatabase();
    db.clearSimulatedCorruption();
    phone.disk.clear();
    localStorage.clear();
  };
  const snapshot = async (ts: number, prefix: string) => {
    const payload = await engine.generateChecksummedManifestPayload();
    phone.put('DATA', `backups/${prefix}_${ts}.json`, JSON.stringify(payload));
  };

  await check('a first launch writes no migration snapshot', async () => {
    const init = await db.initDatabase();
    assert.equal(init.isFallback, false);
    assert.equal(init.isNew, true);
    assert.deepEqual(phone.list('DATA', 'backups'), []);
    assert.equal(await count('backups'), 0);
  });

  await check('the first automatic backup runs even with a migration snapshot on record', async () => {
    await addExpense('e1');
    await (await db.getDb()).run(
      "INSERT INTO backups (id, file_path, size, record_count, status, created_at) VALUES ('bkp_premigration_v2', 'backups/bkp_premigration_v2.json', 10, 0, 'auto', ?);",
      [Date.now()]
    );
    const rec = await engine.runAutoBackup(false);
    assert.ok(rec, 'auto backup must run');
    assert.ok(phone.list('DATA', 'backups').includes(`${rec!.id}.json`));
  });

  await check('an empty database is never backed up automatically', async () => {
    await wipe();
    await db.initDatabase();
    assert.equal(await engine.runAutoBackup(true), null);
    assert.deepEqual(phone.list('DATA', 'backups'), []);
  });

  await check('migration snapshots, empty snapshots and changed files are never restored', async () => {
    await wipe();
    await db.initDatabase();
    const now = Date.now();
    await snapshot(now + 5000, 'bkp_auto'); // newest, but holds nothing the user made
    await addExpense('real');
    await snapshot(now - 5000, 'bkp_manual');
    const good = JSON.parse(phone.text('DATA', `backups/bkp_manual_${now - 5000}.json`)!);
    phone.put('DATA', 'backups/bkp_premigration_v9.json', JSON.stringify({ metadata: { source: 'pre_migration_auto_backup', totalRecords: 9 }, data: good.data }));
    good.data.expenses[0].amount = 999;
    phone.put('DATA', `backups/bkp_auto_${now + 9000}.json`, JSON.stringify(good));
    const found = await engine.findLatestBackupSnapshot();
    assert.equal(found?.id, `bkp_manual_${now - 5000}`);
  });

  await check('files on disk and recorded backups are compared by date', async () => {
    await wipe();
    await db.initDatabase();
    await addExpense('a');
    const old = await engine.createManualBackup();
    await addExpense('b');
    const later = old.created_at + 60_000;
    await snapshot(later, 'bkp_auto'); // newer, on disk only; "auto" sorts before "manual"
    assert.equal((await engine.findLatestBackupSnapshot())?.id, `bkp_auto_${later}`);
  });

  await check('one failed open is retried and does not switch to a temporary database', async () => {
    await db.closeDatabase();
    phone.failOpens = 1;
    const init = await db.initDatabase();
    assert.equal(init.isFallback, false);
    assert.equal(await count('expenses'), 2);
  });

  await check('on a temporary database nothing is backed up, trimmed or written', async () => {
    await damage();
    const before = phone.list('DATA');
    const init = await db.initDatabase();
    assert.equal(init.isFallback, true);
    assert.equal(db.isUsingNativeFallback(), true);
    assert.equal((await db.checkDatabaseIntegrity()).ok, false);
    await addExpense('temp');
    assert.equal(await engine.runAutoBackup(true), null);
    assert.equal(await engine.pruneOldAutoBackups(), 0);
    assert.deepEqual(await engine.runReceiptPoolGarbageCollection(), { deletedCount: 0, freedBytes: 0 });
    assert.deepEqual(phone.list('DATA'), before);
  });

  await check('restoring replaces the damaged file and the data survives a restart', async () => {
    const result = await engine.restoreFromLatestBackup();
    assert.equal(result.success, true);
    assert.equal(db.isUsingNativeFallback(), false);
    assert.equal(await count('expenses'), 2);
    await db.closeDatabase();
    const init = await db.initDatabase();
    assert.equal(init.isFallback, false);
    assert.equal(init.isNew, false);
    assert.equal(await count('expenses'), 2);
    assert.ok(phone.text('DATA', 'damaged_database.bin')?.startsWith('garbage'));
    assert.ok((await engine.listBackups()).length >= 2, 'backups on disk are listed again');
  });

  await check('restoring stops with an error when the damaged file cannot be removed', async () => {
    await damage();
    await db.initDatabase();
    phone.lockDatabaseFile = true;
    await assert.rejects(engine.restoreFromLatestBackup(), /couldn't be removed/);
    phone.lockDatabaseFile = false;
    await engine.restoreFromLatestBackup();
    assert.equal(await count('expenses'), 2);
  });

  await check('a failed start can be tried again', async () => {
    await db.closeDatabase();
    const g = globalThis as any;
    const real = g.Capacitor.nativePromise;
    g.Capacitor.nativePromise = (p: string, m: string, o: any) =>
      p === 'CapacitorSQLite' && m === 'query' ? Promise.reject(new Error('disk I/O error')) : real(p, m, o);
    await assert.rejects(db.initDatabase());
    g.Capacitor.nativePromise = real;
    assert.equal((await db.initDatabase()).isReady, true);
  });

  await check('a deleted Cash wallet does not come back as a second default', async () => {
    const conn = await db.getDb();
    await conn.run("INSERT INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at) VALUES ('acc_bank', 'Bank', 'bank', 0, '₹', 1, 1, 1);");
    await conn.run('DELETE FROM expenses;');
    await conn.run("DELETE FROM accounts WHERE id = 'acc_default_cash';");
    await db.closeDatabase();
    await db.initDatabase();
    const rows = (await (await db.getDb()).query('SELECT id FROM accounts WHERE is_default = 1;')).values!;
    assert.deepEqual(rows.map((r: any) => r.id), ['acc_bank']);
  });

  await check('starter rows are all written or none are', async () => {
    await wipe();
    const g = globalThis as any;
    const real = g.Capacitor.nativePromise;
    g.Capacitor.nativePromise = (p: string, m: string, o: any) =>
      p === 'CapacitorSQLite' && m === 'run' && o.values?.[0] === 'cat_gym' ? Promise.reject(new Error('killed')) : real(p, m, o);
    await assert.rejects(db.initDatabase());
    g.Capacitor.nativePromise = real;
    await db.initDatabase();
    assert.equal(await count('categories'), db.DEFAULT_CATEGORIES.length);
  });

  finish('Recovery');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
