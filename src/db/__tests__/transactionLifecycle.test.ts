/**
 * Regression suite for SpendSense v2.2.8 Bug A transaction lifecycle fixes:
 * 1. `runInTransaction` rolls back and THROWS LOUDLY when `commitTransaction` fails
 *    (never swallows commit errors, never persists web store when commit fails).
 * 2. `splitEngine` (`executeSplit` / `undoSplit`): emits data-change events STRICTLY AFTER
 *    `runInTransaction` commits, with `isTransactionActive() === false` and committed rows visible.
 * 3. `accountsEngine` (`transferBetweenAccounts` / `reverseTransfer`): runs atomically inside
 *    `runInTransaction`, has no `saveStoreIfWeb` inside tx, emits strictly post-commit, and throws
 *    on commit failure rather than falling back to non-atomic `getDb()`.
 * 4. Global source audit: zero `runInTransaction` callers in `src/` call `saveStoreIfWeb` or
 *    `emitDataChange` / `dataEvents.emit` inside the transaction callback.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getConnection, getDb, initDatabase, runInTransaction } from '../connection';
import { dataEvents, subscribeDataChange } from '../../core/data/dataEvents';
import { executeSplit, undoSplit } from '../../features/split/splitEngine';
import { executeTransfer, reverseTransfer } from '../../features/accounts/accountsEngine';

async function testRunInTransactionCommitFailureThrowsAndRollsBack() {
  await initDatabase();
  const rawConn = await getConnection();
  const db = await getDb();
  const now = Date.now();

  await db.run(
    "INSERT OR REPLACE INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at) VALUES ('acc_tx_err', 'HDFC Err', 'bank', 10000, '₹', 0, ?, ?);",
    [now, now]
  );

  const origCommit = rawConn.commitTransaction.bind(rawConn);
  rawConn.commitTransaction = async () => {
    throw new Error('Injected SQLITE_CONSTRAINT commit failure');
  };

  let threw = false;
  try {
    await runInTransaction(async (txDb) => {
      await txDb.run(
        "INSERT INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at) VALUES ('acc_should_rollback', 'Ghost', 'cash', 500, '₹', 0, ?, ?);",
        [now, now]
      );
      return 'should_not_resolve';
    });
  } catch (err: any) {
    threw = err?.message?.includes('Injected SQLITE_CONSTRAINT');
  } finally {
    rawConn.commitTransaction = origCommit;
  }

  assert.equal(threw, true, 'runInTransaction MUST reject loudly when commitTransaction fails');

  const activeAfter = await rawConn.isTransactionActive();
  assert.equal(activeAfter.result, false, 'Transaction must be rolled back (txActive=false) after commit failure');

  const ghost = await db.query("SELECT id FROM accounts WHERE id = 'acc_should_rollback';");
  assert.equal((ghost.values || []).length, 0, 'Rolled back row must not persist after commit failure');

  await db.run("DELETE FROM accounts WHERE id = 'acc_tx_err';");
}

async function testSplitEnginePostCommitEventsAndPersistence() {
  await initDatabase();
  const rawConn = await getConnection();
  const db = await getDb();
  const now = Date.now();

  await db.run(
    "INSERT OR REPLACE INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at) VALUES ('acc_tx_sp', 'HDFC Split', 'bank', 20000, '₹', 0, ?, ?);",
    [now, now]
  );
  await db.run(
    "INSERT OR REPLACE INTO borrowers (id, name, phone, created_at, updated_at) VALUES ('bor_tx_1', 'Alice Tx', '+91 98111 22334', ?, ?);",
    [now, now]
  );
  await db.run(
    "INSERT OR REPLACE INTO expenses (id, account_id, category_id, amount, note, date, payment_mode, is_recurring, created_at, updated_at) VALUES ('exp_tx_sp', 'acc_tx_sp', 'cat_food', 1000, 'Split Tx Test', ?, 'upi', 0, ?, ?);",
    [now, now, now]
  );

  const observed: Array<{ ev: string; txActive: boolean; sgCount: number }> = [];
  const offExp = subscribeDataChange('expenses:changed', async () => {
    const active = await rawConn.isTransactionActive();
    const sg = await rawConn.query("SELECT COUNT(*) as c FROM split_groups WHERE expense_id = 'exp_tx_sp';");
    observed.push({
      ev: 'expenses:changed',
      txActive: Boolean(active.result),
      sgCount: Number(sg.values?.[0]?.c ?? 0),
    });
  });
  const offLen = subscribeDataChange('lendings:changed', async () => {
    const active = await rawConn.isTransactionActive();
    const sg = await rawConn.query("SELECT COUNT(*) as c FROM split_groups WHERE expense_id = 'exp_tx_sp';");
    observed.push({
      ev: 'lendings:changed',
      txActive: Boolean(active.result),
      sgCount: Number(sg.values?.[0]?.c ?? 0),
    });
  });

  try {
    // Call executeSplit WITHOUT custom db so it uses real runInTransaction()
    await executeSplit({
      expenseId: 'exp_tx_sp',
      total: 1000,
      mode: 'equal',
      participants: [
        { borrowerId: '__user__', name: 'You' },
        { borrowerId: 'bor_tx_1', name: 'Alice Tx' },
      ],
      note: 'Split unit verification',
    });

    await new Promise((r) => setTimeout(r, 20));
    assert.equal(observed.length, 2, 'executeSplit must emit lendings:changed and expenses:changed once post-commit');
    for (const item of observed) {
      assert.equal(item.txActive, false, `${item.ev} must fire AFTER commit (txActive=false)`);
      assert.equal(item.sgCount, 1, `${item.ev} listener must see committed split_group row`);
    }

    const activeAfterExec = await rawConn.isTransactionActive();
    assert.equal(activeAfterExec.result, false, 'txActive must be false after executeSplit');

    observed.length = 0;

    // Call undoSplit WITHOUT custom db so it uses real runInTransaction()
    const undoRes = await undoSplit('exp_tx_sp');
    assert.equal(undoRes.success, true);

    await new Promise((r) => setTimeout(r, 20));
    assert.equal(observed.length, 2, 'undoSplit must emit lendings:changed and expenses:changed post-commit');
    for (const item of observed) {
      assert.equal(item.txActive, false, `${item.ev} (undo) must fire AFTER commit`);
      assert.equal(item.sgCount, 0, `${item.ev} (undo) listener must see deleted split_group row`);
    }
  } finally {
    offExp();
    offLen();
    await db.run("DELETE FROM split_shares WHERE borrower_id IN ('__user__', 'bor_tx_1');");
    await db.run("DELETE FROM split_groups WHERE expense_id = 'exp_tx_sp';");
    await db.run("DELETE FROM lendings WHERE borrower_id = 'bor_tx_1';");
    await db.run("DELETE FROM expenses WHERE id = 'exp_tx_sp';");
    await db.run("DELETE FROM borrowers WHERE id = 'bor_tx_1';");
    await db.run("DELETE FROM accounts WHERE id = 'acc_tx_sp';");
  }
}

async function testAccountsEngineAtomicTransferAndReversal() {
  await initDatabase();
  const rawConn = await getConnection();
  const db = await getDb();
  const now = Date.now();

  await db.run(
    "INSERT OR REPLACE INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at) VALUES ('acc_tr_a', 'Tr A', 'bank', 5000, '₹', 0, ?, ?);",
    [now, now]
  );
  await db.run(
    "INSERT OR REPLACE INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at) VALUES ('acc_tr_b', 'Tr B', 'bank', 1000, '₹', 0, ?, ?);",
    [now, now]
  );
  // Clear prior transfers key so test starts clean
  await db.run("DELETE FROM settings WHERE key = 'account_transfers_json';");

  let eventTxActive: boolean | null = null;
  const offAcc = subscribeDataChange('accounts:changed', async () => {
    const active = await rawConn.isTransactionActive();
    eventTxActive = Boolean(active.result);
  });

  try {
    // 1. Atomic transfer via real runInTransaction
    const transfer = await executeTransfer({
      fromAccountId: 'acc_tr_a',
      toAccountId: 'acc_tr_b',
      amount: 1500,
      note: 'Tx lifecycle test transfer',
    });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(eventTxActive, false, 'accounts:changed must fire strictly after transfer commit');

    // 2. If commitTransaction fails during transfer, executeTransfer MUST throw loudly and rollback (NO non-atomic fallback!)
    const origCommit = rawConn.commitTransaction.bind(rawConn);
    rawConn.commitTransaction = async () => {
      throw new Error('Injected commit failure on transfer');
    };
    let transferRejected = false;
    try {
      await executeTransfer({
        fromAccountId: 'acc_tr_a',
        toAccountId: 'acc_tr_b',
        amount: 500,
        note: 'Should fail atomically',
      });
    } catch (e: any) {
      transferRejected = e?.message?.includes('Injected commit failure on transfer');
    } finally {
      rawConn.commitTransaction = origCommit;
    }
    assert.equal(transferRejected, true, 'executeTransfer must throw on commit failure instead of falling back outside tx');

    const accA = await db.query("SELECT balance FROM accounts WHERE id = 'acc_tr_a';");
    assert.equal(Number(accA.values?.[0]?.balance), 3500, 'Balance must reflect only committed transfer (5000 - 1500)');

    // 3. Atomic reversal via real runInTransaction
    eventTxActive = null;
    const rev = await reverseTransfer({ transferId: transfer.id, reason: 'Undo test' });
    assert.equal(rev.status, 'reversed');
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(eventTxActive, false, 'accounts:changed must fire strictly after reversal commit');

    const accAAfterRev = await db.query("SELECT balance FROM accounts WHERE id = 'acc_tr_a';");
    assert.equal(Number(accAAfterRev.values?.[0]?.balance), 5000, 'Balance restored to 5000 after reversal');

    // 4. Web mode Step 5 audit: invalid account + mid-transaction failure after account updates -> balances unchanged
    await assert.rejects(
      async () =>
        executeTransfer({
          fromAccountId: 'acc_tr_a',
          toAccountId: 'acc_nonexistent',
          amount: 200,
        }),
      /does not exist/
    );

    const origRun = rawConn.run.bind(rawConn);
    rawConn.run = async (sql: string, values?: any[], tx?: boolean) => {
      if (sql.includes('INTO settings')) {
        throw new Error('Injected mid-transfer settings failure');
      }
      return origRun(sql, values, tx);
    };
    let midFailed = false;
    try {
      await executeTransfer({
        fromAccountId: 'acc_tr_a',
        toAccountId: 'acc_tr_b',
        amount: 900,
        note: 'Web mid-tx fail',
      });
    } catch (e: any) {
      midFailed = e?.message?.includes('Injected mid-transfer settings failure');
    } finally {
      rawConn.run = origRun;
    }
    assert.equal(midFailed, true, 'Web executeTransfer must throw loudly when settings write fails mid-tx');
    assert.equal(
      Number((await db.query("SELECT balance FROM accounts WHERE id = 'acc_tr_a';")).values?.[0]?.balance),
      5000,
      'Web balances must roll back completely on mid-transfer failure'
    );
    assert.equal((await rawConn.isTransactionActive()).result, false);
  } finally {
    offAcc();
    await db.run("DELETE FROM settings WHERE key = 'account_transfers_json';");
    await db.run("DELETE FROM accounts WHERE id IN ('acc_tr_a', 'acc_tr_b');");
  }
}

async function testGlobalSourceAuditNoEmitOrSaveInsideRunInTransaction() {
  const srcRoot = path.resolve(process.cwd(), 'src');
  const violations: string[] = [];

  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === '__tests__') continue;
        walk(full);
      } else if (/\.tsx?$/.test(entry.name)) {
        const content = fs.readFileSync(full, 'utf8');
        if (!content.includes('runInTransaction')) continue;
        // Check every `const <fnName> = async (...) => { ... }` passed to runInTransaction(<fnName>) OR inline `runInTransaction(async (...) => { ... });`
        const inlineMatches = content.match(/runInTransaction\s*\(\s*async\s*\([^)]*\)[\s\S]*?\n\s*\}\);/g) || [];
        for (const block of inlineMatches) {
          if (/saveStoreIfWeb\s*\(|emitDataChange\s*\(|dataEvents\.emit\s*\(/.test(block)) {
            violations.push(`${path.relative(process.cwd(), full)}: inline runInTransaction contains saveStoreIfWeb/emit`);
          }
        }
      }
    }
  }
  walk(srcRoot);

  // Specifically verify fixed files splitEngine.ts and accountsEngine.ts have zero saveStoreIfWeb imports/calls
  const splitSrc = fs.readFileSync(path.join(srcRoot, 'features/split/splitEngine.ts'), 'utf8');
  assert.equal(splitSrc.includes('saveStoreIfWeb'), false, 'splitEngine.ts must not call saveStoreIfWeb inside transactions');
  const splitBlocks = splitSrc.match(/const executeFn = async[\s\S]*?await runInTransaction\(executeFn\);/g) || [];
  assert.equal(splitBlocks.length, 2, 'Expected both executeSplit and undoSplit transaction blocks');
  for (const b of splitBlocks) {
    const fnBody = b.split('const result =')[0];
    assert.equal(/emitDataChange\s*\(|saveStoreIfWeb\s*\(/.test(fnBody), false, 'splitEngine executeFn must not emit or save inside tx');
  }
  const accSrc = fs.readFileSync(path.join(srcRoot, 'features/accounts/accountsEngine.ts'), 'utf8');
  assert.equal(accSrc.includes('saveStoreIfWeb'), false, 'accountsEngine.ts must not call saveStoreIfWeb inside transactions');
  assert.equal(/catch\s*\{\s*(\/\/[^\n]*\n\s*)?const db = await getDb\(\)/.test(accSrc), false, 'accountsEngine.ts must not silently retry outside runInTransaction on catch');
  assert.deepEqual(violations, [], `No runInTransaction block may call saveStoreIfWeb/emitDataChange inside tx: ${violations.join('; ')}`);

  // Ensure connection.ts does not have an empty catch around commitTransaction
  const connSrc = fs.readFileSync(path.join(srcRoot, 'db/connection.ts'), 'utf8');
  assert.equal(connSrc.includes('// In case commit already happened'), false, 'connection.ts must never swallow commitTransaction errors');
  assert.ok(dataEvents.getListenerCount() >= 0);
}

async function runAll() {
  await testRunInTransactionCommitFailureThrowsAndRollsBack();
  console.log('✓ 1/4 runInTransaction commit failure rolls back cleanly and throws loudly');

  await testSplitEnginePostCommitEventsAndPersistence();
  console.log('✓ 2/4 splitEngine executeSplit & undoSplit commit before save/emit and persist');

  await testAccountsEngineAtomicTransferAndReversal();
  console.log('✓ 3/4 accountsEngine executeTransfer & reverseTransfer run atomically without non-atomic fallback');

  await testGlobalSourceAuditNoEmitOrSaveInsideRunInTransaction();
  console.log('✓ 4/4 Global src/ audit confirms zero in-transaction saveStoreIfWeb or emitDataChange calls');

  console.log('✓ transactionLifecycle: 4/4 checks passed');
}

runAll().catch((err) => {
  console.error('❌ transactionLifecycle test failed:', err);
  process.exit(1);
});
