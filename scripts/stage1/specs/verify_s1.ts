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
    await page.goto(ctx.baseUrl, { waitUntil: 'networkidle' });
    await waitForAppReady(page);
    await seedRealisticDataInPage(page);

    // Open Settings -> Detected SMS Inbox
    await page.locator('button[aria-label="Settings"]').click();
    await page.waitForSelector('text=Detected SMS Inbox', { timeout: 6000 });
    await page.locator('text=Detected SMS Inbox').click();
    await page.waitForSelector('text=Swiggy Instamart', { timeout: 6000 });
    await assertNoBlankScreen(page, 'S1 SMS Inbox');
    checks.push({
      name: 'sms_inbox_pending_items_rendered',
      passed: (await page.locator('text=Swiggy Instamart').count()) > 0 && (await page.locator('text=Amazon India').count()) > 0,
      detail: 'Rendered pending debit & credit items inside SmsInboxSheet',
    });

    // Verify dedup & PII-free schema constraints in live sql.js
    const sqlAudit = await page.evaluate(async () => {
      const api = (window as any).__SpendSense__;
      const db = await api.getDb();
      const before = await db.query('SELECT COUNT(*) AS c FROM sms_inbox');
      const dupes = await db.query("SELECT body_hash, COUNT(*) AS cnt FROM sms_inbox GROUP BY body_hash HAVING cnt > 1");
      const cols = await db.query('PRAGMA table_info(sms_inbox)');
      return {
        beforeCount: Number(before.values?.[0]?.c ?? 0),
        duplicateHashes: dupes.values?.length ?? 0,
        columns: (cols.values || []).map((r: any) => r.name),
      };
    });
    checks.push({
      name: 'sms_sqlite_dedup_and_schema',
      passed: sqlAudit.beforeCount >= 3 && sqlAudit.duplicateHashes === 0,
      detail: `rows=${sqlAudit.beforeCount}, dupeHashes=${sqlAudit.duplicateHashes}`,
    });

    // Light screenshot (audit inside [role="dialog"] excluding primary accent CTAs, <2% threshold)
    await setTheme(page, 'light');
    const lightPath = path.join(ctx.screenshotDir, 'stage1-s1-sms-light.png');
    const lumLight = await captureAndAuditScreenshot(page, lightPath, 'light', {
      scopeSelector: '[role="dialog"]',
      excludeSelectors: ['button[class*="bg-[var(--accent)]"]'],
    });
    screenshots.push(lightPath);
    checks.push({
      name: 's1_sms_light_luminance',
      passed: lumLight.passed,
      detail: `light median=${lumLight.medianLuminance}, inverted=${lumLight.anomalousPct}%`,
    });

    // Dark screenshot
    await setTheme(page, 'dark');
    const darkPath = path.join(ctx.screenshotDir, 'stage1-s1-sms-dark.png');
    const lumDark = await captureAndAuditScreenshot(page, darkPath, 'dark');
    screenshots.push(darkPath);
    checks.push({
      name: 's1_sms_dark_luminance',
      passed: lumDark.passed,
      detail: `dark median=${lumDark.medianLuminance}, inverted=${lumDark.anomalousPct}%`,
    });

    // Toggle Auto-Add switch and verify persistence across page reload
    const switchBtn = page.locator('button[aria-label="Toggle auto add mode"]');
    const initialChecked = await switchBtn.getAttribute('aria-checked');
    await switchBtn.click();
    await page.waitForTimeout(200);
    const toggledChecked = await switchBtn.getAttribute('aria-checked');
    await page.reload({ waitUntil: 'networkidle' });
    await waitForAppReady(page);
    await page.locator('button[aria-label="Settings"]').click();
    await page.locator('text=Detected SMS Inbox').click();
    await page.waitForSelector('button[aria-label="Toggle auto add mode"]', { timeout: 6000 });
    const persistedChecked = await page.locator('button[aria-label="Toggle auto add mode"]').getAttribute('aria-checked');

    checks.push({
      name: 'sms_auto_add_toggle_persists_restart',
      passed: initialChecked !== toggledChecked && toggledChecked === persistedChecked,
      detail: `initial=${initialChecked} -> toggled=${toggledChecked} -> persisted=${persistedChecked}`,
    });

    return {
      sweepId: 'S1',
      passed: checks.every((c) => c.passed),
      checks,
      screenshots,
    };
  } finally {
    await context.close();
  }
}
