import {
  startPreviewServer,
  launchStageBrowser,
  createConfiguredContext,
  waitForAppReady,
  seedRealisticDataInPage,
  simulateKeyboardOpen,
  simulateKeyboardClose,
} from '../stage1/browserHarness';
import type { Page } from 'playwright';

interface AssertionFailure {
  scope: string;
  detail: string;
}

async function applySimulatedInsets(
  page: Page,
  insets: { top: number; right: number; bottom: number; left: number }
): Promise<void> {
  await page.evaluate((ins) => {
    const root = document.documentElement;
    root.style.setProperty('--ss-inset-top', `${ins.top}px`);
    root.style.setProperty('--ss-inset-right', `${ins.right}px`);
    root.style.setProperty('--ss-inset-bottom', `${ins.bottom}px`);
    root.style.setProperty('--ss-inset-left', `${ins.left}px`);
    window.dispatchEvent(new Event('resize'));
  }, insets);
  await page.waitForTimeout(180);
}

async function clickNavTab(page: Page, labelRegex: RegExp): Promise<void> {
  const tab = page.locator('nav[aria-label="App Navigation"] [role="tab"]', { hasText: labelRegex }).first();
  if ((await tab.count()) > 0) {
    await tab.click();
    await page.waitForTimeout(600);
  }
}

async function auditTabInsets(
  page: Page,
  label: string,
  insets: { top: number; right: number; bottom: number; left: number },
  viewport: { width: number; height: number },
  failures: AssertionFailure[]
): Promise<void> {
  const report = await page.evaluate(
    ({ ins, vp }) => {
      const headers = Array.from(document.querySelectorAll('header'));
      const header = headers[headers.length - 1] ?? null;
      const headerItems: Array<{ text: string; top: number; left: number; right: number }> = [];
      if (header) {
        const candidates = header.querySelectorAll('h1, h2, p, button, a, svg, span');
        candidates.forEach((el) => {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) return;
          headerItems.push({
            text: (el.textContent || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 24),
            top: r.top,
            left: r.left,
            right: r.right,
          });
        });
      }

      const navTabs = Array.from(document.querySelectorAll('nav[aria-label="App Navigation"] [role="tab"]'));
      const navMaxBottom = navTabs.reduce((acc, el) => Math.max(acc, el.getBoundingClientRect().bottom), 0);
      const navMinLeft = navTabs.reduce((acc, el) => Math.min(acc, el.getBoundingClientRect().left), vp.width);
      const navMaxRight = navTabs.reduce((acc, el) => Math.max(acc, el.getBoundingClientRect().right), 0);

      const chatInput = document.querySelector('textarea, input[placeholder*="Ask"], input[aria-label*="Ask"]');
      const chatInputRect = chatInput ? chatInput.getBoundingClientRect() : null;

      const horizontalOverflow = document.documentElement.scrollWidth > vp.width + 2;

      return {
        headerTopMin: headerItems.length ? Math.min(...headerItems.map((i) => i.top)) : null,
        headerLeftMin: headerItems.length ? Math.min(...headerItems.map((i) => i.left)) : null,
        headerRightMax: headerItems.length ? Math.max(...headerItems.map((i) => i.right)) : null,
        navMaxBottom,
        navMinLeft,
        navMaxRight,
        chatInputBottom: chatInputRect ? chatInputRect.bottom : null,
        horizontalOverflow,
      };
    },
    { ins: insets, vp: viewport }
  );

  if (report.headerTopMin !== null && report.headerTopMin < insets.top - 1.5) {
    failures.push({
      scope: label,
      detail: `Header child top (${report.headerTopMin.toFixed(1)}px) encroaches status bar inset (${insets.top}px)`,
    });
  }
  if (report.headerLeftMin !== null && report.headerLeftMin < insets.left - 1.5) {
    failures.push({
      scope: label,
      detail: `Header child left (${report.headerLeftMin.toFixed(1)}px) encroaches cutout left inset (${insets.left}px)`,
    });
  }
  if (report.headerRightMax !== null && report.headerRightMax > viewport.width - insets.right + 1.5) {
    failures.push({
      scope: label,
      detail: `Header child right (${report.headerRightMax.toFixed(1)}px) exceeds right safe edge (${viewport.width - insets.right}px)`,
    });
  }
  if (report.navMaxBottom > viewport.height - insets.bottom + 1.5) {
    failures.push({
      scope: label,
      detail: `BottomNav bottom (${report.navMaxBottom.toFixed(1)}px) overlaps nav bar inset (${viewport.height - insets.bottom}px)`,
    });
  }
  if (report.chatInputBottom !== null && report.chatInputBottom > viewport.height - insets.bottom + 1.5) {
    failures.push({
      scope: label,
      detail: `ChatInput bottom (${report.chatInputBottom.toFixed(1)}px) overlaps bottom edge`,
    });
  }
  if (report.horizontalOverflow) {
    failures.push({
      scope: label,
      detail: 'Horizontal overflow detected',
    });
  }
}

async function main(): Promise<void> {
  const { server, url } = await startPreviewServer(4191);
  const browser = await launchStageBrowser();
  const failures: AssertionFailure[] = [];

  try {
    const context = await createConfiguredContext(browser, {
      viewport: { width: 412, height: 915 },
      deviceScaleFactor: 2.625,
    });

    await context.addInitScript(() => {
      (window as any).__themeBridgeCalls = [];
      (window as any).AndroidThemeBridge = {
        onThemeChanged: (mode: string) => {
          (window as any).__themeBridgeCalls.push(mode);
        },
      };
    });

    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
    await waitForAppReady(page, 25000);
    await seedRealisticDataInPage(page);
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 25000 });
    await waitForAppReady(page, 25000);

    // 1. Verify ThemeBridge synchronization when switching Light/Dark in Settings and System media change
    const settingsBtn = page.locator('button[aria-label="Settings"]').first();
    await settingsBtn.click();
    await page.waitForTimeout(300);

    await page.getByRole('tab', { name: /^Dark$/i }).first().click();
    await page.waitForTimeout(180);
    await page.getByRole('tab', { name: /^Light$/i }).first().click();
    await page.waitForTimeout(180);

    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);

    // Also test OS prefers-color-scheme change while in system mode
    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent('spendsense-theme-change', { detail: { mode: 'system' } }));
    });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(200);
    await page.emulateMedia({ colorScheme: 'light' });
    await page.waitForTimeout(200);

    const bridgeCalls = await page.evaluate(() => (window as any).__themeBridgeCalls as string[]);
    if (!Array.isArray(bridgeCalls) || !bridgeCalls.includes('dark') || !bridgeCalls.includes('light')) {
      failures.push({
        scope: 'ThemeBridge',
        detail: `Expected AndroidThemeBridge.onThemeChanged to receive both 'dark' and 'light', got ${JSON.stringify(bridgeCalls)}`,
      });
    }

    // 2. Portrait punch-hole + gesture bar insets across all tabs in Light then Dark
    const portraitInsets = { top: 38, right: 0, bottom: 24, left: 0 };
    const tabs: Array<{ name: string; re: RegExp }> = [
      { name: 'Home', re: /Home/i },
      { name: 'Expenses', re: /Expenses/i },
      { name: 'Lend', re: /Lend/i },
      { name: 'Summary', re: /Summary/i },
      { name: 'Chat', re: /Chat/i },
    ];

    for (const mode of ['light', 'dark'] as const) {
      await page.evaluate((m) => {
        const root = document.documentElement;
        root.classList.remove('light', 'dark');
        root.classList.add(m);
      }, mode);
      await applySimulatedInsets(page, portraitInsets);

      for (const tab of tabs) {
        await clickNavTab(page, tab.re);
        await auditTabInsets(
          page,
          `portrait-412x915-${mode}-${tab.name}`,
          portraitInsets,
          { width: 412, height: 915 },
          failures
        );
      }
    }

    // 3. BottomSheet inset & keyboard check on portrait Expenses FAB
    await clickNavTab(page, /Expenses/i);
    await applySimulatedInsets(page, portraitInsets);
    const addBtn = page.locator('button[aria-label="Add"]').first();
    await addBtn.click();
    await page.waitForSelector('[data-sheet-root="true"] [role="dialog"]', { timeout: 5000 });
    await page.waitForTimeout(350);

    const sheetBoundsClosed = await page.evaluate(() => {
      const root = document.querySelector('[data-sheet-root="true"]') as HTMLElement | null;
      const dialog = document.querySelector('[data-sheet-root="true"] [role="dialog"]') as HTMLElement | null;
      const submitBtn = dialog?.querySelector('button[type="submit"], footer button') as HTMLElement | null;
      return {
        rootRect: root?.getBoundingClientRect().toJSON() ?? null,
        dialogRect: dialog?.getBoundingClientRect().toJSON() ?? null,
        submitRect: submitBtn?.getBoundingClientRect().toJSON() ?? null,
      };
    });

    if (!sheetBoundsClosed.dialogRect) {
      failures.push({ scope: 'BottomSheet-portrait', detail: 'Add Expense BottomSheet failed to open' });
    } else {
      if (sheetBoundsClosed.dialogRect.top < portraitInsets.top - 1.5) {
        failures.push({
          scope: 'BottomSheet-portrait',
          detail: `Sheet dialog top (${sheetBoundsClosed.dialogRect.top}) overlaps top inset (${portraitInsets.top})`,
        });
      }
      if (sheetBoundsClosed.dialogRect.bottom > 915 - portraitInsets.bottom + 1.5) {
        failures.push({
          scope: 'BottomSheet-portrait',
          detail: `Sheet dialog bottom (${sheetBoundsClosed.dialogRect.bottom}) overlaps bottom inset (${915 - portraitInsets.bottom})`,
        });
      }
    }

    // Simulate keyboard open on Add Expense sheet
    await simulateKeyboardOpen(page, 280);
    await page.waitForTimeout(250);
    const sheetBoundsKbd = await page.evaluate(() => {
      const dialog = document.querySelector('[data-sheet-root="true"] [role="dialog"]') as HTMLElement | null;
      const footer = dialog?.querySelector('footer, div.border-t') as HTMLElement | null;
      const submit = dialog?.querySelector('button[type="submit"]') as HTMLElement | null;
      return {
        kbdAttr: dialog?.getAttribute('data-keyboard-open') ?? null,
        dialogBottom: dialog?.getBoundingClientRect().bottom ?? null,
        footerBottom: footer?.getBoundingClientRect().bottom ?? null,
        submitBottom: submit?.getBoundingClientRect().bottom ?? null,
      };
    });
    if (sheetBoundsKbd.kbdAttr !== 'true') {
      failures.push({ scope: 'BottomSheet-keyboard', detail: 'data-keyboard-open was not set to true' });
    }
    if (sheetBoundsKbd.dialogBottom !== null && sheetBoundsKbd.dialogBottom > 915 - 280 + 2) {
      failures.push({
        scope: 'BottomSheet-keyboard',
        detail: `Sheet bottom (${sheetBoundsKbd.dialogBottom}) covered by 280px keyboard (${915 - 280})`,
      });
    }
    if (sheetBoundsKbd.submitBottom !== null && sheetBoundsKbd.submitBottom > 915 - 280 + 2) {
      failures.push({
        scope: 'BottomSheet-keyboard',
        detail: `Submit button bottom (${sheetBoundsKbd.submitBottom}) covered by keyboard`,
      });
    }
    await simulateKeyboardClose(page);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);

    // 4. Landscape cutout check (873x393 with 36px left cutout, 16px right inset, 20px gesture bar)
    await page.setViewportSize({ width: 873, height: 393 });
    const landscapeInsets = { top: 0, right: 16, bottom: 20, left: 36 };
    await applySimulatedInsets(page, landscapeInsets);
    for (const tab of [
      { name: 'Home', re: /Home/i },
      { name: 'Expenses', re: /Expenses/i },
      { name: 'Chat', re: /Chat/i },
    ]) {
      await clickNavTab(page, tab.re);
      await auditTabInsets(
        page,
        `landscape-873x393-${tab.name}`,
        landscapeInsets,
        { width: 873, height: 393 },
        failures
      );
    }

    await context.close();
  } finally {
    await browser.close();
    server.httpServer.close();
  }

  if (failures.length > 0) {
    console.error('PHASE 1 INSET FAILURES:');
    for (const f of failures) {
      console.error(`  - [${f.scope}] ${f.detail}`);
    }
    process.exit(1);
  }
  console.log('PHASE 1 INSET VERIFICATION PASSED: portrait cutout, bottom nav, keyboard, landscape cutout, ThemeBridge');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
