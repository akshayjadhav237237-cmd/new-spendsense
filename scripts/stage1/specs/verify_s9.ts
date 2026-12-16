import path from 'path';
import type { Browser } from 'playwright';
import {
  assertNoBlankScreen,
  captureAndAuditScreenshot,
  createConfiguredContext,
  seedRealisticDataInPage,
  setTheme,
  waitForAppReady,
} from '../browserHarness';

export interface SweepCheckResult {
  sweepId: string;
  passed: boolean;
  checks: Array<{ name: string; passed: boolean; detail: string }>;
  screenshots: string[];
}

export async function runSweepVerification(ctx: {
  browser: Browser;
  baseUrl: string;
  screenshotDir: string;
}): Promise<SweepCheckResult> {
  const checks: SweepCheckResult['checks'] = [];
  const screenshots: string[] = [];
  const context = await createConfiguredContext(ctx.browser, { viewport: { width: 430, height: 932 } });

  try {
    const page = await context.newPage();
    const consoleLogs: string[] = [];
    page.on('console', (m) => {
      if (m.text().includes('QuickAdd') || m.type() === 'error' || m.type() === 'warning') {
        consoleLogs.push(`[${m.type()}] ${m.text()}`);
      }
    });

    await page.addInitScript(() => {
      const origSet = Storage.prototype.setItem;
      (window as any).__ssQueueTrace = [];
      Storage.prototype.setItem = function (k: string, v: string) {
        if (k === 'ss_quick_queue') {
          (window as any).__ssQueueTrace.push({
            t: Date.now(),
            len: String(v).length,
            val: String(v).slice(0, 80),
            stack: (new Error().stack || '').split('\n').slice(1, 5).join(' <- '),
          });
        }
        return origSet.apply(this, arguments as any);
      };
    });

    await page.goto(ctx.baseUrl, { waitUntil: 'networkidle' });
    await waitForAppReady(page);
    await seedRealisticDataInPage(page);

    // Stage duplicate queueId entries into web quick-add queue and wait for drain on reload
    const preReload = await page.evaluate(() => {
      const now = Date.now();
      const queued = [
        {
          queueId: 'qa_stage1_unique_1',
          id: 'qa_stage1_unique_1',
          amount: 195,
          note: 'QuickAdd Filter Coffee',
          category: 'Coffee',
          category_id: 'cat_coffee',
          payment_mode: 'cash',
          date: now,
          timestamp: now,
        },
        {
          queueId: 'qa_stage1_unique_1',
          id: 'qa_stage1_unique_1',
          amount: 195,
          note: 'QuickAdd Filter Coffee',
          category: 'Coffee',
          category_id: 'cat_coffee',
          payment_mode: 'cash',
          date: now,
          timestamp: now,
        },
      ];
      localStorage.setItem('ss_quick_queue', JSON.stringify(queued));
      return {
        qLen: localStorage.getItem('ss_quick_queue')?.length ?? 0,
        dbStoreLen: localStorage.getItem('spendsense_fallback_db_spendsense_v2')?.length ?? 0,
      };
    });

    await page.reload({ waitUntil: 'networkidle' });
    await waitForAppReady(page);
    await page.waitForFunction(() => localStorage.getItem('ss_quick_queue') === '[]', { timeout: 6000 }).catch(() => {});
    await page.waitForTimeout(800);

    const drainAudit = await page.evaluate(async () => {
      const api = (window as any).__SpendSense__;
      const db = await api.getDb();
      const rows = await db.query(
        "SELECT id, amount, note FROM expenses WHERE note = 'QuickAdd Filter Coffee'"
      );
      const allNotes = await db.query('SELECT id, note, amount FROM expenses');
      const metaRows = await db.query('SELECT id, item_count FROM quick_add_queue_meta');
      const cats = await db.query("SELECT id FROM categories WHERE id = 'cat_coffee'");
      const remainingQueue = localStorage.getItem('ss_quick_queue');
      const allAccounts = await db.query('SELECT id, name FROM accounts');
      const hasDefaultCash = (allAccounts.values || []).some((a: any) => a.id === 'acc_default_cash');
      const appLogs = (await (window as any).__SpendSenseLogs__?.compileExportLogs?.()) || '';
      return {
        insertedCount: rows.values?.length ?? 0,
        totalExpenses: allNotes.values?.length ?? 0,
        hasCoffeeCat: (cats.values?.length ?? 0) > 0,
        metaCount: metaRows.values?.length ?? 0,
        hasDefaultCash,
        accountsCount: allAccounts.values?.length ?? 0,
        remainingQueue,
        trace: (window as any).__ssQueueTrace || [],
        appLogs: String(appLogs).slice(-1200),
      };
    });

    checks.push({
      name: 'quickadd_queue_drains_without_duplicates',
      passed: drainAudit.insertedCount === 1,
      detail: `insertedCount=${drainAudit.insertedCount} (total=${drainAudit.totalExpenses}, meta=${drainAudit.metaCount}, catCoffee=${drainAudit.hasCoffeeCat}, accs=${drainAudit.accountsCount}, defaultCash=${drainAudit.hasDefaultCash}), logs=${JSON.stringify(drainAudit.appLogs)}, trace=${JSON.stringify(drainAudit.trace)}`,
    });

    // Open Settings to verify Quick Add Notification toggle & screenshot
    await page.locator('button[aria-label="Settings"]').click();
    await page.waitForSelector('text=Quick Add Notification', { timeout: 6000 });
    await page.locator('text=Quick Add Notification').scrollIntoViewIfNeeded();
    await assertNoBlankScreen(page, 'S9 Settings QuickAdd');

    await setTheme(page, 'light');
    const lightPath = path.join(ctx.screenshotDir, 'stage1-s9-quickadd-light.png');
    const lumLight = await captureAndAuditScreenshot(page, lightPath, 'light', {
      scopeSelector: '[role="dialog"]',
      excludeSelectors: ['button[class*="bg-[var(--accent)]"]'],
    });
    screenshots.push(lightPath);
    checks.push({
      name: 's9_quickadd_light_luminance',
      passed: lumLight.passed,
      detail: `light median=${lumLight.medianLuminance}, inverted=${lumLight.anomalousPct}%`,
    });

    await setTheme(page, 'dark');
    const darkPath = path.join(ctx.screenshotDir, 'stage1-s9-quickadd-dark.png');
    const lumDark = await captureAndAuditScreenshot(page, darkPath, 'dark');
    screenshots.push(darkPath);
    checks.push({
      name: 's9_quickadd_dark_luminance',
      passed: lumDark.passed,
      detail: `dark median=${lumDark.medianLuminance}, inverted=${lumDark.anomalousPct}%`,
    });

    return {
      sweepId: 'S9',
      passed: checks.every((c) => c.passed),
      checks,
      screenshots,
    };
  } finally {
    await context.close();
  }
}
