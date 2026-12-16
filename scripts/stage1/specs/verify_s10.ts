import path from 'path';
import type { Browser } from 'playwright';
import {
  assertNoBlankScreen,
  captureAndAuditScreenshot,
  createConfiguredContext,
  seedRealisticDataInPage,
  setTheme,
  waitForAppReady,
} from '../browserHarness';

export interface SweepCheckResult {
  sweepId: string;
  passed: boolean;
  checks: Array<{ name: string; passed: boolean; detail: string }>;
  screenshots: string[];
}

export async function runSweepVerification(ctx: {
  browser: Browser;
  baseUrl: string;
  screenshotDir: string;
}): Promise<SweepCheckResult> {
  const checks: SweepCheckResult['checks'] = [];
  const screenshots: string[] = [];
  const context = await createConfiguredContext(ctx.browser, { viewport: { width: 430, height: 932 } });

  try {
    const page = await context.newPage();
    await page.goto(ctx.baseUrl, { waitUntil: 'networkidle' });
    await waitForAppReady(page);
    await seedRealisticDataInPage(page);

    // Must-prove: Compute exact SHA-256 of seeded receipt image, generate manifest backup, wipe DB & files, restore, reload & confirm byte-identical SHA-256
    const roundTrip = await page.evaluate(async () => {
      const api = (window as any).__SpendSense__;
      const filesBefore = await api.getAllFilesFromWebStore();
      if (!filesBefore || filesBefore.length === 0) {
        throw new Error('No receipt files in IndexedDB web store before backup');
      }

      async function sha256Hex(blob: Blob): Promise<string> {
        const buf = await blob.arrayBuffer();
        const digest = await crypto.subtle.digest('SHA-256', buf);
        return Array.from(new Uint8Array(digest))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
      }

      const db = await api.getDb();
      const activeRcptRows = await db.query('SELECT id, file_path FROM receipts');
      const activeNames = new Set(
        (activeRcptRows.values || []).map((r: any) => String(r.file_path).replace(/^receipts\//, ''))
      );

      const hashesBefore: Record<string, string> = {};
      for (const f of filesBefore) {
        if (activeNames.has(f.id) || activeNames.has(f.name)) {
          hashesBefore[f.id] = await sha256Hex(f.blob);
        }
      }

      // Generate self-contained bundle (mode: 'bundle') for full wipe/reinstall recovery
      const payload = await api.generateBackupPayload({ mode: 'bundle' });
      const jsonStr = JSON.stringify(payload);
      const expenseCountBefore = (await api.expensesRepo.getAll()).length;

      // Wipe SQLite tables AND clear IndexedDB receipts store
      await db.run('DELETE FROM receipts');
      await db.run('DELETE FROM expenses');
      await db.run('DELETE FROM payments');
      await db.run('DELETE FROM lendings');

      // Clear webStore via indexedDB delete
      await new Promise<void>((res) => {
        const req = indexedDB.open('spendsense_files_db', 1);
        req.onsuccess = () => {
          const idb = req.result;
          const tx = idb.transaction('receipts', 'readwrite');
          tx.objectStore('receipts').clear();
          tx.oncomplete = () => res();
          tx.onerror = () => res();
        };
        req.onerror = () => res();
      });

      const importRes = await api.importDataFromString(jsonStr, { mode: 'replace' });
      const filesAfter = await api.getAllFilesFromWebStore();
      const restoredReceiptFiles = filesAfter.filter((f: any) => !f.id.startsWith('pool_'));
      const expenseCountAfter = (await api.expensesRepo.getAll()).length;

      let matchedSha = 0;
      const expectedHashes = new Set(Object.values(hashesBefore));
      for (const f of restoredReceiptFiles) {
        const actualHash = await sha256Hex(f.blob);
        if (expectedHashes.has(actualHash)) {
          matchedSha++;
        }
      }

      return {
        importSuccess: Boolean(importRes?.success),
        expenseCountBefore,
        expenseCountAfter,
        filesBeforeCount: expectedHashes.size,
        filesAfterCount: restoredReceiptFiles.length,
        matchedSha,
      };
    });

    checks.push({
      name: 'backup_restore_receipt_sha256_verified',
      passed:
        roundTrip.importSuccess &&
        roundTrip.expenseCountAfter === roundTrip.expenseCountBefore &&
        roundTrip.matchedSha > 0 &&
        roundTrip.matchedSha === roundTrip.filesBeforeCount,
      detail: `expenses=${roundTrip.expenseCountBefore}->${roundTrip.expenseCountAfter}, matchedSha=${roundTrip.matchedSha}/${roundTrip.filesBeforeCount}`,
    });

    // Open DataManager UI -> verify Device Folder Backup & Storage cards render cleanly
    await page.locator('button[aria-label="Settings"]').click();
    await page.waitForSelector('text=Backups, Export & Restore', { timeout: 6000 });
    await page.locator('text=Backups, Export & Restore').click();
    await page.waitForSelector('[data-testid="device-folder-backup-card"]', { timeout: 6000 });
    await assertNoBlankScreen(page, 'S10 DataManagerScreen');

    await setTheme(page, 'light');
    const lightPath = path.join(ctx.screenshotDir, 'stage1-s10-data-light.png');
    const lumLight = await captureAndAuditScreenshot(page, lightPath, 'light', {
      scopeSelector: '[role="dialog"]',
      excludeSelectors: ['button[class*="bg-[var(--accent)]"]', 'button[class*="bg-primary"]'],
    });
    screenshots.push(lightPath);
    checks.push({
      name: 's10_data_light_luminance',
      passed: lumLight.passed,
      detail: `light median=${lumLight.medianLuminance}, inverted=${lumLight.anomalousPct}%`,
    });

    await setTheme(page, 'dark');
    const darkPath = path.join(ctx.screenshotDir, 'stage1-s10-data-dark.png');
    const lumDark = await captureAndAuditScreenshot(page, darkPath, 'dark');
    screenshots.push(darkPath);
    checks.push({
      name: 's10_data_dark_luminance',
      passed: lumDark.passed,
      detail: `dark median=${lumDark.medianLuminance}, inverted=${lumDark.anomalousPct}%`,
    });

    return {
      sweepId: 'S10',
      passed: checks.every((c) => c.passed),
      checks,
      screenshots,
    };
  } finally {
    await context.close();
  }
}
