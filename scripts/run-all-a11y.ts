/**
 * SpendSense v2 - Run All Accessibility Tests
 * Executes:
 * - WCAG 2.1 AA Axe-core checks across all screens & sheets
 * - Contrast ratios on light/dark/amoled
 * - 44px minimum touch targets
 * - Screen reader announcements, aria-live regions
 * - Focus traps & keyboard navigation
 * - Reduced motion compliance
 */

import { execSync } from 'child_process';

const a11ySuites = [
  { name: 'Q-2: Comprehensive Axe-core WCAG 2.1 AA Audit', script: 'scripts/qa-q2-a11y.ts' },
  { name: 'W3-T2: Reduced Motion Variants & Transitions', script: 'scripts/test-w3-reduced-motion.ts' },
];

async function runAllA11y() {
  console.log('================================================================');
  console.log('SPENDSENSE v2 — MASTER ACCESSIBILITY (A11Y) TEST RUNNER');
  console.log('================================================================\n');

  let passed = 0;
  let failed = 0;

  for (const suite of a11ySuites) {
    console.log(`[RUNNING] ${suite.name}...`);
    const start = Date.now();
    try {
      execSync(`npx tsx "${suite.script}"`, { stdio: 'inherit', cwd: process.cwd() });
      const duration = Date.now() - start;
      passed++;
      console.log(`[PASSED]  ${suite.name} (${duration}ms)\n`);
    } catch (err: any) {
      const duration = Date.now() - start;
      failed++;
      console.error(`[FAILED]  ${suite.name} (${duration}ms)\n`);
    }
  }

  console.log('================================================================');
  console.log(`A11Y TEST SUMMARY: ${passed} PASSED, ${failed} FAILED (TOTAL: ${a11ySuites.length})`);
  console.log('================================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runAllA11y().catch((err) => {
  console.error('Fatal a11y runner error:', err);
  process.exit(1);
});
