/**
 * Stage 2: Compatibility Matrix, Accessibility, Locale/RTL & 5k Low-End Suite
 * Runs sequentially (`workers=1`) against headless Google Chrome (`NO-EMULATOR` policy).
 */

import fs from 'fs';
import path from 'path';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import {
  assertNoBlankScreen,
  captureAndAuditScreenshot,
  createConfiguredContext,
  launchStageBrowser,
  seedRealisticDataInPage,
  setTheme,
  startPreviewServer,
  waitForAppReady,
} from '../stage1/browserHarness';
import { formatCurrencyINR } from '../../src/core/formatters/currencyFormatter';

const SCREEN_DIR = path.resolve('docs/screens/overnight/stage2');
const AXE_SOURCE = fs.readFileSync(path.resolve('node_modules/axe-core/axe.min.js'), 'utf8');

interface MatrixCheck {
  name: string;
  passed: boolean;
  detail: string;
}

const checks: MatrixCheck[] = [];
const screenshots: string[] = [];

function record(name: string, passed: boolean, detail: string) {
  checks.push({ name, passed, detail });
  console.log(`  [${passed ? 'PASS' : 'FAIL'}] ${name}: ${detail}`);
}

async function main() {
  fs.mkdirSync(SCREEN_DIR, { recursive: true });
  console.log('=== STAGE 2 COMPATIBILITY + A11Y + LOCALE/TZ + 5K LOW-END SUITE ===\n');

  const { server, url } = await startPreviewServer(4183);
  const browser = await launchStageBrowser();

  try {
    // ------------------------------------------------------------------
    // 1. Viewport & Font Scale Matrix (360x640, 390x844, 411x891, 430x932, 800x1280)
    // ------------------------------------------------------------------
    const profiles = [
      { label: '360x640-s1.0', width: 360, height: 640, fontScale: 1.0, capture: false },
      { label: '360x640-s1.3', width: 360, height: 640, fontScale: 1.3, capture: false },
      { label: '360x640-s1.5', width: 360, height: 640, fontScale: 1.5, capture: true },
      { label: '390x844-s1.0', width: 390, height: 844, fontScale: 1.0, capture: false },
      { label: '411x891-s1.0', width: 411, height: 891, fontScale: 1.0, capture: false },
      { label: '430x932-s1.3', width: 430, height: 932, fontScale: 1.3, capture: false },
      { label: '800x1280-s1.0', width: 800, height: 1280, fontScale: 1.0, capture: false },
      { label: '800x1280-s1.3', width: 800, height: 1280, fontScale: 1.3, capture: true },
    ];

    const tabs = ['home', 'expenses', 'lend', 'summary', 'chat'] as const;

    for (const p of profiles) {
      const ctx = await createConfiguredContext(browser, {
        viewport: { width: p.width, height: p.height },
      });
      try {
        const page = await ctx.newPage();
        await page.goto(url, { waitUntil: 'networkidle' });
        await waitForAppReady(page);
        await seedRealisticDataInPage(page);

        await page.evaluate((scale) => {
          document.documentElement.style.fontSize = `${16 * scale}px`;
        }, p.fontScale);
        await page.waitForTimeout(200);

        let worstOverflow = 0;
        let navClipped = false;
        const failedTabs: string[] = [];

        for (const tab of tabs) {
          await page.locator(`#nav-tab-${tab}`).click();
          await page.waitForTimeout(520);
          await assertNoBlankScreen(page, `${p.label}-${tab}`);

          const metrics = await page.evaluate(() => {
            const overflow = Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth);
            const nav = document.querySelector('nav');
            const navRect = nav ? nav.getBoundingClientRect() : null;
            const navOutOfView = navRect ? navRect.bottom > window.innerHeight + 2 || navRect.right > window.innerWidth + 2 : false;
            const hdrBtnsOutOfView = Array.from(document.querySelectorAll('header button')).some((b) => {
              const r = b.getBoundingClientRect();
              return r.width > 0 && (r.right > window.innerWidth + 2 || r.left < -2);
            });
            return { overflow, navOutOfView, hdrBtnsOutOfView };
          });

          if (metrics.overflow > worstOverflow) worstOverflow = metrics.overflow;
          if (metrics.navOutOfView || metrics.hdrBtnsOutOfView) navClipped = true;
          if (metrics.overflow > 4 || metrics.navOutOfView || metrics.hdrBtnsOutOfView) {
            failedTabs.push(`${tab}(ov=${metrics.overflow},nav=${metrics.navOutOfView},hdr=${metrics.hdrBtnsOutOfView})`);
          }
        }

        // Also check ExpenseFormSheet & Settings at extreme profiles
        await page.locator('#nav-tab-expenses').click();
        await page.waitForTimeout(200);
        await page.locator('button[aria-label="Add"]').first().click();
        await page.waitForSelector('[role="dialog"]', { timeout: 5000 });
        await page.waitForTimeout(550);
        const sheetMetrics = await page.evaluate(() => {
          const dlg = document.querySelector('[role="dialog"]');
          if (!dlg) return { ok: false, overflow: 999 };
          const r = dlg.getBoundingClientRect();
          return {
            ok: r.right <= window.innerWidth + 2 && r.bottom <= window.innerHeight + 2,
            overflow: Math.max(0, dlg.scrollWidth - dlg.clientWidth),
          };
        });
        await page.keyboard.press('Escape');
        await page.waitForTimeout(450);

        if (p.capture) {
          await page.locator('#nav-tab-home').click();
          await page.waitForTimeout(600);
          await assertNoBlankScreen(page, `${p.label}-capture-home`);
          const shotPath = path.join(
            SCREEN_DIR,
            p.width === 360 ? 'stage2-360x640-scale1.5.png' : 'stage2-800x1280-tablet.png'
          );
          await captureAndAuditScreenshot(page, shotPath, 'light');
          screenshots.push(shotPath);
        }

        const ok = failedTabs.length === 0 && sheetMetrics.ok && sheetMetrics.overflow <= 4;
        record(
          `viewport_${p.label}`,
          ok,
          `maxOverflow=${worstOverflow}px, navClipped=${navClipped}, sheetOk=${sheetMetrics.ok}, failed=${JSON.stringify(failedTabs)}`
        );
      } finally {
        await ctx.close();
      }
    }

    // ------------------------------------------------------------------
    // 2. Accessibility Audit (axe-core) in Light & Dark across 5 tabs + Settings + Sheet
    // ------------------------------------------------------------------
    const a11yCtx = await createConfiguredContext(browser, { viewport: { width: 430, height: 932 } });
    try {
      const page = await a11yCtx.newPage();
      await page.goto(url, { waitUntil: 'networkidle' });
      await waitForAppReady(page);
      await seedRealisticDataInPage(page);

      for (const mode of ['light', 'dark'] as const) {
        await setTheme(page, mode);
        if (!(await page.evaluate(() => Boolean((window as any).axe)))) {
          await page.addScriptTag({ content: AXE_SOURCE });
        }

        for (const tab of tabs) {
          await page.locator(`#nav-tab-${tab}`).click();
          await page.waitForTimeout(850);

          const axeRes = await page.evaluate(async () => {
            const r = await (window as any).axe.run(document, {
              runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
              rules: {
                'color-contrast': { enabled: true },
              },
            });
            const serious = r.violations.filter(
              (v: any) => v.impact === 'critical' || v.impact === 'serious'
            );
            return {
              totalViolations: r.violations.length,
              seriousCount: serious.length,
              seriousSummary: serious.map((v: any) => `${v.id}(${v.nodes.length})`),
              minorSummary: r.violations.map((v: any) => `${v.id}:${v.impact}(${v.nodes.length})`),
            };
          });

          record(
            `axe_${mode}_${tab}`,
            axeRes.seriousCount === 0,
            `serious=${axeRes.seriousCount} ${JSON.stringify(axeRes.seriousSummary)}, all=${JSON.stringify(axeRes.minorSummary)}`
          );
        }

        // Check Settings sheet a11y (navigate back to Home tab where Settings button lives)
        await page.locator('#nav-tab-home').click();
        await page.waitForTimeout(550);
        await page.locator('button[aria-label="Settings"]').click();
        await page.waitForSelector('[role="dialog"]', { timeout: 5000 });
        await page.waitForTimeout(500);
        const settingsAxe = await page.evaluate(async () => {
          const dlg = document.querySelector('[role="dialog"]') || document;
          const r = await (window as any).axe.run(dlg, {
            runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
          });
          const serious = r.violations.filter(
            (v: any) => v.impact === 'critical' || v.impact === 'serious'
          );
          return {
            seriousCount: serious.length,
            seriousSummary: serious.map((v: any) => `${v.id}(${v.nodes.length})`),
          };
        });
        record(
          `axe_${mode}_settings`,
          settingsAxe.seriousCount === 0,
          `serious=${settingsAxe.seriousCount} ${JSON.stringify(settingsAxe.seriousSummary)}`
        );
        await page.keyboard.press('Escape');
        await page.waitForTimeout(250);
      }

      // Check touch targets & semantic headings on Home
      await page.locator('#nav-tab-home').click();
      await page.waitForTimeout(200);
      const a11ySemantics = await page.evaluate(() => {
        const navBtns = Array.from(document.querySelectorAll('#nav-tab-home, #nav-tab-expenses, #nav-tab-lend, #nav-tab-summary, #nav-tab-chat'));
        const minTarget = Math.min(
          ...navBtns.map((b) => {
            const r = b.getBoundingClientRect();
            return Math.min(r.width, r.height);
          })
        );
        const headings = document.querySelectorAll('h1, h2, h3').length;
        const labeledControls = Array.from(document.querySelectorAll('button')).filter(
          (b) => (b.textContent || '').trim().length > 0 || (b.getAttribute('aria-label') || '').trim().length > 0
        ).length;
        const totalButtons = document.querySelectorAll('button').length;
        return { minTarget: Math.round(minTarget), headings, labeledControls, totalButtons };
      });
      record(
        'a11y_targets_and_headings',
        a11ySemantics.minTarget >= 40 && a11ySemantics.headings >= 1 && a11ySemantics.labeledControls === a11ySemantics.totalButtons,
        `minNavTarget=${a11ySemantics.minTarget}px, headings=${a11ySemantics.headings}, labeledButtons=${a11ySemantics.labeledControls}/${a11ySemantics.totalButtons}`
      );
    } finally {
      await a11yCtx.close();
    }

    // ------------------------------------------------------------------
    // 3. Locale & RTL + Timezone Shift Matrix (en-IN, hi-IN, en-US, ar RTL, UTC-12 / UTC+14)
    // ------------------------------------------------------------------
    assert.ok(formatCurrencyINR(125000).includes('1,25,000'), 'INR grouping check');
    const enUsFmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(1250.5);
    const hiInFmt = new Intl.NumberFormat('hi-IN', { style: 'currency', currency: 'INR' }).format(125000);
    record('locale_number_formatting', enUsFmt.includes('$1,250.50') && hiInFmt.includes('1,25,000'), `en-US=${enUsFmt}, hi-IN=${hiInFmt}`);

    const rtlCtx = await createConfiguredContext(browser, {
      viewport: { width: 430, height: 932 },
      locale: 'ar',
    });
    try {
      const page = await rtlCtx.newPage();
      await page.goto(url, { waitUntil: 'networkidle' });
      await waitForAppReady(page);
      await seedRealisticDataInPage(page);
      await page.evaluate(() => {
        document.documentElement.setAttribute('dir', 'rtl');
        document.documentElement.setAttribute('lang', 'ar');
      });
      await page.waitForTimeout(250);

      const rtlAudit = await page.evaluate(() => {
        const dir = getComputedStyle(document.body).direction;
        const overflow = Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth);
        return { dir, overflow };
      });
      const rtlShot = path.join(SCREEN_DIR, 'stage2-ar-rtl.png');
      await captureAndAuditScreenshot(page, rtlShot, 'light');
      screenshots.push(rtlShot);
      record(
        'locale_ar_rtl_layout',
        rtlAudit.dir === 'rtl' && rtlAudit.overflow <= 4,
        `dir=${rtlAudit.dir}, overflow=${rtlAudit.overflow}px`
      );
    } finally {
      await rtlCtx.close();
    }

    // Timezone shift safety check (UTC-12 -> UTC+14) for streak formatLocalDate & recurring calculateNextDueDate
    const tzScript = `
      import { calculateNextDueDate } from './src/features/settings/recurringEngine';
      import { formatLocalDate } from './src/features/rewards/rewardsEngine';
      const anchor = 1733400000000;
      const nextDaily = calculateNextDueDate(anchor, 'daily');
      const dStr = formatLocalDate(new Date(anchor));
      console.log(JSON.stringify({ tz: process.env.TZ, nextDaily, dStr, futureOk: nextDaily > Date.now() }));
    `;
    const tzNeg = JSON.parse(
      execSync(`npx tsx -e "${tzScript.replace(/\n/g, ' ').replace(/"/g, '\\"')}"`, {
        env: { ...process.env, TZ: 'Etc/GMT+12' },
        encoding: 'utf8',
      }).trim()
    );
    const tzPos = JSON.parse(
      execSync(`npx tsx -e "${tzScript.replace(/\n/g, ' ').replace(/"/g, '\\"')}"`, {
        env: { ...process.env, TZ: 'Pacific/Kiritimati' },
        encoding: 'utf8',
      }).trim()
    );
    record(
      'timezone_shift_recurring_and_streak',
      tzNeg.futureOk && tzPos.futureOk && /^\d{4}-\d{2}-\d{2}$/.test(tzNeg.dStr) && /^\d{4}-\d{2}-\d{2}$/.test(tzPos.dStr),
      `UTC-12=${tzNeg.dStr} (future=${tzNeg.futureOk}), UTC+14=${tzPos.dStr} (future=${tzPos.futureOk})`
    );

    // ------------------------------------------------------------------
    // 4. Low-End 2GB RAM Profile + 5,000 Seeded Expenses + 4x CPU Throttle + Blur Fallback
    // ------------------------------------------------------------------
    const lowCtx = await createConfiguredContext(browser, {
      viewport: { width: 390, height: 844 },
      initialTheme: 'dark',
    });
    try {
      await lowCtx.addInitScript(() => {
        try {
          Object.defineProperty(navigator, 'deviceMemory', { configurable: true, get: () => 2 });
          Object.defineProperty(navigator, 'hardwareConcurrency', { configurable: true, get: () => 2 });
        } catch {
          // ignore
        }
      });

      const page = await lowCtx.newPage();
      const cdp = await lowCtx.newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

      const navStart = Date.now();
      await page.goto(url, { waitUntil: 'networkidle' });
      await waitForAppReady(page);
      const coldLoadMs = Date.now() - navStart;

      // Verify blur auto-fallback engaged on 2GB RAM profile
      const lowPerfAudit = await page.evaluate(() => {
        const attr = document.documentElement.getAttribute('data-reduced-transparency');
        const blurVar = getComputedStyle(document.documentElement).getPropertyValue('--blur-amount').trim();
        return { attr, blurVar };
      });
      record(
        'low_end_2gb_blur_fallback',
        lowPerfAudit.attr === 'true' && lowPerfAudit.blurVar === '0px',
        `data-reduced-transparency=${lowPerfAudit.attr}, --blur-amount=${lowPerfAudit.blurVar}, coldLoadMs=${coldLoadMs}`
      );

      // Seed 5,000 expenses in a single transaction, switch to Expenses tab, and measure scroll responsiveness
      await seedRealisticDataInPage(page);
      const seed5k = await page.evaluate(async () => {
        const t0 = performance.now();
        const api = (window as any).__SpendSense__;
        const db = await api.getDb();
        const base = Date.now();
        const cats = ['cat_food', 'cat_transport', 'cat_shopping', 'cat_coffee'];
        await db.beginTransaction();
        try {
          const CHUNK = 100;
          for (let start = 0; start < 5000; start += CHUNK) {
            const valuesSql: string[] = [];
            for (let i = start; i < start + CHUNK; i++) {
              const dt = base - (i % 180) * 86400000;
              const cat = cats[i % cats.length];
              const amt = 50 + (i % 500);
              valuesSql.push(
                `('exp_5k_${i}','acc_hdfc_bank','${cat}',${amt},'Bulk Item ${i}',${dt},'upi',0,${dt},${dt})`
              );
            }
            await db.run(
              `INSERT INTO expenses (id, account_id, category_id, amount, note, date, payment_mode, is_recurring, created_at, updated_at) VALUES ${valuesSql.join(',')};`,
              [],
              false
            );
          }
          await db.commitTransaction();
        } catch (err) {
          await db.rollbackTransaction();
          throw err;
        }
        api.dataEvents.emit('expenses:changed');
        const cntRes = await db.query('SELECT COUNT(*) as cnt FROM expenses;');
        return { count: Number(cntRes.values?.[0]?.cnt ?? 0), insertMs: Math.round(performance.now() - t0) };
      });

      await page.locator('#nav-tab-expenses').click();
      await page.waitForTimeout(1000);
      const frameStats = await page.evaluate(async () => {
        const scroller =
          document.querySelector('[data-testid="expenses-scroll"]') ||
          Array.from(document.querySelectorAll('div')).find((el) => el.scrollHeight > el.clientHeight + 200) ||
          document.documentElement;
        const deltas: number[] = [];
        // Warm up 2 frames before timing steady-state scroll loop
        for (let w = 0; w < 2; w++) {
          scroller.scrollTop += 160;
          await new Promise((r) => requestAnimationFrame(() => r(null)));
        }
        let last = performance.now();
        for (let step = 0; step < 25; step++) {
          scroller.scrollTop += 200;
          await new Promise((r) => requestAnimationFrame(() => r(null)));
          const now = performance.now();
          deltas.push(now - last);
          last = now;
        }
        const sorted = [...deltas].sort((a, b) => a - b);
        const p95 = sorted[Math.floor(sorted.length * 0.95)] || 0;
        const janky = deltas.filter((d) => d > 90).length;
        const jankPct = Number(((janky / deltas.length) * 100).toFixed(1));
        return { p95Ms: Math.round(p95), jankyFrames: janky, totalFrames: deltas.length, jankPct };
      });

      const fiveKShot = path.join(SCREEN_DIR, 'stage2-lowend-5k-dark.png');
      await captureAndAuditScreenshot(page, fiveKShot, 'dark');
      screenshots.push(fiveKShot);

      record(
        'low_end_5000_expenses_4x_cpu_scroll',
        seed5k.count >= 5000 && coldLoadMs < 3500 && frameStats.jankPct < 8,
        `rows=${seed5k.count}, coldLoad=${coldLoadMs}ms, insertMs=${seed5k.insertMs}ms, scrollP95=${frameStats.p95Ms}ms, jankyFrames=${frameStats.jankyFrames}/${frameStats.totalFrames} (${frameStats.jankPct}%)`
      );
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    } finally {
      await lowCtx.close();
    }
  } finally {
    await browser.close();
    server.httpServer.close();
  }

  const passedCount = checks.filter((c) => c.passed).length;
  console.log(`\n=== STAGE 2 COMPAT MATRIX SUMMARY: ${passedCount}/${checks.length} PASSED ===`);
  if (passedCount < checks.length) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal Stage 2 suite error:', err);
  process.exit(1);
});
