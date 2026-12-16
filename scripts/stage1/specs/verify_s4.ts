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

    // Open Expenses -> Add -> Voice Entry
    await page.locator('#nav-tab-expenses').click();
    await page.waitForSelector('button[aria-label="Add"]', { timeout: 6000 });
    await page.locator('button[aria-label="Add"]').click();
    await page.waitForSelector('text=Voice Entry', { timeout: 6000 });
    await page.locator('text=Voice Entry').click();

    await page.waitForSelector('#voice-manual-input', { timeout: 6000 });
    await assertNoBlankScreen(page, 'S4 VoiceEntryModal');

    await setTheme(page, 'light');
    const lightPath = path.join(ctx.screenshotDir, 'stage1-s4-voice-light.png');
    const lumLight = await captureAndAuditScreenshot(page, lightPath, 'light', {
      scopeSelector: '[role="dialog"]',
      excludeSelectors: ['button[class*="bg-[var(--accent)]"]'],
    });
    screenshots.push(lightPath);
    checks.push({
      name: 's4_voice_light_luminance',
      passed: lumLight.passed,
      detail: `light median=${lumLight.medianLuminance}, inverted=${lumLight.anomalousPct}%`,
    });

    await setTheme(page, 'dark');
    const darkPath = path.join(ctx.screenshotDir, 'stage1-s4-voice-dark.png');
    const lumDark = await captureAndAuditScreenshot(page, darkPath, 'dark');
    screenshots.push(darkPath);
    checks.push({
      name: 's4_voice_dark_luminance',
      passed: lumDark.passed,
      detail: `dark median=${lumDark.medianLuminance}, inverted=${lumDark.anomalousPct}%`,
    });

    // Type manual voice fallback phrase & parse
    await page.locator('#voice-manual-input').fill('Spent 450 on Stage1 Coffee via UPI');
    await page.locator('button[aria-label="Parse expense phrase"]').click();
    await page.waitForSelector('#voice-amount-input', { timeout: 6000 });

    const parsedAmt = await page.locator('#voice-amount-input').inputValue();
    checks.push({
      name: 'voice_manual_fallback_parsed_amount',
      passed: parsedAmt === '450',
      detail: `parsedAmount=${parsedAmt}`,
    });

    // Confirm / Add Expense in VoiceConfirmationCard and submit ExpenseFormSheet
    await page.locator('[role="dialog"] button:has-text("Add Expense")').last().click();
    await page.waitForTimeout(300);
    await page.locator('button:has-text("Record Expense")').click();
    await page.waitForTimeout(450);

    // Reload and verify saved in sql.js
    await page.reload({ waitUntil: 'networkidle' });
    await waitForAppReady(page);
    await page.locator('#nav-tab-expenses').click();
    await page.waitForTimeout(400);
    const hasSavedNote = (await page.locator('text=Stage1 Coffee').count()) > 0;
    checks.push({
      name: 'voice_expense_persisted_after_reload',
      passed: hasSavedNote,
      detail: `Stage1 Coffee visible after reload=${hasSavedNote}`,
    });

    return {
      sweepId: 'S4',
      passed: checks.every((c) => c.passed),
      checks,
      screenshots,
    };
  } finally {
    await context.close();
  }
}
