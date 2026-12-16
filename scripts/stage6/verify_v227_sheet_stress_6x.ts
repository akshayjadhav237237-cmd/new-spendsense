/**
 * SpendSense v2.2.7 RC BottomSheet 6x CPU Throttle Stress Test (Playwright, workers=1)
 *
 * Tests each primary sheet x 50 rapid open/close cycles across:
 * - Light mode (cycles 1..20)
 * - Dark mode (cycles 21..40)
 * - Mid-open / post-close Theme Switch + Mocked Keyboard Open (cycles 41..50)
 * Under 6x CDP CPU throttling.
 *
 * After EVERY close cycle:
 * 1. Waits/asserts zero `[data-sheet-root]` elements remain in the DOM.
 * 2. Executes a REAL non-force click (`locator.click()`, NOT `{ force: true }`) on the page
 *    behind the closed sheet to verify no invisible backdrop intercepts pointer events.
 */

import assert from 'node:assert/strict';
import { preview, PreviewServer } from 'vite';
import { chromium, Browser, Page } from 'playwright';
import { resolveChromeExecutablePath } from '../stage1/browserHarness';

const PORT = 4188;
const BASE_URL = `http://localhost:${PORT}/`;
const CYCLES_PER_SHEET = 50;

function delay(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

interface SheetSpec {
  id: string;
  tab: 'home' | 'expenses' | 'lend';
  rootSel?: string;
  closeSel?: string;
  open: (page: Page) => Promise<void>;
  hasInput: boolean;
  underlyingTarget: string;
}

const SHEETS: SheetSpec[] = [
  {
    id: 'settings-page',
    tab: 'home',
    rootSel: '[data-settings-page="true"] button[aria-label="Back"]',
    closeSel: 'header button[aria-label="Back"]',
    open: async (p) => {
      await p.locator('button[aria-label="Settings"]').first().click();
    },
    hasInput: true,
    underlyingTarget: '#nav-tab-home',
  },
  {
    id: 'add-expense-sheet',
    tab: 'expenses',
    open: async (p) => {
      await p.locator('button[aria-label="Add"]').first().click();
    },
    hasInput: true,
    underlyingTarget: '#nav-tab-expenses',
  },
  {
    id: 'split-bill-sheet',
    tab: 'expenses',
    open: async (p) => {
      await p.locator('button[aria-label^="Split with friends"]').first().click();
    },
    hasInput: false,
    underlyingTarget: '#nav-tab-expenses',
  },
  {
    id: 'add-loan-sheet',
    tab: 'lend',
    open: async (p) => {
      await p.locator('button[aria-label="Add New Loan"]').first().click();
    },
    hasInput: true,
    underlyingTarget: '#nav-tab-lend',
  },
  {
    id: 'record-payment-sheet',
    tab: 'lend',
    open: async (p) => {
      await p.locator('button[aria-label^="Record payment for"]').first().click();
    },
    hasInput: true,
    underlyingTarget: '#nav-tab-lend',
  },
];

async function setAppTheme(page: Page, mode: 'light' | 'dark') {
  await page.evaluate((m) => {
    window.dispatchEvent(new CustomEvent('spendsense:theme-changed', { detail: { mode: m, theme: m } }));
    document.documentElement.dataset.theme = m;
    document.documentElement.classList.toggle('dark', m === 'dark');
  }, mode);
}

async function setKeyboardOpen(page: Page, open: boolean) {
  await page.evaluate((isKb) => {
    const vv = (window as any).__mockVV;
    if (vv) {
      vv.height = isKb ? 460 : 932;
      vv.dispatch('resize');
    }
    window.dispatchEvent(new Event('resize'));
  }, open);
}

async function main() {
  console.log(`=== v2.2.7 RC BOTTOMSHEET 6x CPU STRESS (${SHEETS.length} sheets × ${CYCLES_PER_SHEET} cycles) ===\n`);

  let server: PreviewServer | null = null;
  let browser: Browser | null = null;

  try {
    server = await preview({ preview: { port: PORT, host: 'localhost', strictPort: true } });
    const chromePath = resolveChromeExecutablePath();
    browser = await chromium.launch({
      ...(chromePath ? { executablePath: chromePath } : {}),
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });

    const context = await browser.newContext({
      viewport: { width: 430, height: 932 },
      deviceScaleFactor: 1,
      hasTouch: true,
      isMobile: true,
    });

    await context.addInitScript(() => {
      (window as any).__name = (window as any).__name || function (fn: any) { return fn; };
      localStorage.setItem('spendsense_onboarding_dismissed', 'true');
      localStorage.setItem('spendsense_has_onboarded', 'true');
      localStorage.setItem('spendsense_appearance', 'light');
      localStorage.setItem('spendsense_theme', 'light');

      // Mock controllable visualViewport
      const listeners: Record<string, Set<EventListenerOrEventListenerObject>> = {
        resize: new Set(),
        scroll: new Set(),
      };
      const mockVV: any = {
        width: 430,
        height: 932,
        offsetLeft: 0,
        offsetTop: 0,
        pageLeft: 0,
        pageTop: 0,
        scale: 1,
        addEventListener: (type: string, fn: EventListenerOrEventListenerObject) => {
          if (!listeners[type]) listeners[type] = new Set();
          listeners[type].add(fn);
        },
        removeEventListener: (type: string, fn: EventListenerOrEventListenerObject) => {
          listeners[type]?.delete(fn);
        },
        dispatch: (type: string) => {
          const ev = new Event(type);
          listeners[type]?.forEach((fn) => {
            if (typeof fn === 'function') fn(ev);
            else fn.handleEvent(ev);
          });
        },
      };
      Object.defineProperty(window, 'visualViewport', {
        configurable: true,
        get: () => mockVV,
      });
      (window as any).__mockVV = mockVV;
    });

    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });

    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(BASE_URL, { waitUntil: 'load' });
    await page.waitForSelector('#root', { timeout: 15000 });
    await delay(1000);

    // Seed clean records so all 5 sheets open immediately
    await page.evaluate(async () => {
      const ss = (window as any).__SpendSense__;
      ss?.closeIntegrityAlert?.();
      const db = await ss.getDb();
      const now = Date.now();
      for (const t of ['split_shares', 'split_groups', 'receipts', 'expenses', 'payments', 'lendings', 'borrowers']) {
        await db.run(`DELETE FROM ${t};`);
      }
      await db.run(
        "INSERT OR REPLACE INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at) VALUES ('acc_stress', 'HDFC', 'bank', 50000, '₹', 1, ?, ?);",
        [now, now]
      );
      await db.run(
        "INSERT OR REPLACE INTO borrowers (id, name, phone, created_at, updated_at) VALUES ('bor_stress', 'Rahul Stress', '+91 98765 43210', ?, ?);",
        [now, now]
      );
      await db.run(
        "INSERT INTO expenses (id, account_id, category_id, amount, note, date, payment_mode, is_recurring, created_at, updated_at) VALUES ('exp_stress', 'acc_stress', 'cat_food', 1000, 'Stress Split Row', ?, 'upi', 0, ?, ?);",
        [now, now, now]
      );
      await db.run(
        "INSERT INTO lendings (id, borrower_id, amount, type, note, status, created_at, updated_at) VALUES ('len_stress', 'bor_stress', 500, 'lent', 'Stress Loan', 'pending', ?, ?);",
        [now, now]
      );
      await db.run(
        "INSERT INTO split_groups (id, expense_id, total, mode, created_at) VALUES ('spg_stress', 'exp_stress', 1000, 'equal', ?);",
        [now]
      );
      await db.run(
        "INSERT INTO split_shares (id, group_id, borrower_id, share, lending_id, created_at) VALUES ('sps_stress', 'spg_stress', 'bor_stress', 500, 'len_stress', ?);",
        [now]
      );
      ss.dataEvents.emit('expenses:changed', {});
      ss.dataEvents.emit('lendings:changed', {});
    });
    await delay(600);

    for (const sheet of SHEETS) {
      await setKeyboardOpen(page, false);
      await setAppTheme(page, 'light');
      await page.locator(`#nav-tab-${sheet.tab}`).click();
      await delay(500);

      let maxUnmountWaitMs = 0;
      const startSheetMs = Date.now();

      for (let cycle = 1; cycle <= CYCLES_PER_SHEET; cycle++) {
        const mode: 'light' | 'dark' = cycle <= 20 ? 'light' : cycle <= 40 ? 'dark' : cycle % 2 === 0 ? 'dark' : 'light';
        if (cycle === 1 || cycle === 21 || cycle >= 41) {
          await setAppTheme(page, mode);
        }

        // Open sheet or full-screen overlay
        const rootSelector = sheet.rootSel || '[data-sheet-root="true"]';
        await sheet.open(page);
        await page.locator(rootSelector).waitFor({ state: 'attached', timeout: 5000 });

        // Cycles 41..50: simulate mid-sheet theme flip AND keyboard open + input focus
        if (cycle >= 41) {
          await setKeyboardOpen(page, true);
          if (sheet.hasInput) {
            const firstInput = page.locator('[role="dialog"] input:visible').first();
            if (await firstInput.isVisible().catch(() => false)) {
              await firstInput.focus().catch(() => {});
            }
          }
          // Toggle theme while sheet + keyboard are active
          await setAppTheme(page, mode === 'light' ? 'dark' : 'light');
        }

        // Rapid close via Escape or Close/Back button (alternate)
        const tCloseStart = Date.now();
        if (cycle % 2 === 0) {
          await page.keyboard.press('Escape');
        } else {
          const closeBtn = page.locator(sheet.closeSel || '[role="dialog"] button[aria-label="Close sheet"]').first();
          if (await closeBtn.isVisible().catch(() => false)) {
            await closeBtn.click();
          } else {
            await page.keyboard.press('Escape');
          }
        }

        if (cycle >= 41) {
          await setKeyboardOpen(page, false);
        }

        // Wait & assert zero [data-sheet-root] / overlay remain in DOM
        await page.waitForFunction(
          () =>
            document.querySelectorAll('[data-sheet-root]').length === 0 &&
            document.querySelectorAll('[data-settings-page="true"]').length === 0,
          undefined,
          { timeout: 4000, polling: 30 }
        );
        const unmountMs = Date.now() - tCloseStart;
        if (unmountMs > maxUnmountWaitMs) maxUnmountWaitMs = unmountMs;

        const remainingRoots = await page.locator('[data-sheet-root], [data-settings-page="true"]').count();
        assert.equal(
          remainingRoots,
          0,
          `[${sheet.id} cycle ${cycle}] Expected 0 [data-sheet-root] elements, found ${remainingRoots}`
        );

        // REAL pointer click (NO force: true) on underlying page element
        await page.locator(sheet.underlyingTarget).click({ timeout: 3000 });
      }

      const elapsedSec = ((Date.now() - startSheetMs) / 1000).toFixed(1);
      console.log(
        `  [PASS] ${sheet.id}: ${CYCLES_PER_SHEET}/${CYCLES_PER_SHEET} cycles (Light, Dark, theme-switch + keyboard-open @ 6x CPU) | maxUnmount=${maxUnmountWaitMs}ms | elapsed=${elapsedSec}s`
      );
    }

    assert.equal(pageErrors.length, 0, `Unexpected page errors: ${pageErrors.join('; ')}`);
    console.log('\n✅ v2.2.7 RC BOTTOMSHEET 6x CPU STRESS SUITE: 250/250 CYCLES PASSED (0 STUCK OVERLAYS)!');

    await context.close();
  } finally {
    await browser?.close().catch(() => {});
    server?.httpServer?.close();
  }
}

main().catch((err) => {
  console.error('❌ BottomSheet 6x CPU stress test failed:', err);
  process.exit(1);
});
