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
import { pathToFileURL } from 'node:url';

const outDir = path.resolve(process.argv[2] ?? 'docs/play-store/screenshots');
const PORT = 5198;
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const server = await preview({ build: { outDir: process.env.SS_PREVIEW_DIR ?? 'dist' }, preview: { port: PORT, strictPort: true, host: 'localhost' }, logLevel: 'error' });
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const graphic = await browser.newPage({ viewport: { width: 512, height: 512 } });
    // Reuse the exact launcher artwork without the favicon's rounded mask.
    const icon = fs.readFileSync('public/favicon.svg', 'utf8').replace('clip-path="url(#c)"', '');
    await graphic.setContent(`<style>body {margin:0} svg {width:512px;height:512px}</style>${icon}`);
    await graphic.screenshot({ path: path.join(outDir, '../icon-512.png'), clip: { x:0, y:0, width:512, height:512 } });
    let n = 0;
    for (const mode of ['light', 'dark'] as const) {
      const ctx = await browser.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true, timezoneId: 'Asia/Kolkata', locale: 'en-IN' });
      await ctx.addInitScript((appearance) => {
        (window as any).__name = (window as any).__name || ((fn: any) => fn);
        localStorage.setItem('spendsense_onboarding_dismissed', 'true');
        localStorage.setItem('spendsense_has_onboarded', 'true');
        localStorage.setItem('spendsense_appearance', appearance);
        localStorage.setItem('spendsense_theme', appearance);
      }, mode);
      const page: Page = await ctx.newPage();
      await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
      await page.waitForSelector('#root', { timeout: 20000 });
      await delay(1200);
      await page.evaluate(() => (window as any).__SpendSense__?.closeIntegrityAlert?.());
      await seedShowcaseData(page);
      await delay(1000);

      const shot = async (name: string) => {
        await delay(900);
        if (await page.locator('#dev-seed-btn, [aria-label^="Amount hidden"]').count()) throw Error('Unexpected private or debug content');
        n += 1;
        const file = path.join(outDir, `${String(n).padStart(2, '0')}-${name}.png`);
        await page.screenshot({ path: file });
        console.log('  saved', path.relative(process.cwd(), file));
      };
      const tab = async (id: string) => {
        await page.locator(`#nav-tab-${id}`).click();
        await delay(500);
      };

      if (mode === 'light') {
        await tab('home'); await shot('home');
        await tab('expenses'); await shot('expenses');
        await tab('summary'); await shot('summary');
      } else {
        await tab('lend'); await shot('lend');
        await page.locator('button[aria-haspopup="menu"]').first().click();
        await delay(300);
        await page.getByRole('menuitem', { name: /^Remind/ }).first().click();
        await shot('remind');
        await page.keyboard.press('Escape'); await delay(400);
        await tab('chat'); await shot('chat');
      }
      await ctx.close();
    }
    await graphic.setViewportSize({ width: 1024, height: 500 });
    await graphic.goto(pathToFileURL(path.resolve('scripts/play-store/feature-graphic.html')).href);
    await graphic.evaluate(() => document.fonts.ready);
    await graphic.screenshot({ path: path.join(outDir, '../feature-graphic.png') });
  } finally {
    await browser.close();
    await new Promise<void>((r) => server.httpServer.close(() => r()));
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
