/**
 * Unit test for RollingLogService
 */

import {
  logError,
  logWarn,
  logInfo,
  logPluginError,
  compileExportLogs,
  clearAllLogs,
  getLogsSummary,
  formatLogEntry,
  MAX_FILE_SIZE,
} from '../rollingLogService';

async function runTests() {
  console.log('--- Testing RollingLogService ---');
  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, name: string) {
    if (condition) {
      console.log(`✓ ${name}`);
      passed++;
    } else {
      console.error(`✗ ${name}`);
      failed++;
    }
  }

  // Clear before test
  await clearAllLogs();
  const initial = await getLogsSummary();
  assert(initial.totalBytes === 0, 'Initial log store is empty');

  // Test 1: Format log entry with PII
  const formatted = formatLogEntry({
    timestamp: '2026-11-24T17:30:00.000Z',
    level: 'ERROR',
    source: 'JS_UNHANDLED',
    message: 'User paid Rs. 1,450.00 to merchant',
    context: {
      phone: '+919876543210',
      account: 'A/c ending in 4321',
      smsText: 'Your bank balance is 50000',
    },
  });
  assert(formatted.includes('[AMOUNT REDACTED]'), 'Formatted entry redacts currency amount');
  assert(!formatted.includes('1,450.00'), 'Formatted entry hides raw amount');
  assert(formatted.includes('[PHONE REDACTED]'), 'Formatted entry redacts phone number');
  assert(formatted.includes('[ACCT REDACTED]'), 'Formatted entry redacts account number');
  assert(formatted.includes('[SMS TEXT REDACTED]'), 'Formatted entry redacts SMS text');

  // Test 2: Log error and check summary
  await logError('ERROR_BOUNDARY', new Error('Component crashed during render'), {
    amount: 500,
    borrower: 'Amit',
  });
  await logWarn('APP', 'Low memory warning observed');
  await logPluginError('OCR', new Error('OCR text recognition failed on image'));

  const summary = await getLogsSummary();
  assert(summary.totalBytes > 0, `Recorded bytes: ${summary.totalBytes}`);
  assert(summary.fileCount > 0, `Recorded files: ${summary.fileCount}`);

  const privateDetail = 'Merchant Ada at Oak Street';
  const sensitive = formatLogEntry({
    timestamp: new Date().toISOString(), source: 'PLUGIN_SMS', level: 'ERROR',
    message: privateDetail, stack: privateDetail, context: { sender: privateDetail },
  });
  assert(!sensitive.includes(privateDetail), 'SMS details excluded before saving');
  await logError('APP', privateDetail);
  // Test 3: Compile export logs
  const compiled = await compileExportLogs();
  assert(!compiled.includes(privateDetail), 'Free text omitted from diagnostic export');
  assert(compiled.includes('SpendSense Diagnostic & Crash Logs'), 'Compiled export has standard header');
  assert(compiled.includes('ERROR_BOUNDARY'), 'Compiled export contains ERROR_BOUNDARY log');
  assert(compiled.includes('PLUGIN_OCR'), 'Compiled export contains PLUGIN_OCR log');
  assert(compiled.includes('[AMOUNT REDACTED]'), 'Compiled export redacts PII');

  // Test 4: Clear logs
  await clearAllLogs();
  const afterClear = await getLogsSummary();
  assert(afterClear.totalBytes === 0, 'Logs successfully cleared');

  // Test 5: Verify rolling rotation when exceeding 160 KB
  console.log('Testing 160 KB rotation across rolling files...');
  // Each chunk ~32 KB
  const largeChunk = 'A'.repeat(32 * 1024);
  // Log 6 times: 6 * 32 KB = 192 KB > 160 KB, which triggers rotation from app_log_1 to app_log_2
  for (let i = 0; i < 6; i++) {
    await logInfo('APP', `Chunk ${i}: ${largeChunk}`);
  }

  const rotationSummary = await getLogsSummary();
  assert(rotationSummary.fileCount >= 2, `Multiple files after rotation: ${rotationSummary.fileCount}`);
  assert(rotationSummary.totalBytes > MAX_FILE_SIZE, 'Total bytes spanned beyond single file limit');

  // Test 6: Full 3-file wraparound rotation + strict PII omission guarantee
  await clearAllLogs();
  const filler = 'X'.repeat(40 * 1024);
  for (let i = 0; i < 16; i++) {
    // ~640 KB total across 16 writes -> wraps app_log_1 -> app_log_2 -> app_log_3 -> app_log_1
    await logError('APP', new Error(`WrapChunk ${i}: Rs. 99,432 debited`), {
      borrowerName: 'Rohan Sharma',
      phone: '+91 98201 44556',
      smsText: 'A/c XX4412 debited INR 4500.50 at Swiggy',
      pad: `${filler}_${i}`,
    });
  }
  const wrapSummary = await getLogsSummary();
  assert(wrapSummary.fileCount === 3, `Exactly 3 rolling log files after wraparound: ${wrapSummary.fileCount}`);
  assert(
    wrapSummary.totalBytes <= MAX_FILE_SIZE * 3 + 4096,
    `Total rolling log footprint bounded near 3x160KB (actual: ${wrapSummary.totalBytes} bytes)`
  );
  const wrapExport = await compileExportLogs();
  assert(!wrapExport.includes('99,432'), 'Rotated logs never persist raw rupee amount 99,432');
  assert(!wrapExport.includes('4500.50'), 'Rotated logs never persist raw SMS amount 4500.50');
  assert(!wrapExport.includes('Rohan Sharma'), 'Rotated logs never persist borrowerName');
  assert(!wrapExport.includes('98201 44556'), 'Rotated logs never persist phone');
  assert(!wrapExport.includes('debited INR'), 'Rotated logs never persist raw SMS text');

  // Clean up
  await clearAllLogs();

  console.log(`\nResults: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
