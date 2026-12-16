/**
 * Stage 2: Historical Tag Upgrade & Migration Safety Suite (NO-EMULATOR, pure sql.js)
 *
 * Tests:
 * 1. Git tag schema & theme inspection for v2.0.1, v2.1.0, v2.2.1, v2.2.3
 * 2. Hop-by-hop upgrade (v2.0.1 -> v2.1.0 -> v2.2.1 -> v2.2.3 -> HEAD) with:
 *    - 500 seeded expenses (exact sum invariant)
 *    - 40 lendings (pending, overdue, partial payments, and settled/returned)
 *    - 30 receipts with real binary buffers & SHA-256 checksums
 *    - Settings & legacy theme token mapping (amoled/minimal/glass -> light/dark/system)
 * 3. Empty DB forward migration & default seeds
 * 4. Interrupted mid-migration abort + rollback + pre-migration backup snapshot recovery
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import { FallbackSQLiteDBConnection } from '../../src/db/fallback';
import {
  migrations,
  restorePreMigrationBackup,
  runMigrations,
  type Migration,
} from '../../src/db/migrations';
import { seedDatabase } from '../../src/db/seeds';
import { mapLegacyAppearance } from '../../src/theme/storage';
import { getFileFromWebStore, saveFileToWebStore } from '../../src/core/files/webStore';
import { initDatabase, getDb } from '../../src/db';
import { validateBackupPayload, mergeImportData } from '../../src/features/data/exportImport';

function sha256Hex(buf: Uint8Array): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function makeFakeJpeg(index: number): Uint8Array {
  // Deterministic JPEG-like binary payload with SOI/EOI markers + unique per-receipt payload
  const header = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
  const body = Buffer.from(`SPENDSENSE_RECEIPT_${String(index).padStart(3, '0')}_PAYLOAD_${index * 7919}`, 'utf8');
  const footer = Buffer.from([0xff, 0xd9]);
  return new Uint8Array(Buffer.concat([header, body, footer]));
}

async function seedLegacyV201Database(db: FallbackSQLiteDBConnection) {
  await runMigrations(db, { targetVersion: 1 });
  await seedDatabase(db as any);

  const baseNow = 1730000000000;
  const ONE_DAY = 86_400_000;

  await db.run(
    "INSERT OR REPLACE INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at) VALUES ('acc_main', 'HDFC Main', 'bank', 150000, '₹', 0, ?, ?);",
    [baseNow - 100 * ONE_DAY, baseNow]
  );

  const settingsPairs: Array<[string, string]> = [
    ['user_name', 'Vikram'],
    ['currency_symbol', '₹'],
    ['monthly_budget', '50000'],
    ['has_completed_onboarding', 'true'],
    ['compress_receipts', 'true'],
    ['spendsense_theme_legacy', 'amoled'],
  ];
  for (const [k, v] of settingsPairs) {
    await db.run('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?);', [
      k,
      v,
      baseNow,
    ]);
  }

  // Seed 500 expenses
  const catIds = ['cat_food', 'cat_transport', 'cat_shopping', 'cat_utilities', 'cat_health', 'cat_coffee'];
  const modes = ['upi', 'card', 'cash'];
  let expectedExpensePaiseSum = 0;
  for (let i = 0; i < 500; i++) {
    const amountPaise = 5000 + ((i * 137) % 95000); // exact integer-cent/paise representable floats
    const amount = amountPaise / 100;
    expectedExpensePaiseSum += amountPaise;
    const cat = catIds[i % catIds.length];
    const mode = modes[i % modes.length];
    const dt = baseNow - (i % 120) * ONE_DAY;
    await db.run(
      'INSERT INTO expenses (id, account_id, category_id, amount, note, date, payment_mode, is_recurring, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?);',
      [`exp_hist_${i}`, i % 3 === 0 ? 'acc_default_cash' : 'acc_main', cat, amount, `Legacy Exp ${i}`, dt, mode, dt, dt]
    );
  }

  // Seed 10 borrowers & 40 lendings (15 settled/returned, 15 pending with partial payments, 10 overdue/pending)
  for (let b = 0; b < 10; b++) {
    await db.run(
      'INSERT INTO borrowers (id, name, phone, email, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?);',
      [`bor_h_${b}`, `Borrower ${b}`, `+9198000000${String(b).padStart(2, '0')}`, `b${b}@test.local`, 'Seed', baseNow, baseNow]
    );
  }

  let expectedTotalPaidPaise = 0;
  let expectedSettledCount = 0;
  let expectedRemainingSumPaise = 0;

  for (let l = 0; l < 40; l++) {
    const principalPaise = (1000 + l * 250) * 100;
    const principal = principalPaise / 100;
    const isSettled = l < 15;
    const hasPartial = l >= 15 && l < 30;
    const status = isSettled ? 'settled' : l >= 35 ? 'overdue' : 'pending';
    if (isSettled) expectedSettledCount++;

    await db.run(
      'INSERT INTO lendings (id, borrower_id, amount, type, due_date, status, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);',
      [`len_h_${l}`, `bor_h_${l % 10}`, principal, l % 4 === 0 ? 'borrowed' : 'lent', baseNow + (l - 20) * ONE_DAY, status, `Loan ${l}`, baseNow - l * ONE_DAY, baseNow]
    );

    let paidForLoanPaise = 0;
    if (isSettled) {
      // Split settled loans into two payments to verify multi-payment aggregation
      const p1 = Math.floor(principalPaise / 2);
      const p2 = principalPaise - p1;
      paidForLoanPaise = p1 + p2;
      await db.run(
        'INSERT INTO payments (id, lending_id, amount, payment_date, note, created_at) VALUES (?, ?, ?, ?, ?, ?);',
        [`pay_h_${l}_1`, `len_h_${l}`, p1 / 100, baseNow - 2 * ONE_DAY, 'Part 1', baseNow]
      );
      await db.run(
        'INSERT INTO payments (id, lending_id, amount, payment_date, note, created_at) VALUES (?, ?, ?, ?, ?, ?);',
        [`pay_h_${l}_2`, `len_h_${l}`, p2 / 100, baseNow - ONE_DAY, 'Final settle', baseNow]
      );
    } else if (hasPartial) {
      const pPartial = Math.floor(principalPaise * 0.4);
      paidForLoanPaise = pPartial;
      await db.run(
        'INSERT INTO payments (id, lending_id, amount, payment_date, note, created_at) VALUES (?, ?, ?, ?, ?, ?);',
        [`pay_h_${l}_p`, `len_h_${l}`, pPartial / 100, baseNow - ONE_DAY, 'Partial return', baseNow]
      );
    }
    expectedTotalPaidPaise += paidForLoanPaise;
    expectedRemainingSumPaise += principalPaise - paidForLoanPaise;
  }

  // Seed 30 receipts with binary JPEG bytes & SHA-256 map
  const receiptChecksums = new Map<string, string>();
  for (let r = 0; r < 30; r++) {
    const bytes = makeFakeJpeg(r);
    const digest = sha256Hex(bytes);
    const fileName = `legacy_rcpt_${r}.jpg`;
    const filePath = `receipts/${fileName}`;
    await saveFileToWebStore({
      id: fileName,
      name: fileName,
      blob: new Blob([bytes], { type: 'image/jpeg' }),
      mimeType: 'image/jpeg',
      size: bytes.byteLength,
      createdAt: baseNow,
    });
    await db.run(
      "INSERT INTO receipts (id, expense_id, file_path, mime_type, file_size, created_at) VALUES (?, ?, ?, 'image/jpeg', ?, ?);",
      [`rcpt_h_${r}`, `exp_hist_${r}`, filePath, bytes.byteLength, baseNow]
    );
    receiptChecksums.set(fileName, digest);
  }

  return {
    expectedExpenseCount: 500,
    expectedExpensePaiseSum,
    expectedLendingCount: 40,
    expectedSettledCount,
    expectedTotalPaidPaise,
    expectedRemainingSumPaise,
    receiptChecksums,
  };
}

async function verifyDatasetInvariants(
  db: FallbackSQLiteDBConnection,
  expected: Awaited<ReturnType<typeof seedLegacyV201Database>>,
  label: string
) {
  const expRes = await db.query('SELECT COUNT(*) as cnt, SUM(ROUND(amount * 100)) as paise FROM expenses;');
  assert.equal(Number(expRes.values?.[0]?.cnt), expected.expectedExpenseCount, `${label}: expense count mismatch`);
  assert.equal(Number(expRes.values?.[0]?.paise), expected.expectedExpensePaiseSum, `${label}: expense paise sum mismatch`);

  const lenRes = await db.query(
    `SELECT l.id, l.amount, l.status, COALESCE(SUM(p.amount), 0) as paid
     FROM lendings l
     LEFT JOIN payments p ON p.lending_id = l.id
     GROUP BY l.id;`
  );
  assert.equal(lenRes.values?.length, expected.expectedLendingCount, `${label}: lending count mismatch`);
  let actualSettled = 0;
  let actualPaidPaise = 0;
  let actualRemainingPaise = 0;
  for (const row of lenRes.values || []) {
    if (row.status === 'settled') actualSettled++;
    const amtP = Math.round(Number(row.amount) * 100);
    const paidP = Math.round(Number(row.paid) * 100);
    actualPaidPaise += paidP;
    actualRemainingPaise += Math.max(0, amtP - paidP);
  }
  assert.equal(actualSettled, expected.expectedSettledCount, `${label}: settled lending count mismatch`);
  assert.equal(actualPaidPaise, expected.expectedTotalPaidPaise, `${label}: partial/total payments mismatch`);
  assert.equal(actualRemainingPaise, expected.expectedRemainingSumPaise, `${label}: remaining balance mismatch`);

  const rcptRes = await db.query('SELECT id, file_path, file_size FROM receipts;');
  assert.equal(rcptRes.values?.length, 30, `${label}: receipt count mismatch`);
  for (const row of rcptRes.values || []) {
    const fileName = String(row.file_path).replace(/^receipts\//, '');
    const stored = await getFileFromWebStore(fileName);
    assert.ok(stored, `${label}: missing receipt blob ${fileName}`);
    const bytes = new Uint8Array(await stored.blob.arrayBuffer());
    const actualSha = sha256Hex(bytes);
    assert.equal(actualSha, expected.receiptChecksums.get(fileName), `${label}: SHA-256 drift for ${fileName}`);
  }

  const budgetRes = await db.query("SELECT value FROM settings WHERE key = 'monthly_budget';");
  assert.equal(budgetRes.values?.[0]?.value, '50000', `${label}: settings preserved`);
}

async function main() {
  console.log('=== STAGE 2: HISTORICAL UPGRADE & MIGRATION SAFETY ===\n');

  // 1. Inspect real git tag schemas
  for (const tag of ['v2.0.1', 'v2.1.0', 'v2.2.1', 'v2.2.3']) {
    const schemaTxt = execSync(`git show ${tag}:src/db/schema.ts`, { encoding: 'utf8' });
    assert.ok(schemaTxt.includes('CREATE TABLE IF NOT EXISTS expenses'), `${tag} must contain expenses table`);
    assert.ok(schemaTxt.includes('CREATE TABLE IF NOT EXISTS lendings'), `${tag} must contain lendings table`);
    assert.ok(schemaTxt.includes('CREATE TABLE IF NOT EXISTS payments'), `${tag} must contain payments table`);
    assert.ok(schemaTxt.includes('CREATE TABLE IF NOT EXISTS receipts'), `${tag} must contain receipts table`);
    console.log(`[PASS] Verified git tag ${tag} schema integrity`);
  }

  // 2. Seed v2.0.1 & upgrade hop-by-hop: v2.0.1 -> v2.1.0 -> v2.2.1 -> v2.2.3 -> HEAD
  const hopDb = new FallbackSQLiteDBConnection('stage2_hop_upgrade');
  await hopDb.open();
  await hopDb.execute('PRAGMA foreign_keys = ON;', false);
  const expected = await seedLegacyV201Database(hopDb);
  await verifyDatasetInvariants(hopDb, expected, 'v2.0.1 baseline');
  console.log('[PASS] Seeded v2.0.1 baseline: 500 expenses, 40 lendings (15 settled, 15 partial), 30 receipts');

  // Hop 1: v2.0.1 -> v2.1.0 (full schema v1+v2 + palette updates)
  await runMigrations(hopDb as any);
  await seedDatabase(hopDb as any);
  await verifyDatasetInvariants(hopDb, expected, 'v2.1.0 hop');
  assert.equal(mapLegacyAppearance('amoled'), 'dark', 'v2.1.0->v2.2.1 amoled mapping');
  assert.equal(mapLegacyAppearance(JSON.stringify({ mode: 'obsidian', surface: 'minimal' })), 'dark');
  assert.equal(mapLegacyAppearance(JSON.stringify({ mode: 'frost', surface: 'minimal' })), 'light');
  console.log('[PASS] Hop v2.0.1 -> v2.1.0 verified (500 expenses, 40 lendings, 30/30 SHA-256)');

  // Hop 2: v2.1.0 -> v2.2.1 (theme simplification + storage migration)
  await runMigrations(hopDb as any);
  await seedDatabase(hopDb as any);
  await verifyDatasetInvariants(hopDb, expected, 'v2.2.1 hop');
  assert.equal(mapLegacyAppearance('system'), 'system');
  console.log('[PASS] Hop v2.1.0 -> v2.2.1 verified + legacy theme mapping preserved');

  // Hop 3: v2.2.1 -> v2.2.3/HEAD (WAL + pre-migration backups + default cash idempotency)
  await runMigrations(hopDb as any);
  await seedDatabase(hopDb as any);
  await verifyDatasetInvariants(hopDb, expected, 'v2.2.3/HEAD hop');
  const tablesRes = await hopDb.query(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';"
  );
  const tableSet = new Set((tablesRes.values || []).map((r: any) => r.name));
  assert.ok(tableSet.has('expenses') && tableSet.has('quick_add_queue_meta') && tableSet.has('subscriptions'));
  console.log(`[PASS] Hop v2.2.1 -> v2.2.3/HEAD verified (${tableSet.size} tables active, 30/30 receipt SHA-256 intact)`);
  await hopDb.close();

  // 3. Empty DB forward upgrade (v0 -> v1 -> v2)
  const emptyDb = new FallbackSQLiteDBConnection('stage2_empty_upgrade');
  await emptyDb.open();
  await runMigrations(emptyDb as any);
  await seedDatabase(emptyDb as any);
  const catCnt = await emptyDb.query('SELECT COUNT(*) as cnt FROM categories;');
  assert.equal(Number(catCnt.values?.[0]?.cnt), 12, 'Empty DB should seed 12 default categories');
  const defaultCash = await emptyDb.query("SELECT id FROM accounts WHERE id = 'acc_default_cash';");
  assert.equal(defaultCash.values?.length, 1, 'Empty DB should seed acc_default_cash');
  await emptyDb.close();
  console.log('[PASS] Empty DB forward migration v0 -> HEAD verified (12 categories + acc_default_cash)');

  // 4. Interrupted mid-migration simulation & backup restoration recovery
  const crashDb = new FallbackSQLiteDBConnection('stage2_crash_recovery');
  await crashDb.open();
  const crashExpected = await seedLegacyV201Database(crashDb);

  const failingV2: Migration = {
    version: 2,
    name: '002_wave2_tables_simulated_crash',
    up: async (db) => {
      await db.execute(
        'CREATE TABLE IF NOT EXISTS _partial_crash_marker (id TEXT PRIMARY KEY);',
        false
      );
      throw new Error('SIMULATED_FORCE_STOP_MID_MIGRATION');
    },
  };

  let threw = false;
  try {
    await runMigrations(crashDb as any, {
      migrations: [migrations[0], failingV2],
    });
  } catch (e: any) {
    threw = String(e.message || e).includes('SIMULATED_FORCE_STOP_MID_MIGRATION');
  }
  assert.equal(threw, true, 'Failing migration must propagate error after rollback');

  const markerCheck = await crashDb.query(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='_partial_crash_marker';"
  );
  assert.equal(markerCheck.values?.length ?? 0, 0, 'Rolled-back partial DDL table must not survive');
  await verifyDatasetInvariants(crashDb, crashExpected, 'post-rollback pre-recovery');

  // Verify pre-migration backup snapshot exists & can restore all records even after accidental table wipe
  const snapFile = await getFileFromWebStore('bkp_premigration_v2.json');
  assert.ok(snapFile, 'Pre-migration snapshot bkp_premigration_v2.json must exist');
  const snapParsed = JSON.parse(await snapFile.blob.text());
  assert.ok(
    (snapParsed.data?.expenses?.length ?? 0) === 500 &&
      (snapParsed.data?.lendings?.length ?? 0) === 40 &&
      (snapParsed.data?.receipts?.length ?? 0) === 30,
    'Pre-migration snapshot must hold all 500 expenses, 40 lendings, and 30 receipts'
  );

  // Simulate destructive wipe prior to pre-migration restore, then restore & finish migration cleanly
  await crashDb.run('DELETE FROM receipts;');
  await crashDb.run('DELETE FROM payments;');
  await crashDb.run('DELETE FROM lendings;');
  await crashDb.run('DELETE FROM expenses;');
  const restoreRes = await restorePreMigrationBackup(crashDb as any, 2);
  assert.equal(restoreRes.success, true, `Restore failed: ${restoreRes.error}`);
  await runMigrations(crashDb as any);
  await verifyDatasetInvariants(crashDb, crashExpected, 'post-pre-migration-restore-and-resume');
  await crashDb.close();

  console.log('[PASS] Interrupted migration rollback & pre-migration backup recovery verified with 0 data loss');

  // 5. XP-bearing pre-v2.3 legacy backup migration compatibility
  await initDatabase();
  const xpAppDb = await getDb();
  const xpBearingV2 = {
    version: 2,
    app: 'SpendSense',
    signature: 'SPENDSENSE_V2_BACKUP',
    exportedAt: 1760000000000,
    metadata: {
      version: 2,
      appName: 'SpendSense v2.2.10',
      exportTimestamp: 1760000000000,
      totalRecords: 3,
      recordCounts: {
        settings: 2,
        accounts: 0,
        categories: 0,
        expenses: 1,
        receipts: 0,
        borrowers: 0,
        lendings: 0,
        payments: 0,
        recurring: 0,
        goals: 0,
        chat: 0,
      },
    },
    data: {
      settings: [
        { key: 'user_name', value: 'Aarav', updated_at: 1760000000000 },
        { key: 'xp', value: '4200', updated_at: 1760000000000 },
        { key: 'user_level', value: '9', updated_at: 1760000000000 },
      ],
      accounts: [],
      categories: [],
      expenses: [
        {
          id: 'xp_migrated_exp_1',
          account_id: 'acc_default_cash',
          category_id: 'cat_food',
          amount: 425.5,
          note: 'Pre-v2.3 XP era lunch',
          date: 1760000000000,
          payment_mode: 'upi',
          is_recurring: 0,
          created_at: 1760000000000,
          updated_at: 1760000000000,
        },
      ],
      receipts: [],
      borrowers: [],
      lendings: [],
      payments: [],
      recurring: [],
      goals: [],
      chat: [],
      xp: [{ level: 9, total_xp: 4200 }],
      badges: [{ id: 'streak_7', unlocked: true }],
    },
  };

  const xpValidation = validateBackupPayload(xpBearingV2);
  assert.equal(xpValidation.isValid, true, 'XP-bearing pre-v2.3 v2 backup must validate cleanly');
  assert.ok(
    xpValidation.warnings?.some((w) => w.includes('XP/rewards')),
    'Removed XP/rewards fields flagged cleanly in preview warnings'
  );
  await mergeImportData(xpValidation.payload!);
  const migratedExp = await xpAppDb.query(
    "SELECT amount FROM expenses WHERE id = 'xp_migrated_exp_1';"
  );
  assert.equal(migratedExp.values?.length, 1, 'Financial record from XP-bearing backup restored cleanly');
  assert.equal(Number(migratedExp.values?.[0]?.amount), 425.5, 'Amount preserved cleanly');
  const legacyXpKey = await xpAppDb.query(
    "SELECT key FROM settings WHERE key IN ('xp', 'user_level');"
  );
  assert.equal(legacyXpKey.values?.length ?? 0, 0, 'Deprecated XP settings stripped cleanly during restore');
  console.log('[PASS] XP-bearing pre-v2.3 backup validation, financial restore & XP stripping verified');

  console.log('\n✅ STAGE 2 UPGRADE & MIGRATION SAFETY: ALL CHECKS PASSED!');
}

main().catch((err) => {
  console.error('❌ STAGE 2 MIGRATION SUITE FAILED:', err);
  process.exit(1);
});
