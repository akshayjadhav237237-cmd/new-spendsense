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

    await page.locator('#nav-tab-lend').click();
    await page.waitForSelector('button[aria-label="Add New Loan"]', { timeout: 6000 });
    await page.locator('button[aria-label="Add New Loan"]').click();
    await page.waitForSelector('input[placeholder*="9876543210"]', { timeout: 6000 });
    await assertNoBlankScreen(page, 'S7 LendingFormSheet');

    // Fill new loan in UI and verify creation + persistence
    const nameInput = page.locator('input[placeholder*="Rahul"], input[placeholder*="Name"], input[placeholder*="e.g."]').first();
    await nameInput.fill('Kiran Deshmukh');
    await page.locator('input[placeholder*="9876543210"]').fill('09811122333');
    const amountInput = page.locator('form input[type="number"]').first();
    await amountInput.fill('1500');

    await setTheme(page, 'light');
    const lightPath = path.join(ctx.screenshotDir, 'stage1-s7-contact-light.png');
    const lumLight = await captureAndAuditScreenshot(page, lightPath, 'light', {
      scopeSelector: '[role="dialog"]',
      excludeSelectors: ['button[class*="bg-[var(--accent)]"]'],
    });
    screenshots.push(lightPath);
    checks.push({
      name: 's7_contact_light_luminance',
      passed: lumLight.passed,
      detail: `light median=${lumLight.medianLuminance}, inverted=${lumLight.anomalousPct}%`,
    });

    await setTheme(page, 'dark');
    const darkPath = path.join(ctx.screenshotDir, 'stage1-s7-contact-dark.png');
    const lumDark = await captureAndAuditScreenshot(page, darkPath, 'dark');
    screenshots.push(darkPath);
    checks.push({
      name: 's7_contact_dark_luminance',
      passed: lumDark.passed,
      detail: `dark median=${lumDark.medianLuminance}, inverted=${lumDark.anomalousPct}%`,
    });

    // Submit form & confirm persisted across reload
    await page.locator('button[type="submit"]').last().click();
    await page.waitForTimeout(450);

    await page.reload({ waitUntil: 'networkidle' });
    await waitForAppReady(page);
    await page.locator('#nav-tab-lend').click();
    await page.waitForTimeout(400);
    const hasKiran = (await page.locator('text=Kiran Deshmukh').count()) > 0;
    checks.push({
      name: 'lending_form_created_and_persisted',
      passed: hasKiran,
      detail: `Kiran Deshmukh visible after reload=${hasKiran}`,
    });

    return {
      sweepId: 'S7',
      passed: checks.every((c) => c.passed),
      checks,
      screenshots,
    };
  } finally {
    await context.close();
  }
}
