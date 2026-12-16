/**
 * SpendSense v2.2.9 — Native Android (@capacitor-community/sqlite) Transaction Safety Audit
 *
 * Injects a faithful sql.js-backed CapacitorSQLite plugin mock through @capacitor/core's
 * native plugin boundary (`window.androidBridge` + `Capacitor.PluginHeaders` +
 * `Capacitor.nativePromise`) so `Capacitor.isNativePlatform() === true` BEFORE
 * `src/db/connection.ts` loads.
 *
 * Follows exact `@capacitor-community/sqlite` v7.0.3 Android semantics:
 *   - beginTransaction(): throws "BeginTransaction: Failed in beginTransactionAlready in transaction" if active
 *   - commitTransaction(): throws "CommitTransaction: Failed in commitTransactionNo transaction active" if inactive
 *   - rollbackTransaction(): no-op returning 0 if inactive; rolls back if active
 *   - execute / executeSet / runSQL: start/commit/rollback tx iff `transaction !== false`
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import initSqlJs from 'sql.js';

class MockNativeSQLiteBackend {
  private SQL: any = null;
  private dbs = new Map<string, { db: any; open: boolean; inTx: boolean }>();
  public callLog: string[] = [];
  public nextCommitBehavior:
    | null
    | 'throw_no_active_after_commit'
    | 'throw_no_active_after_rollback'
    | 'throw_disk_full' = null;
  public failNextSettingWrite = false;
  public activeConcurrentTxCount = 0;
  public maxConcurrentTxCount = 0;

  async init() {
    if (!this.SQL) {
      const wasmBinary = fs.readFileSync(
        path.resolve(process.cwd(), 'node_modules/sql.js/dist/sql-wasm.wasm')
      );
      this.SQL = await initSqlJs({ wasmBinary });
    }
  }

  private getConn(dbName: string) {
    const clean = String(dbName || '');
    const key = `RW_${clean.endsWith('SQLite.db') ? clean : `${clean}SQLite.db`}`;
    return this.dbs.get(key);
  }

  private execSplit(sqlDb: any, statements: string) {
    // Run SQL statements individually via sql.js; throw on first failure
    const before = sqlDb.exec('SELECT total_changes() as c');
    const c0 = Number(before?.[0]?.values?.[0]?.[0] ?? 0);
    sqlDb.exec(statements);
    const after = sqlDb.exec('SELECT total_changes() as c');
    const c1 = Number(after?.[0]?.values?.[0]?.[0] ?? 0);
    return Math.max(0, c1 - c0);
  }

  async invoke(method: string, options: any = {}): Promise<any> {
    await this.init();
    this.callLog.push(method);
    const dbName = options.database;

    switch (method) {
      case 'checkConnectionsConsistency':
        return { result: false };
      case 'isConnection': {
        return { result: Boolean(this.getConn(dbName)) };
      }
      case 'createConnection': {
        const key = `RW_${dbName}SQLite.db`;
        if (!this.dbs.has(key)) {
          this.dbs.set(key, { db: new this.SQL.Database(), open: false, inTx: false });
        }
        return {};
      }
      case 'isDBOpen': {
        const conn = this.getConn(dbName);
        return { result: Boolean(conn?.open) };
      }
      case 'open': {
        const conn = this.getConn(dbName);
        if (!conn) throw new Error(`Open: No available connection for ${dbName}`);
        conn.open = true;
        return {};
      }
      case 'close': {
        const conn = this.getConn(dbName);
        if (conn) conn.open = false;
        return {};
      }
      case 'beginTransaction': {
        const conn = this.getConn(dbName);
        if (!conn || !conn.open) throw new Error(`BeginTransaction: database ${dbName} not opened`);
        // Mirror Database.java:160-166 strictly
        if (conn.inTx) {
          throw new Error('BeginTransaction: Failed in beginTransactionAlready in transaction');
        }
        conn.db.exec('BEGIN TRANSACTION;');
        conn.inTx = true;
        this.activeConcurrentTxCount += 1;
        this.maxConcurrentTxCount = Math.max(this.maxConcurrentTxCount, this.activeConcurrentTxCount);
        return { changes: { changes: 0 } };
      }
      case 'commitTransaction': {
        const conn = this.getConn(dbName);
        if (!conn || !conn.open) throw new Error(`CommitTransaction: database ${dbName} not opened`);

        const hook = this.nextCommitBehavior;
        this.nextCommitBehavior = null;

        if (hook === 'throw_no_active_after_commit') {
          if (conn.inTx) {
            conn.db.exec('COMMIT;');
            conn.inTx = false;
            this.activeConcurrentTxCount = Math.max(0, this.activeConcurrentTxCount - 1);
          }
          throw new Error('CommitTransaction: Failed in commitTransactionNo transaction active');
        }
        if (hook === 'throw_no_active_after_rollback') {
          if (conn.inTx) {
            conn.db.exec('ROLLBACK;');
            conn.inTx = false;
            this.activeConcurrentTxCount = Math.max(0, this.activeConcurrentTxCount - 1);
          }
          throw new Error('CommitTransaction: Failed in commitTransactionNo transaction active');
        }
        if (hook === 'throw_disk_full') {
          throw new Error('CommitTransaction: database or disk is full (code 13 SQLITE_FULL)');
        }

        // Mirror Database.java:183-191
        if (!conn.inTx) {
          throw new Error('CommitTransaction: Failed in commitTransactionNo transaction active');
        }
        conn.db.exec('COMMIT;');
        conn.inTx = false;
        this.activeConcurrentTxCount = Math.max(0, this.activeConcurrentTxCount - 1);
        return { changes: { changes: 0 } };
      }
      case 'rollbackTransaction': {
        const conn = this.getConn(dbName);
        if (!conn || !conn.open) throw new Error(`RollbackTransaction: database ${dbName} not opened`);
        // Mirror Database.java:208-211: if (!isAvailTrans()) return 0;
        if (conn.inTx) {
          conn.db.exec('ROLLBACK;');
          conn.inTx = false;
          this.activeConcurrentTxCount = Math.max(0, this.activeConcurrentTxCount - 1);
        }
        return { changes: { changes: 0 } };
      }
      case 'isTransactionActive': {
        const conn = this.getConn(dbName);
        if (!conn || !conn.open) throw new Error(`IsTransactionActive: database ${dbName} not opened`);
        return { result: conn.inTx };
      }
      case 'execute': {
        const conn = this.getConn(dbName);
        if (!conn || !conn.open) throw new Error(`Execute: database ${dbName} not opened`);
        const tx = options.transaction !== false;
        if (tx) await this.invoke('beginTransaction', { database: dbName });
        try {
          const changes = this.execSplit(conn.db, options.statements || '');
          if (tx) await this.invoke('commitTransaction', { database: dbName });
          return { changes: { changes } };
        } finally {
          if (tx && conn.inTx) {
            await this.invoke('rollbackTransaction', { database: dbName });
          }
        }
      }
      case 'executeSet': {
        const conn = this.getConn(dbName);
        if (!conn || !conn.open) throw new Error(`ExecuteSet: database ${dbName} not opened`);
        const tx = options.transaction !== false;
        if (tx) await this.invoke('beginTransaction', { database: dbName });
        try {
          let totalChanges = 0;
          let lastId = 0;
          for (const item of options.set || []) {
            const vals = Array.isArray(item.values) ? item.values : [];
            const rows = Array.isArray(vals[0]) ? vals : [vals];
            for (const row of rows) {
              const sanitized = row.map((v: any) => (v === undefined ? null : v));
              conn.db.run(item.statement, sanitized);
              const meta = conn.db.exec('SELECT changes(), last_insert_rowid();');
              totalChanges += Number(meta?.[0]?.values?.[0]?.[0] ?? 0);
              lastId = Number(meta?.[0]?.values?.[0]?.[1] ?? 0);
            }
          }
          if (tx) await this.invoke('commitTransaction', { database: dbName });
          return { changes: { changes: totalChanges, lastId, values: [] } };
        } finally {
          if (tx && conn.inTx) {
            await this.invoke('rollbackTransaction', { database: dbName });
          }
        }
      }
      case 'run': {
        const conn = this.getConn(dbName);
        if (!conn || !conn.open) throw new Error(`Run: database ${dbName} not opened`);
        const stmtSql = String(options.statement || '');
        if (this.failNextSettingWrite && stmtSql.includes('INTO settings')) {
          this.failNextSettingWrite = false;
          throw new Error('Injected SQLITE_IOERR on settings insert');
        }
        const tx = options.transaction !== false;
        if (tx) await this.invoke('beginTransaction', { database: dbName });
        try {
          const sanitized = Array.isArray(options.values)
            ? options.values.map((v: any) => (v === undefined ? null : v))
            : [];
          conn.db.run(stmtSql, sanitized);
          const meta = conn.db.exec('SELECT changes(), last_insert_rowid();');
          const changes = Number(meta?.[0]?.values?.[0]?.[0] ?? 0);
          const lastId = Number(meta?.[0]?.values?.[0]?.[1] ?? 0);
          if (lastId !== -1 && tx) {
            await this.invoke('commitTransaction', { database: dbName });
          }
          return { changes: { changes, lastId, values: [] } };
        } finally {
          if (tx && conn.inTx) {
            await this.invoke('rollbackTransaction', { database: dbName });
          }
        }
      }
      case 'query': {
        const conn = this.getConn(dbName);
        if (!conn || !conn.open) throw new Error(`Query: database ${dbName} not opened`);
        const stmt = conn.db.prepare(options.statement);
        if (Array.isArray(options.values) && options.values.length > 0) {
          stmt.bind(options.values.map((v: any) => (v === undefined ? null : v)));
        }
        const rows: any[] = [];
        while (stmt.step()) rows.push(stmt.getAsObject());
        stmt.free();
        return { values: rows };
      }
      default:
        return {};
    }
  }
}

async function runAuditTests() {
  const mockBackend = new MockNativeSQLiteBackend();
  await mockBackend.init();

  const pluginMethods = [
    'checkConnectionsConsistency',
    'isConnection',
    'createConnection',
    'isDBOpen',
    'open',
    'close',
    'beginTransaction',
    'commitTransaction',
    'rollbackTransaction',
    'isTransactionActive',
    'execute',
    'executeSet',
    'run',
    'query',
  ].map((name) => ({ name, rtype: 'promise' }));

  // Install genuine @capacitor/core Android bridge BEFORE importing Capacitor/app modules
  (globalThis as any).androidBridge = {};
  (globalThis as any).Capacitor = {
    PluginHeaders: [{ name: 'CapacitorSQLite', methods: pluginMethods }],
    nativePromise: (pluginName: string, method: string, options: any) => {
      if (pluginName !== 'CapacitorSQLite') {
        return Promise.reject(new Error(`Unexpected plugin ${pluginName}`));
      }
      return mockBackend.invoke(method, options);
    },
    nativeCallback: () => {},
  };
  (globalThis as any).window = globalThis;

  const { Capacitor } = await import('@capacitor/core');
  assert.equal(Capacitor.isNativePlatform(), true, 'Capacitor.isNativePlatform() MUST return true');
  assert.equal(Capacitor.getPlatform(), 'android');

  const { initDatabase, getDb, runInTransaction } = await import('../connection');
  const { expensesRepo, lendingsRepo, paymentsRepo } = await import('../repositories');
  const { executeSplit } = await import('../../features/split/splitEngine');
  const { executeTransfer, reverseTransfer, getAllTransfers, _resetInMemoryStore } = await import(
    '../../features/accounts/accountsEngine'
  );

  // Check 1: Init runs migrations cleanly over native plugin bridge
  const initRes = await initDatabase();
  assert.equal(initRes.isReady, true);
  assert.equal(initRes.isFallback, false, 'Must use native CapacitorSQLite bridge, NOT web fallback');
  assert.ok(mockBackend.callLog.includes('createConnection'));
  assert.ok(mockBackend.callLog.includes('beginTransaction'));
  assert.ok(mockBackend.callLog.includes('commitTransaction'));

  const db = await getDb();
  const now = Date.now();
  await db.run(
    "INSERT OR REPLACE INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at) VALUES ('acc_nat_1', 'Native Bank', 'bank', 500000, '₹', 1, ?, ?);",
    [now, now]
  );
  await db.run(
    "INSERT OR REPLACE INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at) VALUES ('acc_nat_2', 'Native Wallet', 'wallet', 100000, '₹', 0, ?, ?);",
    [now, now]
  );
  await db.run(
    "INSERT OR REPLACE INTO borrowers (id, name, phone, created_at, updated_at) VALUES ('bor_nat_1', 'Rohan Native', '+91 98111 22334', ?, ?);",
    [now, now]
  );

  // Check 2: 200 consecutive normal writes (40 × [expense, lending, payment, split, transfer])
  _resetInMemoryStore();
  mockBackend.callLog.length = 0;
  for (let i = 0; i < 40; i++) {
    const exp = await runInTransaction(async (txDb) => {
      return await expensesRepo.create(
        {
          account_id: 'acc_nat_1',
          category_id: 'cat_food',
          amount: 200 + i,
          note: `Native Expense #${i}`,
          date: now + i,
          payment_mode: 'upi',
        },
        txDb
      );
    });

    const lend = await runInTransaction(async (txDb) => {
      return await lendingsRepo.create(
        {
          borrower_id: 'bor_nat_1',
          amount: 500,
          type: 'lent',
          note: `Native Loan #${i}`,
        },
        txDb
      );
    });

    await runInTransaction(async (txDb) => {
      return await paymentsRepo.create(
        {
          lending_id: lend.id,
          amount: 100,
          payment_date: now + i,
          note: `Native Pay #${i}`,
        },
        txDb
      );
    });

    await executeSplit({
      expenseId: exp.id,
      total: 200 + i,
      mode: 'equal',
      participants: [
        { borrowerId: '__user__', name: 'You' },
        { borrowerId: 'bor_nat_1', name: 'Rohan Native' },
      ],
      note: `Native Split #${i}`,
    });

    await executeTransfer({
      fromAccountId: 'acc_nat_1',
      toAccountId: 'acc_nat_2',
      amount: 100,
      note: `Native Xfer #${i}`,
    });

    const txActiveNow = await db.isTransactionActive();
    assert.equal(txActiveNow.result, false, `Iteration ${i}: txActive must be false post-write`);
  }

  const expCnt = await db.query('SELECT COUNT(*) as c FROM expenses;');
  const lenCnt = await db.query('SELECT COUNT(*) as c FROM lendings;');
  const payCnt = await db.query('SELECT COUNT(*) as c FROM payments;');
  const sgCnt = await db.query('SELECT COUNT(*) as c FROM split_groups;');
  const acc1 = await db.query("SELECT balance FROM accounts WHERE id = 'acc_nat_1';");
  const acc2 = await db.query("SELECT balance FROM accounts WHERE id = 'acc_nat_2';");
  assert.equal(Number(expCnt.values?.[0]?.c), 40);
  assert.equal(Number(lenCnt.values?.[0]?.c), 80); // 40 direct + 40 from splits
  assert.equal(Number(payCnt.values?.[0]?.c), 40);
  assert.equal(Number(sgCnt.values?.[0]?.c), 40);
  // 500000 - sum(200..239 = 8780 expenses) - 40*100 (transfers) = 487220
  assert.equal(Number(acc1.values?.[0]?.balance), 487220);
  assert.equal(Number(acc2.values?.[0]?.balance), 104000); // 100000 + 40*100
  console.log('✓ 1/6 200 consecutive native writes across expense/lending/payment/split/transfer succeeded');

  // Check 3: executeFn throws -> rolled back, txActive false, error surfaced
  let throwSurfaced = false;
  try {
    await runInTransaction(async (txDb) => {
      await txDb.run(
        "INSERT INTO expenses (id, account_id, category_id, amount, note, date, payment_mode, is_recurring, created_at, updated_at) VALUES ('exp_nat_fail', 'acc_nat_1', 'cat_food', 999, 'Should Rollback', ?, 'upi', 0, ?, ?);",
        [now, now, now]
      );
      throw new Error('Injected executeFn native crash');
    });
  } catch (e: any) {
    throwSurfaced = e?.message?.includes('Injected executeFn native crash');
  }
  assert.equal(throwSurfaced, true);
  assert.equal((await db.isTransactionActive()).result, false);
  const rolledBackExp = await db.query("SELECT id FROM expenses WHERE id = 'exp_nat_fail';");
  assert.equal((rolledBackExp.values || []).length, 0);
  console.log('✓ 2/6 executeFn throw rolled back cleanly with txActive=false');

  // Check 4a & 4b: commit throws "No transaction active" after executeFn succeeded
  // 4a: Data ALREADY committed -> verify isTransactionActive(false) + re-read present -> treat as committed
  mockBackend.nextCommitBehavior = 'throw_no_active_after_commit';
  const earlyCommitted = await runInTransaction(async (txDb) => {
    await txDb.run(
      "INSERT INTO expenses (id, account_id, category_id, amount, note, date, payment_mode, is_recurring, created_at, updated_at) VALUES ('exp_early_ok', 'acc_nat_1', 'cat_food', 333, 'Early Commit Verified', ?, 'upi', 0, ?, ?);",
      [now, now, now]
    );
    return 'committed_ok';
  });
  assert.equal(earlyCommitted, 'committed_ok');
  assert.equal((await db.isTransactionActive()).result, false);
  const earlyRow = await db.query("SELECT id FROM expenses WHERE id = 'exp_early_ok';");
  assert.equal((earlyRow.values || []).length, 1);

  // 4b: Data MISSING (premature rollback) -> verify re-read missing -> RETHROW loudly
  mockBackend.nextCommitBehavior = 'throw_no_active_after_rollback';
  let missingRethrown = false;
  try {
    await runInTransaction(async (txDb) => {
      await txDb.run(
        "INSERT INTO expenses (id, account_id, category_id, amount, note, date, payment_mode, is_recurring, created_at, updated_at) VALUES ('exp_early_lost', 'acc_nat_1', 'cat_food', 444, 'Early Rollback Missing', ?, 'upi', 0, ?, ?);",
        [now, now, now]
      );
      return 'should_not_resolve';
    });
  } catch (e: any) {
    missingRethrown = /No transaction active/i.test(String(e?.message));
  }
  assert.equal(missingRethrown, true);
  assert.equal((await db.isTransactionActive()).result, false);
  const lostRow = await db.query("SELECT id FROM expenses WHERE id = 'exp_early_lost';");
  assert.equal((lostRow.values || []).length, 0);
  console.log('✓ 3/6 "No transaction active" commit error distinguishes committed (resolved) vs missing (rethrown)');

  // Check 5: Real commit error (SQLITE_FULL) -> rollback attempted, error rethrown, next write still works
  mockBackend.nextCommitBehavior = 'throw_disk_full';
  let diskFullThrew = false;
  try {
    await runInTransaction(async (txDb) => {
      await txDb.run(
        "INSERT INTO expenses (id, account_id, category_id, amount, note, date, payment_mode, is_recurring, created_at, updated_at) VALUES ('exp_disk_full', 'acc_nat_1', 'cat_food', 555, 'Disk Full', ?, 'upi', 0, ?, ?);",
        [now, now, now]
      );
    });
  } catch (e: any) {
    diskFullThrew = /SQLITE_FULL/i.test(String(e?.message));
  }
  assert.equal(diskFullThrew, true);
  assert.equal((await db.isTransactionActive()).result, false, 'txActive must be cleared after real commit error rollback');
  assert.equal((await db.query("SELECT id FROM expenses WHERE id = 'exp_disk_full';")).values?.length ?? 0, 0);

  // Subsequent normal write MUST succeed
  await runInTransaction(async (txDb) => {
    await txDb.run(
      "INSERT INTO expenses (id, account_id, category_id, amount, note, date, payment_mode, is_recurring, created_at, updated_at) VALUES ('exp_after_disk_err', 'acc_nat_1', 'cat_food', 111, 'Recovered', ?, 'upi', 0, ?, ?);",
      [now, now, now]
    );
  });
  assert.equal((await db.query("SELECT id FROM expenses WHERE id = 'exp_after_disk_err';")).values?.length ?? 0, 1);
  console.log('✓ 4/6 Real commit error (SQLITE_FULL) rolled back, cleared txActive, and recovered for next write');

  // Check 6: Nested runInTransaction + concurrent writes serialization (no begin-inside-begin)
  mockBackend.maxConcurrentTxCount = 0;
  mockBackend.callLog.length = 0;
  await runInTransaction(async (outerTx) => {
    await outerTx.run(
      "INSERT INTO expenses (id, account_id, category_id, amount, note, date, payment_mode, is_recurring, created_at, updated_at) VALUES ('exp_nest_1', 'acc_nat_1', 'cat_food', 10, 'Nest 1', ?, 'upi', 0, ?, ?);",
      [now, now, now]
    );
    await runInTransaction(async (innerTx) => {
      await innerTx.run(
        "INSERT INTO expenses (id, account_id, category_id, amount, note, date, payment_mode, is_recurring, created_at, updated_at) VALUES ('exp_nest_2', 'acc_nat_1', 'cat_food', 20, 'Nest 2', ?, 'upi', 0, ?, ?);",
        [now, now, now]
      );
    }, outerTx);
  });
  const beginCountNested = mockBackend.callLog.filter((m) => m === 'beginTransaction').length;
  assert.equal(beginCountNested, 1, 'Nested runInTransaction(fn, outerTx) must issue exactly 1 beginTransaction');

  // Concurrent writes started simultaneously
  await Promise.all([
    runInTransaction(async (txDb) => {
      await new Promise((r) => setTimeout(r, 15));
      await txDb.run(
        "INSERT INTO expenses (id, account_id, category_id, amount, note, date, payment_mode, is_recurring, created_at, updated_at) VALUES ('exp_conc_a', 'acc_nat_1', 'cat_food', 11, 'Conc A', ?, 'upi', 0, ?, ?);",
        [now, now, now]
      );
    }),
    runInTransaction(async (txDb) => {
      await new Promise((r) => setTimeout(r, 15));
      await txDb.run(
        "INSERT INTO expenses (id, account_id, category_id, amount, note, date, payment_mode, is_recurring, created_at, updated_at) VALUES ('exp_conc_b', 'acc_nat_1', 'cat_food', 12, 'Conc B', ?, 'upi', 0, ?, ?);",
        [now, now, now]
      );
    }),
    db.run(
      "INSERT INTO expenses (id, account_id, category_id, amount, note, date, payment_mode, is_recurring, created_at, updated_at) VALUES ('exp_conc_c', 'acc_nat_1', 'cat_food', 13, 'Conc C', ?, 'upi', 0, ?, ?);",
      [now, now, now]
    ),
  ]);
  assert.equal(mockBackend.maxConcurrentTxCount, 1, 'Concurrent native writes MUST serialize (max active tx = 1)');
  assert.equal((await db.query("SELECT id FROM expenses WHERE id IN ('exp_conc_a','exp_conc_b','exp_conc_c');")).values?.length, 3);
  console.log('✓ 5/6 Nested runInTransaction & concurrent native writes serialize with zero begin-inside-begin');

  // Check 7: Account transfer + reversal + invalid account + failure in the middle (native mock)
  const b1Start = Number((await db.query("SELECT balance FROM accounts WHERE id = 'acc_nat_1';")).values?.[0]?.balance);
  const b2Start = Number((await db.query("SELECT balance FROM accounts WHERE id = 'acc_nat_2';")).values?.[0]?.balance);
  const xfer = await executeTransfer({
    fromAccountId: 'acc_nat_1',
    toAccountId: 'acc_nat_2',
    amount: 2500,
    note: 'Native Audit Xfer',
  });
  assert.equal(Number((await db.query("SELECT balance FROM accounts WHERE id = 'acc_nat_1';")).values?.[0]?.balance), b1Start - 2500);
  assert.equal(Number((await db.query("SELECT balance FROM accounts WHERE id = 'acc_nat_2';")).values?.[0]?.balance), b2Start + 2500);

  const rev = await reverseTransfer({ transferId: xfer.id, reason: 'Native Audit Reverse' });
  assert.equal(rev.status, 'reversed');
  assert.equal(Number((await db.query("SELECT balance FROM accounts WHERE id = 'acc_nat_1';")).values?.[0]?.balance), b1Start);
  assert.equal(Number((await db.query("SELECT balance FROM accounts WHERE id = 'acc_nat_2';")).values?.[0]?.balance), b2Start);

  // Invalid / missing account
  await assert.rejects(
    async () => executeTransfer({ fromAccountId: 'acc_missing', toAccountId: 'acc_nat_2', amount: 100 }),
    /does not exist/
  );
  await assert.rejects(
    async () => executeTransfer({ fromAccountId: 'acc_nat_1', toAccountId: 'acc_missing', amount: 100 }),
    /does not exist/
  );

  // Mid-transaction failure AFTER account debit & credit SQL updates ran (step 3 settings write fails!)
  const countBeforeMidFail = (await getAllTransfers()).length;
  mockBackend.failNextSettingWrite = true;
  await assert.rejects(
    async () =>
      executeTransfer({
        fromAccountId: 'acc_nat_1',
        toAccountId: 'acc_nat_2',
        amount: 7777,
        note: 'Mid Failure Transfer',
      }),
    /SQLITE_IOERR on settings insert/
  );
  assert.equal(Number((await db.query("SELECT balance FROM accounts WHERE id = 'acc_nat_1';")).values?.[0]?.balance), b1Start);
  assert.equal(Number((await db.query("SELECT balance FROM accounts WHERE id = 'acc_nat_2';")).values?.[0]?.balance), b2Start);
  assert.equal((await getAllTransfers()).length, countBeforeMidFail, 'Failed transfer must leave zero partial rows or memory leaks');
  assert.equal((await db.isTransactionActive()).result, false);
  console.log('✓ 6/6 Native-mock account transfers (transfer, reverse, invalid account, mid-tx rollback) verified');

  console.log('\n✅ nativeTxAudit: 6/6 native plugin boundary checks passed');
}

runAuditTests().catch((err) => {
  console.error('❌ nativeTxAudit failed:', err);
  process.exit(1);
});
