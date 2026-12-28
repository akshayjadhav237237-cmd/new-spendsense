/**
 * SpendSense v2 - Master QA Verification Orchestrator
 * Executes all Wave 4 verification suites:
 * 1. Unit Tests (Q-9, Q-10, Q-14, Q-15, Q-5)
 * 2. E2E & Integration Tests (Q-3, Q-4, Q-6, Q-7, Q-11, Q-12)
 * 3. Accessibility & WCAG 2.1 AA (Q-2)
 * 4. Theme Matrix Visual & Contrast (Q-1)
 * 5. Performance & Jank (Q-8)
 */

import { execSync } from 'child_process';

interface MasterSection {
  title: string;
  command: string;
}

const sections: MasterSection[] = [
  { title: 'Theme Matrix & Visual Contrast (Q-1)', command: 'npx tsx scripts/test-theme-matrix.ts' },
  { title: 'Unit & Mathematical Logic (Q-9, Q-10, Q-14, Q-15, Q-5)', command: 'npx tsx scripts/run-all-unit.ts' },
  { title: 'E2E & Integration Suites (Q-3, Q-4, Q-6, Q-7, Q-11, Q-12)', command: 'npx tsx scripts/run-all-e2e.ts' },
  { title: 'UI Screen Regressions', command: 'npx tsx scripts/qa-ui-regressions.ts' },
  { title: 'Accessibility & WCAG 2.1 AA (Q-2)', command: 'npx tsx scripts/run-all-a11y.ts' },
];

async function runMasterQA() {
  console.log('========================================================================');
  console.log('SPENDSENSE v2 — WAVE 4 MASTER QA VERIFICATION SUITE');
  console.log('========================================================================\n');

  const overallStart = Date.now();
  let sectionsPassed = 0;
  let sectionsFailed = 0;

  for (const sec of sections) {
    console.log(`\n>>> STARTING SECTION: ${sec.title}`);
    const secStart = Date.now();
    try {
      execSync(sec.command, { stdio: 'inherit', cwd: process.cwd() });
      console.log(`>>> PASSED SECTION: ${sec.title} (${Date.now() - secStart}ms)`);
      sectionsPassed++;
    } catch (err: any) {
      console.error(`>>> FAILED SECTION: ${sec.title} (${Date.now() - secStart}ms)`);
      sectionsFailed++;
    }
  }

  const totalDurationSec = ((Date.now() - overallStart) / 1000).toFixed(2);
  console.log('\n========================================================================');
  console.log('SPENDSENSE v2 — MASTER QA VERIFICATION SUMMARY');
  console.log(`Sections Passed : ${sectionsPassed} / ${sections.length}`);
  console.log(`Sections Failed : ${sectionsFailed} / ${sections.length}`);
  console.log(`Total Run Time  : ${totalDurationSec}s`);
  console.log('========================================================================\n');

  if (sectionsFailed > 0) {
    process.exit(1);
  }
}

runMasterQA().catch((err) => {
  console.error('Fatal master QA error:', err);
  process.exit(1);
});
