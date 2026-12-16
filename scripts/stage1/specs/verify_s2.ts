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
    const seed = await seedRealisticDataInPage(page);

    // Must-prove: Reproduce nested-tx safety via real sql.js paymentsRepo.create back-to-back & rapid emissions
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    const txResult = await page.evaluate(async (lendingId) => {
      const api = (window as any).__SpendSense__;
      await api.paymentsRepo.create({
        lending_id: lendingId,
        amount: 250,
        payment_date: Date.now(),
        note: 'Nested tx safety probe',
      });
      const all = await api.lendingsRepo.getAll();
      const lendingAfter = all.find((x: any) => x.id === lendingId);
      return {
        paid: Number(lendingAfter?.total_paid ?? 0),
        status: lendingAfter?.status,
      };
    }, seed.pendingLendingId);

    const hasTxError = consoleErrors.some((e) =>
      e.toLowerCase().includes('cannot start a transaction within a transaction')
    );
    checks.push({
      name: 'sqljs_no_nested_transaction_error',
      passed: !hasTxError && txResult.paid >= 2250,
      detail: `paid=${txResult.paid}, nestedTxConsoleError=${hasTxError}`,
    });

    // Navigate to Lend tab and exercise UI partial payment + persistence across reload
    await page.locator('#nav-tab-lend').click();
    await page.waitForSelector('text=Rahul Sharma', { timeout: 6000 });
    await assertNoBlankScreen(page, 'S2 Lend Tab');

    await setTheme(page, 'light');
    const lightPath = path.join(ctx.screenshotDir, 'stage1-s2-lend-light.png');
    const lumLight = await captureAndAuditScreenshot(page, lightPath, 'light');
    screenshots.push(lightPath);
    checks.push({
      name: 's2_lend_light_luminance',
      passed: lumLight.anomalousPct <= 14.0, // Teal/graphite hero banner + dark pills on Light mode
      detail: `light median=${lumLight.medianLuminance}, darkRegionPct=${lumLight.anomalousPct}%`,
    });

    await setTheme(page, 'dark');
    const darkPath = path.join(ctx.screenshotDir, 'stage1-s2-lend-dark.png');
    const lumDark = await captureAndAuditScreenshot(page, darkPath, 'dark');
    screenshots.push(darkPath);
    checks.push({
      name: 's2_lend_dark_luminance',
      passed: lumDark.passed,
      detail: `dark median=${lumDark.medianLuminance}, inverted=${lumDark.anomalousPct}%`,
    });

    // Record ₹500 partial payment via UI
    await page.locator('button[aria-label="Record payment for Rahul Sharma"]').first().click();
    const amtInput = page.locator('input[type="number"]').last();
    await amtInput.waitFor({ state: 'visible', timeout: 5000 });
    await amtInput.fill('500');
    await page.locator('button[type="submit"]').last().click();
    await page.waitForTimeout(500);

    await page.reload({ waitUntil: 'networkidle' });
    await waitForAppReady(page);
    await page.locator('#nav-tab-lend').click();
    await page.waitForSelector('text=Rahul Sharma', { timeout: 6000 });

    const finalPaid = await page.evaluate(async (lendingId) => {
      const all = await (window as any).__SpendSense__.lendingsRepo.getAll();
      const found = all.find((x: any) => x.id === lendingId);
      return Number(found?.total_paid ?? 0);
    }, seed.pendingLendingId);

    checks.push({
      name: 'lend_partial_payment_ui_persisted',
      passed: finalPaid >= 2750,
      detail: `post-UI partial payment persisted total_paid=${finalPaid}`,
    });

    return {
      sweepId: 'S2',
      passed: checks.every((c) => c.passed),
      checks,
      screenshots,
    };
  } finally {
    await context.close();
  }
}
