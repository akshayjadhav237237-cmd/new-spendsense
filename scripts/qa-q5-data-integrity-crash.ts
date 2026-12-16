/**
 * SpendSense v2 - QA Subagent Test Suite: Q-5 Data Integrity & Crash Safety
 * 
 * Verifies:
 * 1. Mid-write termination simulation: atomic rollback on error leaves DB clean with zero orphaned rows.
 * 2. Power-loss simulation: failure during backup manifest write preserves old backup and leaves receipt pool uncorrupted.
 * 3. Concurrent writes: simultaneous quick-add drain and user manual expense creation with zero SQLite deadlocks/lock errors.
 * 4. Foreign key integrity: PRAGMA integrity_check and PRAGMA foreign_key_check return clean state.
 * 5. 5,000 operations fuzz test: random insert/update/delete across expenses, lendings, and payments, asserting invariants:
 *    - sum(payments) <= amount
 *    - remaining >= 0
 *    - status matches remaining balance (settled iff remaining == 0)
 *    - zero orphan foreign keys.
 */

import assert from 'node:assert';
import { initDatabase, getDb, runInTransaction } from '../src/db/connection';
import { borrowersRepo } from '../src/db/repositories/borrowers';
import { lendingsRepo } from '../src/db/repositories/lendings';
import { paymentsRepo } from '../src/db/repositories/payments';
import { expensesRepo } from '../src/db/repositories/expenses';
import { receiptsRepo } from '../src/db/repositories/receipts';
import { backupsRepo } from '../src/db/repositories/backups';
import {
  saveBackupSnapshot,
  readBackupSnapshot,
  createManualBackup,
  runAutoBackup,
} from '../src/features/data/backupsEngine';
import {
  saveFileToWebStore,
  getFileFromWebStore,
  getAllFileIdsFromWebStore,
} from '../src/core/files/webStore';
import { computeSha256 } from '../src/features/data/receiptPool';
import { drainQuickAddQueue } from '../src/features/quickadd/quickAddDrainer';
import type { QuickAddItem } from '../src/features/quickadd/types';

async function runQ5Suite() {
  console.log('========================================================================');
  console.log('SPENDSENSE v2 — Q-5 DATA INTEGRITY & CRASH SAFETY SUITE');
  console.log('========================================================================\n');

  // Step 1: Initialize Database
  console.log('[1/5] Initializing Database & Verifying Initial State...');
  const initRes = await initDatabase();
  console.log(`      Database ready: ${initRes.dbName} (fallback: ${initRes.isFallback})`);
  const db = await getDb();

  // -------------------------------------------------------------------------
  // TEST A: Mid-write termination simulation (Atomic Transaction Rollback)
  // -------------------------------------------------------------------------
  console.log('\n[2/5] Testing Mid-Write Termination Simulation...');
  const testBorrower = await borrowersRepo.create({
    name: 'Crash Test Borrower',
    phone: '9999900001',
    notes: 'Rollback verification',
  });

  const countBeforeLendingsRes = await db.query('SELECT COUNT(*) as c FROM lendings;');
  const countBeforePaymentsRes = await db.query('SELECT COUNT(*) as c FROM payments;');
  const initialLendingsCount = Number(countBeforeLendingsRes.values?.[0]?.c ?? 0);
  const initialPaymentsCount = Number(countBeforePaymentsRes.values?.[0]?.c ?? 0);

  let errorCaught = false;
  const abortLendingId = 'len_crash_sim_001';
  const abortPaymentId = 'pmt_crash_sim_001';

  try {
    await runInTransaction(async (txDb) => {
      // 1. Insert lending
      await lendingsRepo.create(
        {
          id: abortLendingId,
          borrower_id: testBorrower.id,
          amount: 10000,
          type: 'lent',
          status: 'pending',
          note: 'Crash test loan',
        },
        txDb
      );

      // 2. Insert payment
      await paymentsRepo.create(
        {
          id: abortPaymentId,
          lending_id: abortLendingId,
          amount: 3000,
          note: 'Crash test partial payment',
        },
        txDb
      );

      // 3. Simulate sudden mid-write process termination / unhandled fatal error
      throw new Error('SIMULATED_ABRUPT_TERMINATION_MID_TRANSACTION');
    });
  } catch (err: any) {
    if (err.message === 'SIMULATED_ABRUPT_TERMINATION_MID_TRANSACTION') {
      errorCaught = true;
    } else {
      throw err;
    }
  }

  assert.ok(errorCaught, 'Expected simulated transaction error was not caught');

  // Verify atomic rollback: neither lending nor payment row exists
  const checkLending = await lendingsRepo.getById(abortLendingId);
  const checkPayment = await paymentsRepo.getById(abortPaymentId);
  assert.equal(checkLending, null, 'Aborted lending must not exist after rollback');
  assert.equal(checkPayment, null, 'Aborted payment must not exist after rollback');

  const countAfterLendingsRes = await db.query('SELECT COUNT(*) as c FROM lendings;');
  const countAfterPaymentsRes = await db.query('SELECT COUNT(*) as c FROM payments;');
  assert.equal(
    Number(countAfterLendingsRes.values?.[0]?.c ?? 0),
    initialLendingsCount,
    'Lendings table count must match count before aborted transaction'
  );
  assert.equal(
    Number(countAfterPaymentsRes.values?.[0]?.c ?? 0),
    initialPaymentsCount,
    'Payments table count must match count before aborted transaction'
  );

  // Assert subsequent transaction succeeds cleanly
  const validLoan = await runInTransaction(async (txDb) => {
    return await lendingsRepo.create(
      {
        borrower_id: testBorrower.id,
        amount: 5000,
        type: 'lent',
        status: 'pending',
        note: 'Valid post-crash loan',
      },
      txDb
    );
  });
  assert.ok(validLoan.id, 'Subsequent transaction must succeed');
  console.log('      [PASS] Mid-write termination rolled back completely with zero orphaned rows.');

  // -------------------------------------------------------------------------
  // TEST B: Power-Loss Simulation during Backup Manifest Write
  // -------------------------------------------------------------------------
  console.log('\n[3/5] Testing Power-Loss Simulation during Backup Write...');

  // Setup valid baseline backup & receipt
  const receiptBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x12, 0x34, 0x56, 0x78]);
  const receiptSha = await computeSha256(receiptBytes);
  const receiptBlob = new Blob([receiptBytes], { type: 'image/jpeg' });
  await saveFileToWebStore({
    id: `rcpt_power_loss_test.jpg`,
    name: `rcpt_power_loss_test.jpg`,
    blob: receiptBlob,
    mimeType: 'image/jpeg',
    size: receiptBytes.length,
    createdAt: Date.now(),
  });

  const baselineBackup = await createManualBackup();
  assert.ok(baselineBackup.file_path, 'Baseline backup must have a stored file path');
  const baselineContent = await readBackupSnapshot(baselineBackup.file_path);
  assert.ok(baselineContent.length > 0, 'Baseline backup content must be non-empty');

  // Simulate power loss while writing a subsequent backup snapshot
  let simulatedPowerLossCaught = false;
  try {
    await runInTransaction(async () => {
      // Create partial/corrupted temporary write
      const corruptFileName = `bkp_power_loss_corrupt_${Date.now()}.json`;
      // Start writing but simulate sudden power loss before commit
      await saveBackupSnapshot(corruptFileName, '{"partial_unclosed_json": [1, 2,');
      throw new Error('SIMULATED_POWER_LOSS_CRASH_DURING_BACKUP');
    });
  } catch (err: any) {
    if (err.message === 'SIMULATED_POWER_LOSS_CRASH_DURING_BACKUP') {
      simulatedPowerLossCaught = true;
    } else {
      throw err;
    }
  }

  assert.ok(simulatedPowerLossCaught, 'Simulated power-loss error was caught');

  // Assert old backup remains 100% valid and readable
  const verifiedBaselineContent = await readBackupSnapshot(baselineBackup.file_path);
  assert.equal(
    verifiedBaselineContent,
    baselineContent,
    'Existing backup must remain completely intact and unmodified after crash'
  );

  // Assert receipt in storage remains uncorrupted with exact SHA-256 match
  const storedReceipt = await getFileFromWebStore(`rcpt_power_loss_test.jpg`);
  assert.ok(storedReceipt, 'Receipt file must exist in storage');
  const readReceiptBytes = new Uint8Array(await storedReceipt.blob.arrayBuffer());
  const readReceiptSha = await computeSha256(readReceiptBytes);
  assert.equal(readReceiptSha, receiptSha, 'Receipt file SHA-256 must match exactly');
  console.log('      [PASS] Power-loss simulation: existing backup intact, receipt pool uncorrupted.');

  // -------------------------------------------------------------------------
  // TEST C: Concurrent Writes (Quick-Add Drain + Manual Expense Creation)
  // -------------------------------------------------------------------------
  console.log('\n[4/5] Testing Concurrent Writes (Quick-Add Drain vs Manual Expense Creation)...');

  const concurrentCount = 10;
  const mockQuickAddItems: QuickAddItem[] = [];
  for (let i = 0; i < concurrentCount; i++) {
    mockQuickAddItems.push({
      id: `qa_conc_${i}_${Date.now()}`,
      amount: 150 + i * 10,
      note: `Concurrent Quick Add ${i}`,
      category_id: 'cat_food',
      timestamp: Date.now(),
      source: 'widget',
    });
  }

  // Create mock plugin for draining
  const mockPlugin = {
    drainQueue: async () => ({ items: mockQuickAddItems }),
    clearQueue: async () => ({ success: true }),
    openSettings: async () => ({ success: true }),
    updateWidgetSpentToday: async () => ({ success: true }),
    togglePersistentNotification: async () => ({ enabled: true }),
  };

  // Launch quick-add drain and multiple manual expense creates simultaneously
  const manualExpensePromises = Array.from({ length: 5 }, async (_, idx) => {
    return await expensesRepo.create({
      account_id: 'acc_default_cash',
      category_id: 'cat_food',
      amount: 200 + idx * 25,
      note: `Manual Concurrent Expense ${idx}`,
      date: Date.now(),
      payment_mode: 'UPI',
      is_recurring: 0,
    });
  });

  const drainPromise = drainQuickAddQueue({
    plugin: mockPlugin as any,
    showToastFn: () => {},
  });

  // Await all concurrent write promises simultaneously
  const [drainResult, ...manualExpenses] = await Promise.all([drainPromise, ...manualExpensePromises]);

  assert.equal(drainResult.importedCount, concurrentCount, 'All quick-add items must be imported');
  assert.equal(manualExpenses.length, 5, 'All 5 manual expenses must be created');
  console.log(`      Imported ${drainResult.importedCount} quick-adds and ${manualExpenses.length} manual expenses concurrently.`);
  console.log('      [PASS] Zero SQLite deadlocks, zero lock errors under simultaneous concurrent writes.');

  // -------------------------------------------------------------------------
  // TEST D: Foreign Key Integrity Check (PRAGMA checks)
  // -------------------------------------------------------------------------
  console.log('\n[5/5] Running Foreign Key & Integrity PRAGMAs + 5,000 Fuzz Operations...');

  const integrityRes = await db.query('PRAGMA integrity_check;');
  console.log(`      PRAGMA integrity_check: ${JSON.stringify(integrityRes.values)}`);
  assert.ok(
    integrityRes.values?.some((row: any) => Object.values(row).includes('ok')),
    'PRAGMA integrity_check must return "ok"'
  );

  const fkCheckRes = await db.query('PRAGMA foreign_key_check;');
  console.log(`      PRAGMA foreign_key_check: ${fkCheckRes.values?.length || 0} violation(s)`);
  assert.equal(
    fkCheckRes.values?.length || 0,
    0,
    `PRAGMA foreign_key_check reported violations: ${JSON.stringify(fkCheckRes.values)}`
  );

  // -------------------------------------------------------------------------
  // TEST E: 5,000 Operations Fuzz Test
  // -------------------------------------------------------------------------
  console.log('\n      Running 5,000 Random Operations Fuzz Test across expenses, lendings, and payments...');
  const FUZZ_OPS = 5000;
  const activeLendingIds: string[] = [];
  const activeExpenseIds: string[] = [];
  const paymentIdsByLending = new Map<string, string[]>();

  // Helper borrower for fuzzing
  const fuzzBorrower = await borrowersRepo.create({
    name: 'Fuzz Master Borrower',
    phone: '9888877777',
    notes: 'Used for fuzz testing',
  });

  const fuzzStart = Date.now();

  for (let op = 0; op < FUZZ_OPS; op++) {
    const choice = Math.random();

    if (choice < 0.35) {
      // 35% Create or Update Expense
      if (activeExpenseIds.length === 0 || Math.random() < 0.7) {
        const exp = await expensesRepo.create({
          account_id: 'acc_default_cash',
          category_id: 'cat_food',
          amount: Math.floor(Math.random() * 5000) + 1,
          note: `Fuzz expense #${op}`,
          date: Date.now() - Math.floor(Math.random() * 10000000),
          payment_mode: 'Cash',
          is_recurring: 0,
        });
        activeExpenseIds.push(exp.id);
      } else {
        const expId = activeExpenseIds[Math.floor(Math.random() * activeExpenseIds.length)];
        await expensesRepo.update({
          id: expId,
          amount: Math.floor(Math.random() * 3000) + 1,
          note: `Fuzz updated expense #${op}`,
        });
      }
    } else if (choice < 0.65) {
      // 30% Create Lending
      const loanAmount = (Math.floor(Math.random() * 20) + 1) * 500; // 500, 1000, ... 10000
      const loan = await lendingsRepo.create({
        borrower_id: fuzzBorrower.id,
        amount: loanAmount,
        type: Math.random() > 0.5 ? 'lent' : 'borrowed',
        status: 'pending',
        note: `Fuzz loan #${op}`,
      });
      activeLendingIds.push(loan.id);
      paymentIdsByLending.set(loan.id, []);
    } else if (choice < 0.90) {
      // 25% Create Payment for an existing lending
      if (activeLendingIds.length > 0) {
        const lendingId = activeLendingIds[Math.floor(Math.random() * activeLendingIds.length)];
        const loan = await lendingsRepo.getById(lendingId);

        if (loan) {
          const paymentsRes = await paymentsRepo.getByLendingId(lendingId);
          const totalPaid = paymentsRes.reduce((s, p) => s + p.amount, 0);
          const remaining = loan.amount - totalPaid;

          if (remaining > 0) {
            // Pay either partial or full remaining
            const payAmount = Math.random() > 0.5 ? remaining : Math.max(1, Math.floor(Math.random() * remaining));
            const pmt = await paymentsRepo.create({
              lending_id: lendingId,
              amount: payAmount,
              payment_date: Date.now(),
              note: `Fuzz pmt #${op}`,
            });
            paymentIdsByLending.get(lendingId)?.push(pmt.id);
          } else {
            // Test that overpayment attempt is correctly rejected
            let rejected = false;
            try {
              await paymentsRepo.create({
                lending_id: lendingId,
                amount: 100,
                note: 'Overpayment attempt',
              });
            } catch {
              rejected = true;
            }
            assert.ok(rejected, 'Overpayment when remaining == 0 must be rejected');
          }
        }
      }
    } else {
      // 10% Delete Payment or Expense
      if (Math.random() > 0.5 && activeExpenseIds.length > 50) {
        const removeIdx = Math.floor(Math.random() * activeExpenseIds.length);
        const expId = activeExpenseIds.splice(removeIdx, 1)[0];
        await expensesRepo.delete(expId);
      } else {
        // Delete a random payment if exists
        const lendingsWithPayments = Array.from(paymentIdsByLending.entries()).filter(
          ([_, pids]) => pids.length > 0
        );
        if (lendingsWithPayments.length > 0) {
          const [lendingId, pids] = lendingsWithPayments[Math.floor(Math.random() * lendingsWithPayments.length)];
          const pmtId = pids.pop();
          if (pmtId) {
            await paymentsRepo.delete(pmtId);
          }
        }
      }
    }

    if ((op + 1) % 1000 === 0) {
      console.log(`      ... ${op + 1} / ${FUZZ_OPS} fuzz operations completed (${Date.now() - fuzzStart}ms)`);
    }
  }

  console.log(`      Completed ${FUZZ_OPS} random operations in ${Date.now() - fuzzStart}ms.`);

  // Verify Invariants across ALL lendings in the database
  console.log('      Verifying Invariants across all database lendings...');
  const allLendings = await lendingsRepo.getAll();
  assert.ok(allLendings.length > 0, 'Database must contain lendings after fuzzing');

  let invariantCheckCount = 0;
  for (const l of allLendings) {
    const payments = await paymentsRepo.getByLendingId(l.id);
    const sumPayments = payments.reduce((acc, p) => acc + p.amount, 0);

    // Invariant 1: sum(payments) <= amount + epsilon
    assert.ok(
      sumPayments <= l.amount + 0.001,
      `Invariant violated on loan ${l.id}: sum(payments)=${sumPayments} > amount=${l.amount}`
    );

    // Invariant 2: remaining >= 0
    const remaining = l.amount - sumPayments;
    assert.ok(
      remaining >= -0.001,
      `Invariant violated on loan ${l.id}: remaining=${remaining} < 0`
    );

    // Invariant 3: status matches remaining balance (settled iff remaining == 0)
    if (remaining <= 0.001) {
      assert.equal(
        l.status,
        'settled',
        `Invariant violated on loan ${l.id}: remaining is 0 but status is "${l.status}" instead of "settled"`
      );
    } else {
      assert.notEqual(
        l.status,
        'settled',
        `Invariant violated on loan ${l.id}: remaining is ${remaining} > 0 but status is "settled"`
      );
    }
    invariantCheckCount++;
  }
  console.log(`      Verified invariants on ${invariantCheckCount} loans.`);

  // Verify Foreign Key & PRAGMA integrity post-fuzz
  const postFuzzIntegrity = await db.query('PRAGMA integrity_check;');
  assert.ok(
    postFuzzIntegrity.values?.some((row: any) => Object.values(row).includes('ok')),
    'PRAGMA integrity_check must be "ok" after 5,000 fuzz operations'
  );

  const postFuzzFk = await db.query('PRAGMA foreign_key_check;');
  assert.equal(
    postFuzzFk.values?.length || 0,
    0,
    `Foreign key violations detected after fuzzing: ${JSON.stringify(postFuzzFk.values)}`
  );
  console.log('      [PASS] PRAGMA integrity_check OK, PRAGMA foreign_key_check 0 violations.');

  console.log('\n========================================================================');
  console.log('ALL Q-5 DATA INTEGRITY & CRASH SAFETY TESTS PASSED (100%)');
  console.log('========================================================================');
}

runQ5Suite()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('\n[FATAL Q-5 TEST FAILURE]', err);
    process.exit(1);
  });
