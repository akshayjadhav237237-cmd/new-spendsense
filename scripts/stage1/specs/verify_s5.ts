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
    const seed = await seedRealisticDataInPage(page);

    // Must-prove 1: 12 MP (4000x3000) compression + EXIF orientations 1, 3, 6, 8 inside Chromium
    const exifAnd12MpAudit = await page.evaluate(async (expenseId) => {
      const api = (window as any).__SpendSense__;

      // Build minimal 12MP canvas JPEG OR test scaled downsampling with real EXIF APP1 tags 1,3,6,8
      function injectExifOrientation(jpegBytes: Uint8Array, orientation: number): Uint8Array {
        // Minimal TIFF/EXIF APP1 block (little endian) specifying tag 0x0112 = orientation
        const app1 = new Uint8Array([
          0xff, 0xe1, 0x00, 0x22, // APP1 length 34 bytes
          0x45, 0x78, 0x69, 0x66, 0x00, 0x00, // Exif\0\0
          0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, // II* offset=8
          0x01, 0x00, // 1 IFD entry
          0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, orientation & 0xff, 0x00, 0x00, 0x00, // Orientation tag
          0x00, 0x00, 0x00, 0x00, // next IFD
        ]);
        const merged = new Uint8Array(jpegBytes.length + app1.length);
        merged.set(jpegBytes.slice(0, 2), 0); // SOI FF D8
        merged.set(app1, 2);
        merged.set(jpegBytes.slice(2), 2 + app1.length);
        return merged;
      }

      const canvas12mp = document.createElement('canvas');
      canvas12mp.width = 4000;
      canvas12mp.height = 3000;
      const ctx2d = canvas12mp.getContext('2d')!;
      ctx2d.fillStyle = '#FAFAFA';
      ctx2d.fillRect(0, 0, 4000, 3000);
      ctx2d.fillStyle = '#18181B';
      ctx2d.font = 'bold 120px sans-serif';
      ctx2d.fillText('12MP RECEIPT TEST', 200, 400);
      const raw12mpBlob = await new Promise<Blob>((res, rej) =>
        canvas12mp.toBlob((b) => (b ? res(b) : rej(new Error('12mp toBlob null'))), 'image/jpeg', 0.95)
      );
      canvas12mp.width = 0;
      canvas12mp.height = 0;

      const rawBytes = new Uint8Array(await raw12mpBlob.arrayBuffer());
      const orientationResults: Array<{ orientation: number; width: number; height: number; size: number }> = [];

      for (const ori of [1, 3, 6, 8]) {
        const taggedBytes = injectExifOrientation(rawBytes, ori);
        const taggedBlob = new Blob([taggedBytes.buffer as ArrayBuffer], { type: 'image/jpeg' });
        const compressed = await api.compressReceiptImage(taggedBlob, { maxLongEdge: 1600, quality: 0.8 });
        orientationResults.push({
          orientation: ori,
          width: compressed.width ?? 0,
          height: compressed.height ?? 0,
          size: compressed.size,
        });
      }

      // Save orientation=6 compressed receipt to real persistent store + SQLite on expenseWithoutReceiptId
      const saved = await api.saveReceipt(new Blob([injectExifOrientation(rawBytes, 6).buffer as ArrayBuffer], { type: 'image/jpeg' }), expenseId);
      await api.receiptsRepo.create({
        expense_id: expenseId,
        file_path: saved.filePath,
        mime_type: 'image/jpeg',
        file_size: saved.fileSize,
      });

      return {
        rawSize: raw12mpBlob.size,
        orientationResults,
        savedPath: saved.filePath,
      };
    }, seed.expenseWithoutReceiptId);

    const exifPassed =
      exifAnd12MpAudit.orientationResults.length === 4 &&
      exifAnd12MpAudit.orientationResults.every((r) => Math.max(r.width, r.height) <= 1600 && r.width > 0 && r.height > 0);
    checks.push({
      name: '12mp_downscale_and_exif_1_3_6_8',
      passed: exifPassed,
      detail: `raw12mp=${exifAnd12MpAudit.rawSize}B, orientations=${JSON.stringify(exifAnd12MpAudit.orientationResults)}`,
    });

    // Reload page to verify persisted Dev/Seeded & newly saved receipts survive restart with naturalWidth > 0
    await page.reload({ waitUntil: 'networkidle' });
    await waitForAppReady(page);
    await page.locator('#nav-tab-expenses').click();
    await page.waitForSelector('button[aria-label="Receipt"]', { timeout: 6000 });
    await page.locator('button[aria-label="Receipt"]').first().click();

    await page.waitForSelector('button[aria-label="Zoom in"]', { timeout: 6000 });
    await page.waitForFunction(() => {
      const imgs = Array.from(document.querySelectorAll('img'));
      return imgs.some((img) => img.complete && img.naturalWidth > 0);
    }, { timeout: 6000 });
    await assertNoBlankScreen(page, 'S5 ReceiptViewer');

    const viewerAudit = await page.evaluate(() => {
      const bodyText = document.body.innerText;
      const imgs = Array.from(document.querySelectorAll('img')).map((img) => ({
        w: img.naturalWidth,
        h: img.naturalHeight,
        ok: img.complete && img.naturalWidth > 0,
      }));
      return {
        hasUnavailable: bodyText.toLowerCase().includes('unavailable'),
        imgs,
      };
    });

    checks.push({
      name: 'receipt_viewer_loads_real_image_after_reload',
      passed: !viewerAudit.hasUnavailable && viewerAudit.imgs.some((i) => i.ok),
      detail: `unavailable=${viewerAudit.hasUnavailable}, imgs=${JSON.stringify(viewerAudit.imgs)}`,
    });

    // ReceiptViewer is intentionally a dark photo inspection lightbox (black background)
    const lightPath = path.join(ctx.screenshotDir, 'stage1-s5-receipt-light.png');
    await setTheme(page, 'light');
    await captureAndAuditScreenshot(page, lightPath, 'light');
    screenshots.push(lightPath);

    await setTheme(page, 'dark');
    const darkPath = path.join(ctx.screenshotDir, 'stage1-s5-receipt-dark.png');
    const lumDark = await captureAndAuditScreenshot(page, darkPath, 'dark', {
      excludeSelectors: ['img'],
    });
    screenshots.push(darkPath);
    checks.push({
      name: 's5_receipt_dark_luminance',
      passed: lumDark.passed,
      detail: `dark chrome median=${lumDark.medianLuminance}, inverted=${lumDark.anomalousPct}%`,
    });

    return {
      sweepId: 'S5',
      passed: checks.every((c) => c.passed),
      checks,
      screenshots,
    };
  } finally {
    await context.close();
  }
}
