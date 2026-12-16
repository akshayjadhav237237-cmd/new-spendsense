/**
 * SpendSense v2.3.0 Phase 0 & Phase 2 Performance Benchmark (Playwright + CDP)
 *
 * Measures at 412x915 (workers=1) on built dist/:
 *  - Bundle sizes (dist/ total, largest JS chunk, CSS)
 *  - Cold start time & CDP Layout/RecalcStyle/Script/Task durations
 *  - Seed 2000 expenses, 50 lendings, 200 payments via anonymized backup import
 *  - Switch all 5 tabs x 10 (50 switches) @ 1x and @ 6x CPU throttle
 *  - Fling/scroll 2000-row Expenses list x 20 @ 1x and @ 6x CPU throttle
 *  - Open/close Settings & sheets (Add Expense, Add Loan) @ 1x and @ 6x CPU throttle
 *
 * Usage: npx tsx scripts/stage7/perf_benchmark.ts --out docs/perf/before.json
 */

import fs from 'fs';
import path from 'path';
import type { CDPSession, Page } from 'playwright';
import {
  startPreviewServer,
  launchStageBrowser,
  createConfiguredContext,
  waitForAppReady,
} from '../stage1/browserHarness';

function parseOutArg(): string {
  const idx = process.argv.indexOf('--out');
  if (idx >= 0 && process.argv[idx + 1]) {
    return process.argv[idx + 1];
  }
  return 'docs/perf/before.json';
}

function summarizeDurations(samples: number[]) {
  if (samples.length === 0) {
    return { count: 0, jankyPct: 0, over50MsCount: 0, over100MsCount: 0, maxMs: 0, p50Ms: 0, p90Ms: 0, p95Ms: 0, p99Ms: 0 };
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const pick = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * (sorted.length - 1)))];
  const janky = samples.filter((d) => d > 16.67).length;
  return {
    count: samples.length,
    jankyPct: Number(((janky / samples.length) * 100).toFixed(2)),
    over50MsCount: samples.filter((d) => d > 50).length,
    over100MsCount: samples.filter((d) => d > 100).length,
    maxMs: Number(sorted[sorted.length - 1].toFixed(2)),
    p50Ms: Number(pick(50).toFixed(2)),
    p90Ms: Number(pick(90).toFixed(2)),
    p95Ms: Number(pick(95).toFixed(2)),
    p99Ms: Number(pick(99).toFixed(2)),
  };
}

function getBundleMetrics() {
  const distDir = path.resolve('dist');
  const assetsDir = path.join(distDir, 'assets');
  const jsFiles: { name: string; bytes: number }[] = [];
  const cssFiles: { name: string; bytes: number }[] = [];
  if (fs.existsSync(assetsDir)) {
    for (const f of fs.readdirSync(assetsDir)) {
      const full = path.join(assetsDir, f);
      if (!fs.statSync(full).isFile()) continue;
      const bytes = fs.statSync(full).size;
      if (f.endsWith('.js')) jsFiles.push({ name: f, bytes });
      else if (f.endsWith('.css')) cssFiles.push({ name: f, bytes });
    }
  }
  jsFiles.sort((a, b) => b.bytes - a.bytes);
  const totalJsBytes = jsFiles.reduce((s, f) => s + f.bytes, 0);
  const totalCssBytes = cssFiles.reduce((s, f) => s + f.bytes, 0);
  return {
    indexHtmlBytes: fs.existsSync(path.join(distDir, 'index.html'))
      ? fs.statSync(path.join(distDir, 'index.html')).size
      : 0,
    jsChunkCount: jsFiles.length,
    totalJsBytes,
    largestJsChunk: jsFiles[0] || { name: 'none', bytes: 0 },
    totalCssBytes,
  };
}

function buildAnonymizedLargeBackup(): string {
  const now = 1797000000000;
  const ONE_DAY = 86400_000;
  const categories = [
    { id: 'cat_food', name: 'Food', icon: 'utensils', color: '#E11D48', type: 'expense', is_default: 1, sort_order: 1, created_at: now },
    { id: 'cat_transport', name: 'Transport', icon: 'car', color: '#3B82F6', type: 'expense', is_default: 1, sort_order: 2, created_at: now },
    { id: 'cat_shopping', name: 'Shopping', icon: 'shopping-bag', color: '#8B5CF6', type: 'expense', is_default: 1, sort_order: 3, created_at: now },
    { id: 'cat_utilities', name: 'Utilities', icon: 'zap', color: '#F59E0B', type: 'expense', is_default: 1, sort_order: 4, created_at: now },
  ];
  const accounts = [
    { id: 'acc_cash_default', name: 'Cash Wallet', type: 'cash', balance: 25000, currency: '₹', is_default: 1, created_at: now, updated_at: now },
    { id: 'acc_bank_a', name: 'Bank Primary', type: 'bank', balance: 150000, currency: '₹', is_default: 0, created_at: now, updated_at: now },
  ];
  const borrowers = Array.from({ length: 10 }, (_, i) => ({
    id: `bor_bench_${i}`,
    name: `Contact ${String(i + 1).padStart(2, '0')}`,
    phone: `+91 90000 000${String(i).padStart(2, '0')}`,
    email: null,
    notes: 'Synthetic benchmark contact',
    created_at: now - 100 * ONE_DAY,
    updated_at: now,
  }));

  const expenses = Array.from({ length: 2000 }, (_, i) => ({
    id: `exp_bench_${i}`,
    account_id: i % 2 === 0 ? 'acc_bank_a' : 'acc_cash_default',
    category_id: categories[i % categories.length].id,
    amount: 50 + (i % 40) * 25,
    note: `Bench Expense Item #${i}`,
    date: now - (i % 10) * ONE_DAY - (i % 20) * 1800_000,
    payment_mode: i % 3 === 0 ? 'cash' : 'upi',
    is_recurring: 0,
    created_at: now - i * 1000,
    updated_at: now - i * 1000,
  }));

  const lendings = Array.from({ length: 50 }, (_, i) => ({
    id: `len_bench_${i}`,
    borrower_id: borrowers[i % borrowers.length].id,
    amount: 1000 + (i % 5) * 500,
    type: 'lent',
    due_date: now + ((i % 15) - 5) * ONE_DAY,
    status: i < 10 ? 'settled' : i % 3 === 0 ? 'overdue' : 'pending',
    note: `Bench Loan #${i}`,
    created_at: now - (60 - i) * ONE_DAY,
    updated_at: now,
  }));

  const payments = Array.from({ length: 200 }, (_, i) => ({
    id: `pay_bench_${i}`,
    lending_id: lendings[i % lendings.length].id,
    amount: 50,
    payment_date: now - (i % 30) * ONE_DAY,
    note: `Bench Installment #${i}`,
    created_at: now - i * 1000,
  }));

  return JSON.stringify({
    version: 2,
    app: 'SpendSense',
    signature: 'SPENDSENSE_V2_BACKUP',
    exportedAt: now,
    metadata: {
      version: 2,
      appName: 'SpendSense v2',
      exportTimestamp: now,
      totalRecords: expenses.length + lendings.length + payments.length + borrowers.length + accounts.length + categories.length + 4,
      recordCounts: {
        settings: 4,
        accounts: accounts.length,
        categories: categories.length,
        expenses: expenses.length,
        receipts: 0,
        borrowers: borrowers.length,
        lendings: lendings.length,
        payments: payments.length,
        recurring: 0,
        goals: 0,
        chat: 0,
      },
    },
    data: {
      settings: [
        { key: 'user_name', value: 'Bench User', updated_at: now },
        { key: 'currency_symbol', value: '₹', updated_at: now },
        { key: 'monthly_budget', value: '80000', updated_at: now },
        { key: 'has_completed_onboarding', value: 'true', updated_at: now },
      ],
      accounts,
      categories,
      expenses,
      receipts: [],
      borrowers,
      lendings,
      payments,
      recurring: [],
      goals: [],
      chat: [],
    },
  });
}

async function getCdpMetricMap(cdp: CDPSession): Promise<Record<string, number>> {
  const { metrics } = await cdp.send('Performance.getMetrics');
  const out: Record<string, number> = {};
  for (const m of metrics) out[m.name] = m.value;
  return out;
}

async function startFrameAndLongTaskMonitor(page: Page) {
  await page.evaluate(() => {
    const win = window as any;
    if (win.__perfCleanup) win.__perfCleanup();
    win.__perfFrames = [] as number[];
    win.__perfLongTasks = [] as number[];
    let running = true;
    let last = performance.now();
    const rafTick = (now: number) => {
      if (!running) return;
      win.__perfFrames.push(now - last);
      last = now;
      requestAnimationFrame(rafTick);
    };
    requestAnimationFrame(rafTick);

    let obs: PerformanceObserver | null = null;
    if (typeof PerformanceObserver !== 'undefined') {
      try {
        obs = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            win.__perfLongTasks.push(entry.duration);
          }
        });
        obs.observe({ entryTypes: ['longtask'] });
      } catch {
        // Ignore if longtask unsupported
      }
    }
    win.__perfCleanup = () => {
      running = false;
      obs?.disconnect();
    };
  });
}

async function collectFrameAndLongTaskMonitor(page: Page) {
  return page.evaluate(() => {
    const win = window as any;
    const frames: number[] = (win.__perfFrames || []).slice(1);
    const longTasks: number[] = win.__perfLongTasks || [];
    if (win.__perfCleanup) win.__perfCleanup();
    return { frames, longTasks };
  });
}

async function runProfilePass(
  page: Page,
  cdp: CDPSession,
  cpuThrottleRate: number
) {
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuThrottleRate });
  await page.waitForTimeout(150);

  // 1. Switch through all 5 tabs x 10 (50 switches)
  const tabs = ['#nav-tab-expenses', '#nav-tab-lend', '#nav-tab-summary', '#nav-tab-chat', '#nav-tab-home'];
  const beforeTabMetrics = await getCdpMetricMap(cdp);
  await startFrameAndLongTaskMonitor(page);
  const tabLatencies: number[] = [];
  const tStart = performance.now();
  for (let round = 0; round < 10; round++) {
    for (const sel of tabs) {
      const s0 = performance.now();
      await page.locator(sel).click();
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      tabLatencies.push(performance.now() - s0);
    }
  }
  const tabWallMs = performance.now() - tStart;
  const tabMonitor = await collectFrameAndLongTaskMonitor(page);
  const afterTabMetrics = await getCdpMetricMap(cdp);

  // 2. Scroll/fling 2000-row Expenses list x 20
  await page.locator('#nav-tab-expenses').click();
  await page.waitForTimeout(350);
  const beforeScrollMetrics = await getCdpMetricMap(cdp);
  await startFrameAndLongTaskMonitor(page);
  const sStart = performance.now();
  for (let i = 0; i < 20; i++) {
    const stepY = (i % 2 === 0 ? 1 : -1) * 1400;
    await page.evaluate((dy) => {
      const container = document.querySelector('[role="tabpanel"]');
      if (container) container.scrollBy({ top: dy, behavior: 'instant' as any });
    }, stepY);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
  }
  const scrollWallMs = performance.now() - sStart;
  const scrollMonitor = await collectFrameAndLongTaskMonitor(page);
  const afterScrollMetrics = await getCdpMetricMap(cdp);

  // 3. Open & close Settings + Add Expense sheet + Lend Add Loan sheet
  const beforeSheetMetrics = await getCdpMetricMap(cdp);
  await startFrameAndLongTaskMonitor(page);
  const shStart = performance.now();

  // Open Add Expense sheet
  await page.locator('button[aria-label*="Add" i]').first().click();
  await page.waitForSelector('[role="dialog"]', { timeout: 5000 }).catch(() => null);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  // Switch to Home and open Settings
  await page.locator('#nav-tab-home').click();
  await page.waitForTimeout(250);
  const settingsBtn = page.locator('button[aria-label*="Setting" i]').first();
  if ((await settingsBtn.count()) > 0) {
    await settingsBtn.click();
    await page.waitForTimeout(300);
    const closeSettingsBtn = page.locator('button[aria-label*="Back" i], button[aria-label*="Close" i]').first();
    if ((await closeSettingsBtn.count()) > 0) {
      await closeSettingsBtn.click();
    } else {
      await page.keyboard.press('Escape');
    }
    await page.waitForTimeout(250);
  }

  // Switch to Lend and open Add Loan sheet
  await page.locator('#nav-tab-lend').click();
  await page.waitForTimeout(250);
  await page.locator('button[aria-label*="Add" i], button:has-text("Add Loan")').first().click();
  await page.waitForSelector('[role="dialog"]', { timeout: 5000 }).catch(() => null);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  const sheetWallMs = performance.now() - shStart;
  const sheetMonitor = await collectFrameAndLongTaskMonitor(page);
  const afterSheetMetrics = await getCdpMetricMap(cdp);

  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });

  const diff = (a: Record<string, number>, b: Record<string, number>) => ({
    layoutMs: Number((((b.LayoutDuration || 0) - (a.LayoutDuration || 0)) * 1000).toFixed(2)),
    recalcStyleMs: Number((((b.RecalcStyleDuration || 0) - (a.RecalcStyleDuration || 0)) * 1000).toFixed(2)),
    scriptMs: Number((((b.ScriptDuration || 0) - (a.ScriptDuration || 0)) * 1000).toFixed(2)),
    taskMs: Number((((b.TaskDuration || 0) - (a.TaskDuration || 0)) * 1000).toFixed(2)),
  });

  const combinedFrames = [...tabMonitor.frames, ...scrollMonitor.frames, ...sheetMonitor.frames];
  return {
    cpuThrottleRate,
    tabSwitches50: {
      wallMs: Number(tabWallMs.toFixed(1)),
      switchLatency: summarizeDurations(tabLatencies),
      frames: summarizeDurations(tabMonitor.frames),
      longTasksOver50Ms: tabMonitor.longTasks.filter((d) => d > 50).length,
      maxLongTaskMs: Number(Math.max(0, ...tabMonitor.longTasks).toFixed(2)),
      cdp: diff(beforeTabMetrics, afterTabMetrics),
    },
    expensesScroll20: {
      wallMs: Number(scrollWallMs.toFixed(1)),
      frames: summarizeDurations(scrollMonitor.frames),
      longTasksOver50Ms: scrollMonitor.longTasks.filter((d) => d > 50).length,
      maxLongTaskMs: Number(Math.max(0, ...scrollMonitor.longTasks).toFixed(2)),
      cdp: diff(beforeScrollMetrics, afterScrollMetrics),
    },
    sheetsAndSettings: {
      wallMs: Number(sheetWallMs.toFixed(1)),
      frames: summarizeDurations(sheetMonitor.frames),
      longTasksOver50Ms: sheetMonitor.longTasks.filter((d) => d > 50).length,
      maxLongTaskMs: Number(Math.max(0, ...sheetMonitor.longTasks).toFixed(2)),
      cdp: diff(beforeSheetMetrics, afterSheetMetrics),
    },
    overallFrames: summarizeDurations(combinedFrames),
  };
}

async function main() {
  const outPath = parseOutArg();
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const bundle = getBundleMetrics();

  const { server, url } = await startPreviewServer(4189);
  const browser = await launchStageBrowser();
  try {
    const context = await createConfiguredContext(browser, {
      viewport: { width: 412, height: 915 },
      initialTheme: 'light',
    });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');

    const navStart = performance.now();
    await page.goto(url, { waitUntil: 'load' });
    await waitForAppReady(page, 25000);
    const coldReadyMs = Number((performance.now() - navStart).toFixed(1));

    const backupJson = buildAnonymizedLargeBackup();
    const importRes = await page.evaluate(async (jsonStr) => {
      const api = (window as any).__SpendSense__;
      const t0 = performance.now();
      const res = await api.importDataFromString(jsonStr, { replaceExisting: true });
      const importMs = performance.now() - t0;
      const db = await api.getDb();
      const expCount = (await db.query('SELECT COUNT(*) as c FROM expenses')).values?.[0]?.c ?? 0;
      const lenCount = (await db.query('SELECT COUNT(*) as c FROM lendings')).values?.[0]?.c ?? 0;
      const payCount = (await db.query('SELECT COUNT(*) as c FROM payments')).values?.[0]?.c ?? 0;
      return { res, importMs: Number(importMs.toFixed(1)), counts: { expCount, lenCount, payCount } };
    }, backupJson);

    await page.waitForTimeout(500);
    const pass1x = await runProfilePass(page, cdp, 1);
    const pass6x = await runProfilePass(page, cdp, 6);
    await context.close();

    const report = {
      timestamp: new Date().toISOString(),
      environment: {
        mode: 'Playwright + CDP emulation (UNVERIFIED ON REAL PHONE: adb devices empty)',
        viewport: '412x915',
      },
      bundle,
      coldReadyMs,
      seededImport: importRes,
      runs: {
        throttle1x: pass1x,
        throttle6x: pass6x,
      },
    };
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf-8');
    console.log(`Saved benchmark report -> ${outPath}`);
    console.log(JSON.stringify({ bundle, coldReadyMs, counts: importRes.counts, throttle1x: pass1x.overallFrames, throttle6xTabLongTasks: pass6x.tabSwitches50.longTasksOver50Ms, throttle6xOverall: pass6x.overallFrames }, null, 2));
  } finally {
    await browser.close().catch(() => {});
    server.httpServer.close();
  }
}

main().catch((err) => {
  console.error('❌ perf_benchmark failed:', err);
  process.exit(1);
});
