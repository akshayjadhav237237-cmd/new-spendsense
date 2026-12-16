/**
 * Unit tests for usePayments Transaction Lifecycle (Stage 1 Suspect 14):
 * - Verifies emitDataChange('payments:changed' / 'lendings:changed') runs STRICTLY AFTER
 *   runInTransaction resolves (post-commit), never while a SQLite transaction is active.
 * - Verifies rolled-back / rejected transactions emit ZERO change events.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { addPaymentWithTx, deletePaymentWithTx, type PaymentTxDeps } from '../usePayments';
import { dataEvents, emitDataChange, subscribeDataChange } from '../dataEvents';
import type { Lending, Payment } from '../../../db';

interface ObservedEmission {
  event: string;
  data: unknown;
  txActiveAtEmit: boolean;
  committedCountAtEmit: number;
}

function createTxHarness(options: { failCommit?: boolean } = {}) {
  let txDepth = 0;
  let committedCount = 0;
  let rolledBackCount = 0;
  const observed: ObservedEmission[] = [];

  const mockLending: Lending = {
    id: 'lend-1',
    borrower_id: 'borrower-1',
    amount: 1000,
    type: 'lent',
    due_date: null,
    status: 'pending',
    note: null,
    created_at: 1700000000000,
    updated_at: 1700000000000,
  };

  const existingPayments: Payment[] = [
    {
      id: 'pay-existing-1',
      lending_id: 'lend-1',
      amount: 200,
      payment_date: 1700000001000,
      note: null,
      created_at: 1700000001000,
    },
  ];

  const runInTransaction: PaymentTxDeps['runInTransaction'] = async (fn) => {
    txDepth += 1;
    try {
      const result = await fn({ __mockTx: true } as any);
      if (options.failCommit) {
        throw new Error('Simulated native SQLite commitTransaction failure');
      }
      committedCount += 1;
      txDepth -= 1;
      return result;
    } catch (err) {
      rolledBackCount += 1;
      txDepth -= 1;
      throw err;
    }
  };

  const deps: PaymentTxDeps = {
    runInTransaction,
    lendingsRepo: {
      async getById(id, txDb) {
        assert.ok(txDb, 'lendingsRepo.getById must receive txDb');
        return id === mockLending.id ? mockLending : null;
      },
    },
    paymentsRepo: {
      async getByLendingId(lendingId, txDb) {
        assert.ok(txDb, 'paymentsRepo.getByLendingId must receive txDb');
        return existingPayments.filter((p) => p.lending_id === lendingId);
      },
      async create(input, txDb) {
        assert.ok(txDb, 'paymentsRepo.create must receive txDb');
        assert.equal(txDepth > 0, true, 'create must run inside active transaction');
        return {
          id: 'pay-new-1',
          lending_id: input.lending_id,
          amount: input.amount,
          payment_date: input.payment_date ?? 1700000002000,
          note: input.note ?? null,
          created_at: input.created_at ?? 1700000002000,
        };
      },
      async getById(id, txDb) {
        assert.ok(txDb, 'paymentsRepo.getById must receive txDb');
        return existingPayments.find((p) => p.id === id) ?? null;
      },
      async delete(_id, txDb) {
        assert.ok(txDb, 'paymentsRepo.delete must receive txDb');
        assert.equal(txDepth > 0, true, 'delete must run inside active transaction');
      },
    },
    emitDataChange,
  };

  dataEvents.clear();
  const unsubPayments = subscribeDataChange('payments:changed', (payload) => {
    assert.equal(
      txDepth,
      0,
      'payments:changed listener MUST NEVER run while SQLite transaction is open'
    );
    observed.push({
      event: payload.event,
      data: payload.data,
      txActiveAtEmit: txDepth > 0,
      committedCountAtEmit: committedCount,
    });
  });
  const unsubLendings = subscribeDataChange('lendings:changed', (payload) => {
    assert.equal(
      txDepth,
      0,
      'lendings:changed listener MUST NEVER run while SQLite transaction is open'
    );
    observed.push({
      event: payload.event,
      data: payload.data,
      txActiveAtEmit: txDepth > 0,
      committedCountAtEmit: committedCount,
    });
  });

  return {
    deps,
    observed,
    getState: () => ({ txDepth, committedCount, rolledBackCount }),
    cleanup: () => {
      unsubPayments();
      unsubLendings();
      dataEvents.clear();
    },
  };
}

async function runTests() {
  console.log('--- Running usePayments Transaction Lifecycle Tests ---');
  let passed = 0;

  async function test(name: string, fn: () => Promise<void> | void) {
    await fn();
    console.log(`✓ ${name}`);
    passed++;
  }

  await test('addPaymentWithTx emits data change events strictly AFTER commit completes', async () => {
    const harness = createTxHarness();
    try {
      const created = await addPaymentWithTx(
        { lending_id: 'lend-1', amount: 300 },
        harness.deps
      );
      assert.equal(created.id, 'pay-new-1');
      assert.deepEqual(harness.getState(), {
        txDepth: 0,
        committedCount: 1,
        rolledBackCount: 0,
      });
      assert.equal(harness.observed.length, 2);
      assert.equal(harness.observed[0].event, 'payments:changed');
      assert.equal(harness.observed[0].txActiveAtEmit, false);
      assert.equal(harness.observed[0].committedCountAtEmit, 1);
      assert.equal(harness.observed[1].event, 'lendings:changed');
      assert.deepEqual(harness.observed[1].data, { id: 'lend-1' });
      assert.equal(harness.observed[1].txActiveAtEmit, false);
      assert.equal(harness.observed[1].committedCountAtEmit, 1);
    } finally {
      harness.cleanup();
    }
  });

  await test('addPaymentWithTx blocks overpayment, rolls back, and emits ZERO events', async () => {
    const harness = createTxHarness();
    try {
      await assert.rejects(
        () => addPaymentWithTx({ lending_id: 'lend-1', amount: 900 }, harness.deps),
        /exceeds remaining balance/
      );
      assert.deepEqual(harness.getState(), {
        txDepth: 0,
        committedCount: 0,
        rolledBackCount: 1,
      });
      assert.equal(harness.observed.length, 0);
    } finally {
      harness.cleanup();
    }
  });

  await test('addPaymentWithTx emits ZERO events if SQLite commitTransaction fails', async () => {
    const harness = createTxHarness({ failCommit: true });
    try {
      await assert.rejects(
        () => addPaymentWithTx({ lending_id: 'lend-1', amount: 250 }, harness.deps),
        /commitTransaction failure/
      );
      assert.deepEqual(harness.getState(), {
        txDepth: 0,
        committedCount: 0,
        rolledBackCount: 1,
      });
      assert.equal(harness.observed.length, 0);
    } finally {
      harness.cleanup();
    }
  });

  await test('deletePaymentWithTx emits data change events strictly AFTER commit completes', async () => {
    const harness = createTxHarness();
    try {
      await deletePaymentWithTx('pay-existing-1', harness.deps);
      assert.deepEqual(harness.getState(), {
        txDepth: 0,
        committedCount: 1,
        rolledBackCount: 0,
      });
      assert.equal(harness.observed.length, 2);
      assert.equal(harness.observed[0].event, 'payments:changed');
      assert.deepEqual(harness.observed[0].data, { id: 'pay-existing-1' });
      assert.equal(harness.observed[0].txActiveAtEmit, false);
      assert.equal(harness.observed[0].committedCountAtEmit, 1);
      assert.equal(harness.observed[1].event, 'lendings:changed');
      assert.deepEqual(harness.observed[1].data, { id: 'lend-1' });
      assert.equal(harness.observed[1].txActiveAtEmit, false);
      assert.equal(harness.observed[1].committedCountAtEmit, 1);
    } finally {
      harness.cleanup();
    }
  });

  await test('deletePaymentWithTx emits ZERO events if SQLite commitTransaction fails', async () => {
    const harness = createTxHarness({ failCommit: true });
    try {
      await assert.rejects(
        () => deletePaymentWithTx('pay-existing-1', harness.deps),
        /commitTransaction failure/
      );
      assert.deepEqual(harness.getState(), {
        txDepth: 0,
        committedCount: 0,
        rolledBackCount: 1,
      });
      assert.equal(harness.observed.length, 0);
    } finally {
      harness.cleanup();
    }
  });

  await test('usePayments.ts contains zero emitDataChange calls inside runInTransaction callbacks', () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'src/core/data/usePayments.ts'),
      'utf8'
    );
    // Extract every runInTransaction(async (...) => { ... }); block body
    const txBlocks = source.match(/runInTransaction\([\s\S]*?\n\s*\}\);/g) || [];
    assert.ok(txBlocks.length >= 2, 'Expected both addPayment and deletePayment transaction blocks');
    for (const block of txBlocks) {
      assert.equal(
        block.includes('emitDataChange('),
        false,
        `Found emitDataChange inside runInTransaction block:\n${block}`
      );
    }
  });

  console.log(`\nusePayments Tx Results: ${passed} passed, 0 failed.`);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
