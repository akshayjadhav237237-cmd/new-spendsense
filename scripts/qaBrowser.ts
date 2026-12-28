/**
 * Opens the built app (dist/) in Chromium at phone size, for checks that must see
 * what a person sees rather than read source code. Run `vite build` first.
 */
import { chromium, type Browser, type Page } from 'playwright';
import { preview, type PreviewServer } from 'vite';
import { resolveChromeExecutablePath } from './stage1/browserHarness';

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface PhoneOptions {
  width?: number;
  height?: number;
  mode?: 'light' | 'dark';
  /** Runs in the page before the app starts. */
  init?: () => void;
}

export interface Phone {
  page: Page;
  /** Uncaught page errors and console errors so far. */
  errors: string[];
  run: (statements: Array<[string, unknown[]?]>, ...events: string[]) => Promise<void>;
  query: <T = any>(sql: string, params?: unknown[]) => Promise<T[]>;
  back: () => Promise<string>;
  tab: (id: 'home' | 'expenses' | 'lend' | 'summary' | 'chat') => Promise<void>;
  close: () => Promise<void>;
}

export class QaBrowser {
  private constructor(
    private readonly server: PreviewServer,
    private readonly browser: Browser,
    private readonly url: string
  ) {}

  static async start(port: number): Promise<QaBrowser> {
    // QA_DIST points at another build, to compare against an older version.
    const outDir = process.env.QA_DIST || 'dist';
    const server = await preview({ build: { outDir }, preview: { port, host: 'localhost', strictPort: true } });
    const executablePath = resolveChromeExecutablePath();
    const browser = await chromium.launch({
      ...(executablePath ? { executablePath } : {}),
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });
    return new QaBrowser(server, browser, `http://localhost:${port}/`);
  }

  async openPhone({ width = 390, height = 844, mode = 'light', init }: PhoneOptions = {}): Promise<Phone> {
    const context = await this.browser.newContext({
      viewport: { width, height },
      hasTouch: true,
      isMobile: true,
      timezoneId: 'Asia/Kolkata',
    });
    await context.addInitScript((m: string) => {
      (window as any).__name = (window as any).__name || ((fn: unknown) => fn);
      localStorage.setItem('spendsense_onboarding_dismissed', 'true');
      localStorage.setItem('spendsense_appearance', m);
      localStorage.setItem('spendsense_theme', m);
    }, mode);
    if (init) await context.addInitScript(init);

    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.goto(this.url, { waitUntil: 'load' });
    await page.waitForSelector('#nav-tab-home', { timeout: 15000 });
    await page.evaluate(async () => {
      await (window as any).__SpendSense__.getDb();
      (window as any).__SpendSense__.closeIntegrityAlert?.();
    });
    await sleep(500);

    return {
      page,
      errors,
      run: async (statements, ...events) => {
        await page.evaluate(
          async ([sts, evs]) => {
            const ss = (window as any).__SpendSense__;
            const db = await ss.getDb();
            for (const [sql, params] of sts as Array<[string, unknown[]?]>) await db.run(sql, params ?? []);
            for (const ev of evs as string[]) ss.dataEvents.emit(ev);
          },
          [statements, events] as const
        );
        await sleep(400);
      },
      query: (sql, params = []) =>
        page.evaluate(
          async ([q, p]) => {
            const db = await (window as any).__SpendSense__.getDb();
            return (await db.query(q as string, p as unknown[])).values ?? [];
          },
          [sql, params] as const
        ),
      back: async () => {
        const outcome = await page.evaluate(() => (window as any).__ssHandleBackButton());
        await sleep(450);
        return outcome;
      },
      tab: async (id) => {
        await page.locator(`#nav-tab-${id}`).click();
        await sleep(450);
      },
      close: () => context.close(),
    };
  }

  async stop(): Promise<void> {
    await this.browser.close().catch(() => undefined);
    this.server.httpServer.close();
  }
}

export function insertExpense(
  id: string,
  amount: number,
  note: string,
  date: number,
  categoryId = 'cat_food'
): [string, unknown[]] {
  const now = Date.now();
  return [
    `INSERT OR REPLACE INTO expenses (id, account_id, category_id, amount, note, date, payment_mode, is_recurring, created_at, updated_at)
     VALUES (?, (SELECT id FROM accounts ORDER BY is_default DESC LIMIT 1), ?, ?, ?, ?, 'upi', 0, ?, ?);`,
    [id, categoryId, amount, note, date, now, now],
  ];
}

export function insertLoan(
  id: string,
  name: string,
  amount: number,
  type: 'lent' | 'borrowed' = 'lent',
  dueDate: number | null = null
): Array<[string, unknown[]]> {
  const now = Date.now();
  return [
    [
      'INSERT OR REPLACE INTO borrowers (id, name, phone, created_at, updated_at) VALUES (?, ?, ?, ?, ?);',
      [`b_${id}`, name, '+91 98765 43210', now, now],
    ],
    [
      "INSERT OR REPLACE INTO lendings (id, borrower_id, amount, type, due_date, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?);",
      [id, `b_${id}`, amount, type, dueDate, now, now],
    ],
  ];
}
