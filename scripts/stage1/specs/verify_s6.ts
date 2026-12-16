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
    await page.waitForSelector('button[aria-label="Remind Rahul Sharma"]', { timeout: 6000 });
    await assertNoBlankScreen(page, 'S6 Lend WhatsApp');

    // 1. Trigger WhatsApp reminder for borrower WITH phone (+91 98765 43210)
    await page.locator('button[aria-label="Remind Rahul Sharma"]').first().click();
    await page.waitForTimeout(300);

    // 2. Trigger WhatsApp reminder for borrower WITH 0-prefix (09910233445 -> 919910233445)
    await page.locator('button[aria-label="Remind Neha Kulkarni"]').first().click();
    await page.waitForTimeout(300);

    // 3. Trigger WhatsApp reminder for borrower WITHOUT phone (Arjun Kapoor -> clipboard fallback)
    await page.locator('button[aria-label="Remind Arjun Kapoor"]').first().click();
    await page.waitForTimeout(300);

    const harnessState = await page.evaluate(() => (window as any).__ssTestHarness);
    const hasRahulWa = (harnessState.openedUrls as string[]).some((u) => u.startsWith('https://wa.me/919876543210?text='));
    const hasNehaWa = (harnessState.openedUrls as string[]).some((u) => u.startsWith('https://wa.me/919910233445?text='));
    const hasClipboardFallback = (harnessState.clipboardWrites as string[]).length > 0;

    checks.push({
      name: 'whatsapp_phone_formats_and_clipboard_fallback',
      passed: hasRahulWa && hasNehaWa && hasClipboardFallback,
      detail: `rahulWa=${hasRahulWa}, neha0PrefixWa=${hasNehaWa}, clipboardWrites=${harnessState.clipboardWrites.length}`,
    });

    await setTheme(page, 'light');
    const lightPath = path.join(ctx.screenshotDir, 'stage1-s6-whatsapp-light.png');
    const lumLight = await captureAndAuditScreenshot(page, lightPath, 'light', {
      excludeSelectors: [
        '[role="status"]',
        '[aria-live="polite"]',
        'button[class*="bg-[var(--accent)]"]',
        'button[aria-label*="Settle in Full"]',
        'button[aria-label*="Fully settle"]',
        'button[aria-label="Add New Loan"]',
      ],
    });
    screenshots.push(lightPath);
    checks.push({
      name: 's6_whatsapp_light_luminance',
      passed: lumLight.passed,
      detail: `light median=${lumLight.medianLuminance}, darkRegionPct=${lumLight.anomalousPct}%`,
    });

    await setTheme(page, 'dark');
    const darkPath = path.join(ctx.screenshotDir, 'stage1-s6-whatsapp-dark.png');
    const lumDark = await captureAndAuditScreenshot(page, darkPath, 'dark');
    screenshots.push(darkPath);
    checks.push({
      name: 's6_whatsapp_dark_luminance',
      passed: lumDark.passed,
      detail: `dark median=${lumDark.medianLuminance}, inverted=${lumDark.anomalousPct}%`,
    });

    return {
      sweepId: 'S6',
      passed: checks.every((c) => c.passed),
      checks,
      screenshots,
    };
  } finally {
    await context.close();
  }
}
