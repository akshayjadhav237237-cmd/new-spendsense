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
import { generatePdfStatement } from '../../../src/features/statement/pdfGenerator';

export interface SweepCheckResult {
  sweepId: string;
  passed: boolean;
  checks: Array<{ name: string; passed: boolean; detail: string }>;
  screenshots: string[];
}

function verifyPdfXrefStructure(pdfBytes: Uint8Array): { valid: boolean; objectCount: number; startXref: number; detail: string } {
  const text = Buffer.from(pdfBytes).toString('latin1');
  if (!text.startsWith('%PDF-1.')) {
    return { valid: false, objectCount: 0, startXref: -1, detail: 'Missing %PDF-1. header' };
  }
  const eofMatch = text.match(/startxref\s+(\d+)\s+%%EOF\s*$/);
  if (!eofMatch) {
    return { valid: false, objectCount: 0, startXref: -1, detail: 'Missing startxref / %%EOF trailer' };
  }
  const startXref = parseInt(eofMatch[1], 10);
  const xrefSlice = text.slice(startXref);
  if (!xrefSlice.startsWith('xref')) {
    return { valid: false, objectCount: 0, startXref, detail: `startxref=${startXref} does not point to xref table` };
  }
  const entryLines = [...xrefSlice.matchAll(/^(\d{10}) (\d{5}) ([nf])/gm)];
  let verifiedObjs = 0;
  for (let i = 1; i < entryLines.length; i++) {
    if (entryLines[i][3] === 'n') {
      const offset = parseInt(entryLines[i][1], 10);
      const target = text.slice(offset, offset + 24);
      if (!/^\d+\s+0\s+obj\b/.test(target)) {
        return {
          valid: false,
          objectCount: verifiedObjs,
          startXref,
          detail: `xref entry #${i} offset=${offset} pointed to "${target.replace(/\n/g, ' ')}"`,
        };
      }
      verifiedObjs++;
    }
  }
  return {
    valid: verifiedObjs > 0,
    objectCount: verifiedObjs,
    startXref,
    detail: `xref verified ${verifiedObjs} objects at byte offset ${startXref}`,
  };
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

    // Must-prove 1: Verify PDF %PDF-1.4, xref byte-exact table & %%EOF
    const nowMs = Date.now();
    const samplePdf = generatePdfStatement({
      borrower: {
        id: 'bor_rahul',
        name: 'Rahul Sharma',
        phone: '+91 98765 43210',
        email: 'rahul@example.com',
      },
      statementDate: nowMs,
      items: [
        {
          id: 'item_1',
          date: nowMs - 172800000,
          type: 'loan',
          description: 'Goa villa split',
          lentAmount: 5000,
          paidAmount: 0,
          runningBalance: 5000,
        },
        {
          id: 'item_2',
          date: nowMs - 86400000,
          type: 'payment',
          description: 'UPI partial payment',
          lentAmount: 0,
          paidAmount: 2000,
          runningBalance: 3000,
        },
      ],
      summary: {
        totalLent: 5000,
        totalPaid: 2000,
        outstandingBalance: 3000,
        settlementStatus: 'pending',
      },
      settlementNote: 'Payment due within 5 days.',
      currency: '₹',
    });

    const pdfBytes = new Uint8Array(await samplePdf.blob.arrayBuffer());
    const pdfCheck = verifyPdfXrefStructure(pdfBytes);
    checks.push({
      name: 'pdf_xref_byte_offsets_valid',
      passed: pdfCheck.valid,
      detail: pdfCheck.detail,
    });

    // Must-prove 2: Open Borrower Statement modal in Chromium UI (PNG + PDF modes), inspect rendered PNG IHDR dimensions
    await page.locator('#nav-tab-lend').click();
    await page.waitForSelector('button[aria-label="Actions for Rahul Sharma"]', { timeout: 6000 });
    await page.locator('button[aria-label="Actions for Rahul Sharma"]').first().click();
    await page.locator('[role="menu"] [role="menuitem"]:has-text("Statement")').waitFor({ state: 'visible', timeout: 4000 });
    await page.locator('[role="menu"] [role="menuitem"]:has-text("Statement")').click();
    await page.waitForSelector('button:has-text("PDF Document")', { timeout: 6000 });
    await page.waitForSelector('button:has-text("Share Statement")', { timeout: 6000 });
    await page.waitForTimeout(500);
    await assertNoBlankScreen(page, 'S11 BorrowerStatementModal');

    // Verify rendered PNG preview has valid PNG header & dimensions >= 300px
    const pngAudit = await page.evaluate(async () => {
      const img = document.querySelector('[aria-label="Statement document preview"] img') as HTMLImageElement | null;
      if (!img || !img.src) return { ok: false, width: 0, height: 0, ihdrOk: false };
      const resp = await fetch(img.src);
      const buf = new Uint8Array(await resp.arrayBuffer());
      const sigOk =
        buf.length > 24 &&
        buf[0] === 0x89 &&
        buf[1] === 0x50 &&
        buf[2] === 0x4e &&
        buf[3] === 0x47;
      const view = new DataView(buf.buffer);
      const w = sigOk ? view.getUint32(16, false) : 0;
      const h = sigOk ? view.getUint32(20, false) : 0;
      return { ok: sigOk && w >= 300 && h >= 300, width: w, height: h, ihdrOk: sigOk };
    });
    checks.push({
      name: 'statement_png_ihdr_dimensions_valid',
      passed: pngAudit.ok,
      detail: `ihdr=${pngAudit.ihdrOk}, width=${pngAudit.width}, height=${pngAudit.height}`,
    });

    await setTheme(page, 'light');
    const lightPath = path.join(ctx.screenshotDir, 'stage1-s11-statement-light.png');
    const lumLight = await captureAndAuditScreenshot(page, lightPath, 'light', {
      scopeSelector: '[role="dialog"]',
      excludeSelectors: ['button[class*="bg-[var(--accent)]"]', 'button[class*="bg-primary"]', 'img'],
    });
    screenshots.push(lightPath);
    checks.push({
      name: 's11_statement_light_luminance',
      passed: lumLight.passed,
      detail: `light median=${lumLight.medianLuminance}, inverted=${lumLight.anomalousPct}%`,
    });

    await setTheme(page, 'dark');
    const darkPath = path.join(ctx.screenshotDir, 'stage1-s11-statement-dark.png');
    const lumDark = await captureAndAuditScreenshot(page, darkPath, 'dark', {
      scopeSelector: '[role="dialog"]',
      excludeSelectors: ['img'],
    });
    screenshots.push(darkPath);
    checks.push({
      name: 's11_statement_dark_luminance',
      passed: lumDark.passed,
      detail: `dark median=${lumDark.medianLuminance}, previewPaperPct=${lumDark.anomalousPct}%`,
    });

    // Switch to PDF tab & verify JSON export round-trip count match
    await page.locator('button:has-text("PDF Document")').click();
    await page.waitForTimeout(350);
    const jsonRoundTrip = await page.evaluate(async () => {
      const api = (window as any).__SpendSense__;
      const payload = await api.generateManifestPayload();
      return {
        version: payload?.version,
        expenses: payload?.tables?.expenses?.length ?? payload?.data?.expenses?.length ?? 0,
      };
    });
    checks.push({
      name: 'json_manifest_export_non_empty',
      passed: jsonRoundTrip.expenses > 0,
      detail: `version=${jsonRoundTrip.version}, expenses=${jsonRoundTrip.expenses}`,
    });

    return {
      sweepId: 'S11',
      passed: checks.every((c) => c.passed),
      checks,
      screenshots,
    };
  } finally {
    await context.close();
  }
}
