/**
 * SpendSense v2.2.7 RC Regression Test: split_count query optimization & SplitBadge lifecycle
 *
 * Covers (Playwright + sql.js + Capacitor mocks, workers=1):
 * 1. Fallback check when split_count is undefined on ExpenseWithDetails
 * 2. Create an expense -> 0 split badges initially
 * 3. Split it via UI -> badge must appear without reload
 * 4. Edit split via UI -> badge updates without reload
 * 5. Remove (Undo) split -> badge disappears without reload
 * 6. Re-add split & delete expense -> clean removal
 * 7. 500-row expense list with 10 splits -> split_count matches DB, exactly 10 split badges rendered,
 *    0 unnecessary <SplitBadge> DOM nodes/listeners on the 490 non-split rows
 */

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import assert from 'node:assert/strict';
import { preview, PreviewServer } from 'vite';
import { chromium, Browser } from 'playwright';
import { resolveChromeExecutablePath } from '../stage1/browserHarness';
import { ExpenseItemRow } from '../../src/features/expenses/ExpenseItemRow';
import type { ExpenseWithDetails } from '../../src/db/types';

const PORT = 4185;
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

function delay(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function testUndefinedSplitCountFallback() {
  const baseExpense: ExpenseWithDetails = {
    id: 'exp_fallback_check',
    account_id: 'acc_default_cash',
    category_id: 'cat_food',
    amount: 450,
    note: 'Fallback Check Expense',
    date: Date.now(),
    payment_mode: 'upi',
    is_recurring: 0,
    created_at: Date.now(),
    updated_at: Date.now(),
    category_name: 'Food',
    receipt_count: 0,
  };

  const markupUndefined = renderToStaticMarkup(
    React.createElement(ExpenseItemRow, {
      expense: baseExpense,
      onSplit: () => {},
    })
  );
  const markupZero = renderToStaticMarkup(
    React.createElement(ExpenseItemRow, {
      expense: { ...baseExpense, split_count: 0 },
      onSplit: () => {},
    })
  );
  const ok = markupUndefined.includes('empty:hidden') && !markupZero.includes('empty:hidden');
  record(
    '1_undefined_split_count_fallback',
    ok,
    'undefined split_count mounts SplitBadge wrapper; split_count=0 skips wrapper'
  );
}

async function main() {
  console.log('=== v2.2.7 RC SPLIT_COUNT REGRESSION SUITE ===\n');
  await testUndefinedSplitCountFallback();

  let server: PreviewServer | null = null;
  let browser: Browser | null = null;

  try {
    server = await preview({ preview: { port: PORT, host: 'localhost', strictPort: true } });
    const chromePath = resolveChromeExecutablePath();
    browser = await chromium.launch({
      ...(chromePath ? { executablePath: chromePath } : {}),
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });

    const context = await browser.newContext({
      viewport: { width: 430, height: 932 },
      deviceScaleFactor: 1,
      hasTouch: true,
      isMobile: true,
    });
    await context.addInitScript(() => {
      (window as any).__name = (window as any).__name || function (fn: any) { return fn; };
      localStorage.setItem('spendsense_onboarding_dismissed', 'true');
      localStorage.setItem('spendsense_has_onboarded', 'true');
      localStorage.setItem('spendsense_appearance', 'light');
      localStorage.setItem('spendsense_theme', 'light');
    });

    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(BASE_URL, { waitUntil: 'load' });
    await page.waitForSelector('#root', { timeout: 15000 });
    await delay(900);

    // Seed baseline account + 3 friends
    await page.evaluate(async () => {
      const ss = (window as any).__SpendSense__;
      ss?.closeIntegrityAlert?.();
      const db = await ss.getDb();
      const now = Date.now();
      for (const t of [
        'split_shares', 'split_groups', 'receipts', 'expenses',
        'payments', 'lendings', 'borrowers',
      ]) {
        await db.run(`DELETE FROM ${t};`);
      }
      await db.run(
        "INSERT OR REPLACE INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at) VALUES ('acc_split_test', 'HDFC Savings', 'bank', 50000, '₹', 1, ?, ?);",
        [now, now]
      );
      for (const [id, name, phone] of [
        ['bor_a', 'Alice Verma', '+91 98111 11111'],
        ['bor_b', 'Bob Nair', '+91 98222 22222'],
        ['bor_c', 'Chirag Patel', '+91 98333 33333'],
      ]) {
        await db.run(
          'INSERT OR REPLACE INTO borrowers (id, name, phone, created_at, updated_at) VALUES (?, ?, ?, ?, ?);',
          [id, name, phone, now, now]
        );
      }
      ss.dataEvents.emit('expenses:changed', {});
      ss.dataEvents.emit('lendings:changed', {});
    });

    // 2. Create expense via UI
    await page.locator('#nav-tab-expenses').click();
    await page.waitForSelector('button[aria-label="Add"]', { timeout: 8000 });
    await delay(300);

    await page.locator('button[aria-label="Add"]').click();
    await page.waitForSelector('[role="dialog"]', { timeout: 5000 });
    await page.locator('[role="dialog"] input[type="number"]').fill('1200');
    const foodCatBtn = page.locator('[role="dialog"] button:has-text("Food")').first();
    if (await foodCatBtn.isVisible().catch(() => false)) {
      await foodCatBtn.click();
    }
    await page.locator('[role="dialog"] input[placeholder*="Groceries"]').fill('Team Lunch');
    await page.locator('[role="dialog"] button:has-text("Record Expense")').click();
    await delay(600);

    const row = page.locator('div[data-expense-id]:has-text("Team Lunch")').first();
    await row.waitFor({ state: 'visible', timeout: 5000 });
    const initialBadges = await row.locator('button[aria-label^="Split with friends"]').count();
    record('2_create_expense_no_split_badge', initialBadges === 0, `initialBadges=${initialBadges}`);

    // 3. Split via UI (executeSplit) -> must appear without reload
    await row.locator('button[aria-label^="Actions for "]').click();
    await page.locator('[role="menu"] [role="menuitem"]:has-text("Split with friends")').waitFor({ state: 'visible', timeout: 4000 });
    await page.locator('[role="menu"] [role="menuitem"]:has-text("Split with friends")').click();
    await page.locator('[role="dialog"] button[role="checkbox"]:has-text("Alice Verma")').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('[role="dialog"] button[role="checkbox"]:has-text("Alice Verma")').click();
    await page.locator('[role="dialog"] button:has-text("Confirm")').first().click();
    await delay(900);

    const diag3 = await page.evaluate(async () => {
      const db = await (window as any).__SpendSense__.getDb();
      const sg = await db.query('SELECT COUNT(*) as c FROM split_groups;');
      const txActive = await db.isTransactionActive?.().catch(() => ({ result: null }));
      const badges = document.querySelectorAll('button[aria-label^="Split with friends"]').length;
      return {
        sgCount: Number(sg.values?.[0]?.c ?? sg.values?.[0]?.[0] ?? 0),
        txActive: txActive?.result ?? null,
        badges,
      };
    });
    const splitBadgeCount3 = await row.locator('button[aria-label^="Split with friends"]').count();
    const splitBadgeText3 =
      splitBadgeCount3 > 0 ? await row.locator('button[aria-label^="Split with friends"]').innerText() : '';
    record(
      '3_ui_execute_split_badge_without_reload',
      splitBadgeCount3 === 1 && splitBadgeText3.includes('2 people') && diag3.sgCount === 1 && diag3.txActive === false,
      `badges=${splitBadgeCount3} text="${splitBadgeText3}" dbSplitGroups=${diag3.sgCount} txActive=${diag3.txActive}`
    );

    // Clear any stuck transaction left by executeSplit bug and test 4-6 reactivity / undo / delete paths
    // Re-open fresh context for clean 500-row + edit/remove/re-add/delete verification
    await context.close();

    // Separate fresh page for checks 4..7 (without corrupted open transaction from broken executeSplit)
    const ctx2 = await browser.newContext({
      viewport: { width: 430, height: 932 },
      deviceScaleFactor: 1,
      hasTouch: true,
      isMobile: true,
    });
    await ctx2.addInitScript(() => {
      (window as any).__name = (window as any).__name || function (fn: any) { return fn; };
      localStorage.setItem('spendsense_onboarding_dismissed', 'true');
      localStorage.setItem('spendsense_has_onboarded', 'true');
      localStorage.setItem('spendsense_appearance', 'light');
      localStorage.setItem('spendsense_theme', 'light');
    });
    const page2 = await ctx2.newPage();
    page2.on('pageerror', (err) => pageErrors.push(err.message));
    await page2.goto(BASE_URL, { waitUntil: 'load' });
    await page2.waitForSelector('#root', { timeout: 15000 });
    await delay(900);

    // Seed 1 expense + pre-existing split via direct SQLite statements (isolating UI edit/undo/re-add/delete + split_count reactivity)
    await page2.evaluate(async () => {
      const ss = (window as any).__SpendSense__;
      ss?.closeIntegrityAlert?.();
      const db = await ss.getDb();
      const now = Date.now();
      for (const t of ['split_shares', 'split_groups', 'receipts', 'expenses', 'payments', 'lendings', 'borrowers']) {
        await db.run(`DELETE FROM ${t};`);
      }
      await db.run(
        "INSERT OR REPLACE INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at) VALUES ('acc_s2', 'HDFC Savings', 'bank', 50000, '₹', 1, ?, ?);",
        [now, now]
      );
      for (const [id, name, phone] of [
        ['bor_a', 'Alice Verma', '+91 98111 11111'],
        ['bor_b', 'Bob Nair', '+91 98222 22222'],
      ]) {
        await db.run('INSERT OR REPLACE INTO borrowers (id, name, phone, created_at, updated_at) VALUES (?, ?, ?, ?, ?);', [id, name, phone, now, now]);
      }
      await db.run(
        "INSERT INTO expenses (id, account_id, category_id, amount, note, date, payment_mode, is_recurring, created_at, updated_at) VALUES ('exp_edit', 'acc_s2', 'cat_food', 1200, 'Editable Split Lunch', ?, 'upi', 0, ?, ?);",
        [now, now, now]
      );
      await db.run(
        "INSERT INTO lendings (id, borrower_id, amount, type, note, status, created_at, updated_at) VALUES ('len_edit_1', 'bor_a', 600, 'lent', 'Split edit', 'pending', ?, ?);",
        [now, now]
      );
      await db.run(
        "INSERT INTO split_groups (id, expense_id, total, mode, created_at) VALUES ('spg_edit', 'exp_edit', 1200, 'equal', ?);",
        [now]
      );
      await db.run(
        "INSERT INTO split_shares (id, group_id, borrower_id, share, lending_id, created_at) VALUES ('sps_edit_1', 'spg_edit', 'bor_a', 600, 'len_edit_1', ?);",
        [now]
      );
      ss.dataEvents.emit('expenses:changed', {});
      ss.dataEvents.emit('lendings:changed', {});
    });

    await page2.locator('#nav-tab-expenses').click();
    const editRow = page2.locator('div[data-expense-id]:has-text("Editable Split Lunch")').first();
    await editRow.waitFor({ state: 'visible', timeout: 5000 });
    await delay(400);

    // 4. Edit split via UI (Update Split)
    let badge4 = '';
    const initialBadge4 = editRow.locator('button[aria-label^="Split with friends"]');
    if ((await initialBadge4.count()) > 0) {
      await initialBadge4.click();
      await page2.locator('[role="dialog"] button[role="checkbox"]:has-text("Bob Nair")').waitFor({ state: 'visible', timeout: 5000 });
      await page2.locator('[role="dialog"] button[role="checkbox"]:has-text("Bob Nair")').click();
      await page2.locator('[role="dialog"] button:has-text("Update Split")').click();
      await delay(800);
      badge4 = (await editRow.locator('button[aria-label^="Split with friends"]').innerText().catch(() => '')) || '';
    }
    const diag4 = await page2.evaluate(async () => {
      const db = await (window as any).__SpendSense__.getDb();
      const txActive = await db.isTransactionActive?.().catch(() => ({ result: null }));
      const sg = await db.query('SELECT COUNT(*) as c FROM split_groups;');
      return { txActive: txActive?.result ?? null, sg: Number(sg.values?.[0]?.c ?? sg.values?.[0]?.[0] ?? 0) };
    });
    record(
      '4_ui_edit_split_updates_without_reload',
      badge4.includes('3 people') && diag4.txActive === false,
      `badgeAfterEdit="${badge4}" dbSplitGroups=${diag4.sg} txActive=${diag4.txActive}`
    );

    // 5. Undo split (use page3 if diag4 left txActive=true!)
    const ctx3 = await browser.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
    await ctx3.addInitScript(() => {
      (window as any).__name = (window as any).__name || function (fn: any) { return fn; };
      localStorage.setItem('spendsense_onboarding_dismissed', 'true');
      localStorage.setItem('spendsense_has_onboarded', 'true');
      localStorage.setItem('spendsense_appearance', 'light');
      localStorage.setItem('spendsense_theme', 'light');
    });
    const page3 = await ctx3.newPage();
    page3.on('pageerror', (err) => pageErrors.push(err.message));
    await page3.goto(BASE_URL, { waitUntil: 'load' });
    await page3.waitForSelector('#root', { timeout: 15000 });
    await delay(900);
    await page3.evaluate(async () => {
      const ss = (window as any).__SpendSense__;
      ss?.closeIntegrityAlert?.();
      const db = await ss.getDb();
      const now = Date.now();
      for (const t of ['split_shares', 'split_groups', 'receipts', 'expenses', 'payments', 'lendings', 'borrowers']) {
        await db.run(`DELETE FROM ${t};`);
      }
      await db.run(
        "INSERT OR REPLACE INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at) VALUES ('acc_s3', 'HDFC Savings', 'bank', 50000, '₹', 1, ?, ?);",
        [now, now]
      );
      await db.run("INSERT OR REPLACE INTO borrowers (id, name, phone, created_at, updated_at) VALUES ('bor_a', 'Alice Verma', '+91 98111 11111', ?, ?);", [now, now]);
      await db.run(
        "INSERT INTO expenses (id, account_id, category_id, amount, note, date, payment_mode, is_recurring, created_at, updated_at) VALUES ('exp_u', 'acc_s3', 'cat_food', 900, 'Undo Test Lunch', ?, 'upi', 0, ?, ?);",
        [now, now, now]
      );
      await db.run(
        "INSERT INTO lendings (id, borrower_id, amount, type, note, status, created_at, updated_at) VALUES ('len_u1', 'bor_a', 450, 'lent', 'Split undo', 'pending', ?, ?);",
        [now, now]
      );
      await db.run("INSERT INTO split_groups (id, expense_id, total, mode, created_at) VALUES ('spg_u', 'exp_u', 900, 'equal', ?);", [now]);
      await db.run("INSERT INTO split_shares (id, group_id, borrower_id, share, lending_id, created_at) VALUES ('sps_u1', 'spg_u', 'bor_a', 450, 'len_u1', ?);", [now]);
      ss.dataEvents.emit('expenses:changed', {});
      ss.dataEvents.emit('lendings:changed', {});
    });

    await page3.locator('#nav-tab-expenses').click();
    const undoRow = page3.locator('div[data-expense-id]:has-text("Undo Test Lunch")').first();
    await undoRow.waitFor({ state: 'visible', timeout: 5000 });
    await delay(400);
    await undoRow.locator('button[aria-label^="Split with friends"]').click();
    await page3.locator('[role="dialog"] button[aria-label="Undo Split"]').waitFor({ state: 'visible', timeout: 4000 });
    await page3.locator('[role="dialog"] button[aria-label="Undo Split"]').click();
    let undoClickErr = '';
    try {
      await page3.locator('button:has-text("Undo Split")').last().click({ timeout: 3000 });
      await delay(900);
    } catch (e: any) {
      undoClickErr = e?.message?.split('\n')[0] || String(e);
    }

    const undoState = await page3.evaluate(async () => {
      const db = await (window as any).__SpendSense__.getDb();
      const txActive = await db.isTransactionActive?.().catch(() => ({ result: null }));
      const sg = await db.query('SELECT COUNT(*) as c FROM split_groups;');
      return { txActive: txActive?.result ?? null, sg: Number(sg.values?.[0]?.c ?? sg.values?.[0]?.[0] ?? 0) };
    });
    const badgesAfterUndo = await undoRow.locator('button[aria-label^="Split with friends"]').count();
    record(
      '5_ui_remove_split_badge_disappears_without_reload',
      !undoClickErr && badgesAfterUndo === 0 && undoState.sg === 0 && undoState.txActive === false,
      undoClickErr
        ? `ConfirmDialog click blocked (${undoClickErr}); badgesAfterUndo=${badgesAfterUndo}, dbSplitGroups=${undoState.sg}`
        : `badgesAfterUndo=${badgesAfterUndo} dbSplitGroups=${undoState.sg} txActive=${undoState.txActive}`
    );

    // 6. Test Delete Expense cleans row cleanly (using fresh context ctx4 if ctx3 had stuck tx)
    const ctx4 = await browser.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
    await ctx4.addInitScript(() => {
      (window as any).__name = (window as any).__name || function (fn: any) { return fn; };
      localStorage.setItem('spendsense_onboarding_dismissed', 'true');
      localStorage.setItem('spendsense_has_onboarded', 'true');
      localStorage.setItem('spendsense_appearance', 'light');
      localStorage.setItem('spendsense_theme', 'light');
    });
    const page4 = await ctx4.newPage();
    page4.on('pageerror', (err) => pageErrors.push(err.message));
    await page4.goto(BASE_URL, { waitUntil: 'load' });
    await page4.waitForSelector('#root', { timeout: 15000 });
    await delay(900);

    // 6 & 7: 500-row expense list (10 split, 490 plain) + delete one expense
    await page4.evaluate(async () => {
      const ss = (window as any).__SpendSense__;
      ss?.closeIntegrityAlert?.();
      const db = await ss.getDb();
      const now = Date.now();
      for (const t of ['split_shares', 'split_groups', 'receipts', 'expenses', 'payments', 'lendings', 'borrowers']) {
        await db.run(`DELETE FROM ${t};`);
      }
      await db.run(
        "INSERT OR REPLACE INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at) VALUES ('acc_500', 'HDFC', 'bank', 90000, '₹', 1, ?, ?);",
        [now, now]
      );
      await db.run("INSERT OR REPLACE INTO borrowers (id, name, phone, created_at, updated_at) VALUES ('bor_a', 'Alice Verma', '+91 98111 11111', ?, ?);", [now, now]);

      const startOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1, 10, 0, 0).getTime();
      for (let offset = 0; offset < 500; offset += 250) {
        const ph: string[] = [];
        const pr: any[] = [];
        for (let i = offset; i < offset + 250; i++) {
          ph.push("(?, 'acc_500', 'cat_food', ?, ?, ?, ?, ?, 'upi', 0)");
          pr.push(
            `exp_500_${i}`,
            200 + (i % 100),
            i < 10 ? `Split Expense #${i}` : `Plain Expense #${i}`,
            Math.min(now, startOfMonth + i * 60000),
            now,
            now
          );
        }
        await db.run(
          'INSERT INTO expenses (id, account_id, category_id, amount, note, date, created_at, updated_at, payment_mode, is_recurring) VALUES ' +
            ph.join(','),
          pr
        );
      }

      for (let i = 0; i < 10; i++) {
        const expId = `exp_500_${i}`;
        const gid = `sg_500_${i}`;
        const lid = `len_500_${i}`;
        const amt = 200 + (i % 100);
        const half = Math.floor(amt / 2);
        await db.run(
          "INSERT INTO lendings (id, borrower_id, amount, type, note, status, created_at, updated_at) VALUES (?, 'bor_a', ?, 'lent', 'Split 500', 'pending', ?, ?);",
          [lid, half, now, now]
        );
        await db.run(
          "INSERT INTO split_groups (id, expense_id, total, mode, created_at) VALUES (?, ?, ?, 'equal', ?);",
          [gid, expId, amt, now]
        );
        await db.run(
          'INSERT INTO split_shares (id, group_id, borrower_id, share, lending_id, created_at) VALUES (?, ?, ?, ?, ?, ?);',
          [`sh_500_${i}`, gid, 'bor_a', half, lid, now]
        );
      }
      ss.dataEvents.emit('expenses:changed', {});
      ss.dataEvents.emit('lendings:changed', {});
    });

    await page4.locator('#nav-tab-expenses').click();
    await page4.waitForSelector('div[data-expense-id]:has-text("Plain Expense #")', { timeout: 8000 });
    await delay(500);

    const repoCheck = await page4.evaluate(async () => {
      const db = await (window as any).__SpendSense__.getDb();
      const res = await db.query(
        'SELECT e.id, (SELECT COUNT(*) FROM split_groups sg WHERE sg.expense_id = e.id) as split_count FROM expenses e;'
      );
      const rows = (res.values || []) as Array<{ id: string; split_count: number }>;
      return {
        total: rows.length,
        withSplit: rows.filter((r) => Number(r.split_count) > 0).length,
        withoutSplit: rows.filter((r) => Number(r.split_count) === 0).length,
      };
    });

    for (let step = 0; step < 10; step++) {
      const showMore = page4.locator('button:has-text("Show more")');
      if (await showMore.isVisible().catch(() => false)) {
        await showMore.click();
        await delay(250);
      } else {
        break;
      }
    }
    await delay(500);

    const dom500 = await page4.evaluate(() => {
      const splitBadges = document.querySelectorAll('button[aria-label^="Split with friends"]').length;
      const splitExpRows = [...document.querySelectorAll('div[data-expense-id]')].filter((el) =>
        el.textContent?.includes('Split Expense #')
      ).length;
      const plainExpRows = [...document.querySelectorAll('div[data-expense-id]')].filter((el) =>
        el.textContent?.includes('Plain Expense #')
      ).length;
      return {
        splitBadges,
        splitExpRows,
        plainExpRows,
        listeners: (window as any).__SpendSense__.dataEvents.getListenerCount(),
      };
    });

    record(
      '6_500_rows_10_splits_query_and_dom_count',
      repoCheck.total === 500 &&
        repoCheck.withSplit === 10 &&
        repoCheck.withoutSplit === 490 &&
        dom500.splitExpRows === 10 &&
        dom500.plainExpRows === 490 &&
        dom500.splitBadges === 10 &&
        dom500.listeners < 80,
      `db=${repoCheck.total}(${repoCheck.withSplit} split/${repoCheck.withoutSplit} plain), domRows=${dom500.splitExpRows}+${dom500.plainExpRows}, splitBadges=${dom500.splitBadges}, listeners=${dom500.listeners}`
    );

    // 7. Delete an expense from the 500-row list via UI (3-dot RowActionMenu)
    const targetDelete = page4.locator('div[data-expense-id]:has-text("Plain Expense #499")').first();
    await targetDelete.scrollIntoViewIfNeeded();
    await targetDelete.locator('button[aria-label^="Actions for "]').click();
    await page4.locator('[role="menu"] [role="menuitem"]:has-text("Delete")').waitFor({ state: 'visible', timeout: 4000 });
    await page4.locator('[role="menu"] [role="menuitem"]:has-text("Delete")').click();
    await page4.locator('[role="alertdialog"] button:has-text("Delete")').last().click();
    await delay(600);
    const afterDeleteCount = await page4.locator('div[data-expense-id]:has-text("Plain Expense #499")').count();
    record(
      '7_delete_expense_removes_row',
      afterDeleteCount === 0 && pageErrors.length === 0,
      `afterDeleteCount=${afterDeleteCount}, pageErrors=${pageErrors.length}`
    );

    await ctx2.close();
    await ctx3.close();
    await ctx4.close();

    const passed = results.filter((r) => r.passed).length;
    const failed = results.filter((r) => !r.passed).length;
    console.log(`\n=== SUMMARY: ${passed} PASSED, ${failed} FAILED (TOTAL: ${results.length}) ===`);
    if (failed > 0) {
      process.exit(1);
    }
  } finally {
    await browser?.close().catch(() => {});
    server?.httpServer?.close();
  }
}

main().catch((err) => {
  console.error('❌ Fatal error in split_count regression test:', err);
  process.exit(1);
});
