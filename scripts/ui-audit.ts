/**
 * UI audit: screenshots every main screen and sheet (light + dark, 3 phone sizes)
 * and reports layout defects measured in the DOM:
 *   - hscroll:   page content wider than the viewport
 *   - clipped:   element whose text is cut off (overflow hidden, scrollWidth > clientWidth, no ellipsis)
 *   - offscreen: visible element extending past the left/right viewport edge
 *   - under-nav: last content or sheet button hidden behind the bottom nav
 *   - tiny:      interactive control smaller than 44x44
 *
 * Usage: npx tsx scripts/ui-audit.ts [outDir] [--sizes=360x640,390x844,430x932] [--modes=light,dark]
 * Serves the production bundle in dist/ (run `npm run build` first) on port 5199.
 */
import fs from 'fs';
import path from 'path';
import { preview } from 'vite';
import { chromium, Page } from 'playwright';
import { resolveChromeExecutablePath } from './stage1/browserHarness';
import { seedShowcaseData } from './stage5/seedShowcaseData';

const args = process.argv.slice(2);
const outDir = path.resolve(args.find((a) => !a.startsWith('--')) ?? 'ui-audit-out');
const sizes = (args.find((a) => a.startsWith('--sizes='))?.slice(8) ?? '360x640,390x844,430x932')
  .split(',')
  .map((s) => s.split('x').map(Number) as [number, number]);
const modes = (args.find((a) => a.startsWith('--modes='))?.slice(8) ?? 'light,dark').split(',') as Array<'light' | 'dark'>;
const PORT = 5199;
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Finding { screen: string; kind: string; detail: string }
const findings: Finding[] = [];

async function measure(page: Page, screen: string, tag: string) {
  const res = await page.evaluate(() => {
    const out: Array<{ kind: string; detail: string }> = [];
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const desc = (el: Element) => {
      const t = (el.getAttribute('aria-label') || (el as HTMLElement).innerText || '').trim().replace(/\s+/g, ' ').slice(0, 40);
      return `<${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}> "${t}"`;
    };
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05;
    };
    if (document.documentElement.scrollWidth > vw + 1) {
      out.push({ kind: 'hscroll', detail: `document ${document.documentElement.scrollWidth}px > viewport ${vw}px` });
    }
    const nav = document.querySelector('nav, [data-bottom-nav]') as HTMLElement | null;
    const navTop = nav ? nav.getBoundingClientRect().top : vh;
    const seen = new Set<string>();
    for (const el of Array.from(document.body.querySelectorAll('*'))) {
      if (!visible(el)) continue;
      if (el.closest('svg')) continue;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent || '').trim().length > 0);
      if (own && (cs.overflowX === 'hidden' || cs.overflow === 'hidden') && el.scrollWidth > el.clientWidth + 1 && cs.textOverflow !== 'ellipsis') {
        const k = 'clipped' + desc(el);
        if (!seen.has(k)) { seen.add(k); out.push({ kind: 'clipped', detail: `${desc(el)} scrollW ${el.scrollWidth} > ${el.clientWidth}` }); }
      }
      if (own && cs.webkitLineClamp === 'none' && cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) {
        const k = 'ellipsis' + desc(el);
        if (!seen.has(k)) { seen.add(k); out.push({ kind: 'truncated', detail: `${desc(el)} (ellipsis ${el.clientWidth}/${el.scrollWidth})` }); }
      }
      if (own && (r.right > vw + 1 || r.left < -1) && !el.closest('[aria-hidden="true"]')) {
        const k = 'off' + desc(el);
        if (!seen.has(k)) { seen.add(k); out.push({ kind: 'offscreen', detail: `${desc(el)} x ${Math.round(r.left)}..${Math.round(r.right)} (vw ${vw})` }); }
      }
      const isCtl = el.matches('button, a[href], [role="button"], input, select, textarea, [role="tab"]');
      if (isCtl && (r.width < 43.5 || r.height < 43.5) && r.bottom <= vh && r.top >= 0 && !(el as HTMLInputElement).disabled) {
        const k = 'tiny' + desc(el);
        if (!seen.has(k)) { seen.add(k); out.push({ kind: 'tiny', detail: `${desc(el)} ${Math.round(r.width)}x${Math.round(r.height)}` }); }
      }
    }
    // Sheet primary action hidden under keyboard / nav / viewport bottom
    const sheet = document.querySelector('[data-sheet-root="true"] [role="dialog"], [data-sheet-root="true"]');
    if (sheet) {
      for (const b of Array.from(sheet.querySelectorAll('button'))) {
        if (!visible(b)) continue;
        const r = b.getBoundingClientRect();
        if (r.bottom > vh + 1) out.push({ kind: 'under-nav', detail: `sheet button ${desc(b)} bottom ${Math.round(r.bottom)} > viewport ${vh}` });
      }
    } else {
      const scroller = document.querySelector('[role="tabpanel"]') as HTMLElement | null;
      if (scroller && nav) {
        const last = Array.from(scroller.querySelectorAll('button, a, p, span, div')).filter(visible).pop();
        if (last) {
          const lr = last.getBoundingClientRect();
          if (scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 4 && lr.bottom > navTop + 1) {
            out.push({ kind: 'under-nav', detail: `last element ${desc(last)} bottom ${Math.round(lr.bottom)} > nav top ${Math.round(navTop)}` });
          }
        }
      }
    }
    return out;
  });
  for (const f of res) findings.push({ screen: tag, ...f });
  void screen;
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const server = await preview({ preview: { port: PORT, strictPort: true, host: 'localhost' }, logLevel: 'error' });
  const browser = await chromium.launch({ executablePath: resolveChromeExecutablePath(), args: ['--no-sandbox'] });
  try {
    for (const [w, h] of sizes) {
      for (const mode of modes) {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
        await ctx.addInitScript((m) => {
          (window as any).__name = (window as any).__name || ((fn: any) => fn);
          localStorage.setItem('spendsense_onboarding_dismissed', 'true');
          localStorage.setItem('spendsense_has_onboarded', 'true');
          localStorage.setItem('spendsense_appearance', m);
          localStorage.setItem('spendsense_theme', m);
        }, mode);
        const page = await ctx.newPage();
        page.on('pageerror', (e) => findings.push({ screen: `${w}x${h}-${mode}`, kind: 'pageerror', detail: String(e).slice(0, 200) }));
        await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
        await page.waitForSelector('#root', { timeout: 20000 });
        await delay(1200);
        await page.evaluate(() => (window as any).__SpendSense__?.closeIntegrityAlert?.());
        await seedShowcaseData(page);
        await delay(800);

        const tag = (n: string) => `${w}x${h}-${mode}-${n}`;
        const snap = async (n: string) => {
          await delay(400);
          await page.screenshot({ path: path.join(outDir, `${tag(n)}.png`) });
          await measure(page, n, tag(n));
        };
        const scrollFull = async (n: string) => {
          // scroll main scroller to bottom and capture the end state
          await page.evaluate(() => {
            const s = document.querySelector('[role="tabpanel"]') as HTMLElement | null;
            (s || document.scrollingElement)?.scrollTo({ top: 1e6 });
          });
          await snap(`${n}-bottom`);
          await page.evaluate(() => {
            const s = document.querySelector('[role="tabpanel"]') as HTMLElement | null;
            (s || document.scrollingElement)?.scrollTo({ top: 0 });
          });
        };
        const closeSheet = async () => {
          await page.keyboard.press('Escape');
          await delay(350);
        };

        for (const t of ['home', 'expenses', 'lend', 'summary', 'chat']) {
          await page.locator(`#nav-tab-${t}`).click();
          await delay(500);
          await snap(t);
          await scrollFull(t);
        }
        // Add expense sheet
        await page.locator('#nav-tab-expenses').click();
        await delay(400);
        const add = page.locator('button[aria-label="Add"]').first();
        if (await add.count()) { await add.click(); await delay(600); await snap('sheet-add'); await closeSheet(); }
        // Settings
        await page.locator('#nav-tab-home').click();
        await delay(300);
        const settings = page.locator('button[aria-label="Settings"]').first();
        if (await settings.count()) {
          await settings.click(); await delay(700);
          await snap('settings');
          await scrollFull('settings');
          await page.keyboard.press('Escape'); await delay(300);
        }
        // Overlays: lend form, payment sheet, row menu, subscriptions, recap, confirm dialog
        const tryOverlay = async (name: string, open: () => Promise<void>) => {
          try { await open(); await delay(1000); await snap(name); } catch { /* optional */ }
          await closeSheet(); await closeSheet();
        };
        await page.locator('#nav-tab-lend').click(); await delay(400);
        await tryOverlay('ov-lend-form', async () => { await page.locator('button[aria-label="Add loan"]').first().click(); });
        await tryOverlay('ov-payment', async () => { await page.getByRole('button', { name: 'Payment', exact: true }).first().click(); });
        await tryOverlay('ov-lend-menu', async () => { await page.locator('[data-testid="borrower-profile-btn"]').first().waitFor(); await page.locator('button[aria-haspopup="menu"]').first().click(); });
        await page.locator('#nav-tab-summary').click(); await delay(400);
        await tryOverlay('ov-subs', async () => { await page.getByRole('button', { name: /Subscriptions/ }).first().click(); });
        await tryOverlay('ov-recap', async () => { await page.getByRole('button', { name: /Weekly Recap/ }).first().click(); });
        await page.locator('#nav-tab-expenses').click(); await delay(400);
        await tryOverlay('ov-exp-menu', async () => { await page.locator('button[aria-haspopup="menu"]').first().click(); });
        // Secondary sheets reachable from Settings
        const settingsRows = ['Category Budgets', 'Bank SMS', 'Recurring Expenses', 'Lending Reminders', 'Backups', 'Category rules', 'Reminder History', 'Add wallet'];
        for (const row of settingsRows) {
          await page.locator('#nav-tab-home').click(); await delay(300);
          await tryOverlay(`ov-set-${row.split(/[ ,]/)[0].toLowerCase()}-${row.split(' ').pop()!.toLowerCase()}`, async () => {
            await page.locator('button[aria-label="Settings"]').first().click(); await delay(500);
            const el = page.getByText(row, { exact: true }).first();
            await el.scrollIntoViewIfNeeded();
            if (row === 'Reminder History') await page.getByRole('button', { name: 'History', exact: true }).last().click();
            else await el.click();
          });
          await page.keyboard.press('Escape'); await delay(300);
        }
        // Expense flows
        await page.locator('#nav-tab-expenses').click(); await delay(400);
        await tryOverlay('ov-split', async () => { await page.locator('button[aria-haspopup="menu"]').first().click(); await delay(250); await page.getByRole('menuitem', { name: /Split/ }).first().click(); });
        await tryOverlay('ov-voice', async () => { await page.locator('button[aria-label="Add"]').first().click(); await delay(500); await page.getByRole('button', { name: /Voice Entry/ }).click(); });
        await tryOverlay('ov-scan', async () => { await page.locator('button[aria-label="Add"]').first().click(); await delay(500); await page.getByRole('button', { name: /Scan receipt/i }).click(); });
        await tryOverlay('ov-edit', async () => { await page.locator('button[aria-haspopup="menu"]').first().click(); await delay(250); await page.getByRole('menuitem', { name: /Edit$|^Edit/ }).first().click(); });
        // Lend flows
        await page.locator('#nav-tab-lend').click(); await delay(400);
        await tryOverlay('ov-borrower', async () => { await page.locator('[data-testid="borrower-profile-btn"]').first().click(); });
        await tryOverlay('ov-payment2', async () => { await page.getByText('Payment', { exact: true }).first().click(); });
        await tryOverlay('ov-remind-sheet', async () => { await page.locator('#nav-tab-lend').scrollIntoViewIfNeeded(); await page.locator('button[aria-haspopup="menu"]').first().click(); await delay(250); await page.getByRole('menuitem', { name: /^Remind/ }).first().click(); });
        await tryOverlay('ov-sms-disclosure', async () => { await page.locator('#nav-tab-expenses').click(); await delay(400); const b = page.getByRole('button', { name: /bank sms|sms inbox|from sms/i }).first(); await b.click(); await delay(500); const allow = page.getByRole('button', { name: /scan|allow|turn on|read/i }).first(); if (await allow.count()) await allow.click(); });
        await page.locator('#nav-tab-lend').click(); await delay(400);
        await tryOverlay('ov-filter', async () => { await page.locator('button[aria-label^="Filter"]').first().click(); });
        // Summary: goals
        await page.locator('#nav-tab-summary').click(); await delay(400);
        await tryOverlay('ov-goal', async () => { await page.getByRole('button', { name: /goal/i }).first().click(); });
        await tryOverlay('ov-budget-edit', async () => { await page.locator('[aria-label$="budget"]').first().scrollIntoViewIfNeeded(); await page.locator('[aria-label$="budget"]').first().click(); });
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
    await new Promise<void>((r) => server.httpServer.close(() => r()));
  }

  const byKind = new Map<string, number>();
  for (const f of findings) byKind.set(f.kind, (byKind.get(f.kind) ?? 0) + 1);
  fs.writeFileSync(path.join(outDir, 'findings.json'), JSON.stringify(findings, null, 2));
  console.log(`\nUI AUDIT: ${findings.length} findings`, Object.fromEntries(byKind));
  for (const f of findings.slice(0, 120)) console.log(`  [${f.kind}] ${f.screen}: ${f.detail}`);
  console.log(`\nScreenshots + findings.json in ${outDir}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
