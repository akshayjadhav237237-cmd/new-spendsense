/**
 * Phase 7 Playwright Verification:
 * - End-to-end UI flow in DataManagerScreen:
 *   1. Pick anonymized legacy old-app JSON file
 *   2. Preview renders format, dateRange, counts, duplicatesCount (0), notices, reconciliation totals
 *   3. Click Cancel -> verifies 0 rows added
 *   4. Re-pick same file -> click Confirm & Restore -> verifies merged rows + DB reconciliation
 *   5. Import same file a 2nd time -> verifies duplicatesCount > 0 & 0 new rows added
 *   6. Pick unknown format JSON -> verifies actionable error alert without crash
 *   7. Run layout_lint on Preview Modal (0 violations)
 */

import {
  startPreviewServer,
  launchStageBrowser,
  createConfiguredContext,
  waitForAppReady,
  seedRealisticDataInPage,
  setTheme,
} from '../stage1/browserHarness';
import { auditPageLayout } from './layout_lint';

let passed = 0;
let failed = 0;

function check(cond: boolean, label: string, extra?: string) {
  if (cond) {
    console.log(`PASS [${label}]${extra ? ` ${extra}` : ''}`);
    passed++;
  } else {
    console.error(`FAIL [${label}]${extra ? ` ${extra}` : ''}`);
    failed++;
  }
}

async function run() {
  const srv = await startPreviewServer(4195);
  const browser = await launchStageBrowser();
  const context = await createConfiguredContext(browser, {
    viewport: { width: 412, height: 915 },
    theme: 'light',
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));

  const oct10 = new Date('2025-10-10T10:00:00Z').getTime();
  const nov12 = new Date('2025-11-12T10:00:00Z').getTime();
  const fixtureJson = JSON.stringify({
    ss_version: '1.3.0',
    ss_xp: 800,
    unmapped_header: 'keep_notice',
    ss_settings: { currency: '₹', monthly_budget: 30000 },
    ss_expenses: [
      { amount: 1200.5, category: 'Food', note: 'E2E Lunch', date: oct10, paymentMode: 'upi' },
      { amount: 850.25, category: 'Hobbies', note: 'Chess Set', date: nov12, paymentMode: 'cash' },
    ],
    ss_lendings: [
      {
        borrowerName: 'Fixture Contact',
        phone: '+91 91111 22222',
        amount: 3000,
        direction: 'lent',
        status: 'pending',
        createdAt: oct10,
        payments: [{ amount: 1000, paymentDate: nov12, note: 'Part 1' }],
      },
    ],
    ss_budgets: [{ category: 'Hobbies', limit: 2500, period: 'monthly' }],
  });

  try {
    await page.goto(srv.url, { waitUntil: 'domcontentloaded' });
    await waitForAppReady(page);
    await seedRealisticDataInPage(page);
    await setTheme(page, 'light');
    await page.waitForTimeout(300);

    // Record pre-import DB counts via page evaluate
    const beforeCounts = await page.evaluate(async () => {
      const api = (window as any).__SpendSense__;
      const db = await api.getDb();
      const exp = Number(((await db.query('SELECT COUNT(*) AS c FROM expenses;')).values?.[0] as any)?.c || 0);
      const len = Number(((await db.query('SELECT COUNT(*) AS c FROM lendings;')).values?.[0] as any)?.c || 0);
      return { exp, len };
    });

    // Open Settings -> Backups, Export & Restore
    await page.locator('button[aria-label="Settings"]').first().click();
    await page.waitForTimeout(300);
    const dmBtn = page.getByText('Backups, Export & Restore').first();
    await dmBtn.scrollIntoViewIfNeeded();
    await dmBtn.click();
    await page.waitForTimeout(350);

    const fileInput = page.locator('[data-testid="backup-file-input"]');

    // 1. Unknown format error check
    await fileInput.setInputFiles({
      name: 'unknown-backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ version: 99, mystery_table: [] })),
    });
    await page.waitForTimeout(250);
    const errAlertText = await page.locator('[role="alert"]').allTextContents();
    check(
      errAlertText.some((t) => t.includes('99') || t.includes('mystery_table')),
      'unknown_format_error_toast',
      JSON.stringify(errAlertText)
    );

    // 2. Pick old backup -> inspect preview -> click Cancel -> DB unchanged
    await fileInput.setInputFiles({
      name: 'old-app-fixture.json',
      mimeType: 'application/json',
      buffer: Buffer.from(fixtureJson),
    });
    await page.waitForSelector('[data-testid="import-preview-summary"]', { timeout: 5000 });
    const summaryText = await page.locator('[data-testid="import-preview-summary"]').innerText();
    const recText = await page.locator('[data-testid="import-reconciliation-preview"]').innerText();
    const warnText = await page.locator('[data-testid="import-preview-warnings"]').innerText();

    check(summaryText.includes('v1 Legacy Export'), 'preview_detects_v1_format');
    check(recText.includes('2,050.75') || recText.includes('2,051'), 'preview_reconciles_expenses_total', recText.replace(/\s+/g, ' '));
    check(recText.includes('3,000') && recText.includes('1,000'), 'preview_reconciles_lending_and_payment');
    check(warnText.includes('unmapped_header') && warnText.includes('Hobbies'), 'preview_displays_unmappable_and_autocreated_notices');

    // Run layout_lint on Preview Modal before Cancel
    const modalLintViolations = await auditPageLayout(page, 'DataManagerPreviewModal', {
      insetTop: 0,
      insetBottom: 0,
    });
    check(
      modalLintViolations.length === 0,
      'preview_modal_layout_lint',
      `${modalLintViolations.length} violation(s)${modalLintViolations.length ? ': ' + modalLintViolations.slice(0, 5).map((v) => `${v.rule}(${v.detail})`).join('; ') : ''}`
    );

    // Click Cancel
    await page.locator('button', { hasText: 'Cancel' }).last().click();
    await page.waitForTimeout(250);

    const afterCancelCounts = await page.evaluate(async () => {
      const db = await (window as any).__SpendSense__.getDb();
      const exp = Number(((await db.query('SELECT COUNT(*) AS c FROM expenses;')).values?.[0] as any)?.c || 0);
      return exp;
    });
    check(afterCancelCounts === beforeCounts.exp, 'cancel_aborts_import_cleanly', `${afterCancelCounts} === ${beforeCounts.exp}`);

    // 3. Re-pick same file -> Confirm & Restore -> verify DB persisted
    await fileInput.setInputFiles({
      name: 'old-app-fixture.json',
      mimeType: 'application/json',
      buffer: Buffer.from(fixtureJson),
    });
    await page.waitForSelector('[data-testid="import-preview-summary"]', { timeout: 5000 });
    await page.locator('button', { hasText: 'Confirm & Restore' }).click();
    await page.waitForFunction(
      () => !document.querySelector('[data-testid="import-preview-summary"]'),
      { timeout: 10000 }
    );
    await page.waitForTimeout(400);

    const afterFirstImport = await page.evaluate(async () => {
      const db = await (window as any).__SpendSense__.getDb();
      const exp = Number(((await db.query('SELECT COUNT(*) AS c FROM expenses;')).values?.[0] as any)?.c || 0);
      const len = Number(((await db.query('SELECT COUNT(*) AS c FROM lendings;')).values?.[0] as any)?.c || 0);
      const hobbies = ((await db.query("SELECT name FROM categories WHERE name = 'Hobbies';")).values || []).length;
      return { exp, len, hobbies };
    });
    check(
      afterFirstImport.exp === beforeCounts.exp + 2 &&
        afterFirstImport.len === beforeCounts.len + 1 &&
        afterFirstImport.hobbies === 1,
      'confirm_merge_persists_all_records_and_category',
      JSON.stringify(afterFirstImport)
    );

    // 4. Pick SAME file a 2nd time -> Preview shows duplicates > 0 -> Confirm adds 0 rows
    await fileInput.setInputFiles({
      name: 'old-app-fixture.json',
      mimeType: 'application/json',
      buffer: Buffer.from(fixtureJson),
    });
    await page.waitForSelector('[data-testid="preview-duplicates-count"]', { timeout: 5000 });
    const dupCountText = await page.locator('[data-testid="preview-duplicates-count"]').innerText();
    const dupNum = parseInt(dupCountText.trim(), 10);
    check(dupNum >= 4, 'second_preview_reports_duplicates_count', `dupes=${dupNum}`);

    await page.locator('button', { hasText: 'Confirm & Restore' }).click();
    await page.waitForFunction(
      () => !document.querySelector('[data-testid="import-preview-summary"]'),
      { timeout: 10000 }
    );
    await page.waitForTimeout(300);

    const afterSecondImport = await page.evaluate(async () => {
      const db = await (window as any).__SpendSense__.getDb();
      const exp = Number(((await db.query('SELECT COUNT(*) AS c FROM expenses;')).values?.[0] as any)?.c || 0);
      const len = Number(((await db.query('SELECT COUNT(*) AS c FROM lendings;')).values?.[0] as any)?.c || 0);
      return { exp, len };
    });
    check(
      afterSecondImport.exp === afterFirstImport.exp && afterSecondImport.len === afterFirstImport.len,
      'second_import_deduplicates_adds_zero_rows',
      JSON.stringify(afterSecondImport)
    );

    check(errors.length === 0, 'zero_console_errors_during_import_flow', JSON.stringify(errors));
  } finally {
    await context.close();
    await browser.close();
    srv.server.close();
  }

  console.log(`\nPHASE 7 IMPORT UI E2E: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error('verify_phase7_import crashed:', err);
  process.exit(1);
});
