/**
 * SpendSense v2 - Run All End-to-End & Integration Tests
 * Executes:
 * - Q-3: Bug Regression (12 Historical Bugs)
 * - Q-4: Feature E2E Flow Coverage (Wave 1 Specs)
 * - Q-6: Backup / Restore / Import Lifecycle & Dedup
 * - Q-7: v1 Migration Engine
 * - Q-11: Offline Guarantee & Network Boundary
 * - Q-12: Security & Privacy Configuration
 */

import { execSync } from 'child_process';

const e2eSuites = [
  { name: 'Q-3: 12 Historical Bug Regressions', script: 'scripts/qa-q3-bugs-regression.ts' },
  { name: 'Q-4: Feature E2E Flow Coverage (Wave 1 Specs)', script: 'scripts/qa-q4-feature-e2e.ts' },
  { name: 'Q-6: Backup, Restore & Content-Addressable Receipt Pool', script: 'scripts/qa-q6-backup-restore-import.ts' },
  { name: 'Q-7: v1 Legacy Migration Verification', script: 'scripts/qa-q7-migration.ts' },
  { name: 'Q-11: Offline Guarantee Static & Boundary Scan', script: 'scripts/qa-q11-offline-guarantee.ts' },
  { name: 'Q-12: Security, Privacy & Android Hardening Audit', script: 'scripts/qa-q12-security-privacy.ts' },
];

async function runAllE2E() {
  console.log('================================================================');
  console.log('SPENDSENSE v2 — MASTER E2E & INTEGRATION TEST RUNNER');
  console.log('================================================================\n');

  let passed = 0;
  let failed = 0;

  for (const suite of e2eSuites) {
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
  console.log(`E2E TEST SUMMARY: ${passed} PASSED, ${failed} FAILED (TOTAL: ${e2eSuites.length})`);
  console.log('================================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runAllE2E().catch((err) => {
  console.error('Fatal e2e runner error:', err);
  process.exit(1);
});
