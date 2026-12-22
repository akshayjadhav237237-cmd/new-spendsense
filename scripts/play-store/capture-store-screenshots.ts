/**
 * Play Store phone screenshots: plain app screens with demo data, 1080x1920
 * (9:16, inside Play's 2:1 limit). No device frames or captions.
 *
 * Usage: npm run build && npx tsx scripts/play-store/capture-store-screenshots.ts [outDir]
 */
import fs from 'node:fs';
import path from 'node:path';
import { preview } from 'vite';
import { chromium, type Page } from 'playwright';
import { seedShowcaseData } from '../stage5/seedShowcaseData';
import { resolveChromeExecutablePath } from '../stage1/browserHarness';

const outDir = path.resolve(process.argv[2] ?? 'docs/play-store/screenshots');
const PORT = 5198;
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  // Numbers shift when a screen is added, so old captures must not stay behind.
  for (const f of fs.readdirSync(outDir)) if (/^\d\d-.*\.png$/.test(f)) fs.rmSync(path.join(outDir, f));
  const server = await preview({ preview: { port: PORT, strictPort: true, host: 'localhost' }, logLevel: 'error' });
  const browser = await chromium.launch({ executablePath: resolveChromeExecutablePath(), args: ['--no-sandbox'] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true, timezoneId: 'Asia/Kolkata', locale: 'en-IN' });
    await ctx.addInitScript(() => {
      (window as any).__name = (window as any).__name || ((fn: any) => fn);
      localStorage.setItem('spendsense_onboarding_dismissed', 'true');
      localStorage.setItem('spendsense_has_onboarded', 'true');
      localStorage.setItem('spendsense_appearance', 'light');
      localStorage.setItem('spendsense_theme', 'light');
    });
    const page: Page = await ctx.newPage();
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
    await page.waitForSelector('#root', { timeout: 20000 });
    await delay(1200);
    await page.evaluate(() => (window as any).__SpendSense__?.closeIntegrityAlert?.());
    await seedShowcaseData(page);
    await delay(1000);

    let n = 0;
    const shot = async (name: string) => {
      await delay(900);
      n += 1;
      const file = path.join(outDir, `${String(n).padStart(2, '0')}-${name}.png`);
      await page.screenshot({ path: file });
      console.log('  saved', path.relative(process.cwd(), file));
    };
    const tab = async (id: string) => {
      await page.locator(`#nav-tab-${id}`).click();
      await delay(500);
    };

    await tab('home'); await shot('home');
    // Bank SMS is the feature declared to Play, so it comes right after Home.
    await page.getByRole('button', { name: 'Settings', exact: true }).first().click();
    await delay(700);
    await page.getByText('Bank SMS', { exact: true }).first().click();
    await shot('bank-sms');
    await page.keyboard.press('Escape'); await delay(400);
    await page.keyboard.press('Escape'); await delay(600);
    await tab('expenses'); await shot('expenses');
    await tab('summary'); await shot('summary');
    await tab('lend'); await shot('lend');
    try {
      await page.locator('button[aria-haspopup="menu"]').first().click();
      await delay(300);
      await page.getByRole('menuitem', { name: /^Remind/ }).first().click();
      await shot('remind');
      await page.keyboard.press('Escape'); await delay(400);
    } catch (e) {
      console.warn('  skipped remind sheet:', String(e).slice(0, 120));
    }
    await tab('chat'); await shot('chat');
  } finally {
    await browser.close();
    await new Promise<void>((r) => server.httpServer.close(() => r()));
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
