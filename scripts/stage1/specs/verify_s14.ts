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

    const tabs = ['home', 'expenses', 'lend', 'summary', 'chat'] as const;
    for (const tab of tabs) {
      await page.locator(`#nav-tab-${tab}`).click();
      await page.waitForTimeout(400);
      await assertNoBlankScreen(page, `S14 Tab ${tab}`);

      await setTheme(page, 'light');
      const lp = path.join(ctx.screenshotDir, `stage1-s14-${tab}-light.png`);
      const lumL = await captureAndAuditScreenshot(page, lp, 'light', {
        excludeSelectors: [
          'button[class*="bg-[var(--accent)]"]',
          'button[aria-label*="Fully settle"]',
          'button[aria-label="Add"]',
          'button[aria-label="Add New Loan"]',
          'button[aria-label="Send message"]',
          '[aria-label="Message from You"]',
        ],
      });
      screenshots.push(lp);

      await setTheme(page, 'dark');
      const dp = path.join(ctx.screenshotDir, `stage1-s14-${tab}-dark.png`);
      const lumD = await captureAndAuditScreenshot(page, dp, 'dark');
      screenshots.push(dp);

      checks.push({
        name: `theme_parity_${tab}`,
        passed: lumL.passed && lumD.passed,
        detail: `${tab}: light(med=${lumL.medianLuminance}, inv=${lumL.anomalousPct}%), dark(med=${lumD.medianLuminance}, inv=${lumD.anomalousPct}%)`,
      });
    }

    // Settings screen Light & Dark
    await page.locator('#nav-tab-home').click();
    await page.waitForTimeout(300);
    await setTheme(page, 'light');
    await page.locator('button[aria-label="Settings"]').click();
    await page.waitForSelector('text=Appearance', { timeout: 6000 });
    await page.waitForTimeout(500); // wait for BottomSheet spring entrance to finish
    await assertNoBlankScreen(page, 'S14 Settings');
    const slp = path.join(ctx.screenshotDir, 'stage1-s14-settings-light.png');
    const sLumL = await captureAndAuditScreenshot(page, slp, 'light', {
      scopeSelector: '[role="dialog"]',
      excludeSelectors: ['button[class*="bg-[var(--accent)]"]', 'button[class*="bg-primary"]'],
    });
    screenshots.push(slp);

    await setTheme(page, 'dark');
    const sdp = path.join(ctx.screenshotDir, 'stage1-s14-settings-dark.png');
    const sLumD = await captureAndAuditScreenshot(page, sdp, 'dark', {
      scopeSelector: '[role="dialog"]',
    });
    screenshots.push(sdp);

    checks.push({
      name: 'theme_parity_settings',
      passed: sLumL.passed && sLumD.passed,
      detail: `settings: light(med=${sLumL.medianLuminance}, inv=${sLumL.anomalousPct}%), dark(med=${sLumD.medianLuminance}, inv=${sLumD.anomalousPct}%)`,
    });

    return {
      sweepId: 'S14',
      passed: checks.every((c) => c.passed),
      checks,
      screenshots,
    };
  } finally {
    await context.close();
  }
}
