/**
 * Unit tests for DB connection write serialization & Quick-Add concurrency (Stage 1 S9 fix):
 * - Reproduces cold-start race where concurrent direct `db.execute(...)` / `db.run(...)` calls
 *   (e.g., SubscriptionEngine.ensureTable / rewardsEngine) collide with `runInTransaction(...)`
 *   (e.g., drainQuickAddQueue) on the shared SQLite connection.
 * - Verifies `getDb()` serializes `run` / `execute` / `executeSet` through `txMutexChain`
 *   so transactions are never aborted/rolled back mid-flight and commit atomically.
 */

import assert from 'node:assert/strict';
import { getDb, initDatabase, runInTransaction } from '../connection';

async function runTests() {
  const initRes = await initDatabase();
  assert.equal(initRes.isReady, true, 'SQLite fallback database should initialize in Node');

  const db = await getDb();
  assert.equal((db as any).__isManagedDbProxy, true, 'getDb() should return serialized proxy');

  // Verify nested write calls using txDb inside runInTransaction do not deadlock
  const nestedRes = await runInTransaction(async (txDb) => {
    await txDb.execute('CREATE TABLE IF NOT EXISTS _conc_test (id TEXT PRIMARY KEY, val INTEGER);');
    await txDb.run('INSERT OR REPLACE INTO _conc_test (id, val) VALUES (?, ?);', ['k1', 42]);
    return await runInTransaction(async (innerTx) => {
      await innerTx.run('INSERT OR REPLACE INTO _conc_test (id, val) VALUES (?, ?);', ['k2', 84]);
      const q = await innerTx.query('SELECT COUNT(*) as cnt FROM _conc_test;');
      return Number(q.values?.[0]?.cnt ?? 0);
    }, txDb);
  });
  assert.equal(nestedRes, 2, 'Explicit nested txDb transaction must not deadlock');

  // Reproduce cold-start concurrency: start a multi-step transaction that yields on an await,
  // while parallel callers invoke `db.execute(...)` and `db.run(...)` directly via `getDb()`.
  const timeline: string[] = [];
  const txPromise = runInTransaction(async (txDb) => {
    timeline.push('tx:start');
    await txDb.run('INSERT OR REPLACE INTO _conc_test (id, val) VALUES (?, ?);', ['tx_row_1', 100]);
    // Yield event loop so parallel callers fire while tx is mid-flight
    await new Promise((r) => setTimeout(r, 25));
    await txDb.run('INSERT OR REPLACE INTO _conc_test (id, val) VALUES (?, ?);', ['tx_row_2', 200]);
    timeline.push('tx:done');
    return 'tx_ok';
  });

  const directExecPromise = (async () => {
    timeline.push('direct_exec:queued');
    await db.execute('CREATE TABLE IF NOT EXISTS _conc_test (id TEXT PRIMARY KEY, val INTEGER);');
    timeline.push('direct_exec:done');
  })();

  const directRunPromise = (async () => {
    timeline.push('direct_run:queued');
    await db.run('INSERT OR REPLACE INTO _conc_test (id, val) VALUES (?, ?);', ['direct_row', 300]);
    timeline.push('direct_run:done');
  })();

  const [txOutcome] = await Promise.all([txPromise, directExecPromise, directRunPromise]);
  assert.equal(txOutcome, 'tx_ok');

  // Verify strict ordering: neither direct_exec nor direct_run completed before tx:done
  const txDoneIdx = timeline.indexOf('tx:done');
  const execDoneIdx = timeline.indexOf('direct_exec:done');
  const runDoneIdx = timeline.indexOf('direct_run:done');
  assert.ok(txDoneIdx >= 0, 'tx:done must be recorded');
  assert.ok(execDoneIdx > txDoneIdx, `direct_exec (${execDoneIdx}) must wait for tx:done (${txDoneIdx})`);
  assert.ok(runDoneIdx > txDoneIdx, `direct_run (${runDoneIdx}) must wait for tx:done (${txDoneIdx})`);

  // Verify all rows persisted across both the transaction and subsequent serialized writes
  const rows = await db.query('SELECT id, val FROM _conc_test ORDER BY id ASC;');
  const byId = new Map((rows.values || []).map((r: any) => [r.id, Number(r.val)]));
  assert.equal(byId.get('tx_row_1'), 100);
  assert.equal(byId.get('tx_row_2'), 200);
  assert.equal(byId.get('direct_row'), 300);

  await db.execute('DROP TABLE IF EXISTS _conc_test;');
  console.log('✓ connectionConcurrency: 2/2 serialized DB concurrency checks passed');
}

runTests().catch((err) => {
  console.error('❌ connectionConcurrency test failed:', err);
  process.exit(1);
});
