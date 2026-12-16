import path from 'path';
import type { Browser } from 'playwright';
import {
  assertNoBlankScreen,
  captureAndAuditScreenshot,
  createConfiguredContext,
  seedRealisticDataInPage,
  setTheme,
  simulateKeyboardClose,
  simulateKeyboardOpen,
  waitForAppReady,
} from '../browserHarness';

export interface SweepCheckResult {
  sweepId: string;
  passed: boolean;
  checks: Array<{ name: string; passed: boolean; detail: string }>;
  screenshots: string[];
}

async function checkSheetKeyboardFit(
  page: any,
  sheetLabel: string,
  inputSelector: string,
  submitSelector: string
): Promise<{ passed: boolean; detail: string }> {
  await simulateKeyboardOpen(page, 290); // 640 - 290 = 350px visible viewport
  const inputLoc = page.locator(inputSelector).first();
  await inputLoc.scrollIntoViewIfNeeded();
  await inputLoc.focus();
  await page.waitForTimeout(300);

  const vvHeight = await page.evaluate(() => window.visualViewport?.height ?? window.innerHeight);
  const inRect = await inputLoc.boundingBox();
  const subLoc = page.locator(submitSelector).last();
  const subRect = await subLoc.boundingBox();

  await simulateKeyboardClose(page);

  const inputTop = inRect ? Math.round(inRect.y) : -1;
  const inputBottom = inRect ? Math.round(inRect.y + inRect.height) : -1;
  const submitTop = subRect ? Math.round(subRect.y) : -1;
  const submitBottom = subRect ? Math.round(subRect.y + subRect.height) : -1;

  const ok =
    inputBottom > 0 &&
    inputBottom <= vvHeight + 4 &&
    submitBottom > 0 &&
    submitBottom <= vvHeight + 4;

  return {
    passed: ok,
    detail: `${sheetLabel}: vvH=${vvHeight}, input=[${inputTop}..${inputBottom}], submit=[${submitTop}..${submitBottom}]`,
  };
}

export async function runSweepVerification(ctx: {
  browser: Browser;
  baseUrl: string;
  screenshotDir: string;
}): Promise<SweepCheckResult> {
  const checks: SweepCheckResult['checks'] = [];
  const screenshots: string[] = [];
  const context = await createConfiguredContext(ctx.browser, { viewport: { width: 360, height: 640 } });

  try {
    const page = await context.newPage();
    await page.goto(ctx.baseUrl, { waitUntil: 'networkidle' });
    await waitForAppReady(page);
    await seedRealisticDataInPage(page);

    // 1. Add Expense Sheet at 360x640 + keyboard open
    await page.locator('#nav-tab-expenses').click();
    await page.waitForSelector('button[aria-label="Add"]', { timeout: 6000 });
    await page.locator('button[aria-label="Add"]').click();
    await page.waitForSelector('[role="dialog"] input[type="number"]', { timeout: 6000 });
    await assertNoBlankScreen(page, 'S13 ExpenseSheet 360x640');

    const expCheck = await checkSheetKeyboardFit(
      page,
      'ExpenseFormSheet',
      '[role="dialog"] input[type="number"]',
      '[role="dialog"] button:has-text("Record Expense")'
    );
    checks.push({ name: 'keyboard_360x640_expense_sheet', passed: expCheck.passed, detail: expCheck.detail });

    // Capture screenshot while keyboard simulated open in Light & Dark
    await simulateKeyboardOpen(page, 290);
    await setTheme(page, 'light');
    const lightPath = path.join(ctx.screenshotDir, 'stage1-s13-keyboard-light.png');
    await captureAndAuditScreenshot(page, lightPath, 'light');
    screenshots.push(lightPath);

    await setTheme(page, 'dark');
    const darkPath = path.join(ctx.screenshotDir, 'stage1-s13-keyboard-dark.png');
    const lumDark = await captureAndAuditScreenshot(page, darkPath, 'dark');
    screenshots.push(darkPath);
    checks.push({
      name: 's13_keyboard_dark_luminance',
      passed: lumDark.passed,
      detail: `dark median=${lumDark.medianLuminance}, inverted=${lumDark.anomalousPct}%`,
    });
    await simulateKeyboardClose(page);

    await page.evaluate(() => (window as any).__ssHandleBackButton?.());
    await page.waitForTimeout(300);

    // 2. Add Loan Sheet at 360x640 + keyboard open
    await page.locator('#nav-tab-lend').click();
    await page.waitForSelector('button[aria-label="Add New Loan"]', { timeout: 6000 });
    await page.locator('button[aria-label="Add New Loan"]').click();
    await page.waitForSelector('[role="dialog"] input[type="number"]', { timeout: 6000 });
    const lendCheck = await checkSheetKeyboardFit(
      page,
      'LendingFormSheet',
      '[role="dialog"] input[type="number"]',
      '[role="dialog"] button[type="submit"]'
    );
    checks.push({ name: 'keyboard_360x640_lending_sheet', passed: lendCheck.passed, detail: lendCheck.detail });
    await page.evaluate(() => (window as any).__ssHandleBackButton?.());
    await page.waitForTimeout(300);

    // 3. Record Payment Sheet at 360x640 + keyboard open
    await page.locator('button[aria-label="Record payment for Rahul Sharma"]').first().click();
    await page.waitForSelector('[role="dialog"] input[type="number"]', { timeout: 6000 });
    const payCheck = await checkSheetKeyboardFit(
      page,
      'PaymentSheet',
      '[role="dialog"] input[type="number"]',
      '[role="dialog"] button[type="submit"]'
    );
    checks.push({ name: 'keyboard_360x640_payment_sheet', passed: payCheck.passed, detail: payCheck.detail });

    return {
      sweepId: 'S13',
      passed: checks.every((c) => c.passed),
      checks,
      screenshots,
    };
  } finally {
    await context.close();
  }
}
