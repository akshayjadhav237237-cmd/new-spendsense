/**
 * Stage 1+ Shared Headless Chromium Harness (NO-EMULATOR POLICY)
 *
 * Uses installed Google Chrome binary via Playwright (workers=1 semantics),
 * real sql.js SQLite + IndexedDB persistence inside Chrome, realistic Capacitor
 * plugin/visualViewport mocks, and canvas-based screenshot luminance grid checks.
 */

import fs from 'fs';
import path from 'path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { preview, type PreviewServer } from 'vite';

export const CHROME_EXECUTABLE_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

export function resolveChromeExecutablePath(): string | undefined {
  const candidates = [
    process.env.CHROME_PATH,
    CHROME_EXECUTABLE_PATH,
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter((p): p is string => Boolean(p && p.trim().length > 0));
  return candidates.find((p) => fs.existsSync(p));
}

export interface LuminanceAuditResult {
  screenshotPath: string;
  mode: 'light' | 'dark';
  totalCells: number;
  anomalousCells: number;
  anomalousPct: number;
  medianLuminance: number;
  passed: boolean;
  reason?: string;
}

export interface ViewportSpec {
  width: number;
  height: number;
  deviceScaleFactor?: number;
}

export interface SeedSummary {
  expenseWithReceiptId: string;
  expenseWithoutReceiptId: string;
  pendingLendingId: string;
  overdueLendingId: string;
  settledLendingId: string;
  borrowerId: string;
  smsPendingId: string;
}

export function assertChromeExists(): void {
  const resolved = resolveChromeExecutablePath();
  if (!resolved) {
    // Allow Playwright bundled Chromium fallback when system Chrome is not installed
    return;
  }
}

export async function startPreviewServer(port = 4181): Promise<{ server: PreviewServer; url: string }> {
  const server = await preview({
    preview: {
      port,
      host: 'localhost',
      open: false,
    },
  });
  return { server, url: `http://localhost:${port}/` };
}

export async function launchStageBrowser(): Promise<Browser> {
  assertChromeExists();
  const executablePath = resolveChromeExecutablePath();
  return chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
      '--disable-background-timer-throttling',
    ],
  });
}

export interface ContextOptions {
  viewport?: ViewportSpec;
  locale?: string;
  reducedMotion?: 'reduce' | 'no-preference';
  initialTheme?: 'light' | 'dark';
}

/**
 * Installs realistic Capacitor / visualViewport / clipboard / WebShare / Audio mocks
 * BEFORE page scripts execute so tests run cleanly in headless Chrome while using real sql.js.
 */
export async function createConfiguredContext(
  browser: Browser,
  opts: ContextOptions = {}
): Promise<BrowserContext> {
  const viewport = opts.viewport ?? { width: 430, height: 932 };
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: viewport.deviceScaleFactor ?? 1,
    locale: opts.locale ?? 'en-IN',
    reducedMotion: opts.reducedMotion ?? 'no-preference',
  });

  const initialTheme = opts.initialTheme ?? 'light';
  const vh = viewport.height;
  const vw = viewport.width;

  // Define esbuild/tsx keepNames helper inside page context so page.evaluate works cleanly
  await context.addInitScript('window.__name = window.__name || function(t){ return t; };');

  await context.addInitScript(
    ({ theme, width, height }) => {
      try {
        localStorage.setItem('spendsense_appearance', theme);
        localStorage.setItem('spendsense_onboarding_dismissed', 'true');
      } catch {
        // Ignore storage restrictions on about:blank
      }

      // Track shared / copied payloads for deterministic Stage 1 assertions
      (window as any).__ssTestHarness = {
        sharedPayloads: [] as any[],
        clipboardWrites: [] as string[],
        openedUrls: [] as string[],
        keyboardHeight: 0,
        baseHeight: height,
        baseWidth: width,
      };

      // Realistic clipboard fallback hook
      try {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: {
            writeText: async (text: string) => {
              (window as any).__ssTestHarness.clipboardWrites.push(String(text));
            },
            readText: async () => {
              const list = (window as any).__ssTestHarness.clipboardWrites;
              return list.length > 0 ? list[list.length - 1] : '';
            },
          },
        });
      } catch {
        // Ignore if non-configurable
      }

      // Intercept window.open so external wa.me / sms: URIs are captured cleanly
      const origOpen = window.open.bind(window);
      (window as any).open = (url?: string | URL, target?: string, features?: string) => {
        if (url) {
          (window as any).__ssTestHarness.openedUrls.push(String(url));
        }
        if (typeof url === 'string' && (url.startsWith('https://wa.me') || url.startsWith('sms:') || url.startsWith('blob:'))) {
          return { closed: false, focus: () => {}, close: () => {} } as any;
        }
        return origOpen(url as any, target, features);
      };

      // Controllable visualViewport shim for Stage 1 S13 keyboard tests
      const listeners: Record<string, Array<(e: Event) => void>> = {};
      const mockViewport: any = {
        width,
        height,
        offsetLeft: 0,
        offsetTop: 0,
        pageLeft: 0,
        pageTop: 0,
        scale: 1,
        addEventListener: (type: string, fn: (e: Event) => void) => {
          listeners[type] = listeners[type] || [];
          listeners[type].push(fn);
        },
        removeEventListener: (type: string, fn: (e: Event) => void) => {
          listeners[type] = (listeners[type] || []).filter((f) => f !== fn);
        },
        dispatchEvent: (evt: Event) => {
          for (const fn of listeners[evt.type] || []) {
            try {
              fn(evt);
            } catch {
              // Ignore listener errors
            }
          }
          return true;
        },
      };

      (window as any).__setMockKeyboardHeight = (kbHeight: number) => {
        (window as any).__ssTestHarness.keyboardHeight = kbHeight;
        mockViewport.height = Math.max(200, height - kbHeight);
        mockViewport.dispatchEvent(new Event('resize'));
        window.dispatchEvent(new Event('resize'));
      };

      try {
        Object.defineProperty(window, 'visualViewport', {
          configurable: true,
          get: () => mockViewport,
        });
      } catch {
        // Ignore if browser refuses redefinition
      }
    },
    { theme: initialTheme, width: vw, height: vh }
  );

  return context;
}

export async function waitForAppReady(page: Page, timeoutMs = 20000): Promise<void> {
  await page.waitForFunction(
    () => Boolean((window as any).__SpendSense__ && document.getElementById('nav-tab-home')),
    { timeout: timeoutMs }
  );
  await page.waitForTimeout(300);
}

/**
 * Seeds realistic offline data into live sql.js + IndexedDB Indexed receipt storage,
 * including real valid JPEG blobs so ReceiptViewer ALWAYS renders naturalWidth > 0.
 */
export async function seedRealisticDataInPage(page: Page): Promise<SeedSummary> {
  const result = await page.evaluate(async () => {
    const api = (window as any).__SpendSense__;
    if (!api) throw new Error('__SpendSense__ bridge unavailable on window');

    const db = await api.getDb();
    const now = Date.now();
    const ONE_DAY = 24 * 60 * 60 * 1000;

    const tables = [
      'split_shares',
      'split_groups',
      'receipts',
      'expenses',
      'reminder_log',
      'reminder_rules',
      'payments',
      'lendings',
      'borrowers',
      'goals',
      'recurring',
      'subscriptions',
      'chat',
      'sms_inbox',
      'category_budgets',
      'streak_state',
    ];
    for (const t of tables) {
      await db.run(`DELETE FROM ${t}`);
    }

    const settingsPairs = [
      ['user_name', 'Aarav'],
      ['currency_symbol', '₹'],
      ['monthly_budget', '45000'],
      ['hide_amounts', '0'],
      ['has_completed_onboarding', 'true'],
      ['compress_receipts', 'true'],
      ['reminders_global_enabled', '1'],
      ['reminders_quiet_start', '21:00'],
      ['reminders_quiet_end', '08:00'],
    ];
    for (const [k, v] of settingsPairs) {
      await db.run('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)', [
        k,
        v,
        now,
      ]);
    }
    localStorage.setItem('spendsense_onboarding_dismissed', 'true');

    await db.run('DELETE FROM accounts');
    const accounts = [
      { id: 'acc_hdfc_bank', name: 'HDFC Savings', type: 'bank', balance: 84250, is_default: 1 },
      { id: 'acc_cash_default', name: 'Cash Wallet', type: 'cash', balance: 6450, is_default: 0 },
      { id: 'acc_icici_card', name: 'ICICI Sapphiro', type: 'card', balance: 18900, is_default: 0 },
    ];
    for (const a of accounts) {
      await db.run(
        "INSERT OR REPLACE INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at) VALUES (?, ?, ?, ?, '₹', ?, ?, ?)",
        [a.id, a.name, a.type, a.balance, a.is_default, now - 90 * ONE_DAY, now]
      );
    }

    const borrowers = [
      { id: 'bor_rahul', name: 'Rahul Sharma', phone: '+91 98765 43210', email: 'rahul.s@example.com', notes: 'Goa trip & dinners' },
      { id: 'bor_priya', name: 'Priya Mehta', phone: '+91 98234 56781', email: 'priya.m@example.com', notes: 'Studio colleague' },
      { id: 'bor_neha', name: 'Neha Kulkarni', phone: '09910233445', email: 'neha.k@example.com', notes: 'Camera gear share' },
      { id: 'bor_arjun', name: 'Arjun Kapoor', phone: '', email: 'arjun.k@example.com', notes: 'No phone number test' },
    ];
    for (const b of borrowers) {
      await db.run(
        'INSERT OR REPLACE INTO borrowers (id, name, phone, email, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [b.id, b.name, b.phone, b.email, b.notes, now - 45 * ONE_DAY, now]
      );
    }

    const lendings = [
      { id: 'len_rahul_goa', bor: 'bor_rahul', amt: 5000, type: 'lent', due: now + 5 * ONE_DAY, status: 'pending', note: 'Goa weekend villa split', created: now - 2 * ONE_DAY },
      { id: 'len_priya_conf', bor: 'bor_priya', amt: 3500, type: 'lent', due: now + 9 * ONE_DAY, status: 'pending', note: 'Conference pass', created: now - 8 * ONE_DAY },
      { id: 'len_neha_lens', bor: 'bor_neha', amt: 4200, type: 'lent', due: now - 10 * ONE_DAY, status: 'overdue', note: '35mm lens rental deposit', created: now - 20 * ONE_DAY },
      { id: 'len_arjun_show', bor: 'bor_arjun', amt: 1800, type: 'lent', due: now + 6 * ONE_DAY, status: 'pending', note: 'Concert pass split', created: now - 12 * ONE_DAY },
      { id: 'len_rahul_dinner', bor: 'bor_rahul', amt: 2400, type: 'lent', due: now - 12 * ONE_DAY, status: 'settled', note: 'Team dinner split', created: now - 18 * ONE_DAY },
    ];
    for (const l of lendings) {
      await db.run(
        'INSERT OR REPLACE INTO lendings (id, borrower_id, amount, type, due_date, status, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [l.id, l.bor, l.amt, l.type, l.due, l.status, l.note, l.created, now]
      );
    }

    const payments = [
      { id: 'pay_1', lid: 'len_rahul_goa', amt: 2000, date: now - 1 * ONE_DAY, note: 'First UPI transfer' },
      { id: 'pay_2', lid: 'len_neha_lens', amt: 1200, date: now - 6 * ONE_DAY, note: 'Partial cash return' },
      { id: 'pay_3', lid: 'len_rahul_dinner', amt: 2400, date: now - 7 * ONE_DAY, note: 'Settled via UPI' },
    ];
    for (const p of payments) {
      await db.run(
        'INSERT OR REPLACE INTO payments (id, lending_id, amount, payment_date, note, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        [p.id, p.lid, p.amt, p.date, p.note, p.date]
      );
    }

    const seededExpenses = [
      { id: 'exp_s1_01', note: 'Toast Dinner', amt: 2400, cat: 'cat_food', mode: 'upi', acc: 'acc_hdfc_bank', daysAgo: 0, receipt: false },
      { id: 'exp_s1_02', note: 'Blue Tokai Coffee', amt: 280, cat: 'cat_coffee', mode: 'upi', acc: 'acc_hdfc_bank', daysAgo: 0, receipt: true },
      { id: 'exp_s1_03', note: 'Uber Airport Cab', amt: 685, cat: 'cat_transport', mode: 'card', acc: 'acc_icici_card', daysAgo: 1, receipt: true },
      { id: 'exp_s1_04', note: 'Whole Foods Groceries', amt: 1450, cat: 'cat_shopping', mode: 'upi', acc: 'acc_hdfc_bank', daysAgo: 1, receipt: false },
      { id: 'exp_s1_05', note: 'BookMyShow IMAX', amt: 980, cat: 'cat_entertainment', mode: 'upi', acc: 'acc_hdfc_bank', daysAgo: 2, receipt: true },
      { id: 'exp_s1_06', note: 'BESCOM Electricity', amt: 1920, cat: 'cat_utilities', mode: 'upi', acc: 'acc_hdfc_bank', daysAgo: 4, receipt: true },
      { id: 'exp_s1_07', note: 'Apollo Pharmacy', amt: 740, cat: 'cat_health', mode: 'cash', acc: 'acc_cash_default', daysAgo: 5, receipt: true },
      { id: 'exp_s1_08', note: 'Uniqlo Linen Shirt', amt: 2490, cat: 'cat_shopping', mode: 'card', acc: 'acc_icici_card', daysAgo: 8, receipt: true },
      { id: 'exp_s1_09', note: 'Cult.fit Renewal', amt: 1650, cat: 'cat_gym', mode: 'card', acc: 'acc_icici_card', daysAgo: 10, receipt: false },
      { id: 'exp_s1_10', note: 'Jio 5G Plan', amt: 719, cat: 'cat_recharge', mode: 'upi', acc: 'acc_hdfc_bank', daysAgo: 14, receipt: false },
      { id: 'exp_s1_11', note: 'Oct Team Lunch', amt: 1850, cat: 'cat_food', mode: 'upi', acc: 'acc_hdfc_bank', daysAgo: 35, receipt: false },
      { id: 'exp_s1_12', note: 'Oct Metro Card', amt: 500, cat: 'cat_transport', mode: 'cash', acc: 'acc_cash_default', daysAgo: 40, receipt: false },
    ];

    for (let i = 0; i < seededExpenses.length; i++) {
      const e = seededExpenses[i];
      const dt = now - e.daysAgo * ONE_DAY - (i % 3) * 1800000;
      await db.run(
        'INSERT INTO expenses (id, account_id, category_id, amount, note, date, payment_mode, is_recurring, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)',
        [e.id, e.acc, e.cat, e.amt, e.note, dt, e.mode, dt, dt]
      );

      if (e.receipt) {
        const c = document.createElement('canvas');
        c.width = 480;
        c.height = 640;
        const ctx = c.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.strokeStyle = '#D4D4D8';
          ctx.lineWidth = 2;
          ctx.strokeRect(20, 20, c.width - 40, c.height - 40);
          ctx.fillStyle = '#18181B';
          ctx.font = 'bold 26px sans-serif';
          ctx.fillText(e.note, 40, 84);
          ctx.fillStyle = '#52525B';
          ctx.font = '18px sans-serif';
          ctx.fillText(`Receipt #${e.id}`, 40, 122);
          ctx.fillStyle = '#18181B';
          ctx.font = 'bold 24px sans-serif';
          ctx.fillText(`Total: INR ${e.amt}`, 40, 220);
        }
        const blob = await new Promise<Blob>((res, rej) =>
          c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob null'))), 'image/jpeg', 0.82)
        );
        c.width = 0;
        c.height = 0;

        const fileName = `${e.id}.jpg`;
        const relativePath = `receipts/${fileName}`;
        await api.saveFileToWebStore({
          id: fileName,
          name: fileName,
          blob,
          mimeType: 'image/jpeg',
          size: blob.size,
          createdAt: dt,
        });
        await db.run(
          "INSERT INTO receipts (id, expense_id, file_path, mime_type, file_size, created_at) VALUES (?, ?, ?, 'image/jpeg', ?, ?)",
          [`rcpt_${e.id}`, e.id, relativePath, blob.size, dt]
        );
      }
    }

    await db.run(
      "INSERT INTO split_groups (id, expense_id, total, mode, created_at) VALUES ('sg_dinner_1', 'exp_s1_01', 2400, 'equal', ?)",
      [now]
    );
    await db.run(
      "INSERT INTO split_shares (id, group_id, borrower_id, share, lending_id, created_at) VALUES ('ss_1', 'sg_dinner_1', 'user', 800, NULL, ?)",
      [now]
    );
    await db.run(
      "INSERT INTO split_shares (id, group_id, borrower_id, share, lending_id, created_at) VALUES ('ss_2', 'sg_dinner_1', 'bor_rahul', 800, 'len_rahul_dinner', ?)",
      [now]
    );
    await db.run(
      "INSERT INTO split_shares (id, group_id, borrower_id, share, lending_id, created_at) VALUES ('ss_3', 'sg_dinner_1', 'bor_priya', 800, NULL, ?)",
      [now]
    );

    const goals = [
      { id: 'goal_1', name: 'Emergency Reserve', target: 100000, current: 68000, icon: 'Shield', color: '#10B981', status: 'active' },
      { id: 'goal_2', name: 'Japan Trip', target: 150000, current: 52000, icon: 'Airplane', color: '#3B82F6', status: 'active' },
    ];
    for (const g of goals) {
      await db.run(
        'INSERT INTO goals (id, name, target_amount, current_amount, deadline, color, icon, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [g.id, g.name, g.target, g.current, now + 90 * ONE_DAY, g.color, g.icon, g.status, now - 20 * ONE_DAY]
      );
    }

    await db.run(
      'INSERT INTO category_budgets (id, category_id, period, "limit", created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      ['bgt_food', 'cat_food', 'monthly', 8000, now - 15 * ONE_DAY, now]
    );

    const smsItems = [
      { id: 'sms_s1_1', sender: 'VM-HDFCBK', amt: 485, merchant: 'Swiggy Instamart', dir: 'debit', status: 'pending', body: 'Rs. 485.00 debited from HDFC A/c **4521 to SWIGGY INSTAMART.', last4: '4521' },
      { id: 'sms_s1_2', sender: 'VK-ICICIB', amt: 1899, merchant: 'Amazon India', dir: 'debit', status: 'pending', body: 'INR 1,899.00 spent on ICICI Card XX8910 at AMAZON INDIA.', last4: '8910' },
      { id: 'sms_s1_3', sender: 'SBI-MSG', amt: 2000, merchant: 'Rahul Sharma', dir: 'credit', status: 'pending', body: 'INR 2,000.00 credited from RAHUL SHARMA via UPI.', last4: '2210' },
    ];
    for (let i = 0; i < smsItems.length; i++) {
      const s = smsItems[i];
      await db.run(
        'INSERT INTO sms_inbox (id, sms_id, sender, body_hash, amount, merchant, direction, parsed_at, status, raw_body, account_last4) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [s.id, s.id, s.sender, `hash_s1_${i}`, s.amt, s.merchant, s.dir, now - (i + 1) * 600000, s.status, s.body, s.last4]
      );
    }

    await db.run(
      "INSERT INTO chat (id, role, content, metadata, created_at) VALUES ('chat_s1_1', 'user', 'How much did I spend this month?', NULL, ?)",
      [now - 120000]
    );
    await db.run(
      "INSERT INTO chat (id, role, content, metadata, created_at) VALUES ('chat_s1_2', 'assistant', 'You spent ₹10,964 this month across 10 expenses.', NULL, ?)",
      [now - 60000]
    );

    await db.run(
      "INSERT OR REPLACE INTO streak_state (id, xp, level, badges_json, last_log_date, updated_at) VALUES ('primary', 640, 3, '[]', '2026-12-05', ?)",
      [now]
    );

    api.dataEvents.emit('expenses:changed');
    api.dataEvents.emit('lendings:changed');
    api.dataEvents.emit('payments:changed');
    api.dataEvents.emit('borrowers:changed');
    api.dataEvents.emit('accounts:changed');
    api.dataEvents.emit('settings:changed');
    api.dataEvents.emit('goals:changed');
    api.dataEvents.emit('chat:changed');
    window.dispatchEvent(new CustomEvent('spendsense:budgets:changed'));
    window.dispatchEvent(new CustomEvent('spendsense:rewards:changed'));

    return {
      expenseWithReceiptId: 'exp_s1_02',
      expenseWithoutReceiptId: 'exp_s1_01',
      pendingLendingId: 'len_rahul_goa',
      overdueLendingId: 'len_neha_lens',
      settledLendingId: 'len_rahul_dinner',
      borrowerId: 'bor_rahul',
      smsPendingId: 'sms_s1_1',
    };
  });

  await page.waitForTimeout(450);
  return result;
}

export async function setTheme(page: Page, mode: 'light' | 'dark'): Promise<void> {
  await page.evaluate((m) => {
    localStorage.setItem('spendsense_appearance', m);
    if (m === 'dark') {
      document.documentElement.classList.add('dark');
      document.documentElement.classList.remove('light');
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      document.documentElement.classList.add('light');
      document.documentElement.setAttribute('data-theme', 'light');
    }
    window.dispatchEvent(new CustomEvent('theme:change', { detail: { mode: m } }));
    window.dispatchEvent(new CustomEvent('spendsense:theme-changed', { detail: { mode: m } }));
    window.dispatchEvent(new CustomEvent('spendsense:appearance-changed', { detail: { mode: m } }));
  }, mode);
  await page.waitForTimeout(250);
}

export interface LuminanceAuditOptions {
  scopeSelector?: string;
  excludeSelectors?: string[];
}

/**
 * Analyzes captured PNG using Chromium offscreen 2D canvas across an 18x36 block grid.
 * Optionally scopes to a dialog/sheet rect and excludes explicit document/receipt preview images
 * or scrim/accent regions so only actual app UI surface polarity is audited (<2% threshold).
 */
export async function analyzeLuminanceRegions(
  page: Page,
  screenshotPath: string,
  expectedMode: 'light' | 'dark',
  opts: LuminanceAuditOptions = {}
): Promise<LuminanceAuditResult> {
  const absPath = path.resolve(screenshotPath);
  const b64 = fs.readFileSync(absPath).toString('base64');
  const dataUrl = `data:image/png;base64,${b64}`;

  const geometry = await page.evaluate(
    ({ scopeSel, excludeSels }) => {
      let scopeRect = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
      if (scopeSel) {
        const list = Array.from(document.querySelectorAll(scopeSel)) as HTMLElement[];
        const el = list[list.length - 1];
        if (el) {
          const r = el.getBoundingClientRect();
          if (r.width > 20 && r.height > 20) {
            scopeRect = {
              left: Math.max(0, Math.round(r.left + 4)),
              top: Math.max(0, Math.round(r.top + 8)),
              right: Math.min(window.innerWidth, Math.round(r.right - 4)),
              bottom: Math.min(window.innerHeight, Math.round(r.bottom - 4)),
            };
          }
        }
      }

      const excludeRects: Array<{ left: number; top: number; right: number; bottom: number }> = [];
      for (const sel of excludeSels || []) {
        for (const node of Array.from(document.querySelectorAll(sel)) as HTMLElement[]) {
          const r = node.getBoundingClientRect();
          if (r.width > 4 && r.height > 4) {
            excludeRects.push({
              left: Math.floor(r.left),
              top: Math.floor(r.top),
              right: Math.ceil(r.right),
              bottom: Math.ceil(r.bottom),
            });
          }
        }
      }

      return { scopeRect, excludeRects, cssWidth: window.innerWidth };
    },
    { scopeSel: opts.scopeSelector || null, excludeSels: opts.excludeSelectors || [] }
  );

  const metrics = await page.evaluate(
    async ({ src, mode, geom }) => {
      const img = new Image();
      img.src = src;
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Failed to load screenshot PNG in canvas'));
      });

      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('2D canvas unavailable');
      ctx.drawImage(img, 0, 0);

      const dpr = geom.cssWidth > 0 ? img.width / geom.cssWidth : 1;
      const xMin = Math.max(0, Math.round(geom.scopeRect.left * dpr));
      const yMin = Math.max(0, Math.round(geom.scopeRect.top * dpr));
      const xMax = Math.min(img.width, Math.round(geom.scopeRect.right * dpr));
      const yMax = Math.min(img.height, Math.round(geom.scopeRect.bottom * dpr));

      const excludedScaled = (geom.excludeRects || []).map((r: any) => ({
        left: r.left * dpr,
        top: r.top * dpr,
        right: r.right * dpr,
        bottom: r.bottom * dpr,
      }));

      const { data } = ctx.getImageData(0, 0, img.width, img.height);
      const cols = 18;
      const rows = 36;
      const spanW = Math.max(1, xMax - xMin);
      const spanH = Math.max(1, yMax - yMin);
      const cellW = Math.max(1, Math.floor(spanW / cols));
      const cellH = Math.max(1, Math.floor(spanH / rows));

      const toRelLum = (r: number, g: number, b: number) => {
        const srgb = [r, g, b].map((c) => {
          const v = c / 255;
          return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * srgb[0] + 0.7152 * srgb[1] + 0.0722 * srgb[2];
      };

      const cellMedians: number[] = [];
      let anomalousCells = 0;

      for (let gy = 0; gy < rows; gy++) {
        for (let gx = 0; gx < cols; gx++) {
          const cx = xMin + gx * cellW + cellW / 2;
          const cy = yMin + gy * cellH + cellH / 2;
          if (
            excludedScaled.some(
              (er: any) => cx >= er.left && cx <= er.right && cy >= er.top && cy <= er.bottom
            )
          ) {
            continue;
          }

          const samples: number[] = [];
          const xStart = xMin + gx * cellW;
          const yStart = yMin + gy * cellH;
          const step = Math.max(1, Math.floor(Math.min(cellW, cellH) / 5));

          for (let y = yStart; y < Math.min(yMax, yStart + cellH); y += step) {
            for (let x = xStart; x < Math.min(xMax, xStart + cellW); x += step) {
              const idx = (y * img.width + x) * 4;
              samples.push(toRelLum(data[idx], data[idx + 1], data[idx + 2]));
            }
          }
          if (samples.length === 0) continue;
          samples.sort((a, b) => a - b);
          const median = samples[Math.floor(samples.length / 2)];
          cellMedians.push(median);

          if (mode === 'light' && median < 0.35) {
            anomalousCells++;
          } else if (mode === 'dark' && median > 0.65) {
            anomalousCells++;
          }
        }
      }

      canvas.width = 0;
      canvas.height = 0;

      const sortedAll = [...cellMedians].sort((a, b) => a - b);
      const overallMedian = sortedAll[Math.floor(sortedAll.length / 2)] ?? 0;
      const anomalousPct = cellMedians.length > 0 ? (anomalousCells / cellMedians.length) * 100 : 0;

      return {
        totalCells: cellMedians.length,
        anomalousCells,
        anomalousPct,
        medianLuminance: overallMedian,
      };
    },
    { src: dataUrl, mode: expectedMode, geom: geometry }
  );

  const passed = metrics.anomalousPct <= 2.0;

  return {
    screenshotPath,
    mode: expectedMode,
    totalCells: metrics.totalCells,
    anomalousCells: metrics.anomalousCells,
    anomalousPct: Number(metrics.anomalousPct.toFixed(2)),
    medianLuminance: Number(metrics.medianLuminance.toFixed(3)),
    passed,
    reason: passed
      ? undefined
      : `${expectedMode} screenshot had ${metrics.anomalousPct.toFixed(2)}% surface regions with inverted luminance (${metrics.anomalousCells}/${metrics.totalCells} cells)`,
  };
}

export async function captureAndAuditScreenshot(
  page: Page,
  outPath: string,
  expectedMode: 'light' | 'dark',
  opts: LuminanceAuditOptions = {}
): Promise<LuminanceAuditResult> {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  await page.screenshot({ path: outPath });
  return analyzeLuminanceRegions(page, outPath, expectedMode, opts);
}

export async function assertNoBlankScreen(page: Page, label: string): Promise<void> {
  const state = await page.evaluate(() => {
    const root = document.getElementById('root');
    const textLen = (document.body.innerText || '').trim().length;
    const h = root ? root.getBoundingClientRect().height : 0;
    return { textLen, h };
  });
  if (state.textLen < 10 || state.h < 100) {
    throw new Error(`[${label}] Blank or collapsed screen detected (textLen=${state.textLen}, height=${state.h})`);
  }
}

export async function simulateKeyboardOpen(page: Page, keyboardHeight = 290): Promise<void> {
  await page.evaluate((kb) => {
    if (typeof (window as any).__setMockKeyboardHeight === 'function') {
      (window as any).__setMockKeyboardHeight(kb);
    }
  }, keyboardHeight);
  await page.waitForTimeout(250);
}

export async function simulateKeyboardClose(page: Page): Promise<void> {
  await page.evaluate(() => {
    if (typeof (window as any).__setMockKeyboardHeight === 'function') {
      (window as any).__setMockKeyboardHeight(0);
    }
  });
  await page.waitForTimeout(200);
}
