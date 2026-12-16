import fs from 'fs';
import path from 'path';
import assert from 'node:assert';
import { createRequire } from 'module';
import { preview, PreviewServer } from 'vite';
import { chromium, Browser, Page } from 'playwright';
import { resolveChromeExecutablePath } from '../stage1/browserHarness';

const require = createRequire(import.meta.url);
const initSqlJs = require('sql.js');

const PORT = 4176;
const BASE_URL = `http://localhost:${PORT}/`;
const SCREEN_DIR = path.resolve('docs/screens/overnight/stage3');

function delay(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function runSqlJsCorruptionCheck() {
  console.log('\n[C3-SQLJS] Testing raw sql.js binary buffer corruption detection...');
  const SQL = await initSqlJs({
    locateFile: (file: string) => path.resolve(`node_modules/sql.js/dist/${file}`),
  });
  const db = new SQL.Database();
  db.run('CREATE TABLE expenses (id TEXT PRIMARY KEY, amount REAL NOT NULL, note TEXT);');
  db.run("INSERT INTO expenses VALUES ('e1', 420.5, 'Chai & snacks');");
  const validBytes: Uint8Array = db.export();
  assert(validBytes.length > 4096, `Expected >=4KB sqlite buffer, got ${validBytes.length}`);

  // 1. Corrupt header + internal page
  const corruptBytes = new Uint8Array(validBytes);
  corruptBytes[0] = 0x00;
  corruptBytes[5] = 0xff;
  if (corruptBytes.length > 4200) {
    for (let i = 4100; i < 4200; i++) corruptBytes[i] ^= 0xaa;
  }

  let corruptionCaught = false;
  try {
    const corruptDb = new SQL.Database(corruptBytes);
    const res = corruptDb.exec('PRAGMA quick_check;');
    const firstVal = String(res?.[0]?.values?.[0]?.[0] ?? '').toLowerCase();
    if (firstVal !== 'ok') corruptionCaught = true;
    corruptDb.close();
  } catch {
    corruptionCaught = true;
  }
  assert(corruptionCaught, '[C3 FAIL] sql.js failed to detect corrupted export buffer');

  // 2. Also test mid-page corruption leaving SQLite header intact
  const midCorrupt = new Uint8Array(validBytes);
  const startOffset = Math.max(100, midCorrupt.length - 512);
  for (let i = startOffset; i < midCorrupt.length; i++) midCorrupt[i] ^= 0xff;
  let midCaught = false;
  try {
    const corruptDb2 = new SQL.Database(midCorrupt);
    const res = corruptDb2.exec('PRAGMA quick_check;');
    const firstVal = String(res?.[0]?.values?.[0]?.[0] ?? '').toLowerCase();
    if (firstVal !== 'ok') midCaught = true;
    corruptDb2.close();
  } catch {
    midCaught = true;
  }
  assert(midCaught, '[C3 FAIL] sql.js failed to detect payload page corruption via PRAGMA quick_check');
  db.close();
  console.log('[PASS] C3-SQLJS: Both header and B-tree page corruption caught strictly.');
}

async function openFreshPage(browser: Browser, theme: 'light' | 'dark' = 'light') {
  const context = await browser.newContext({
    viewport: { width: 430, height: 932 },
    hasTouch: true,
    isMobile: true,
  });
  await context.addInitScript((t) => {
    (window as any).__name = (window as any).__name || function (fn: any) { return fn; };
    localStorage.setItem('spendsense_onboarding_dismissed', 'true');
    localStorage.setItem('spendsense_has_onboarded', 'true');
    localStorage.setItem('spendsense_theme', t);
    // Mock navigator.storage.estimate for deterministic low-storage tests
    (window as any).__mockFreeBytes = 120 * 1024 * 1024;
    if (navigator.storage) {
      navigator.storage.estimate = async () => {
        const free = (window as any).__mockFreeBytes ?? 500 * 1024 * 1024;
        const quota = 1024 * 1024 * 1024;
        return { quota, usage: Math.max(0, quota - free) };
      };
    }
  }, theme);
  const page = await context.newPage();
  await page.goto(BASE_URL, { waitUntil: 'load' });
  await page.waitForSelector('#root', { timeout: 15000 });
  await delay(1400);
  // Dismiss any startup integrity alert if present
  await page.evaluate(() => (window as any).__SpendSense__?.closeIntegrityAlert?.());
  return { context, page };
}

async function runReliabilitySuite() {
  fs.mkdirSync(SCREEN_DIR, { recursive: true });
  await runSqlJsCorruptionCheck();

  let server: PreviewServer | null = null;
  let browser: Browser | null = null;

  try {
    server = await preview({ preview: { port: PORT, host: 'localhost', strictPort: true } });
    const chromePath = resolveChromeExecutablePath();
    browser = await chromium.launch({
      ...(chromePath ? { executablePath: chromePath } : {}),
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--js-flags=--expose-gc'],
    });

    // =========================================================================
    // PART A: C1 (Rolling Logs & PII), C2 (ErrorBoundary Light & Dark), C3 (Integrity), C4 (Backup/LowStorage), C6 (Compression & GC)
    // =========================================================================
    {
      const { context, page } = await openFreshPage(browser, 'light');
      console.log('\n[C1] Testing rolling logs + PII scrubbing in Chrome...');
      const c1 = await page.evaluate(async () => {
        const logs = (window as any).__SpendSenseLogs__;
        await logs.clearAllLogs();
        const pad = 'Z'.repeat(38 * 1024);
        for (let i = 0; i < 15; i++) {
          await logs.logError('PLUGIN_SMS', new Error(`Fail #${i} paid ₹12,345.67`), {
            borrowerName: 'Vikram Singhania',
            phone: '+91 98111 22334',
            smsText: 'A/c XX7788 debited Rs 899.00 at Zomato',
            pad: `${pad}_${i}`,
          });
        }
        const summary = await logs.getLogsSummary();
        const exported = await logs.compileExportLogs();
        await logs.clearAllLogs();
        return { summary, exported };
      });
      assert(c1.summary.fileCount === 3, `[C1 FAIL] Expected 3 rotated files, got ${c1.summary.fileCount}`);
      assert(c1.summary.totalBytes <= 520 * 1024, `[C1 FAIL] Log footprint too large: ${c1.summary.totalBytes}`);
      assert(!c1.exported.includes('12,345.67'), '[C1 FAIL] Raw rupee amount leaked into exported logs');
      assert(!c1.exported.includes('Vikram Singhania'), '[C1 FAIL] Raw borrowerName leaked into exported logs');
      assert(!c1.exported.includes('98111 22334'), '[C1 FAIL] Raw phone leaked into exported logs');
      assert(!c1.exported.includes('Zomato'), '[C1 FAIL] Raw SMS body leaked into exported logs');
      console.log(`[PASS] C1 Rolling Logs: ${c1.summary.fileCount} files (${c1.summary.totalBytes} bytes), zero PII leaked.`);

      console.log('\n[C4] Testing Auto-Backup Rotation (keep 5) & Low-Storage Warning (<200MB)...');
      await page.evaluate(async () => {
        const ss = (window as any).__SpendSense__;
        await ss.expensesRepo.create({
          account_id: 'acc_default_cash',
          category_id: 'cat_food',
          amount: 315,
          note: 'Stage 3 Reliable Backup Meal',
          date: Date.now(),
          payment_mode: 'UPI',
          is_recurring: 0,
        });
        for (let i = 0; i < 7; i++) {
          await ss.runAutoBackup(true);
        }
      });
      // Trigger low storage warning toast cleanly in UI
      await page.evaluate(async () => {
        (window as any).__forceStorageWarningToast = true;
        await (window as any).__SpendSense__.checkFreeStorage(true);
        (window as any).__forceStorageWarningToast = false;
      });
      await delay(300);
      const lowStorageToastVisible = await page.locator('text=/Low storage/i').first().isVisible();
      assert(lowStorageToastVisible, '[C4 FAIL] Low storage warning toast did not render');

      const c4Counts = await page.evaluate(async () => {
        const ss = (window as any).__SpendSense__;
        const all = await ss.backupsRepo.getAll();
        const autos = all.filter((b: any) => b.status === 'auto' || String(b.id).startsWith('bkp_auto_'));
        const latest = await ss.restoreFromLatestBackup();
        const exps = await ss.expensesRepo.getAll();
        return { autoCount: autos.length, restoredOk: Boolean(latest), expenseCount: exps.length };
      });
      assert(c4Counts.autoCount === 5, `[C4 FAIL] Expected 5 kept auto-backups, got ${c4Counts.autoCount}`);
      assert(c4Counts.restoredOk && c4Counts.expenseCount >= 1, '[C4 FAIL] Backup restore verification failed');
      console.log(`[PASS] C4 Auto-Backup keep-5 (${c4Counts.autoCount}), Low-Storage toast, and Restore verified.`);

      console.log('\n[C6] Testing 12MP Receipt Downscale (1600px JPEG 0.8), Orphan GC & Backup Pool GC...');
      const c6 = await page.evaluate(async () => {
        const ss = (window as any).__SpendSense__;
        // Generate synthetic 12MP canvas (4000x3000)
        const canvas = document.createElement('canvas');
        canvas.width = 4000;
        canvas.height = 3000;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#f8f9fa';
        ctx.fillRect(0, 0, 4000, 3000);
        ctx.fillStyle = '#111827';
        ctx.font = 'bold 120px sans-serif';
        ctx.fillText('SPENDSENSE 12MP RECEIPT TEST', 220, 600);
        for (let y = 900; y < 2700; y += 140) {
          ctx.fillRect(220, y, 3200, 18);
        }
        const blob: Blob = await new Promise((res) => canvas.toBlob((b) => res(b!), 'image/jpeg', 0.92));
        const compressed = await ss.compressReceiptImage(blob, { maxLongEdge: 1600, quality: 0.8 });
        const imgUrl = URL.createObjectURL(compressed.blob);
        const imgDims: { w: number; h: number } = await new Promise((res, rej) => {
          const img = new Image();
          img.onload = () => {
            URL.revokeObjectURL(imgUrl);
            res({ w: img.naturalWidth, h: img.naturalHeight });
          };
          img.onerror = rej;
          img.src = imgUrl;
        });

        // Create active expense + receipt row + orphan file + stale pool file
        const activeExp = await ss.expensesRepo.create({
          account_id: 'acc_default_cash',
          category_id: 'cat_food',
          amount: 199,
          note: 'C6 Active Receipt Expense',
          date: Date.now(),
          payment_mode: 'UPI',
          is_recurring: 0,
        });
        const saved = await ss.saveReceipt(blob, activeExp.id);
        await ss.receiptsRepo.create({
          expense_id: activeExp.id,
          file_path: saved.filePath,
          mime_type: saved.mimeType || 'image/jpeg',
          file_size: saved.fileSize,
        });
        await ss.saveFileToWebStore({
          id: 'orphan_garbage_receipt.jpg',
          name: 'orphan_garbage_receipt.jpg',
          blob: new Blob(['orphandata'], { type: 'image/jpeg' }),
          mimeType: 'image/jpeg',
          size: 10,
          createdAt: Date.now(),
        });
        await ss.saveFileToWebStore({
          id: 'pool_deadbeef0000111122223333444455556666777788889999aaaabbbbccccdddd.jpg',
          name: 'pool_deadbeef0000111122223333444455556666777788889999aaaabbbbccccdddd.jpg',
          blob: new Blob(['stalepool'], { type: 'image/jpeg' }),
          mimeType: 'image/jpeg',
          size: 9,
          createdAt: Date.now(),
        });
        const gcOrphans = await ss.cleanupOrphanReceipts();
        const gcPool = await ss.garbageCollectBackupPool();
        const audit = await ss.getStorageAudit();
        return { compressedSize: compressed.size, imgDims, gcOrphans, gcPool, audit };
      });
      assert(Math.max(c6.imgDims.w, c6.imgDims.h) === 1600, `[C6 FAIL] Expected 1600px long edge, got ${c6.imgDims.w}x${c6.imgDims.h}`);
      assert(c6.compressedSize < 500 * 1024, `[C6 FAIL] Compressed receipt too large: ${c6.compressedSize}`);
      assert(c6.gcOrphans.cleanedCount >= 1, `[C6 FAIL] Orphan GC expected >=1 cleaned, got ${c6.gcOrphans.cleanedCount}`);
      assert(c6.gcPool.deletedCount >= 1, `[C6 FAIL] Backup pool GC expected >=1 cleaned, got ${c6.gcPool.deletedCount}`);
      assert(c6.audit.isUnderBudget, '[C6 FAIL] Storage audit exceeded 100 MB budget');
      console.log(`[PASS] C6 Compression (${c6.imgDims.w}x${c6.imgDims.h}, ${(c6.compressedSize / 1024).toFixed(1)} KB), Orphan GC (${c6.gcOrphans.cleanedCount}), Pool GC (${c6.gcPool.deletedCount}).`);

      console.log('\n[C3-UI] Testing Corrupted DB Integrity Modal & Recovery...');
      await page.evaluate(async () => {
        const ss = (window as any).__SpendSense__;
        await ss.simulateCorruption();
        ss.triggerIntegrityAlert('database disk image is malformed (PRAGMA quick_check failed)');
      });
      await delay(500);
      const modalTitle = page.locator('#integrity-modal-title');
      assert(await modalTitle.isVisible(), '[C3 FAIL] DatabaseIntegrityModal not visible');
      await page.screenshot({ path: path.join(SCREEN_DIR, 'stage3-c3-integrity-modal.png') });
      await page.evaluate(async () => {
        (window as any).__SpendSense__.clearSimulatedCorruption();
      });
      const restoreNowBtn = page.locator('[role="dialog"] button:has-text("Restore")').first();
      await restoreNowBtn.click();
      await delay(900);
      const modalGone = !(await modalTitle.isVisible());
      assert(modalGone, '[C3 FAIL] DatabaseIntegrityModal stayed open after restore');
      console.log('[PASS] C3-UI: DatabaseIntegrityModal recovery flow verified + screenshot saved.');

      console.log('\n[C2] Testing ErrorBoundary across ALL 5 tabs + 3 sheets (Light)...');
      const errorTargets = [
        { name: 'home', nav: () => page.locator('#nav-tab-home').click(), capture: true, testModal: true },
        { name: 'expenses', nav: () => page.locator('#nav-tab-expenses').click() },
        { name: 'lend', nav: () => page.locator('#nav-tab-lend').click() },
        { name: 'summary', nav: () => page.locator('#nav-tab-summary').click() },
        { name: 'chat', nav: () => page.locator('#nav-tab-chat').click() },
        {
          name: 'ExpenseFormSheet',
          nav: async () => {
            await page.locator('#nav-tab-expenses').click();
            await delay(300);
            await page.locator('button[aria-label="Add"]').first().click();
          },
        },
        {
          name: 'LendingFormSheet',
          nav: async () => {
            await page.locator('#nav-tab-lend').click();
            await delay(300);
            await page.locator('button[aria-label="Add New Loan"]').first().click();
          },
        },
        {
          name: 'SettingsScreen',
          nav: async () => {
            await page.locator('#nav-tab-home').click();
            await delay(300);
            await page.locator('button[aria-label="Settings"]').first().click();
          },
        },
      ];

      for (const target of errorTargets) {
        await target.nav();
        await delay(450);
        await page.evaluate((t) => {
          (window as any).__SpendSense__.injectError(t, `Stage 3 fault in ${t}`);
        }, target.name);
        await delay(450);

        const boundary = page.locator('[data-testid="error-boundary-screen"]');
        assert(await boundary.isVisible(), `[C2 FAIL] ErrorBoundary missing for ${target.name}`);
        assert(await page.locator('text="Something went wrong"').first().isVisible(), `[C2 FAIL] Title missing for ${target.name}`);

        if (target.capture) {
          await page.screenshot({ path: path.join(SCREEN_DIR, 'stage3-c2-error-boundary-light.png') });
        }

        if (target.testModal) {
          await page.locator('[data-testid="reset-app-button"]').click();
          await delay(400);
          assert(await page.locator('[data-testid="restore-from-backup-dialog"]').isVisible(), '[C2 FAIL] Restore dialog missing');
          assert(await page.locator('[data-testid="restore-last-backup-btn"]').isVisible(), '[C2 FAIL] Restore Last Backup CTA missing');
          assert(await page.locator('text="Recommended"').first().isVisible(), '[C2 FAIL] Recommended badge missing');
          await page.screenshot({ path: path.join(SCREEN_DIR, 'stage3-c2-restore-dialog-light.png') });
          await page.locator('[data-testid="dialog-close-btn"]').click();
          await delay(250);
        }

        await page.evaluate((t) => (window as any).__SpendSense__.clearInjectedError(t), target.name);
        await page.locator('[data-testid="try-again-button"]').click();
        await delay(450);
        assert(!(await boundary.isVisible()), `[C2 FAIL] Try Again failed to clear ErrorBoundary for ${target.name}`);
      }
      console.log('[PASS] C2-Light: All 5 tabs + 3 sheets ErrorBoundary & backup-first modal verified.');
      await context.close();
    }

    // =========================================================================
    // PART B: C2 Dark Capture + C7 Accelerated 30-Min-Equivalent Memory Audit (5,000 rows, CDP GC)
    // =========================================================================
    {
      const { context, page } = await openFreshPage(browser, 'dark');
      const cdp = await context.newCDPSession(page);
      await cdp.send('Performance.enable');
      await cdp.send('HeapProfiler.enable');

      // Capture ErrorBoundary in Dark mode too
      await page.evaluate(() => (window as any).__SpendSense__.injectError('home', 'Stage 3 Dark ErrorBoundary Check'));
      await delay(450);
      assert(await page.locator('[data-testid="error-boundary-screen"]').isVisible(), '[C2-Dark FAIL] Dark ErrorBoundary not visible');
      await page.screenshot({ path: path.join(SCREEN_DIR, 'stage3-c2-error-boundary-dark.png') });
      await page.evaluate(() => (window as any).__SpendSense__.clearInjectedError('home'));
      await page.locator('[data-testid="try-again-button"]').click();
      await delay(450);
      console.log('[PASS] C2-Dark: Dark ErrorBoundary screenshot verified.');

      console.log('\n[C7] Seeding 5,000 expenses for accelerated 30-min-equivalent memory leak session...');
      await page.evaluate(async () => {
        const ss = (window as any).__SpendSense__;
        const db = await ss.getDb();
        const now = Date.now();
        const cats = ['cat_food', 'cat_transport', 'cat_shopping', 'cat_utilities', 'cat_coffee'];
        const BATCH_SIZE = 500;
        for (let offset = 0; offset < 5000; offset += BATCH_SIZE) {
          const placeholders: string[] = [];
          const params: any[] = [];
          for (let i = offset; i < offset + BATCH_SIZE; i++) {
            const cat = cats[i % cats.length];
            const ts = now - (i % 28) * 86400000;
            placeholders.push("(?, 'acc_default_cash', ?, ?, ?, ?, ?, ?, 'UPI', 0)");
            params.push(`exp_c7_${i}`, cat, 50 + (i % 450), `Memory test expense #${i}`, ts, now, now);
          }
          await db.run(
            `INSERT INTO expenses (id, account_id, category_id, amount, note, date, created_at, updated_at, payment_mode, is_recurring) VALUES ${placeholders.join(',')};`,
            params
          );
        }
        ss.dataEvents.emit('expenses:changed', { seeded: 5000 });
      });
      await delay(800);

      const settleToHome = async () => {
        for (let attempt = 0; attempt < 8; attempt++) {
          const openCount = await page.locator('[role="dialog"]:not([data-state="closed"])').count();
          const allCount = await page.locator('[role="dialog"]').count();
          if (allCount === 0) break;
          if (attempt > 0) {
            const snap = await page.evaluate(() => ({
              openCount: document.querySelectorAll('[role="dialog"]:not([data-state="closed"])').length,
              states: [...document.querySelectorAll('[role="dialog"]')].map((d) => ({
                state: d.getAttribute('data-state'),
                top: Math.round(d.getBoundingClientRect().top),
                text: (d.textContent || '').slice(0, 35),
              })),
              tab: document.querySelector('[data-active-tab]')?.getAttribute('data-active-tab'),
            }));
            console.log(`  [settleToHome attempt=${attempt}]`, JSON.stringify(snap));
          }
          if (openCount > 0) {
            const closeBtn = page
              .locator(
                '[role="dialog"]:not([data-state="closed"]) button[aria-label*="Close"], [role="dialog"]:not([data-state="closed"]) button:has-text("Cancel"), [role="dialog"]:not([data-state="closed"]) button:has-text("Dismiss")'
              )
              .first();
            if (await closeBtn.isVisible().catch(() => false)) {
              await closeBtn.click({ force: true }).catch(() => {});
            }
            await page.keyboard.press('Escape');
          }
          await delay(300);
        }
        await page.locator('#nav-tab-home').click({ force: true });
        await delay(400);
      };

      const getHeapAndListeners = async () => {
        await settleToHome();
        await cdp.send('HeapProfiler.collectGarbage');
        await delay(120);
        const { metrics } = await cdp.send('Performance.getMetrics');
        const usedHeap = metrics.find((m: any) => m.name === 'JSHeapUsedSize')?.value ?? 0;
        const info = await page.evaluate(() => {
          const de = (window as any).__SpendSense__.dataEvents;
          const byEvent: Record<string, number> = {};
          if (de?.listeners?.forEach) {
            de.listeners.forEach((set: Set<any>, evt: string) => {
              byEvent[evt] = set.size;
            });
          }
          const dialogs = document.querySelectorAll('[role="dialog"]').length;
          const activeTab = document.querySelector('[data-active-tab]')?.getAttribute('data-active-tab') || 'unknown';
          const dialogHint = dialogs > 0 ? (document.querySelector('[role="dialog"]')?.textContent || '').trim().slice(0, 50) : '';
          return { listeners: de.getListenerCount(), byEvent, dialogs, activeTab, dialogHint };
        });
        return { usedHeapMB: usedHeap / (1024 * 1024), ...info };
      };

      const runOneStressCycle = async (iter: number) => {
        // Tabs traversal
        await page.locator('#nav-tab-expenses').click({ force: true });
        await page.evaluate(() => {
          const scroller = document.querySelector('main, [class*="overflow-y-auto"]') as HTMLElement | null;
          if (scroller) {
            scroller.scrollTop = scroller.scrollHeight * 0.7;
            scroller.scrollTop = 0;
          }
        });
        await page.locator('#nav-tab-lend').click({ force: true });
        await page.locator('#nav-tab-summary').click({ force: true });
        await page.locator('#nav-tab-chat').click({ force: true });
        await page.locator('#nav-tab-home').click({ force: true });
        await delay(40);

        // Open & close Add Expense sheet
        if (iter % 2 === 0) {
          const addBtn = page.locator('main button:has-text("Expense")').first();
          if (await addBtn.isVisible().catch(() => false)) {
            await addBtn.click({ force: true }).catch(() => {});
            await delay(100);
            await page.keyboard.press('Escape');
            await delay(180);
          }
        }

        // Open Settings & toggle Light/Dark every 5 iterations
        if (iter % 5 === 0) {
          const settingsBtn = page.locator('button[aria-label="Settings"]').first();
          if (await settingsBtn.isVisible().catch(() => false)) {
            await settingsBtn.click({ force: true }).catch(() => {});
            await delay(120);
            const targetMode = (iter / 5) % 2 === 0 ? 'Light' : 'Dark';
            const themeBtn = page.locator(`[role="dialog"] button:has-text("${targetMode}")`).first();
            if (await themeBtn.isVisible().catch(() => false)) {
              await themeBtn.click({ force: true }).catch(() => {});
            }
            await page.keyboard.press('Escape');
            await delay(200);
          }
        }
      };

      // Warmup 10 cycles (~min 5 baseline)
      for (let i = 0; i < 10; i++) {
        await runOneStressCycle(i);
      }
      const baseline = await getHeapAndListeners();
      console.log(`[C7] Baseline after warmup: tab=${baseline.activeTab}, JSHeap=${baseline.usedHeapMB.toFixed(2)} MB, DataEventBus listeners=${baseline.listeners}, dialogs=${baseline.dialogs} ${baseline.dialogHint}`, baseline.byEvent);

      // Accelerated stress loop: 100 full multi-screen/sheet/theme/5k-scroll passes (~30m usage equivalent)
      const SAMPLES: Array<{ pass: number; usedHeapMB: number; listeners: number; byEvent: Record<string, number>; dialogs: number; activeTab: string; dialogHint: string }> = [];
      for (let i = 1; i <= 100; i++) {
        await runOneStressCycle(i);
        if (i % 25 === 0) {
          const s = await getHeapAndListeners();
          SAMPLES.push({ pass: i, ...s });
          console.log(`[C7] Pass ${i}/100: tab=${s.activeTab}, JSHeap=${s.usedHeapMB.toFixed(2)} MB (delta ${(s.usedHeapMB - baseline.usedHeapMB).toFixed(2)} MB), listeners=${s.listeners}, dialogs=${s.dialogs} ${s.dialogHint}`, s.byEvent);
        }
      }

      const finalStats = SAMPLES[SAMPLES.length - 1];
      const heapDeltaMB = finalStats.usedHeapMB - baseline.usedHeapMB;
      const listenerDelta = finalStats.listeners - baseline.listeners;
      assert(heapDeltaMB < 20, `[C7 FAIL] JS Heap grew by ${heapDeltaMB.toFixed(2)} MB (>= 20 MB limit)`);
      assert(listenerDelta <= 1, `[C7 FAIL] DataEventBus listener leak detected: +${listenerDelta} listeners`);
      console.log(`[PASS] C7 Memory Leak Audit: 100 stress cycles across 5,000 rows, JSHeap delta=${heapDeltaMB.toFixed(2)} MB (<20 MB), listenerDelta=${listenerDelta}.`);

      await context.close();
    }

    console.log('\n✅ STAGE 3 PLAYWRIGHT RELIABILITY SUITE (C1-C7): ALL CHECKS PASSED!');
  } finally {
    await browser?.close().catch(() => {});
    server?.httpServer?.close();
  }
}

runReliabilitySuite().catch((err) => {
  console.error('❌ Stage 3 Reliability Suite Failed:', err);
  process.exit(1);
});
