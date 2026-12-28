/** Erase must leave nothing of the user's behind on the phone, and must keep the files they saved. */
import assert from 'node:assert/strict';
import { installPhone, check, finish, DB_FILE } from './nativeHarness';

async function main() {
  const native = { quickQueue: ['x'], widget: null as any, sms: [{ queue_id: 'q1', hash: 'h1' }, { hash: 'h2' }], pending: [{ id: 7 }], notification: true };
  const phone = await installPhone({
    QuickAdd: {
      drainQueue: () => ({ items: [] }),
      clearQueue: (o) => void (o?.drainedIds === undefined && (native.quickQueue = [])),
      togglePersistentNotification: (o) => ((native.notification = o.enabled), { enabled: o.enabled }),
      updateWidgetSpentToday: (o) => void (native.widget = o),
    },
    SmsReader: {
      getPendingQueue: () => ({ items: native.sms }),
      ackPendingQueue: (o) => {
        native.sms = native.sms.filter((i) => !(o.ids.includes(i.queue_id) || o.hashes.includes(i.hash)));
        return { removed: 0, remaining: native.sms.length };
      },
    },
    LocalNotifications: {
      getPending: () => ({ notifications: native.pending }),
      cancel: (o) => void (native.pending = native.pending.filter((n) => !o.notifications.some((c: any) => c.id === n.id))),
      removeAllDeliveredNotifications: () => undefined,
    },
  });
  const db = await import('@/db');
  const { saveFileToWebStore, getAllFileIdsFromWebStore } = await import('@/core/files');
  const { eraseEverything } = await import('../eraseEverything');
  const { getAllTransfers, saveTransfers } = await import('@/features/accounts/accountsEngine');

  const all = async (sql: string) => (await (await db.getDb()).query(sql)).values || [];
  const fill = async () => {
    const conn = await db.getDb();
    const run = (sql: string) => conn.run(sql);
    await run("INSERT INTO expenses VALUES ('e', 'acc_default_cash', 'cat_food', 5, 'Secret dinner', 1, 'cash', 0, 1, 1);");
    await run("INSERT INTO receipts VALUES ('r', 'e', 'receipts/a.jpg', 'image/jpeg', 1, 1);");
    await run("INSERT INTO borrowers (id, name, created_at, updated_at) VALUES ('b', 'Asha', 1, 1);");
    await run("INSERT INTO lendings (id, borrower_id, amount, type, created_at, updated_at) VALUES ('l', 'b', 5, 'lent', 1, 1);");
    await run("INSERT INTO split_groups VALUES ('g', 'e', 5, 'equal', 1);");
    await run("INSERT INTO categories (id, name, icon, color, type) VALUES ('cat_mine', 'Mine', 'Tag', 'x', 'expense');");
    await run("UPDATE categories SET name = 'Renamed' WHERE id = 'cat_food';");
    await run("INSERT OR REPLACE INTO settings VALUES ('user_name', 'Asha', 1);");
    await saveTransfers([{ id: 't', from_account_id: 'a', to_account_id: 'b', amount: 1, date: 1, status: 'completed', created_at: 1, updated_at: 1 }]);
    await saveFileToWebStore({ id: 'rcpt_1', name: 'rcpt_1', blob: new Blob(['x']), mimeType: 'image/jpeg', size: 1, createdAt: 1 });
    phone.put('DATA', 'receipts/a.jpg', 'x');
    phone.put('DATA', 'backups/bkp_auto_1700000000000.json', '{}');
    phone.put('DATA', 'backups/receipt_pool/aa.jpg', 'x');
    phone.put('DATA', 'statements/s.pdf', 'x');
    phone.put('DATA', 'shares/s.png', 'x');
    phone.put('DATA', 'logs/app_log_1.log', 'old log line');
    phone.put('DATA', 'damaged_database.bin', 'x');
    phone.put('CACHE', 'share_cache/s.csv', 'x');
    phone.put('CACHE', '1700.jpeg', 'x');
    phone.put('EXTERNAL', 'Pictures/JPEG_1.jpg', 'x');
    phone.put('EXTERNAL', 'statements/s.pdf', 'x');
    phone.put('DOCUMENTS', 'SovaneBackups/mine.json', 'x');
    localStorage.setItem('spendsense:person-nudges', '[]');
    localStorage.setItem('spendsense_fallback_db_spendsense_v2', 'AAAA');
    localStorage.setItem('ss_quick_queue', '[]');
    localStorage.setItem('unrelated', '1');
  };
  const assertClean = async () => {
    for (const { name } of await all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%';")) {
      if (['_migrations', 'categories', 'accounts', 'settings'].includes(name)) continue;
      assert.equal((await all(`SELECT * FROM ${name};`)).length, 0, `${name} must be empty`);
    }
    assert.deepEqual((await all('SELECT id, name FROM categories ORDER BY sort_order;')).map((c: any) => c.name), db.DEFAULT_CATEGORIES.map((c) => c.name));
    assert.deepEqual((await all('SELECT id, balance FROM accounts;')), [{ id: 'acc_default_cash', balance: 0 }]);
    assert.deepEqual((await all('SELECT key FROM settings;')).map((s: any) => s.key).sort(), Object.keys(db.DEFAULT_SETTINGS).sort());
    // Clearing may itself have logged something; only the user's files matter here
    assert.deepEqual(phone.list('DATA').filter((f) => !f.startsWith('logs/')), []);
    assert.ok(!phone.text('DATA', 'logs/app_log_1.log')?.includes('old log line'));
    assert.deepEqual(phone.list('CACHE'), []);
    assert.deepEqual(phone.list('EXTERNAL'), []);
    assert.deepEqual(await getAllFileIdsFromWebStore(), []);
    assert.deepEqual(await getAllTransfers(), []);
  };

  await check('everything on the phone is erased and the defaults are back', async () => {
    await db.initDatabase();
    await fill();
    await eraseEverything();
    await assertClean();
    assert.deepEqual(native.quickQueue, []);
    assert.deepEqual(native.sms, []);
    assert.deepEqual(native.pending, []);
    assert.equal(native.notification, false);
    assert.deepEqual(native.widget, { spentToday: 0, spentMonth: 0 });
    const left: string[] = [];
    for (let i = 0; i < localStorage.length; i++) left.push(localStorage.key(i)!);
    assert.deepEqual(left.filter((k) => k !== 'unrelated' && !k.startsWith('widget_spent')), []);
  });

  await check('files the user saved themselves stay', () => {
    assert.deepEqual(phone.list('DOCUMENTS'), ['SovaneBackups/mine.json']);
  });

  await check('erased text is gone from the database file', async () => {
    await db.closeDatabase();
    const bytes = Buffer.from(phone.disk.get(DB_FILE)!.data);
    assert.equal(bytes.includes(Buffer.from('Secret dinner')), false);
    await db.initDatabase();
  });

  await check('files that could not be removed are reported', async () => {
    await fill();
    const g = globalThis as any;
    const real = g.Capacitor.nativePromise;
    g.Capacitor.nativePromise = (p: string, m: string, o: any) =>
      p === 'Filesystem' && m === 'rmdir' && o.path === 'receipts' ? Promise.reject(new Error('busy')) : real(p, m, o);
    await assert.rejects(eraseEverything(), /some files couldn't be removed/);
    g.Capacitor.nativePromise = real;
    assert.equal((await all('SELECT * FROM expenses;')).length, 0);
    await eraseEverything();
    await assertClean();
  });

  await check('a damaged database is erased as a whole', async () => {
    await fill();
    localStorage.removeItem('spendsense_fallback_db_spendsense_v2');
    await db.closeDatabase();
    phone.disk.set(DB_FILE, { data: new TextEncoder().encode('garbage garbage garbage'), mtime: 1 });
    await db.initDatabase();
    assert.equal(db.isUsingNativeFallback(), true);
    await eraseEverything();
    assert.equal(db.isUsingNativeFallback(), false);
    await assertClean();
  });

  finish('Erase everything');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
