/**
 * SpendSense v2.2.8 Bug A & Bug B End-to-End Verification (Headless Chrome + sql.js)
 *
 * BUG A (splitEngine + accountsEngine + runInTransaction):
 *  1. Split create via UI -> DB rows exist, txActive=false, badge appears without reload
 *  2. Reload persistence -> badge + split_groups/split_shares/lendings remain after page.reload()
 *  3. Edit split via UI -> badge updates without reload, txActive=false, persists after page.reload()
 *  4. Undo split via UI -> badge disappears, txActive=false, DB rows removed, persists after page.reload()
 *
 * BUG B (ConfirmDialog createPortal + z-[var(--z-confirm-dialog)] + Escape/Tab isolation):
 *  5. SplitBillSheet Undo Split ConfirmDialog: portaled in document.body, zIndex=80 > BottomSheet(70),
 *     elementFromPoint hits confirm button inside [role="alertdialog"], Tab/Shift+Tab focus-trapped,
 *     Escape closes ONLY ConfirmDialog leaving SplitBillSheet open; confirm WITHOUT force runs undo.
 *  6. Settings -> Data & Backups (BottomSheet) -> BackupsList Restore & Delete Snapshot ConfirmDialogs
 *     (Dark mode) -> Escape closes dialog first, confirm WITHOUT force runs restore & delete.
 *  7. Settings -> ReminderLogModal (BottomSheet) -> Clear History ConfirmDialog WITHOUT force.
 *  8. Lend -> LendingFormSheet (BottomSheet) -> Delete Loan ConfirmDialog WITHOUT force.
 *  9. Lend -> PaymentHistory -> Delete Payment ConfirmDialog WITHOUT force.
 * 10. Settings (BottomSheet) -> Delete Account? & Reset All Data? ConfirmDialogs WITHOUT force.
 * 11. Summary -> GoalCard -> Delete Goal ConfirmDialog WITHOUT force.
 */

import { preview, PreviewServer } from 'vite';
import { chromium, Browser, Page } from 'playwright';
import { resolveChromeExecutablePath } from '../stage1/browserHarness';

const PORT = 4187;
const BASE_URL = `http://localhost:${PORT}/`;

interface CheckResult {
  id: string;
  passed: boolean;
  detail: string;
}

const results: CheckResult[] = [];
function record(id: string, passed: boolean, detail: string) {
  results.push({ id, passed, detail });
  console.log(`  [${passed ? 'PASS' : 'FAIL'}] ${id}: ${detail}`);
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function freshPage(browser: Browser, theme: 'light' | 'dark' = 'light'): Promise<Page> {
  const ctx = await browser.newContext({
    viewport: { width: 430, height: 932 },
    deviceScaleFactor: 1,
    hasTouch: true,
    isMobile: true,
  });
  await ctx.addInitScript((t) => {
    (window as any).__name = (window as any).__name || ((fn: any) => fn);
    localStorage.setItem('spendsense_onboarding_dismissed', 'true');
    localStorage.setItem('spendsense_has_onboarded', 'true');
    localStorage.setItem('spendsense_appearance', t);
    localStorage.setItem('spendsense_theme', t);
  }, theme);
  const page = await ctx.newPage();
  return page;
}

async function inspectTopConfirmDialog(page: Page) {
  return await page.evaluate(() => {
    const alert = document.querySelector('[role="alertdialog"]') as HTMLElement | null;
    if (!alert) return { present: false };
    const overlayWrapper = alert.parentElement as HTMLElement | null;
    const sheet = document.querySelector('[data-sheet-root="true"]') as HTMLElement | null;
    const alertZ = overlayWrapper ? parseInt(getComputedStyle(overlayWrapper).zIndex || '0', 10) : 0;
    const sheetZ = sheet ? parseInt(getComputedStyle(sheet).zIndex || '0', 10) : 0;
    const inBody = overlayWrapper?.parentElement === document.body;
    const btns = Array.from(alert.querySelectorAll('button'));
    const confirmBtn = btns[btns.length - 1] as HTMLElement | undefined;
    let hitInsideAlert = false;
    if (confirmBtn) {
      const r = confirmBtn.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      hitInsideAlert = Boolean(hit && alert.contains(hit));
    }
    return {
      present: true,
      inBody,
      alertZ,
      sheetZ,
      aboveSheet: sheet ? alertZ > sheetZ : alertZ >= 80,
      hitInsideAlert,
    };
  });
}

async function main() {
  console.log('=== SpendSense v2.2.8 BUG A + BUG B E2E VERIFICATION ===\n');
  let server: PreviewServer | null = null;
  let browser: Browser | null = null;
  const pageErrors: string[] = [];

  try {
    server = await preview({ preview: { port: PORT, host: 'localhost', strictPort: true } });
    const chromePath = resolveChromeExecutablePath();
    browser = await chromium.launch({
      ...(chromePath ? { executablePath: chromePath } : {}),
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });

    // =========================================================================
    // PART A + SPLIT CONFIRM DIALOG FOCUS/ESCAPE/RELOAD LIFECYCLE
    // =========================================================================
    const page1 = await freshPage(browser, 'light');
    page1.on('pageerror', (e) => pageErrors.push(`p1: ${e.message}`));
    await page1.goto(BASE_URL, { waitUntil: 'load' });
    await page1.waitForSelector('#root', { timeout: 15000 });
    await delay(900);

    await page1.evaluate(async () => {
      const ss = (window as any).__SpendSense__;
      ss?.closeIntegrityAlert?.();
      const db = await ss.getDb();
      const now = Date.now();
      for (const t of ['split_shares', 'split_groups', 'receipts', 'expenses', 'payments', 'lendings', 'borrowers']) {
        await db.run(`DELETE FROM ${t};`);
      }
      await db.run(
        "INSERT OR REPLACE INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at) VALUES ('acc_v228', 'HDFC Main', 'bank', 60000, '₹', 1, ?, ?);",
        [now, now]
      );
      await db.run(
        "INSERT OR REPLACE INTO borrowers (id, name, phone, created_at, updated_at) VALUES ('bor_alice', 'Alice Verma', '+91 98111 11111', ?, ?);",
        [now, now]
      );
      await db.run(
        "INSERT OR REPLACE INTO borrowers (id, name, phone, created_at, updated_at) VALUES ('bor_bob', 'Bob Nair', '+91 98222 22222', ?, ?);",
        [now, now]
      );
      ss.dataEvents.emit('expenses:changed', {});
      ss.dataEvents.emit('lendings:changed', {});
    });

    // Create expense via UI
    await page1.locator('#nav-tab-expenses').click();
    await page1.locator('button[aria-label="Add"]').click();
    await page1.locator('[role="dialog"] input[type="number"]').fill('1200');
    const foodBtn = page1.locator('[role="dialog"] button:has-text("Food")').first();
    if (await foodBtn.isVisible().catch(() => false)) await foodBtn.click();
    await page1.locator('[role="dialog"] input[placeholder*="Groceries"]').fill('BugA Split Dinner');
    await page1.locator('[role="dialog"] button:has-text("Record Expense")').click();
    await delay(600);

    const row1 = page1.locator('div[data-expense-id]:has-text("BugA Split Dinner")').first();
    await row1.locator('button[aria-label^="Actions for "]').click();
    await page1.locator('[role="menu"] [role="menuitem"]:has-text("Split with friends")').click();
    await page1.locator('[role="dialog"] button[role="checkbox"]:has-text("Alice Verma")').click();
    await page1.locator('[role="dialog"] button:has-text("Confirm")').first().click();
    await delay(900);

    const afterCreate = await page1.evaluate(async () => {
      const db = await (window as any).__SpendSense__.getDb();
      const sg = await db.query('SELECT COUNT(*) as c FROM split_groups;');
      const ssRows = await db.query('SELECT COUNT(*) as c FROM split_shares;');
      const len = await db.query('SELECT COUNT(*) as c FROM lendings;');
      const tx = await db.isTransactionActive();
      const badgeText = document.querySelector('button[aria-label^="Split with friends"]')?.textContent || '';
      return {
        sg: Number(sg.values?.[0]?.c ?? 0),
        shares: Number(ssRows.values?.[0]?.c ?? 0),
        len: Number(len.values?.[0]?.c ?? 0),
        txActive: tx.result,
        badgeText,
      };
    });

    // Reload persistence check 1
    await page1.reload({ waitUntil: 'load' });
    await page1.waitForSelector('#root', { timeout: 15000 });
    await delay(900);
    await page1.locator('#nav-tab-expenses').click();
    const rowAfterReload1 = page1.locator('div[data-expense-id]:has-text("BugA Split Dinner")').first();
    await rowAfterReload1.waitFor({ state: 'visible', timeout: 5000 });
    const badgeAfterReload1 = (await rowAfterReload1.locator('button[aria-label^="Split with friends"]').innerText().catch(() => '')) || '';

    record(
      '1_bugA_create_split_and_reload_persists',
      afterCreate.sg === 1 &&
        afterCreate.shares === 2 &&
        afterCreate.len === 1 &&
        afterCreate.txActive === false &&
        afterCreate.badgeText.includes('2 people') &&
        badgeAfterReload1.includes('2 people'),
      `immediate="${afterCreate.badgeText}" sg=${afterCreate.sg} shares=${afterCreate.shares} len=${afterCreate.len} txActive=${afterCreate.txActive} afterReload="${badgeAfterReload1}"`
    );

    // Edit split (add Bob -> 3 people) + reload persistence check 2
    await rowAfterReload1.locator('button[aria-label^="Split with friends"]').click();
    await page1.locator('[role="dialog"] button[role="checkbox"]:has-text("Bob Nair")').waitFor({ state: 'visible', timeout: 5000 });
    await page1.locator('[role="dialog"] button[role="checkbox"]:has-text("Bob Nair")').click();
    await page1.locator('[role="dialog"] button:has-text("Update Split")').click();
    await delay(900);

    const badgeEditImm = (await rowAfterReload1.locator('button[aria-label^="Split with friends"]').innerText().catch(() => '')) || '';
    const txAfterEdit = await page1.evaluate(async () => (await (await (window as any).__SpendSense__.getDb()).isTransactionActive()).result);

    await page1.reload({ waitUntil: 'load' });
    await page1.waitForSelector('#root', { timeout: 15000 });
    await delay(900);
    await page1.locator('#nav-tab-expenses').click();
    const rowAfterReload2 = page1.locator('div[data-expense-id]:has-text("BugA Split Dinner")').first();
    await rowAfterReload2.waitFor({ state: 'visible', timeout: 5000 });
    const badgeAfterReload2 = (await rowAfterReload2.locator('button[aria-label^="Split with friends"]').innerText().catch(() => '')) || '';

    record(
      '2_bugA_edit_split_and_reload_persists',
      badgeEditImm.includes('3 people') && badgeAfterReload2.includes('3 people') && txAfterEdit === false,
      `immediate="${badgeEditImm}" afterReload="${badgeAfterReload2}" txActive=${txAfterEdit}`
    );

    // Focus trap, Portal/z-index, Escape order & Undo Split WITHOUT force
    await rowAfterReload2.locator('button[aria-label^="Split with friends"]').click();
    await page1.locator('[role="dialog"] button[aria-label="Undo Split"]').waitFor({ state: 'visible', timeout: 5000 });
    await page1.locator('[role="dialog"] button[aria-label="Undo Split"]').click();
    await page1.locator('[role="alertdialog"]').waitFor({ state: 'visible', timeout: 5000 });
    await delay(200);

    const portalInfo = await inspectTopConfirmDialog(page1);
    record(
      '3_bugB_confirm_dialog_portal_and_z_order',
      portalInfo.present && portalInfo.inBody && portalInfo.aboveSheet && portalInfo.hitInsideAlert && portalInfo.alertZ === 80 && portalInfo.sheetZ === 70,
      JSON.stringify(portalInfo)
    );

    // Focus trap test inside [role="alertdialog"]
    let focusEscaped = false;
    for (let i = 0; i < 4; i++) {
      await page1.keyboard.press('Tab');
      const inside = await page1.evaluate(() => {
        const a = document.querySelector('[role="alertdialog"]');
        return Boolean(a && a.contains(document.activeElement));
      });
      if (!inside) focusEscaped = true;
    }
    for (let i = 0; i < 4; i++) {
      await page1.keyboard.press('Shift+Tab');
      const inside = await page1.evaluate(() => {
        const a = document.querySelector('[role="alertdialog"]');
        return Boolean(a && a.contains(document.activeElement));
      });
      if (!inside) focusEscaped = true;
    }

    // Press Escape -> MUST close ONLY [role="alertdialog"], leaving [role="dialog"] (SplitBillSheet) OPEN!
    await page1.keyboard.press('Escape');
    await page1.locator('[role="alertdialog"]').waitFor({ state: 'detached', timeout: 2500 }).catch(() => {});
    const afterEscape = await page1.evaluate(() => ({
      alertCount: document.querySelectorAll('[role="alertdialog"]').length,
      sheetCount: document.querySelectorAll('[data-sheet-root="true"]').length,
    }));

    record(
      '4_bugB_focus_trap_and_escape_closes_dialog_only',
      !focusEscaped && afterEscape.alertCount === 0 && afterEscape.sheetCount === 1,
      `focusEscaped=${focusEscaped} alertAfterEsc=${afterEscape.alertCount} sheetAfterEsc=${afterEscape.sheetCount}`
    );

    // Trigger Undo Split again & click "Undo Split" confirm WITHOUT force -> reload and verify 0 rows
    await page1.locator('[role="dialog"] button[aria-label="Undo Split"]').click();
    await page1.locator('[role="alertdialog"] button:has-text("Undo Split")').waitFor({ state: 'visible', timeout: 4000 });
    await page1.locator('[role="alertdialog"] button:has-text("Undo Split")').click(); // NO force!
    await delay(800);

    const badgeAfterUndo = await rowAfterReload2.locator('button[aria-label^="Split with friends"]').count();
    await page1.reload({ waitUntil: 'load' });
    await page1.waitForSelector('#root', { timeout: 15000 });
    await delay(900);
    const dbAfterUndoReload = await page1.evaluate(async () => {
      const db = await (window as any).__SpendSense__.getDb();
      const sg = await db.query('SELECT COUNT(*) as c FROM split_groups;');
      const len = await db.query('SELECT COUNT(*) as c FROM lendings;');
      const tx = await db.isTransactionActive();
      return {
        sg: Number(sg.values?.[0]?.c ?? 0),
        len: Number(len.values?.[0]?.c ?? 0),
        txActive: tx.result,
      };
    });
    record(
      '5_bugA_undo_split_no_force_and_reload_clean',
      badgeAfterUndo === 0 && dbAfterUndoReload.sg === 0 && dbAfterUndoReload.len === 0 && dbAfterUndoReload.txActive === false,
      `badgeAfterUndo=${badgeAfterUndo} afterReload=${JSON.stringify(dbAfterUndoReload)}`
    );
    await page1.context().close();

    // =========================================================================
    // PART B: ALL OTHER ConfirmDialogs INSIDE BottomSheets (DARK & LIGHT, NO force)
    // =========================================================================
    const page2 = await freshPage(browser, 'dark');
    page2.on('pageerror', (e) => pageErrors.push(`p2: ${e.message}`));
    await page2.goto(BASE_URL, { waitUntil: 'load' });
    await page2.waitForSelector('#root', { timeout: 15000 });
    await delay(900);

    // Seed borrower, lending, payment, reminder_log, extra account, goal
    await page2.evaluate(async () => {
      const ss = (window as any).__SpendSense__;
      ss?.closeIntegrityAlert?.();
      const db = await ss.getDb();
      const now = Date.now();
      for (const t of ['split_shares', 'split_groups', 'receipts', 'expenses', 'payments', 'lendings', 'borrowers', 'goals']) {
        await db.run(`DELETE FROM ${t};`).catch(() => {});
      }
      await db.run('DELETE FROM reminder_log;').catch(() => {});
      await db.run(
        "INSERT OR REPLACE INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at) VALUES ('acc_main', 'Main Bank', 'bank', 50000, '₹', 1, ?, ?);",
        [now, now]
      );
      await db.run(
        "INSERT OR REPLACE INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at) VALUES ('acc_extra', 'Extra Cash', 'cash', 3000, '₹', 0, ?, ?);",
        [now, now]
      );
      await db.run(
        "INSERT OR REPLACE INTO borrowers (id, name, phone, created_at, updated_at) VALUES ('bor_alice', 'Alice Verma', '+91 98111 11111', ?, ?);",
        [now, now]
      );
      await db.run(
        "INSERT OR REPLACE INTO lendings (id, borrower_id, amount, type, note, status, created_at, updated_at) VALUES ('len_p2', 'bor_alice', 1000, 'lent', 'Loan Delete Test', 'pending', ?, ?);",
        [now, now]
      );
      await db.run(
        "INSERT OR REPLACE INTO payments (id, lending_id, amount, payment_date, note, created_at) VALUES ('pay_p2', 'len_p2', 250, ?, 'Partial test', ?);",
        [now, now]
      );
      await db.run(
        "INSERT OR REPLACE INTO goals (id, name, target_amount, current_amount, deadline, color, icon, status, created_at) VALUES ('goal_p2', 'Emergency Fund', 10000, 2000, NULL, '#4f46e5', 'shield', 'active', ?);",
        [now]
      );
      ss.dataEvents.emit('accounts:changed', {});
      ss.dataEvents.emit('lendings:changed', {});
      ss.dataEvents.emit('payments:changed', {});
      ss.dataEvents.emit('goals:changed', {});
    });

    // 6. PaymentHistory Delete Payment + LendingFormSheet BottomSheet Delete Loan (NO force)
    await page2.locator('#nav-tab-lend').click();
    await delay(400);
    await page2.locator('button[aria-label="Payment History"]').first().click();
    await page2.locator('button[aria-label^="Delete payment"]').first().click();
    await page2.locator('[role="alertdialog"] button:has-text("Delete")').waitFor({ state: 'visible', timeout: 4000 });
    await page2.locator('[role="alertdialog"] button:has-text("Delete")').click();
    await delay(600);
    const payLeft = await page2.evaluate(async () => {
      const db = await (window as any).__SpendSense__.getDb();
      const r = await db.query('SELECT COUNT(*) as c FROM payments;');
      return Number(r.values?.[0]?.c ?? 0);
    });
    record('6_bugB_payment_history_delete_no_force', payLeft === 0, `paymentsRemaining=${payLeft}`);

    await page2.locator('button[aria-label^="Actions for "]').first().click();
    await page2.locator('[role="menu"] [role="menuitem"]:has-text("Edit")').waitFor({ state: 'visible', timeout: 4000 });
    await page2.locator('[role="menu"] [role="menuitem"]:has-text("Edit")').click();
    await page2.locator('[data-sheet-root="true"] button:has-text("Delete Loan")').waitFor({ state: 'visible', timeout: 4000 });
    await page2.locator('[data-sheet-root="true"] button:has-text("Delete Loan")').click();
    await page2.locator('[role="alertdialog"]').waitFor({ state: 'visible', timeout: 4000 });
    const loanPortal = await inspectTopConfirmDialog(page2);
    await page2.locator('[role="alertdialog"] button:has-text("Delete")').click();
    await delay(600);
    const lenLeft = await page2.evaluate(async () => {
      const db = await (window as any).__SpendSense__.getDb();
      const r = await db.query('SELECT COUNT(*) as c FROM lendings;');
      return Number(r.values?.[0]?.c ?? 0);
    });
    record(
      '7_bugB_lending_sheet_delete_loan_no_force_dark',
      loanPortal.aboveSheet && loanPortal.hitInsideAlert && lenLeft === 0,
      `portal=${JSON.stringify(loanPortal)} lendingsRemaining=${lenLeft}`
    );

    // 8. Summary -> GoalCard Delete Goal ConfirmDialog (NO force)
    await page2.locator('#nav-tab-summary').click();
    await delay(400);
    await page2.locator('button[title="Delete Emergency Fund"]').first().click();
    await page2.locator('[role="alertdialog"] button:has-text("Delete Goal")').waitFor({ state: 'visible', timeout: 4000 });
    await page2.locator('[role="alertdialog"] button:has-text("Delete Goal")').click();
    await delay(600);
    const goalsLeft = await page2.evaluate(async () => {
      const db = await (window as any).__SpendSense__.getDb();
      const r = await db.query('SELECT COUNT(*) as c FROM goals;');
      return Number(r.values?.[0]?.c ?? 0);
    });
    record('8_bugB_goal_card_delete_no_force', goalsLeft === 0, `goalsRemaining=${goalsLeft}`);

    // 9. Settings BottomSheet -> Data & Backups BottomSheet -> BackupsList Restore & Delete Snapshot (NO force)
    await page2.locator('#nav-tab-home').click();
    await delay(300);
    await page2.locator('button[aria-label="Settings"]').first().click();
    await page2.locator('[role="button"]:has-text("Backups, Export & Restore")').first().waitFor({ state: 'visible', timeout: 5000 });
    await page2.locator('[role="button"]:has-text("Backups, Export & Restore")').first().click();
    await page2.getByRole('button', { name: 'Backup Now', exact: true }).waitFor({ state: 'visible', timeout: 5000 });
    await page2.getByRole('button', { name: 'Backup Now', exact: true }).click();
    await delay(1000);

    await page2.locator('button[title="Restore this backup"]').first().waitFor({ state: 'visible', timeout: 5000 });
    await page2.locator('button[title="Restore this backup"]').first().click();
    await page2.locator('[role="alertdialog"] button:has-text("Restore Backup")').waitFor({ state: 'visible', timeout: 4000 });
    const restorePortal = await inspectTopConfirmDialog(page2);
    // Test Escape closes ONLY Restore Backup dialog, leaving Data & Backups BottomSheet open!
    await page2.keyboard.press('Escape');
    await page2.locator('[role="alertdialog"]').waitFor({ state: 'detached', timeout: 2500 }).catch(() => {});
    const afterRestoreEsc = await page2.evaluate(() => ({
      alerts: document.querySelectorAll('[role="alertdialog"]').length,
      sheets: document.querySelectorAll('[data-sheet-root="true"]').length,
      settingsPages: document.querySelectorAll('[data-settings-page="true"]').length,
    }));
    await page2.locator('button[title="Restore this backup"]').first().click();
    await page2.locator('[role="alertdialog"] button:has-text("Restore Backup")').waitFor({ state: 'visible', timeout: 4000 });
    await page2.locator('[role="alertdialog"] button:has-text("Restore Backup")').click(); // NO force!
    await delay(900);

    const backupsBeforeDelete = await page2.evaluate(async () => {
      const db = await (window as any).__SpendSense__.getDb();
      const r = await db.query('SELECT COUNT(*) as c FROM backups;');
      return Number(r.values?.[0]?.c ?? 0);
    });

    await page2.locator('button[title="Delete backup snapshot"]').first().click();
    await page2.locator('[role="alertdialog"] button:has-text("Delete")').waitFor({ state: 'visible', timeout: 4000 });
    await page2.locator('[role="alertdialog"] button:has-text("Delete")').click(); // NO force!
    await delay(600);
    const backupsLeft = await page2.evaluate(async () => {
      const db = await (window as any).__SpendSense__.getDb();
      const r = await db.query('SELECT COUNT(*) as c FROM backups;');
      return Number(r.values?.[0]?.c ?? 0);
    });
    record(
      '9_bugB_settings_backups_restore_and_delete_no_force_dark',
      restorePortal.aboveSheet &&
        restorePortal.hitInsideAlert &&
        afterRestoreEsc.alerts === 0 &&
        afterRestoreEsc.sheets === 1 &&
        afterRestoreEsc.settingsPages === 1 &&
        backupsBeforeDelete >= 1 &&
        backupsLeft === backupsBeforeDelete - 1,
      `portal=${JSON.stringify(restorePortal)} esc=${JSON.stringify(afterRestoreEsc)} backups=${backupsBeforeDelete}->${backupsLeft}`
    );

    // Close Data & Backups BottomSheet to return to Settings
    await page2.locator('[data-sheet-root="true"]').last().locator('button[aria-label="Close sheet"]').click();
    await delay(400);

    // 10. Settings -> Delete Account? + ReminderLogModal Clear History? + Reset All Data? (NO force)
    await page2.locator('button[aria-label="Delete Extra Cash account"]').first().click();
    await page2.locator('[role="alertdialog"] button:has-text("Delete")').waitFor({ state: 'visible', timeout: 4000 });
    await page2.locator('[role="alertdialog"] button:has-text("Delete")').click(); // NO force!
    await delay(600);
    const extraAccLeft = await page2.evaluate(async () => {
      const db = await (window as any).__SpendSense__.getDb();
      const r = await db.query("SELECT COUNT(*) as c FROM accounts WHERE id = 'acc_extra';");
      return Number(r.values?.[0]?.c ?? 0);
    });

    // ReminderLogModal History -> seed 1 reminder_log row & Clear History?
    await page2.evaluate(async () => {
      const db = await (window as any).__SpendSense__.getDb();
      await db.execute(
        'CREATE TABLE IF NOT EXISTS reminder_log (id TEXT PRIMARY KEY, lending_id TEXT NOT NULL, sent_at INTEGER NOT NULL, status TEXT NOT NULL, message TEXT);'
      );
      await db.run(
        "INSERT OR REPLACE INTO reminder_log (id, lending_id, sent_at, status, message) VALUES ('rlog_p2', 'len_p2', ?, 'sent', 'Ping');",
        [Date.now()]
      );
    });
    await page2.locator('button:has-text("History")').first().click();
    await page2.locator('button:has-text("Clear History")').first().waitFor({ state: 'visible', timeout: 4000 });
    await page2.locator('button:has-text("Clear History")').first().click();
    await page2.locator('[role="alertdialog"] button:has-text("Clear History")').waitFor({ state: 'visible', timeout: 4000 });
    const remPortal = await inspectTopConfirmDialog(page2);
    await page2.locator('[role="alertdialog"] button:has-text("Clear History")').click(); // NO force!
    await delay(500);
    const logsLeft = await page2.evaluate(async () => {
      const db = await (window as any).__SpendSense__.getDb();
      const r = await db.query('SELECT COUNT(*) as c FROM reminder_log;');
      return Number(r.values?.[0]?.c ?? 0);
    });
    // Close ReminderLogModal
    await page2.locator('[data-sheet-root="true"]').last().locator('button[aria-label="Close sheet"]').click();
    await delay(300);

    // Reset All Data?
    await page2.locator('button:has-text("Reset All Data")').first().click();
    await page2.locator('[role="alertdialog"] button:has-text("Reset")').waitFor({ state: 'visible', timeout: 4000 });
    const resetPortal = await inspectTopConfirmDialog(page2);
    await page2.locator('[role="alertdialog"] button:has-text("Reset")').click(); // NO force!
    await delay(800);

    const postReset = await page2.evaluate(async () => {
      const db = await (window as any).__SpendSense__.getDb();
      const exp = await db.query('SELECT COUNT(*) as c FROM expenses;');
      return { expenses: Number(exp.values?.[0]?.c ?? 0) };
    });

    record(
      '10_bugB_settings_delete_account_reminder_clear_reset_all_no_force',
      extraAccLeft === 0 && remPortal.aboveSheet && logsLeft === 0 && resetPortal.aboveSheet && postReset.expenses === 0 && pageErrors.length === 0,
      `extraAccLeft=${extraAccLeft} logsLeft=${logsLeft} resetPortalAbove=${resetPortal.aboveSheet} expensesAfterReset=${postReset.expenses} pageErrors=${pageErrors.length}`
    );

    await page2.context().close();
  } finally {
    if (browser) await browser.close();
    if (server) await new Promise<void>((r) => server!.httpServer.close(() => r()));
  }

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;
  console.log(`\n=== SUMMARY: ${passed} PASSED, ${failed} FAILED (TOTAL: ${results.length}) ===`);
  if (pageErrors.length > 0) console.log('PAGE ERRORS:', pageErrors);
  if (failed > 0 || pageErrors.length > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
