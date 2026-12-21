/**
 * SpendSense v2 - Statement Generator & Ledger Engine Unit Tests
 * Verifies canvas 2x generation, layout calculation, pure offline PDF creation,
 * ledger running balance calculations, theme palettes, and export handling.
 */

import assert from 'assert';
import {
  calculateStatementLayout,
  formatCurrencyString,
  formatStatementDate,
  generateStatementImage,
  generateStatementPdf,
  dataUrlToBlob,
  blobToBase64,
  exportStatementToDevice,
  shareStatement,
} from '../statementGenerator';
import { buildStatementData } from '../ledgerCalculator';
import { generatePdfStatement } from '../pdfGenerator';
import { getStatementPalette, LIGHT_PALETTE, DARK_PALETTE } from '../statementThemes';
import type { StatementBorrower } from '../types';
import type { Lending, Payment } from '../../../db/types';

// Test Mock Data
const mockBorrower: StatementBorrower = {
  id: 'bor_123',
  name: 'Aarav Sharma',
  phone: '+91 98765 43210',
  email: 'aarav@example.com',
};

const mockLendings: Lending[] = [
  {
    id: 'len_001',
    borrower_id: 'bor_123',
    amount: 15000,
    type: 'lent',
    due_date: Date.now() + 86400000 * 30,
    status: 'pending',
    note: 'Emergency medical loan',
    created_at: 1700000000000, // Nov 14, 2023
    updated_at: 1700000000000,
  },
  {
    id: 'len_002',
    borrower_id: 'bor_123',
    amount: 5000,
    type: 'lent',
    due_date: Date.now() + 86400000 * 60,
    status: 'pending',
    note: 'Festival advance',
    created_at: 1700200000000, // Nov 17, 2023
    updated_at: 1700200000000,
  },
];

const mockPayments: Payment[] = [
  {
    id: 'pmt_001',
    lending_id: 'len_001',
    amount: 8000,
    payment_date: 1700100000000, // Nov 15, 2023 (between loan 1 and loan 2)
    note: 'UPI partial repayment',
    created_at: 1700100000000,
  },
  {
    id: 'pmt_002',
    lending_id: 'len_001',
    amount: 2000,
    payment_date: 1700300000000, // Nov 18, 2023
    note: 'Cash instalment',
    created_at: 1700300000000,
  },
];

interface TestCaseResult {
  name: string;
  passed: boolean;
  error?: any;
}

const testResults: TestCaseResult[] = [];

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    testResults.push({ name, passed: true });
    console.log(`  ✓ ${name}`);
  } catch (err: any) {
    testResults.push({ name, passed: false, error: err });
    console.error(`  ✗ ${name}`);
    console.error(`    ${err.message}`);
  }
}

export async function runStatementTestSuite() {
  console.log('\n======================================================');
  console.log('SpendSense v2: Statement Feature Engine Test Suite');
  console.log('======================================================\n');

  // --- 1. Ledger Calculation Tests ---
  console.log('[Group 1: Ledger & Running Balance Calculations]');

  await test('accurately orders loans and payments chronologically', () => {
    const data = buildStatementData({
      borrower: mockBorrower,
      lendings: mockLendings,
      payments: mockPayments,
    });

    assert.strictEqual(data.items.length, 4, 'Should contain 4 ledger entries');
    // Expected order by timestamp:
    // 1. len_001 (1700000000000)
    // 2. pmt_001 (1700100000000)
    // 3. len_002 (1700200000000)
    // 4. pmt_002 (1700300000000)
    assert.strictEqual(data.items[0].id, 'len_001');
    assert.strictEqual(data.items[0].type, 'loan');
    assert.strictEqual(data.items[1].id, 'pmt_001');
    assert.strictEqual(data.items[1].type, 'payment');
    assert.strictEqual(data.items[2].id, 'len_002');
    assert.strictEqual(data.items[2].type, 'loan');
    assert.strictEqual(data.items[3].id, 'pmt_002');
    assert.strictEqual(data.items[3].type, 'payment');
  });

  await test('accurately calculates running balance at every step', () => {
    const data = buildStatementData({
      borrower: mockBorrower,
      lendings: mockLendings,
      payments: mockPayments,
    });

    // Step 0: Loan 15000 -> Running balance = 15000
    assert.strictEqual(data.items[0].lentAmount, 15000);
    assert.strictEqual(data.items[0].paidAmount, 0);
    assert.strictEqual(data.items[0].runningBalance, 15000);

    // Step 1: Payment 8000 -> Running balance = 15000 - 8000 = 7000
    assert.strictEqual(data.items[1].lentAmount, 0);
    assert.strictEqual(data.items[1].paidAmount, 8000);
    assert.strictEqual(data.items[1].runningBalance, 7000);

    // Step 2: Loan 5000 -> Running balance = 7000 + 5000 = 12000
    assert.strictEqual(data.items[2].lentAmount, 5000);
    assert.strictEqual(data.items[2].paidAmount, 0);
    assert.strictEqual(data.items[2].runningBalance, 12000);

    // Step 3: Payment 2000 -> Running balance = 12000 - 2000 = 10000
    assert.strictEqual(data.items[3].lentAmount, 0);
    assert.strictEqual(data.items[3].paidAmount, 2000);
    assert.strictEqual(data.items[3].runningBalance, 10000);
  });

  await test('accurately calculates summary totals (Total Lent, Total Paid, Outstanding)', () => {
    const data = buildStatementData({
      borrower: mockBorrower,
      lendings: mockLendings,
      payments: mockPayments,
    });

    assert.strictEqual(data.summary.totalLent, 20000);
    assert.strictEqual(data.summary.totalPaid, 10000);
    assert.strictEqual(data.summary.outstandingBalance, 10000);
    assert.strictEqual(data.summary.settlementStatus, 'pending');
  });

  await test('identifies fully settled status when balance is zero', () => {
    const fullPayments: Payment[] = [
      {
        id: 'pmt_full',
        lending_id: 'len_001',
        amount: 20000,
        payment_date: 1700500000000,
        note: 'Full settlement',
        created_at: 1700500000000,
      },
    ];

    const data = buildStatementData({
      borrower: mockBorrower,
      lendings: mockLendings,
      payments: fullPayments,
    });

    assert.strictEqual(data.summary.totalLent, 20000);
    assert.strictEqual(data.summary.totalPaid, 20000);
    assert.strictEqual(data.summary.outstandingBalance, 0);
    assert.strictEqual(data.summary.settlementStatus, 'settled');
    assert.ok(data.settlementNote.includes('fully settled'));
  });

  await test('handles empty transactions safely without NaN or errors', () => {
    const data = buildStatementData({
      borrower: { name: 'New Borrower' },
      lendings: [],
      payments: [],
    });

    assert.strictEqual(data.items.length, 0);
    assert.strictEqual(data.summary.totalLent, 0);
    assert.strictEqual(data.summary.totalPaid, 0);
    assert.strictEqual(data.summary.outstandingBalance, 0);
    assert.strictEqual(data.summary.settlementStatus, 'settled');
  });

  await test('supports custom friendly settlement note override', () => {
    const custom = 'Please clear dues before Diwali. Thank you!';
    const data = buildStatementData({
      borrower: mockBorrower,
      lendings: mockLendings,
      customNote: custom,
    });

    assert.strictEqual(data.settlementNote, custom);
  });

  await test('excludes borrowed entries and their payments from totalLent and runningBalance', () => {
    const mixedLendings: Lending[] = [
      {
        id: 'len_mix_lent',
        borrower_id: 'b_mix',
        type: 'lent',
        amount: 5000,
        due_date: null,
        status: 'pending',
        note: 'Dinner split',
        created_at: 1700000000000,
        updated_at: 1700000000000,
      },
      {
        id: 'len_mix_borrowed',
        borrower_id: 'b_mix',
        type: 'borrowed',
        amount: 3000,
        due_date: null,
        status: 'pending',
        note: 'Cab advance',
        created_at: 1700086400000,
        updated_at: 1700086400000,
      },
    ];
    const mixedPayments: Payment[] = [
      {
        id: 'pmt_mix_lent',
        lending_id: 'len_mix_lent',
        amount: 1500,
        payment_date: 1700172800000,
        note: 'Partial repayment',
        created_at: 1700172800000,
      },
      {
        id: 'pmt_mix_borrowed',
        lending_id: 'len_mix_borrowed',
        amount: 1000,
        payment_date: 1700259200000,
        note: 'Borrowed repayment',
        created_at: 1700259200000,
      },
    ];
    const data = buildStatementData({
      borrower: { name: 'Mixed Friend' },
      lendings: mixedLendings,
      payments: mixedPayments,
    });

    assert.strictEqual(data.items.length, 2, 'Only lent loan and its payment should appear');
    assert.strictEqual(data.summary.totalLent, 5000);
    assert.strictEqual(data.summary.totalPaid, 1500);
    assert.strictEqual(data.summary.outstandingBalance, 3500);
    assert.strictEqual(data.items[data.items.length - 1].runningBalance, 3500);
  });

  // --- 2. Layout & Formatting Calculations ---
  console.log('\n[Group 2: Layout & Geometry Calculations]');

  await test('calculates crisp 2x resolution canvas dimensions', () => {
    const data = buildStatementData({
      borrower: mockBorrower,
      lendings: mockLendings,
      payments: mockPayments,
    });

    const layout = calculateStatementLayout(data, 800, 2);

    assert.strictEqual(layout.cssWidth, 800);
    assert.strictEqual(layout.scale, 2);
    assert.strictEqual(layout.canvasWidth, 1600, 'Canvas width must be 2x for Retina sharpness');
    assert.strictEqual(layout.canvasHeight, layout.cssHeight * 2);
    assert.ok(layout.cssHeight > 600, 'Logical height must accommodate header, cards, and rows');
    assert.strictEqual(layout.rowHeight, 44, 'Row height must meet 44px minimum target');
  });

  await test('formats currency and dates accurately with Indian standard', () => {
    assert.strictEqual(formatCurrencyString(100000), '₹1,00,000.00');
    assert.strictEqual(formatCurrencyString(500.5), '₹500.50');
    assert.strictEqual(formatCurrencyString(1500000), '₹15,00,000.00');

    const formattedDate = formatStatementDate(1700000000000);
    assert.ok(formattedDate.includes('2023'));
    assert.ok(formattedDate.includes('Nov'));
  });

  // --- 3. Pure Offline PDF Generator Tests ---
  console.log('\n[Group 3: Pure Offline PDF Generator]');

  await test('generates valid PDF 1.4 document structure without external libraries', async () => {
    const data = buildStatementData({
      borrower: mockBorrower,
      lendings: mockLendings,
      payments: mockPayments,
    });

    const pdfOutput = await generateStatementPdf(data, { mode: 'light' });

    assert.strictEqual(pdfOutput.format, 'pdf');
    assert.ok(pdfOutput.filename.endsWith('.pdf'), 'Filename must end with .pdf');
    assert.ok(pdfOutput.filename.includes('Aarav_Sharma'), 'Filename must include sanitized borrower name');
    assert.ok(pdfOutput.dataUrl.startsWith('data:application/pdf;base64,'), 'Must output valid PDF data URL');
    assert.strictEqual(pdfOutput.blob.type, 'application/pdf');

    // Decode base64 to verify PDF structure
    const base64Data = pdfOutput.dataUrl.replace('data:application/pdf;base64,', '');
    const decodedPdf = Buffer.from(base64Data, 'base64').toString('utf-8');

    assert.ok(decodedPdf.startsWith('%PDF-1.4'), 'PDF must start with %PDF-1.4');
    assert.ok(decodedPdf.includes('/Type /Catalog'), 'PDF must include Catalog object');
    assert.ok(decodedPdf.includes('/Type /Pages'), 'PDF must include Pages object');
    assert.ok(decodedPdf.includes('/Type /Page'), 'PDF must include Page object');
    assert.ok(decodedPdf.includes('SpendSense Statement'), 'PDF must include header title');
    assert.ok(decodedPdf.includes('Aarav Sharma'), 'PDF must include borrower name');
    assert.ok(decodedPdf.includes('xref'), 'PDF must include xref table');
    assert.ok(decodedPdf.includes('trailer'), 'PDF must include trailer');
    assert.ok(decodedPdf.trim().endsWith('%%EOF'), 'PDF must end with %%EOF');
  });

  await test('generates multi-page PDF gracefully for high volume ledgers', () => {
    // Generate 30 transactions to exceed single-page threshold (14 rows per page)
    const longLendings: Lending[] = [];
    for (let i = 0; i < 30; i++) {
      longLendings.push({
        id: `len_${i}`,
        borrower_id: 'bor_long',
        amount: 1000 + i * 100,
        type: 'lent',
        due_date: null,
        status: 'pending',
        note: `Loan instalment #${i + 1}`,
        created_at: 1700000000000 + i * 86400000,
        updated_at: 1700000000000 + i * 86400000,
      });
    }

    const data = buildStatementData({
      borrower: { name: 'Priya Patel' },
      lendings: longLendings,
    });

    const pdfOutput = generatePdfStatement(data);
    const base64Data = pdfOutput.dataUrl.replace('data:application/pdf;base64,', '');
    const decodedPdf = Buffer.from(base64Data, 'base64').toString('utf-8');

    assert.ok(decodedPdf.includes('/Count 3'), 'Should create 3 pages for 30 rows');
    assert.ok(decodedPdf.includes('Page 1 of 3'), 'Must have page numbering');
    assert.ok(decodedPdf.includes('Page 2 of 3'), 'Must have page numbering');
    assert.ok(decodedPdf.includes('Page 3 of 3'), 'Must have page numbering');
  });

  // --- 4. HTML Canvas Statement Generator Tests ---
  console.log('\n[Group 4: HTML Canvas Statement Generator]');

  await test('generates crisp 2x resolution statement image output', async () => {
    const data = buildStatementData({
      borrower: mockBorrower,
      lendings: mockLendings,
      payments: mockPayments,
    });

    const imageOutput = await generateStatementImage(data, {
      mode: 'light',
      scale: 2,
      width: 800,
    });

    assert.strictEqual(imageOutput.format, 'png');
    assert.ok(imageOutput.dataUrl.startsWith('data:image/png;base64,'));
    assert.strictEqual(imageOutput.blob.type, 'image/png');
    assert.ok(imageOutput.filename.endsWith('.png'));
    assert.ok(imageOutput.filename.includes('Aarav_Sharma'));
    assert.strictEqual(imageOutput.width, 1600, 'Export width must be 1600px (2x 800)');
    assert.ok(imageOutput.height > 1000, 'Export height must be 2x logical height');
  });

  await test('supports dark mode canvas generation with dark theme tokens', async () => {
    const data = buildStatementData({
      borrower: mockBorrower,
      lendings: mockLendings,
    });

    const darkOutput = await generateStatementImage(data, {
      mode: 'dark',
    });

    assert.strictEqual(darkOutput.format, 'png');
    assert.ok(darkOutput.blob.size > 0);
  });

  // --- 5. Theme Palette Tests ---
  console.log('\n[Group 5: Theme Palettes & WCAG AA Contrast Tokens]');

  await test('provides distinct, high-contrast light and dark palettes', () => {
    const light = getStatementPalette('light');
    const dark = getStatementPalette('dark');

    assert.strictEqual(light.background, LIGHT_PALETTE.background);
    assert.strictEqual(dark.background, DARK_PALETTE.background);
    assert.strictEqual(light.textPrimary, '#1D1D1F');
    assert.strictEqual(dark.textPrimary, '#F8FAFC');
    assert.notStrictEqual(light.cardBackground, dark.cardBackground);
    assert.strictEqual(light.mode, 'light');
    assert.strictEqual(dark.mode, 'dark');
    assert.strictEqual(LIGHT_PALETTE.mode, 'light');
    assert.strictEqual(DARK_PALETTE.mode, 'dark');
  });

  // --- 6. Export & Share Handling Tests ---
  console.log('\n[Group 6: Export & Share Handling]');

  await test('converts data URLs to Blobs and back reliably', async () => {
    const testDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const blob = dataUrlToBlob(testDataUrl);

    assert.strictEqual(blob.type, 'image/png');
    assert.ok(blob.size > 0);

    const base64 = await blobToBase64(blob);
    assert.ok(base64.length > 0);
    assert.ok(!base64.includes(','), 'Base64 string must not contain URL prefix');
  });

  await test('exportStatementToDevice handles web and native fallback safely', async () => {
    const result = await exportStatementToDevice(
      'SpendSense_Test.png',
      new Blob(['dummy-content'], { type: 'image/png' })
    );

    assert.ok(typeof result === 'string');
    assert.ok(result.length > 0);
  });

  await test('shareStatement falls back gracefully when Web Share API is absent', async () => {
    const success = await shareStatement(
      'Test Statement',
      'Test_Statement.png',
      new Blob(['dummy-content'], { type: 'image/png' }),
      'Test text'
    );

    assert.strictEqual(typeof success, 'boolean');
  });

  // Summary
  const passedCount = testResults.filter((r) => r.passed).length;
  const failedCount = testResults.filter((r) => !r.passed).length;

  console.log('\n======================================================');
  console.log(`Test Results: ${passedCount} passed, ${failedCount} failed of ${testResults.length} total`);
  console.log('======================================================\n');

  if (failedCount > 0) {
    throw new Error(`${failedCount} test(s) failed in Statement test suite.`);
  }

  return { passedCount, failedCount, totalCount: testResults.length };
}

// Auto-run when executed directly via tsx
if (
  typeof process !== 'undefined' &&
  process.argv[1] &&
  process.argv[1].includes('statementGenerator.test')
) {
  runStatementTestSuite().catch((err) => {
    console.error('Test Suite Failed:', err);
    process.exit(1);
  });
}
