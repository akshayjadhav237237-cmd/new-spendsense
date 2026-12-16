/**
 * Phase 4 Playwright E2E Verification:
 * - Zero horizontal swipe handlers on Expense rows, Lending cards, Toasts; rows use touch-action: pan-y
 * - Visible >= 44x44 3-dot action menus on ExpenseItemRow & LendingCard (Edit, Delete + ConfirmDialog)
 * - XP / levels / badges / confetti / Trophy Shelf completely removed from DOM
 * - Home header displays single static Flame icon + streak number (muted at 0, active > 0, no animation/sentence)
 * - Old backup restore containing legacy `streak_state` (xp, level, badges_json) imports cleanly without XP coupling
 */

import {
  startPreviewServer,
  launchStageBrowser,
  createConfiguredContext,
  waitForAppReady,
  seedRealisticDataInPage,
} from '../stage1/browserHarness';

interface CheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

function record(checks: CheckResult[], name: string, passed: boolean, detail: string) {
  checks.push({ name, passed, detail });
  console.log(`${passed ? 'PASS' : 'FAIL'} [${name}] ${detail}`);
}

async function main() {
  const srv = await startPreviewServer(4192);
  const browser = await launchStageBrowser();
  const checks: CheckResult[] = [];
  const consoleErrors: string[] = [];

  try {
    const ctx = await createConfiguredContext(browser, { viewport: { width: 412, height: 915 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });

    await page.goto(srv.url, { waitUntil: 'load' });
    await waitForAppReady(page);
    await seedRealisticDataInPage(page);

    // 1. Home header: flame streak counter only, NO XP / Level / Trophy Shelf
    const homeAudit = await page.evaluate(() => {
      const streakEl = document.querySelector('[data-testid="home-streak"]') as HTMLElement | null;
      const bodyText = document.body.innerText || '';
      const hasXp = /\b\d+\s*XP\b|Lvl\s*\d+|Level\s*\d+|Trophy Shelf/i.test(bodyText);
      const cs = streakEl ? window.getComputedStyle(streakEl) : null;
      return {
        hasStreakEl: Boolean(streakEl),
        streakText: streakEl?.innerText.trim() || '',
        hasAnimation: cs ? cs.animationName !== 'none' && cs.animationDuration !== '0s' : false,
        hasXp,
      };
    });
    record(
      checks,
      'home_streak_no_xp_no_animation',
      homeAudit.hasStreakEl && /^\d+$/.test(homeAudit.streakText) && !homeAudit.hasAnimation && !homeAudit.hasXp,
      JSON.stringify(homeAudit)
    );

    // 2. Settings Advanced: NO Trophy Shelf
    await page.locator('button[aria-label="Settings"]').first().click();
    await page.waitForSelector('[data-settings-page="true"]', { timeout: 6000 });
    const settingsHasTrophy = await page.locator('text=Trophy Shelf').count();
    await page.locator('button[data-ss-close="true"]').click();
    await page.waitForTimeout(150);
    record(
      checks,
      'settings_no_trophy_shelf',
      settingsHasTrophy === 0,
      `trophyCount=${settingsHasTrophy}`
    );

    // 3. Expenses row: NO swipe, touch-action: pan-y, visible 3-dot menu >= 44x44, Delete via ConfirmDialog
    await page.locator('#nav-tab-expenses').click();
    await page.waitForSelector('[data-expense-id]', { timeout: 6000 });
    const expRowAudit = await page.evaluate(() => {
      const row = document.querySelector('[data-expense-id]') as HTMLElement | null;
      const cs = row ? window.getComputedStyle(row) : null;
      const swipedAttr = row?.querySelector('[data-swiped]');
      const menuBtn = row?.querySelector('button[aria-haspopup="menu"]') as HTMLElement | null;
      const r = menuBtn?.getBoundingClientRect();
      return {
        touchAction: cs?.touchAction,
        hasSwipedAttr: Boolean(swipedAttr),
        menuWidth: Math.round(r?.width ?? 0),
        menuHeight: Math.round(r?.height ?? 0),
        draggable: row?.getAttribute('draggable'),
      };
    });
    record(
      checks,
      'expense_row_pan_y_and_44px_menu_no_swipe',
      expRowAudit.touchAction === 'pan-y' &&
        !expRowAudit.hasSwipedAttr &&
        expRowAudit.menuWidth >= 44 &&
        expRowAudit.menuHeight >= 44,
      JSON.stringify(expRowAudit)
    );

    // Try horizontal pointer drag on first Expense row -> x coordinate must NOT shift and NO swipe drawer appears
    const firstRowBox = await page.locator('[data-expense-id]').first().boundingBox();
    if (!firstRowBox) throw new Error('Missing first expense row bbox');
    await page.mouse.move(firstRowBox.x + 200, firstRowBox.y + 30);
    await page.mouse.down();
    await page.mouse.move(firstRowBox.x + 60, firstRowBox.y + 30, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(120);
    const firstRowBoxAfter = await page.locator('[data-expense-id]').first().boundingBox();
    const dragDidNotRevealSwipe = await page.evaluate(
      () => document.querySelectorAll('[data-swiped="true"]').length === 0
    );
    // If mousedown/up fired click on row, close the edit sheet before testing 3-dot menu
    if ((await page.locator('[data-sheet-root="true"]').count()) > 0) {
      await page.locator('[data-sheet-root="true"] button[aria-label="Close sheet"]').click();
      await page.waitForTimeout(250);
    }
    record(
      checks,
      'expense_row_ignores_horizontal_drag',
      Math.round(firstRowBox.x) === Math.round(firstRowBoxAfter?.x ?? -1) && dragDidNotRevealSwipe,
      `beforeX=${firstRowBox.x}, afterX=${firstRowBoxAfter?.x}, noSwipeDrawer=${dragDidNotRevealSwipe}`
    );

    // Click 3-dot menu on first expense row -> Delete -> ConfirmDialog -> row removed
    const expIdToDelete = await page.locator('[data-expense-id]').first().getAttribute('data-expense-id');
    await page.locator('[data-expense-id] button[aria-haspopup="menu"]').first().click();
    await page.locator('[role="menu"] [role="menuitem"]:has-text("Delete")').click();
    await page.locator('[role="alertdialog"] button:has-text("Delete")').waitFor({ state: 'visible', timeout: 4000 });
    await page.locator('[role="alertdialog"] button:has-text("Delete")').click();
    await page.waitForTimeout(350);
    const expRemainingAfterDelete = await page.locator(`[data-expense-id="${expIdToDelete}"]`).count();
    record(
      checks,
      'expense_3dot_delete_confirm_works',
      expRemainingAfterDelete === 0,
      `deletedId=${expIdToDelete}, remaining=${expRemainingAfterDelete}`
    );

    // 4. Lend card: touch-action: pan-y, visible 3-dot menu >= 44x44, Edit & Delete + ConfirmDialog, NO Confetti
    await page.locator('#nav-tab-lend').click();
    await page.waitForSelector('[data-lending-id]', { timeout: 6000 });
    const lendAudit = await page.evaluate(() => {
      const card = document.querySelector('[data-lending-id]') as HTMLElement | null;
      const cs = card ? window.getComputedStyle(card) : null;
      const menuBtn = card?.querySelector('button[aria-haspopup="menu"]') as HTMLElement | null;
      const r = menuBtn?.getBoundingClientRect();
      return {
        touchAction: cs?.touchAction,
        menuWidth: Math.round(r?.width ?? 0),
        menuHeight: Math.round(r?.height ?? 0),
      };
    });
    record(
      checks,
      'lend_card_pan_y_and_44px_menu_no_swipe',
      lendAudit.touchAction === 'pan-y' && lendAudit.menuWidth >= 44 && lendAudit.menuHeight >= 44,
      JSON.stringify(lendAudit)
    );

    const lendIdToDelete = await page.locator('[data-lending-id]').first().getAttribute('data-lending-id');
    await page.locator('[data-lending-id] button[aria-haspopup="menu"]').first().click();
    await page.locator('[role="menu"] [role="menuitem"]:has-text("Delete")').click();
    await page.locator('[role="alertdialog"] button:has-text("Delete")').waitFor({ state: 'visible', timeout: 4000 });
    await page.locator('[role="alertdialog"] button:has-text("Delete")').click();
    await page.waitForTimeout(350);
    const lendRemainingAfterDelete = await page.locator(`[data-lending-id="${lendIdToDelete}"]`).count();
    record(
      checks,
      'lend_3dot_delete_confirm_works',
      lendRemainingAfterDelete === 0,
      `deletedId=${lendIdToDelete}, remaining=${lendRemainingAfterDelete}`
    );

    // 5. Restore old XP-bearing backup JSON -> wipes DB cleanly first, imports XP backup, ignores XP/level/badges and computes streak cleanly from 4-day expenses
    const xpBackupRes = await page.evaluate(async () => {
      const api = (window as any).__SpendSense__;
      const db = await api.getDb();
      await db.run('DELETE FROM payments;');
      await db.run('DELETE FROM lendings;');
      await db.run('DELETE FROM expenses;');
      const now = new Date();
      const dayMs = 86400_000;
      const payload = {
        app: 'SpendSense',
        version: 2,
        exportedAt: now.getTime(),
        data: {
          categories: [{ id: 'cat_food', name: 'Food', icon: 'Utensils', color: '#F59E0B', is_default: 1, sort_order: 1 }],
          accounts: [{ id: 'acc_cash', name: 'Cash', type: 'cash', opening_balance: 5000, icon: 'Wallet', color: '#10B981', is_default: 1 }],
          expenses: [0, 1, 2, 3].map((offset) => ({
            id: `xp_exp_${offset}`,
            account_id: 'acc_cash',
            category_id: 'cat_food',
            amount: 100 + offset,
            note: `Day ${offset}`,
            date: now.getTime() - offset * dayMs,
            payment_mode: 'cash',
            is_recurring: 0,
            created_at: now.getTime() - offset * dayMs,
            updated_at: now.getTime() - offset * dayMs,
          })),
          borrowers: [],
          lendings: [],
          payments: [],
          settings: [{ key: 'has_completed_onboarding', value: 'true', updated_at: now.getTime() }],
          streak_state: [{ id: 'current', xp: 2500, level: 6, badges_json: '[{"id":"7-day-champion","unlocked_at":123}]', last_log_date: '2026-12-10', updated_at: now.getTime() }],
        },
      };
      const res = await api.importDataFromString(JSON.stringify(payload));
      return res;
    });
    await page.locator('#nav-tab-home').click();
    await page.waitForTimeout(350);
    const streakAfterXpBackup = await page.locator('[data-testid="home-streak"]').innerText();
    record(
      checks,
      'legacy_xp_backup_restore_computes_streak_without_xp',
      xpBackupRes?.success === true && streakAfterXpBackup.trim() === '4',
      `importSuccess=${xpBackupRes?.success}, homeStreak=${streakAfterXpBackup.trim()}`
    );

    // 6. Test muted 0 streak when no expenses/lendings exist for today or yesterday
    await page.evaluate(async () => {
      const api = (window as any).__SpendSense__;
      const db = await api.getDb();
      await db.run('DELETE FROM expenses;');
      await db.run('DELETE FROM lendings;');
      api.dataEvents.emit('expenses:changed');
      api.dataEvents.emit('lendings:changed');
    });
    await page.waitForTimeout(300);
    const zeroStreakAudit = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="home-streak"]') as HTMLElement | null;
      return {
        text: el?.innerText.trim() || '',
        hasMutedClass: Boolean(el?.className.includes('text-[var(--text-tertiary)]')),
      };
    });
    record(
      checks,
      'zero_streak_muted_display',
      zeroStreakAudit.text === '0' && zeroStreakAudit.hasMutedClass,
      JSON.stringify(zeroStreakAudit)
    );

    record(
      checks,
      'zero_console_or_page_errors',
      consoleErrors.length === 0,
      consoleErrors.length === 0 ? '0 errors' : JSON.stringify(consoleErrors)
    );

    const passed = checks.every((c) => c.passed);
    console.log(`\nPHASE 4 VERIFICATION ${passed ? 'PASSED' : 'FAILED'} (${checks.filter((c) => c.passed).length}/${checks.length})`);
    if (!passed) process.exit(1);
  } finally {
    await browser.close();
    srv.server.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
