/**
 * Unified Stage 1 Headless Chrome Playwright Runner (workers=1)
 * Executes verify_s1 .. verify_s14 sequentially against ONE Vite preview server
 * and ONE Chrome browser instance under the NO-EMULATOR policy.
 */

import fs from 'fs';
import path from 'path';
import { launchStageBrowser, startPreviewServer } from './browserHarness';
import { runSweepVerification as runS1 } from './specs/verify_s1';
import { runSweepVerification as runS2 } from './specs/verify_s2';
import { runSweepVerification as runS3 } from './specs/verify_s3';
import { runSweepVerification as runS4 } from './specs/verify_s4';
import { runSweepVerification as runS5 } from './specs/verify_s5';
import { runSweepVerification as runS6 } from './specs/verify_s6';
import { runSweepVerification as runS7 } from './specs/verify_s7';
import { runSweepVerification as runS8 } from './specs/verify_s8';
import { runSweepVerification as runS9 } from './specs/verify_s9';
import { runSweepVerification as runS10 } from './specs/verify_s10';
import { runSweepVerification as runS11 } from './specs/verify_s11';
import { runSweepVerification as runS12 } from './specs/verify_s12';
import { runSweepVerification as runS13 } from './specs/verify_s13';
import { runSweepVerification as runS14 } from './specs/verify_s14';

const SCREENSHOT_DIR = path.resolve('docs/screens/overnight/stage1');

async function main() {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  console.log('=== STAGE 1 HEADLESS CHROME VERIFICATION SUITE (workers=1) ===\n');

  const { server, url } = await startPreviewServer(4181);
  const browser = await launchStageBrowser();

  const runners = [
    { id: 'S1', fn: runS1 },
    { id: 'S2', fn: runS2 },
    { id: 'S3', fn: runS3 },
    { id: 'S4', fn: runS4 },
    { id: 'S5', fn: runS5 },
    { id: 'S6', fn: runS6 },
    { id: 'S7', fn: runS7 },
    { id: 'S8', fn: runS8 },
    { id: 'S9', fn: runS9 },
    { id: 'S10', fn: runS10 },
    { id: 'S11', fn: runS11 },
    { id: 'S12', fn: runS12 },
    { id: 'S13', fn: runS13 },
    { id: 'S14', fn: runS14 },
  ];

  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const onlySet = onlyArg
    ? new Set(onlyArg.replace('--only=', '').split(',').map((s) => s.trim().toUpperCase()))
    : null;
  const activeRunners = onlySet ? runners.filter((r) => onlySet.has(r.id)) : runners;

  const allResults: any[] = [];
  let failedCount = 0;

  try {
    for (const item of activeRunners) {
      const t0 = Date.now();
      try {
        const res = await item.fn({
          browser,
          baseUrl: url,
          screenshotDir: SCREENSHOT_DIR,
        });
        const elapsed = Date.now() - t0;
        allResults.push({ ...res, elapsedMs: elapsed });
        const status = res.passed ? 'PASS' : 'FAIL';
        if (!res.passed) failedCount++;
        console.log(`[${status}] ${item.id} (${elapsed}ms):`);
        for (const c of res.checks) {
          console.log(`   - ${c.passed ? 'PASS' : 'FAIL'} ${c.name}: ${c.detail}`);
        }
      } catch (err: any) {
        failedCount++;
        const msg = err?.message || String(err);
        allResults.push({
          sweepId: item.id,
          passed: false,
          checks: [{ name: 'runner_exception', passed: false, detail: msg }],
          screenshots: [],
        });
        console.error(`[FAIL] ${item.id} threw exception: ${msg}`);
      }
    }
  } finally {
    await browser.close();
    server.httpServer.close();
  }

  console.log(`\n=== STAGE 1 PLAYWRIGHT SUMMARY: ${activeRunners.length - failedCount}/${activeRunners.length} SWEEPS PASSED ===`);
  if (failedCount > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Stage 1 Playwright harness fatal error:', err);
  process.exit(1);
});
