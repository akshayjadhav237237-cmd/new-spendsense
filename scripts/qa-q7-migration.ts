/**
 * SpendSense v2 - QA Subagent Test Suite: Q-7 v1 Migration Engine
 * 
 * Verifies:
 * 1. Legacy v1 localStorage export JSON containing:
 *    `ss_settings`, `ss_expenses`, `ss_lendings`, `ss_recurring`, `ss_goals`, `ss_chat`, `ss_backups`.
 * 2. Assertions:
 *    a) Every v1 expense mapped to v2 schema with correct timestamp and category ID.
 *    b) v1 lendings with partial payments converted properly to v2 lendings + payments rows.
 *    c) Returned history and statuses preserved accurately ('returned' -> 'settled').
 *    d) All original IDs stable and unmodified.
 *    e) End-to-end import into SQLite database with full query verification.
 */

import assert from 'node:assert';
import { initDatabase, getDb } from '../src/db/connection';
import { expensesRepo } from '../src/db/repositories/expenses';
import { lendingsRepo } from '../src/db/repositories/lendings';
import { paymentsRepo } from '../src/db/repositories/payments';
import { borrowersRepo } from '../src/db/repositories/borrowers';
import { goalsRepo } from '../src/db/repositories/goals';
import {
  isV1Payload,
  migrateV1ToV2,
  importV1Data,
  resolveV1CategoryId,
  normalizeTimestamp,
  type V1LocalStorageExport,
} from '../src/features/data/v1Migration';
import { importDataFromString } from '../src/features/data/exportImport';

async function runQ7Suite() {
  console.log('========================================================================');
  console.log('SPENDSENSE v2 — Q-7 v1 MIGRATION ENGINE SUITE');
  console.log('========================================================================\n');

  // Initialize DB
  console.log('[1/4] Initializing Database...');
  const initRes = await initDatabase();
  console.log(`      Database ready: ${initRes.dbName} (fallback: ${initRes.isFallback})`);
  const db = await getDb();

  // -------------------------------------------------------------------------
  // Prepare Realistic Legacy v1 localStorage Export JSON
  // -------------------------------------------------------------------------
  console.log('\n[2/4] Constructing Realistic Legacy v1 localStorage Export Payload...');

  const legacyV1Export: V1LocalStorageExport = {
    ss_settings: {
      currency: '₹',
      monthly_budget: '35000',
      user_name: 'Priya Sharma',
      theme_mode: 'dark',
      sms_auto_add: '1',
    },
    ss_expenses: [
      {
        id: 'v1_exp_001',
        amount: 450,
        category: 'Food & Dining', // test category mapping from friendly name
        note: 'Team lunch at Subway',
        date: 1709280000000, // 2024-03-01 epoch ms
        paymentMode: 'UPI',
        isRecurring: false,
      },
      {
        id: 'v1_exp_002',
        amount: 80,
        category: 'cab', // test category mapping from keyword
        note: 'Auto to Metro Station',
        date: '2024-03-02T08:30:00.000Z', // ISO string
        paymentMode: 'Cash',
        isRecurring: false,
      },
      {
        id: 'v1_exp_003',
        amount: 1200,
        category: 'medicine', // test health mapping
        note: 'Pharmacy prescription',
        date: '2024-03-03', // YYYY-MM-DD
        paymentMode: 'UPI',
        isRecurring: false,
      },
      {
        id: 'v1_exp_004',
        amount: 1709280000, // epoch seconds test!
        category: 'cat_coffee', // direct v2 ID match
        note: 'Cold coffee brew',
        date: 1709280000, // epoch seconds (< 100 billion)
        paymentMode: 'Card',
        isRecurring: false,
      },
      {
        id: 'v1_exp_005',
        amount: 499,
        category: 'mobile recharge', // test recharge mapping
        note: 'Jio 84-day prepaid plan',
        date: 1709400000000,
        paymentMode: 'UPI',
        isRecurring: false,
      },
      {
        id: 'v1_exp_006',
        amount: 600,
        category: 'movies', // test entertainment mapping
        note: 'PVR IMAX tickets',
        date: 1709500000000,
        paymentMode: 'UPI',
        isRecurring: false,
      },
      {
        id: 'v1_exp_007',
        amount: 1500,
        category: 'unknown legacy category', // fallback to cat_other
        note: 'Unspecified legacy charge',
        date: 1709600000000,
        paymentMode: 'Cash',
        isRecurring: false,
      },
    ],
    ss_lendings: [
      // Loan 1: Pending loan with 2 partial payments
      {
        id: 'v1_len_partial_001',
        borrowerName: 'Vikram Malhotra',
        phone: '9876543210',
        amount: 10000,
        type: 'lent',
        dueDate: 1712000000000,
        status: 'pending',
        note: 'Camera lens security deposit',
        createdAt: 1709000000000,
        payments: [
          {
            id: 'v1_pmt_partial_1',
            amount: 3000,
            paymentDate: 1709500000000,
            note: 'First installment via UPI',
          },
          {
            id: 'v1_pmt_partial_2',
            amount: 2500,
            paymentDate: 1710000000000,
            note: 'Second installment bank transfer',
          },
        ],
      },
      // Loan 2: Fully returned loan with complete payment history
      {
        id: 'v1_len_returned_002',
        borrowerName: 'Ananya Iyer',
        phone: '9876501234',
        amount: 5000,
        type: 'lent',
        dueDate: 1711000000000,
        status: 'returned', // v1 legacy status
        note: 'Emergency flight advance',
        createdAt: 1708000000000,
        payments: [
          {
            id: 'v1_pmt_returned_1',
            amount: 5000,
            paymentDate: 1708500000000,
            note: 'Full settlement in cash',
          },
        ],
      },
      // Loan 3: Legacy loan with paidAmount property instead of payments array
      {
        id: 'v1_len_legacy_paid_003',
        borrowerName: 'Rahul Verma',
        phone: '9876599999',
        amount: 4000,
        type: 'lent',
        status: 'returned',
        paidAmount: 4000, // legacy field
        returnedAt: 1708800000000,
        note: 'Old loan recorded in v1',
        createdAt: 1708000000000,
      },
      // Loan 4: Overdue loan
      {
        id: 'v1_len_overdue_004',
        borrowerName: 'Karan Mehra',
        phone: '9876511111',
        amount: 7500,
        type: 'lent',
        dueDate: 1600000000000, // historical overdue date
        status: 'overdue',
        note: 'Pending laptop repair share',
        createdAt: 1599000000000,
      },
    ],
    ss_recurring: [
      {
        id: 'v1_rec_netflix',
        amount: 649,
        category: 'entertainment',
        frequency: 'monthly',
        nextDueDate: 1712000000000,
        note: 'Netflix 4K UHD',
        isActive: true,
      },
      {
        id: 'v1_rec_wifi',
        amount: 999,
        category: 'utilities',
        frequency: 'monthly',
        nextDueDate: 1711500000000,
        note: 'Airtel Xstream Fiber',
        isActive: true,
      },
    ],
    ss_goals: [
      {
        id: 'v1_goal_emergency',
        title: 'Emergency Rainy Day Fund',
        targetAmount: 100000,
        currentAmount: 45000,
        deadline: 1735689600000,
        color: '#10B981',
        emoji: '🛡️',
        status: 'active',
      },
      {
        id: 'v1_goal_macbook',
        title: 'New MacBook Pro M3',
        targetAmount: 180000,
        currentAmount: 180000,
        isCompleted: true,
        color: '#6366F1',
        emoji: '💻',
        status: 'achieved',
      },
    ],
    ss_chat: [
      {
        id: 'v1_chat_001',
        role: 'user',
        text: 'What was my highest expense last week?',
        timestamp: 1709800000000,
      },
      {
        id: 'v1_chat_002',
        role: 'assistant',
        text: 'Your highest expense was ₹1,500 on March 6.',
        timestamp: 1709800005000,
      },
    ],
    ss_backups: [
      {
        id: 'v1_bkp_old',
        filename: 'v1_backup_2024_02_01.json',
        size: 45000,
        recordCount: 15,
        created_at: 1706745600000,
      },
    ],
  };

  // -------------------------------------------------------------------------
  // Unit Verification of v1 Migration Mapping Logic
  // -------------------------------------------------------------------------
  console.log('\n[3/4] Verifying v1 Migration Pure Function Invariants...');

  // 1. Detection
  assert.equal(isV1Payload(legacyV1Export), true, 'Payload must be detected as v1');
  assert.equal(isV1Payload({ app: 'SpendSense', signature: 'SPENDSENSE_V2_BACKUP' }), false);

  // 2. Pure Migration Conversion
  const migratedV2Payload = migrateV1ToV2(legacyV1Export);

  // Assert a): Every v1 expense mapped to v2 schema with correct timestamp and category ID
  console.log('      Checking Expense Mapping & Category Resolution...');
  const exp001 = migratedV2Payload.data.expenses.find((e) => e.id === 'v1_exp_001');
  assert.ok(exp001, 'v1_exp_001 must exist in migrated payload');
  assert.equal(exp001.category_id, 'cat_food', 'Food & Dining must map to cat_food');
  assert.equal(exp001.date, 1709280000000, 'Timestamp must match');

  const exp002 = migratedV2Payload.data.expenses.find((e) => e.id === 'v1_exp_002');
  assert.ok(exp002);
  assert.equal(exp002.category_id, 'cat_transport', 'cab must map to cat_transport');
  assert.equal(exp002.date, Date.parse('2024-03-02T08:30:00.000Z'), 'ISO date string must convert correctly');

  const exp003 = migratedV2Payload.data.expenses.find((e) => e.id === 'v1_exp_003');
  assert.ok(exp003);
  assert.equal(exp003.category_id, 'cat_health', 'medicine must map to cat_health');
  assert.equal(exp003.date, Date.parse('2024-03-03'), 'YYYY-MM-DD date string must convert correctly');

  const exp004 = migratedV2Payload.data.expenses.find((e) => e.id === 'v1_exp_004');
  assert.ok(exp004);
  assert.equal(exp004.category_id, 'cat_coffee');
  assert.equal(exp004.date, 1709280000 * 1000, 'Epoch seconds must convert to epoch milliseconds');

  const exp005 = migratedV2Payload.data.expenses.find((e) => e.id === 'v1_exp_005');
  assert.equal(exp005?.category_id, 'cat_recharge', 'mobile recharge must map to cat_recharge');

  const exp006 = migratedV2Payload.data.expenses.find((e) => e.id === 'v1_exp_006');
  assert.equal(exp006?.category_id, 'cat_entertainment', 'movies must map to cat_entertainment');

  const exp007 = migratedV2Payload.data.expenses.find((e) => e.id === 'v1_exp_007');
  assert.equal(
    exp007?.category_id,
    'cat_legacy_unknown_legacy_category',
    'named unknown category must auto-create custom category rather than collapsing to cat_other'
  );
  assert.ok(
    migratedV2Payload.data.categories.some(
      (c) => c.id === 'cat_legacy_unknown_legacy_category' && c.name === 'unknown legacy category'
    ),
    'auto-created custom category record must exist in payload categories'
  );
  assert.equal(resolveV1CategoryId(null), 'cat_other', 'empty category fallback must resolve to cat_other');
  console.log('      [PASS] All 7 v1 expenses mapped (including custom category preservation & normalized timestamps).');

  // Assert b): v1 lendings with partial payments converted properly to v2 lendings + payments rows
  console.log('\n      Checking Lending and Payment Rows Conversion...');
  const lenPartial = migratedV2Payload.data.lendings.find((l) => l.id === 'v1_len_partial_001');
  assert.ok(lenPartial, 'Partial loan must exist');
  assert.equal(lenPartial.amount, 10000);
  assert.equal(lenPartial.status, 'pending');

  // Verify borrower created
  const borrowerVikram = migratedV2Payload.data.borrowers.find((b) => b.id === lenPartial.borrower_id);
  assert.ok(borrowerVikram, 'Borrower Vikram Malhotra must be created');
  assert.equal(borrowerVikram.name, 'Vikram Malhotra');
  assert.equal(borrowerVikram.phone, '9876543210');

  // Verify payments
  const paymentsForPartial = migratedV2Payload.data.payments.filter((p) => p.lending_id === lenPartial.id);
  assert.equal(paymentsForPartial.length, 2, 'Must have exactly 2 payments for partial loan');
  assert.equal(paymentsForPartial[0].id, 'v1_pmt_partial_1', 'Payment ID 1 must be stable');
  assert.equal(paymentsForPartial[0].amount, 3000);
  assert.equal(paymentsForPartial[1].id, 'v1_pmt_partial_2', 'Payment ID 2 must be stable');
  assert.equal(paymentsForPartial[1].amount, 2500);

  const totalPaidPartial = paymentsForPartial.reduce((s, p) => s + p.amount, 0);
  assert.equal(totalPaidPartial, 5500, 'Sum of partial payments must be 5500');
  console.log('      [PASS] v1 partial loan converted into 1 borrower + 1 lending + 2 payment rows.');

  // Assert c): Returned history and statuses preserved accurately
  console.log('\n      Checking Returned Loan Statuses and Repayment History...');
  const lenReturned = migratedV2Payload.data.lendings.find((l) => l.id === 'v1_len_returned_002');
  assert.ok(lenReturned);
  assert.equal(lenReturned.status, 'settled', 'v1 "returned" status must map to v2 canonical "settled"');

  const paymentsForReturned = migratedV2Payload.data.payments.filter((p) => p.lending_id === lenReturned.id);
  assert.equal(paymentsForReturned.length, 1);
  assert.equal(paymentsForReturned[0].id, 'v1_pmt_returned_1');
  assert.equal(paymentsForReturned[0].amount, 5000);

  // Check legacy loan with paidAmount property
  const lenLegacyPaid = migratedV2Payload.data.lendings.find((l) => l.id === 'v1_len_legacy_paid_003');
  assert.ok(lenLegacyPaid);
  assert.equal(lenLegacyPaid.status, 'settled');
  const paymentsForLegacy = migratedV2Payload.data.payments.filter((p) => p.lending_id === lenLegacyPaid.id);
  assert.equal(paymentsForLegacy.length, 1);
  assert.equal(paymentsForLegacy[0].amount, 4000);

  // Check overdue loan
  const lenOverdue = migratedV2Payload.data.lendings.find((l) => l.id === 'v1_len_overdue_004');
  assert.ok(lenOverdue);
  assert.equal(lenOverdue.status, 'overdue', 'Overdue status must be preserved');
  console.log('      [PASS] Returned loan statuses and repayment history accurately preserved.');

  // Assert d): All IDs stable
  console.log('\n      Checking Stable ID Preservation across All Domains...');
  assert.equal(exp001.id, 'v1_exp_001');
  assert.equal(exp002.id, 'v1_exp_002');
  assert.equal(lenPartial.id, 'v1_len_partial_001');
  assert.equal(lenReturned.id, 'v1_len_returned_002');
  assert.equal(paymentsForPartial[0].id, 'v1_pmt_partial_1');
  assert.equal(paymentsForPartial[1].id, 'v1_pmt_partial_2');

  const recNetflix = migratedV2Payload.data.recurring.find((r) => r.id === 'v1_rec_netflix');
  assert.ok(recNetflix, 'Recurring subscription v1_rec_netflix must preserve ID');
  assert.equal(recNetflix.category_id, 'cat_entertainment');

  const goalEmergency = migratedV2Payload.data.goals.find((g) => g.id === 'v1_goal_emergency');
  assert.ok(goalEmergency, 'Goal v1_goal_emergency must preserve ID');
  assert.equal(goalEmergency.name, 'Emergency Rainy Day Fund');
  assert.equal(goalEmergency.status, 'active');

  const goalMacbook = migratedV2Payload.data.goals.find((g) => g.id === 'v1_goal_macbook');
  assert.ok(goalMacbook, 'Goal v1_goal_macbook must preserve ID');
  assert.equal(goalMacbook.status, 'achieved');

  const chat1 = migratedV2Payload.data.chat.find((c) => c.id === 'v1_chat_001');
  assert.ok(chat1, 'Chat message v1_chat_001 must preserve ID');
  assert.equal(chat1.content, 'What was my highest expense last week?');
  console.log('      [PASS] All entity IDs preserved with 100% stability.');

  // -------------------------------------------------------------------------
  // Step 4: End-to-End Migration Import into SQLite
  // -------------------------------------------------------------------------
  console.log('\n[4/4] Testing End-to-End Import via importDataFromString & importV1Data...');

  // Test importDataFromString with raw v1 JSON string
  const v1JsonString = JSON.stringify(legacyV1Export);
  const importResult = await importDataFromString(v1JsonString);
  assert.equal(importResult.success, true, 'Importing v1 JSON string directly must succeed');
  console.log(`      Direct importDataFromString succeeded. Imported ${importResult.summary.expensesCount} expenses, ${importResult.summary.lendingsCount} lendings, ${importResult.summary.paymentsCount} payments.`);

  // Query SQLite directly and verify persisted records
  const queriedExpense = await expensesRepo.getById('v1_exp_001');
  assert.ok(queriedExpense);
  assert.equal(queriedExpense.category_id, 'cat_food');
  assert.equal(queriedExpense.amount, 450);

  const queriedLending = await lendingsRepo.getById('v1_len_partial_001');
  assert.ok(queriedLending);
  assert.equal(queriedLending.amount, 10000);
  assert.equal(queriedLending.status, 'pending');

  const queriedPayments = await paymentsRepo.getByLendingId('v1_len_partial_001');
  assert.equal(queriedPayments.length, 2);
  const sumQueriedPayments = queriedPayments.reduce((s, p) => s + p.amount, 0);
  assert.equal(sumQueriedPayments, 5500);

  const queriedSettledLoan = await lendingsRepo.getById('v1_len_returned_002');
  assert.ok(queriedSettledLoan);
  assert.equal(queriedSettledLoan.status, 'settled');

  const allSettledLendings = await lendingsRepo.getAll('settled');
  assert.ok(
    allSettledLendings.some((l) => l.id === 'v1_len_returned_002'),
    'Returned loan must appear in settled query'
  );

  const queriedGoal = await goalsRepo.getById('v1_goal_emergency');
  assert.ok(queriedGoal);
  assert.equal(queriedGoal.target_amount, 100000);
  assert.equal(queriedGoal.current_amount, 45000);

  console.log('      [PASS] Database queries confirmed all migrated v1 records stored and relationally intact.');

  console.log('\n========================================================================');
  console.log('ALL Q-7 v1 MIGRATION ENGINE TESTS PASSED (100%)');
  console.log('========================================================================');
}

runQ7Suite()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('\n[FATAL Q-7 TEST FAILURE]', err);
    process.exit(1);
  });
