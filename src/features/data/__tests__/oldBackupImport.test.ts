/**
 * Phase 7 Unit Suite: Old App JSON Import, Format Detection, Missing Category Creation,
 * Dedupe Idempotency, Atomic Rollback, XP Ignoring, Unknown Format Errors, and Exact Reconciliation.
 */

import { initDatabase, getDb } from '@/db';
import {
  validateBackupPayload,
  inspectImportPreview,
  mergeImportData,
  importDataFromString,
} from '../exportImport';

let passed = 0;
let failed = 0;

function assert(cond: boolean, label: string) {
  if (cond) {
    console.log(`✓ ${label}`);
    passed++;
  } else {
    console.error(`✗ ${label}`);
    failed++;
  }
}

function approxEq(a: number, b: number, eps = 0.005): boolean {
  return Math.abs(a - b) <= eps;
}

async function runTests() {
  await initDatabase();
  const db = await getDb();

  // Anonymized old-format fixture simulating legacy v1 backup without explicit IDs on all records,
  // decimal values, custom category ("Pet Care"), budgets, both lent/borrowed directions, partial payments,
  // removed XP keys, and an unmappable custom field.
  const oct15 = new Date('2025-10-15T10:30:00Z').getTime();
  const nov04 = new Date('2025-11-04T14:15:00Z').getTime();
  const nov19 = new Date('2025-11-19T18:45:00Z').getTime();

  const anonymizedV1Fixture = {
    ss_version: '1.4.2',
    ss_xp: 2450,
    ss_badges: ['early_bird'],
    legacy_sync_token: 'abc-unmapped',
    ss_settings: {
      currency: '₹',
      monthly_budget: 25000,
      xp: 999,
      user_level: 12,
    },
    ss_expenses: [
      {
        amount: '₹1,234.56',
        category: 'Food',
        note: 'Dinner at Dhaba',
        date: oct15,
        paymentMode: 'upi',
      },
      {
        amount: 550.25,
        category: 'Pet Care', // unknown -> must auto-create category
        note: 'Vet checkup',
        date: nov04,
        paymentMode: 'cash',
      },
      {
        amount: 400.19,
        category: 'Transport',
        note: 'Cab ride',
        date: nov19,
        paymentMode: 'upi',
      },
    ],
    ss_lendings: [
      {
        borrowerName: 'Person A',
        phone: '+91 90000 00001',
        amount: 5000.5,
        direction: 'lent',
        status: 'pending',
        createdAt: oct15,
        payments: [
          { amount: 1500.25, paymentDate: nov04, note: 'Part 1' },
          { amount: 500.0, paymentDate: nov19, note: 'Part 2' },
        ],
      },
      {
        borrowerName: 'Person B',
        phone: '+91 90000 00002',
        amount: 2200.75,
        direction: 'borrowed',
        status: 'pending',
        createdAt: nov04,
        payments: [],
      },
      {
        borrowerName: 'Person C',
        amount: 800,
        type: 'lent',
        status: 'returned',
        createdAt: oct15,
        returnedAt: nov04,
      },
    ],
    ss_recurring: [
      {
        amount: 149.99,
        category: 'Pet Care',
        frequency: 'monthly',
        nextDueDate: nov19,
        isActive: true,
        note: 'Pet vitamins',
      },
    ],
    ss_budgets: [
      { category: 'Pet Care', limit: 3000, period: 'monthly' },
      { category: 'Food', limit: 8000, period: 'monthly' },
    ],
    ss_goals: [
      {
        name: 'Emergency Reserve',
        targetAmount: 50000,
        currentAmount: 12000.5,
        status: 'active',
      },
    ],
  };

  // 1. Format detection + error clarity on unknown formats
  const unknownVer = validateBackupPayload({ version: 99, foo: 1, bar: 2 });
  assert(
    !unknownVer.isValid &&
      Boolean(unknownVer.error?.includes('99')) &&
      Boolean(unknownVer.error?.includes('foo')),
    'Unknown format version produces clear message with version and top keys'
  );

  const unrecognized = validateBackupPayload({ randomKey: [1, 2, 3], app: 'OtherApp' });
  assert(
    !unrecognized.isValid && Boolean(unrecognized.error?.includes('randomKey')),
    'Unrecognized JSON reports actual key names and expected schema'
  );

  // 2. Validate & inspect preview on anonymized legacy v1 JSON
  const v1Check = validateBackupPayload(anonymizedV1Fixture);
  assert(v1Check.isValid, 'Validates anonymized v1 legacy fixture');
  assert(v1Check.summary?.detectedFormat === 'v1_legacy', 'Detects v1_legacy format automatically');
  assert(v1Check.summary?.expensesCount === 3, 'Summary reports 3 expenses');
  assert(v1Check.summary?.lendingsCount === 3, 'Summary reports 3 lendings');
  assert(v1Check.summary?.paymentsCount === 3, 'Summary reports 2 partial + 1 settlement payment');
  assert(v1Check.summary?.budgetsCount === 2, 'Summary reports 2 budgets');
  assert(
    Boolean(v1Check.summary?.unmappableFields?.includes('legacy_sync_token')),
    'Unmappable top-level key surfaced in unmappableFields (never silently dropped)'
  );
  assert(
    Boolean(v1Check.summary?.warnings?.some((w) => w.includes('ss_xp'))),
    'Legacy XP fields ignored with clear warning notice'
  );
  assert(
    Boolean(v1Check.payload?.data.categories.some((c) => c.name === 'Pet Care')),
    'Missing custom category "Pet Care" auto-created'
  );
  assert(
    Boolean(v1Check.summary?.dateRange && v1Check.summary.dateRange.min === oct15 && v1Check.summary.dateRange.max === nov19),
    'Preview computes accurate dateRange min/max'
  );

  // Verify pre-import reconciliation totals on summary
  const expReconcile = v1Check.summary!.reconciliation!;
  assert(approxEq(expReconcile.totalExpensesAmount, 2185.0), 'Reconciles totalExpensesAmount (1234.56 + 550.25 + 400.19 = 2185.00)');
  assert(expReconcile.byMonth.length === 2, 'Reconciles 2 calendar months');
  const personARec = expReconcile.byBorrower.find((b) => b.borrowerName === 'Person A');
  const personBRec = expReconcile.byBorrower.find((b) => b.borrowerName === 'Person B');
  const personCRec = expReconcile.byBorrower.find((b) => b.borrowerName === 'Person C');
  assert(
    Boolean(
      personARec &&
        approxEq(personARec.principalTotal, 5000.5) &&
        approxEq(personARec.paidTotal, 2000.25) &&
        approxEq(personARec.remainingTotal, 3000.25) &&
        personARec.directions.includes('lent')
    ),
    'Reconciles Person A partial payments and lent direction'
  );
  assert(
    Boolean(
      personBRec &&
        approxEq(personBRec.principalTotal, 2200.75) &&
        approxEq(personBRec.paidTotal, 0) &&
        personBRec.directions.includes('borrowed')
    ),
    'Preserves borrowed direction for Person B'
  );
  assert(
    Boolean(
      personCRec &&
        approxEq(personCRec.principalTotal, 800) &&
        approxEq(personCRec.paidTotal, 800) &&
        approxEq(personCRec.remainingTotal, 0)
    ),
    'Reconciles returned lending for Person C cleanly'
  );

  // Check preview before merge -> 0 duplicates on expenses/lendings/borrowers
  const preInspect = await inspectImportPreview(v1Check);
  const preDupes = preInspect.summary?.duplicatesCount || 0;

  // 3. First import -> merge into SQLite
  const jsonText = JSON.stringify(anonymizedV1Fixture);
  const res1 = await importDataFromString(jsonText);
  assert(res1.success, 'First import via importDataFromString succeeded');

  // Verify DB contents and exact SQLite reconciliation
  const dbExpRows = ((await db.query('SELECT amount, date, category_id FROM expenses;')).values || []) as any[];
  const dbExpSum = dbExpRows.reduce((s, r) => s + Number(r.amount || 0), 0);
  assert(dbExpRows.length === 3 && approxEq(dbExpSum, 2185.0), `SQLite expenses match count=3 & exact decimal sum (${dbExpSum})`);

  const dbPetCat = ((await db.query("SELECT id, name FROM categories WHERE name = 'Pet Care';")).values || []) as any[];
  assert(dbPetCat.length === 1, 'Auto-created missing "Pet Care" category persisted in SQLite');

  const dbBudgets = ((await db.query('SELECT category_id, period, "limit" FROM category_budgets;')).values || []) as any[];
  assert(dbBudgets.length === 2, 'Both imported category budgets persisted in category_budgets');

  const dbLenRows = ((await db.query('SELECT id, amount, type, status FROM lendings;')).values || []) as any[];
  const dbPmtRows = ((await db.query('SELECT lending_id, amount FROM payments;')).values || []) as any[];
  assert(dbLenRows.length === 3 && dbPmtRows.length === 3, 'All 3 lendings and 3 payments persisted');
  assert(dbLenRows.some((l) => l.type === 'borrowed' && approxEq(l.amount, 2200.75)), 'SQLite preserves borrowed type and exact amount');
  assert(dbLenRows.some((l) => l.status === 'settled' && approxEq(l.amount, 800)), 'SQLite preserves returned -> settled status');

  const xpSettingRows = ((await db.query("SELECT key FROM settings WHERE key IN ('xp', 'ss_xp', 'user_level');")).values || []) as any[];
  assert(xpSettingRows.length === 0, 'Removed XP/level settings skipped during import');

  // 4. Dedupe & Idempotency: importing the exact same old JSON a SECOND time adds 0 rows
  const v1Check2 = await inspectImportPreview(validateBackupPayload(anonymizedV1Fixture));
  assert(
    (v1Check2.summary?.duplicatesCount || 0) > preDupes,
    `Second preview detects existing records as duplicates (${v1Check2.summary?.duplicatesCount})`
  );

  await importDataFromString(jsonText);
  const expCountAfter2 = Number(((await db.query('SELECT COUNT(*) AS cnt FROM expenses;')).values?.[0] as any)?.cnt || 0);
  const lenCountAfter2 = Number(((await db.query('SELECT COUNT(*) AS cnt FROM lendings;')).values?.[0] as any)?.cnt || 0);
  const pmtCountAfter2 = Number(((await db.query('SELECT COUNT(*) AS cnt FROM payments;')).values?.[0] as any)?.cnt || 0);
  const bgtCountAfter2 = Number(((await db.query('SELECT COUNT(*) AS cnt FROM category_budgets;')).values?.[0] as any)?.cnt || 0);
  const expSumAfter2 = ((await db.query('SELECT SUM(amount) AS total FROM expenses;')).values?.[0] as any)?.total || 0;
  assert(
    expCountAfter2 === 3 && lenCountAfter2 === 3 && pmtCountAfter2 === 3 && bgtCountAfter2 === 2 && approxEq(expSumAfter2, 2185.0),
    'Importing exact same v1 JSON twice adds 0 duplicate rows and preserves exact totals'
  );

  // 5. Atomic Rollback: mid-transaction failure leaves database unchanged
  const badPayload = validateBackupPayload({
    ss_expenses: [
      { id: 'rollback_exp_1', amount: 9999, category: 'Food', note: 'Should rollback', date: oct15 },
    ],
    ss_lendings: [
      { id: 'rollback_len_1', borrowerName: 'RollbackUser', amount: 1000, status: 'pending' },
    ],
  }).payload!;
  // Make the database itself refuse a goal row at the end of the transaction
  await db.execute(
    "CREATE TRIGGER refuse_goal BEFORE INSERT ON goals WHEN NEW.id = 'bad_goal_1' BEGIN SELECT RAISE(ABORT, 'refused'); END;"
  );
  badPayload.data.goals = [{ id: 'bad_goal_1', name: 'Trip', target_amount: 10, current_amount: 0, deadline: null, color: null, icon: null, status: 'active', created_at: oct15 }];

  let rollbackCaught = false;
  try {
    await mergeImportData(badPayload);
  } catch {
    rollbackCaught = true;
  }
  await db.execute('DROP TRIGGER refuse_goal;');
  assert(rollbackCaught, 'Mid-transaction SQLite error surfaced and rejected');
  const rolledBackExp = ((await db.query("SELECT * FROM expenses WHERE id = 'rollback_exp_1';")).values || []).length;
  const rolledBackLen = ((await db.query("SELECT * FROM lendings WHERE id = 'rollback_len_1';")).values || []).length;
  assert(rolledBackExp === 0 && rolledBackLen === 0, 'Atomic transaction rollback removed all partial rows cleanly');

  // 6. Cooperative chunked yield test (1,500 expenses in single atomic transaction with progress updates)
  const bulkExpenses = Array.from({ length: 1500 }, (_, i) => ({
    id: `bulk_exp_${i}`,
    account_id: 'acc_default_cash',
    category_id: 'cat_food',
    amount: 10.5,
    note: `Bulk item ${i}`,
    date: nov04 + (i % 10) * 60000,
    payment_mode: 'cash',
    is_recurring: 0,
    created_at: nov04,
    updated_at: nov04,
  }));
  const bulkCheck = validateBackupPayload({
    version: 2,
    app: 'SpendSense',
    signature: 'SPENDSENSE_V2_BACKUP',
    exportedAt: nov19,
    data: { expenses: bulkExpenses },
  });
  let progressTicks = 0;
  await mergeImportData(bulkCheck.payload!, {
    onProgress: () => {
      progressTicks++;
    },
  });
  const totalAfterBulk = Number(((await db.query('SELECT COUNT(*) AS cnt FROM expenses;')).values?.[0] as any)?.cnt || 0);
  const sumAfterBulk = Number(((await db.query('SELECT SUM(amount) AS s FROM expenses;')).values?.[0] as any)?.s || 0);
  assert(progressTicks >= 2, `Chunked cooperative yield fired ${progressTicks} progress ticks during 1,500-row atomic import`);
  assert(
    totalAfterBulk === 1503 && approxEq(sumAfterBulk, 2185.0 + 1500 * 10.5),
    `1,500-row atomic merge succeeded with exact reconciled sum (${sumAfterBulk})`
  );

  console.log(`\nOLD BACKUP IMPORT TEST SUMMARY: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error('oldBackupImport.test crashed:', err);
  process.exit(1);
});
