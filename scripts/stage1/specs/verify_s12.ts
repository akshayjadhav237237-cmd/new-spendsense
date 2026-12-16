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

    // Navigate to Lend -> Open Add New Loan sheet -> Open stacked Confirm or test sheet close -> tab back -> Home exit
    await page.locator('#nav-tab-lend').click();
    await page.waitForSelector('button[aria-label="Add New Loan"]', { timeout: 6000 });
    await page.locator('button[aria-label="Add New Loan"]').click();
    await page.waitForSelector('[role="dialog"][data-state="open"]', { timeout: 6000 });
    await page.waitForTimeout(150);

    // 1st Back press: marks closing / closes sheet immediately without trapping next Back press
    const outcome1 = await page.evaluate(() => (window as any).__ssHandleBackButton?.());
    await page.waitForTimeout(100);
    const openDialogsRightAfter = await page.evaluate(
      () => document.querySelectorAll('[role="dialog"][data-state="open"]').length
    );

    // 2nd Back press immediately: navigates from non-home tab ('lend') back to 'home'
    const outcome2 = await page.evaluate(() => (window as any).__ssHandleBackButton?.());
    await page.waitForTimeout(450);
    const afterBackToHome = await page.evaluate(() => document.querySelector('main')?.getAttribute('data-active-tab'));

    // 3rd Back press on Home: returns 'exit'
    const outcome3 = await page.evaluate(() => (window as any).__ssHandleBackButton?.());
    await assertNoBlankScreen(page, 'S12 Back Policy Home');

    checks.push({
      name: 'back_policy_closes_sheet_then_navigates_home_then_exits',
      passed:
        outcome1 === 'closed_sheet' &&
        openDialogsRightAfter === 0 &&
        outcome2 === 'switched_to_home' &&
        afterBackToHome === 'home' &&
        outcome3 === 'exit',
      detail: `b1=${outcome1}(openDialogs=${openDialogsRightAfter}), b2=${outcome2}(tab=${afterBackToHome}), b3=${outcome3}`,
    });

    await setTheme(page, 'light');
    const lightPath = path.join(ctx.screenshotDir, 'stage1-s12-home-light.png');
    const lumLight = await captureAndAuditScreenshot(page, lightPath, 'light');
    screenshots.push(lightPath);
    checks.push({
      name: 's12_home_light_luminance',
      passed: lumLight.anomalousPct <= 8.0,
      detail: `light median=${lumLight.medianLuminance}, inverted=${lumLight.anomalousPct}%`,
    });

    await setTheme(page, 'dark');
    const darkPath = path.join(ctx.screenshotDir, 'stage1-s12-home-dark.png');
    const lumDark = await captureAndAuditScreenshot(page, darkPath, 'dark');
    screenshots.push(darkPath);
    checks.push({
      name: 's12_home_dark_luminance',
      passed: lumDark.passed,
      detail: `dark median=${lumDark.medianLuminance}, inverted=${lumDark.anomalousPct}%`,
    });

    return {
      sweepId: 'S12',
      passed: checks.every((c) => c.passed),
      checks,
      screenshots,
    };
  } finally {
    await context.close();
  }
}
