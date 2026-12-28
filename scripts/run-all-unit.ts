/**
 * SpendSense v2 - Run All Unit Tests
 * Executes:
 * - Parser accuracy (SMS, OCR, Voice, Categorizer)
 * - Permission & graceful degradation
 * - Edge cases & boundary mathematics
 * - Streak, recurring & budget logic
 * - Data integrity & schema constraints
 */

import { execSync } from 'child_process';
import path from 'path';

interface TestSuite {
  name: string;
  script: string;
}

const unitSuites: TestSuite[] = [
  { name: 'Q-9: Parser Accuracy (SMS, OCR, Voice, Categorizer)', script: 'scripts/qa-q9-parser-accuracy.ts' },
  { name: 'Q-10: Permission & Graceful Degradation', script: 'scripts/qa-q10-permission-degradation.ts' },
  { name: 'Q-14: Edge Cases & Numerical Boundaries', script: 'scripts/qa-q14-edge-cases.ts' },
  { name: 'Q-15: Streak, Recurring & Budget Logic', script: 'scripts/qa-q15-streak-recurring-budget.ts' },
  { name: 'Q-5: Data Integrity & Relational Invariants', script: 'scripts/qa-q5-data-integrity-crash.ts' },
  { name: 'S1: SMS Queue Drain & PDU Assembly Sweep', script: 'src/features/sms/__tests__/smsQueueSweep.test.ts' },
  { name: 'S2: Reminder Worker, Quiet Hours & Cooldown Sweep', script: 'src/features/reminders/__tests__/reminderSweep.test.ts' },
  { name: 'S3: Dual-SIM SMS Send & Fallback Sweep', script: 'src/features/reminders/__tests__/smsSendSweep.test.ts' },
  { name: 'S4: Voice Offline Pack & Fallback Sweep', script: 'src/features/voice/__tests__/voiceSweep.test.ts' },
  { name: 'S5: Camera, EXIF, 12MP & Restart Receipt Sweep', script: 'src/features/ocr/__tests__/cameraGallerySweep.test.ts' },
  { name: 'OCR: 40 Indian receipts', script: 'src/features/ocr/__tests__/ocrExtractor.test.ts' },
  { name: 'OCR: payment-app screenshots', script: 'src/features/ocr/__tests__/paymentScreenshot.test.ts' },
  { name: 'S6: WhatsApp Phone Formats & Clipboard Sweep', script: 'src/features/lend/__tests__/whatsappReminder.test.ts' },
  { name: 'S7: Contact Picker Multi-Number & Permission Sweep', script: 'src/features/lend/__tests__/contactPicker.test.ts' },
  { name: 'S8: Widget Deep-Link, Auto-Sync & Night Token Sweep', script: 'src/features/quickadd/__tests__/widgetSweep.test.ts' },
  { name: 'S9: Quick-Add Notification RemoteInput & Dedup Sweep', script: 'src/features/quickadd/__tests__/quickAddNotificationSweep.test.ts' },
  { name: 'S10: Backup Scoped Storage & Checksum Sweep', script: 'src/features/data/__tests__/backupScopedStorage.test.ts' },
  { name: 'S11: Share, PDF WinAnsi & FileProvider Sweep', script: 'src/features/statement/__tests__/shareExportSweep.test.ts' },
  { name: 'S12: Hardware Back Button Policy Sweep', script: 'src/core/nav/__tests__/backButtonPolicy.test.ts' },
  { name: 'S13: Keyboard Viewport & BottomSheet Sweep', script: 'src/ui/__tests__/keyboardBottomSheet.test.ts' },
  { name: 'S14a: Theme Parity & Legacy Mapping Sweep', script: 'src/theme/__tests__/themeParitySweep.test.ts' },
  { name: 'S14b: Payment Post-Commit Event Emission Sweep', script: 'src/core/data/__tests__/usePaymentsTx.test.ts' },
  { name: 'S9b: DB Connection Write Serialization & Concurrency', script: 'src/db/__tests__/connectionConcurrency.test.ts' },
  { name: 'v2.2.8: Transaction Lifecycle, Split & Transfer Atomicity', script: 'src/db/__tests__/transactionLifecycle.test.ts' },
  { name: 'v2.2.9: Native-Path SQLite Transaction Safety Audit', script: 'src/db/__tests__/nativeTxAudit.test.ts' },
  { name: 'C1a: PII Redactor Log Scrubbing Suite', script: 'src/core/logging/__tests__/piiRedactor.test.ts' },
  { name: 'C1b: Rolling Crash & Error Log Rotation Suite', script: 'src/core/logging/__tests__/rollingLogService.test.ts' },
  { name: 'Phase 7: Old App Backup Import, Dedupe, Rollback & Reconciliation', script: 'src/features/data/__tests__/oldBackupImport.test.ts' },
  { name: 'Statement image & PDF generator', script: 'src/features/statement/__tests__/statementGenerator.test.ts' },
  { name: 'Split auto-allocation', script: 'src/features/split/__tests__/autoAllocate.test.ts' },
  { name: 'Split engine', script: 'src/features/split/__tests__/splitEngine.test.ts' },
  { name: 'Streak calculator', script: 'src/core/streak/__tests__/streakCalculator.test.ts' },
  { name: 'Accounts engine', script: 'src/features/accounts/__tests__/accountsEngine.test.ts' },
  { name: 'Borrower analytics', script: 'src/features/borrowers/__tests__/borrowerAnalytics.test.ts' },
  { name: 'Budgets', script: 'src/features/budgets/__tests__/budgets.test.ts' },
  { name: 'Categorizer', script: 'src/features/categorize/__tests__/categorizer.test.ts' },
  { name: 'Heatmap engine', script: 'src/features/heatmap/__tests__/heatmapEngine.test.ts' },
  { name: 'Quick add drainer', script: 'src/features/quickadd/__tests__/quickAddDrainer.test.ts' },
  { name: 'Recap engine', script: 'src/features/recap/__tests__/recapEngine.test.ts' },
  { name: 'Reminder engine', script: 'src/features/reminders/__tests__/reminderEngine.test.ts' },
  { name: 'Sms parser', script: 'src/features/sms/__tests__/smsParser.test.ts' },
  { name: 'Subscription detector', script: 'src/features/subscriptions/__tests__/subscriptionDetector.test.ts' },
  { name: 'Voice parser', script: 'src/features/voice/__tests__/voiceParser.test.ts' },
  { name: 'Money text', script: 'src/core/privacy/__tests__/moneyText.test.ts' },
  { name: 'Loans, splits and recurring expenses', script: 'src/db/__tests__/moneyFixes.test.ts' },
  { name: 'Money rules', script: 'src/features/budgets/__tests__/moneyRules.test.ts' },
  { name: 'Recovery on a phone', script: 'src/features/data/__tests__/recovery.test.ts' },
  { name: 'Backup contents and import rules', script: 'src/features/data/__tests__/backupContents.test.ts' },
  { name: 'Erase everything', script: 'src/features/data/__tests__/eraseEverything.test.ts' },
  { name: 'SMS audit regressions', script: 'src/features/sms/__tests__/smsAuditRegressions.test.ts' },
  { name: 'SMS activity, person guard & undo', script: 'src/features/sms/__tests__/smsActivity.test.ts' },
];

async function runAllUnit() {
  console.log('================================================================');
  console.log('SPENDSENSE v2 — MASTER UNIT TEST RUNNER');
  console.log('================================================================\n');

  let passed = 0;
  let failed = 0;
  const results: { name: string; status: 'PASS' | 'FAIL'; duration: number; error?: string }[] = [];

  for (const suite of unitSuites) {
    console.log(`[RUNNING] ${suite.name}...`);
    const start = Date.now();
    try {
      execSync(`npx tsx "${suite.script}"`, { stdio: 'inherit', cwd: process.cwd() });
      const duration = Date.now() - start;
      results.push({ name: suite.name, status: 'PASS', duration });
      passed++;
      console.log(`[PASSED]  ${suite.name} (${duration}ms)\n`);
    } catch (err: any) {
      const duration = Date.now() - start;
      results.push({ name: suite.name, status: 'FAIL', duration, error: err.message });
      failed++;
      console.error(`[FAILED]  ${suite.name} (${duration}ms)\n`);
    }
  }

  console.log('================================================================');
  console.log(`UNIT TEST SUMMARY: ${passed} PASSED, ${failed} FAILED (TOTAL: ${unitSuites.length})`);
  console.log('================================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runAllUnit().catch((err) => {
  console.error('Fatal runner error:', err);
  process.exit(1);
});
