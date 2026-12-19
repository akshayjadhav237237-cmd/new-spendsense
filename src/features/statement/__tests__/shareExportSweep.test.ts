/**
 * SpendSense v2 - Stage 1 S11 Share / Export Sweep Test Suite
 * Tests:
 * 1. Android FileProvider file_paths.xml coverage for Cache, Files/Data, External, and Documents
 * 2. Statement HTML/text/PDF payload escaping, pure-ASCII byte-accurate PDF xref, & INR integrity
 * 3. JSON export schema completeness, validation hardening, & large-dataset chunked Capacitor export
 * 4. Web & Capacitor Share fallback paths (statement PNG/PDF & recap PNG)
 */

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { Directory, Encoding } from '@capacitor/filesystem';
import {
  buildStatementData,
  buildStatementHtml,
  buildStatementShareText,
  escapeHtml,
  escapePdfString,
  exportStatementToDevice,
  formatCurrencyString,
  formatPdfCurrency,
  formatStatementDate,
  generatePdfStatement,
  generateStatementImage,
  sanitizePdfText,
  sanitizeStatementFilename,
  shareStatement,
  type StatementPlatformRuntime,
} from '../index';
import { shareRecapImage, type RecapShareRuntime } from '../../recap/canvasShare';
import {
  exportAllData,
  formatBytes,
  getUtf8ByteLength,
  serializeBackupPayload,
  validateBackupPayload,
  type ExportRuntime,
} from '../../data/exportImport';
import type { SpendSenseExportPayload } from '../../data/types';
import type { WeeklyRecapResult } from '../../recap/types';
import type { Lending, Payment } from '../../../db/types';

interface TestResult {
  name: string;
  passed: boolean;
  error?: Error;
}

const results: TestResult[] = [];

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    results.push({ name, passed: true });
    console.log(`  ✓ ${name}`);
  } catch (err: any) {
    results.push({ name, passed: false, error: err });
    console.error(`  ✗ ${name}`);
    console.error(`    ${err?.stack || err?.message || err}`);
  }
}

function makeSamplePayload(expenseCount = 5): SpendSenseExportPayload {
  const now = 1732500000000;
  const expenses = Array.from({ length: expenseCount }, (_, i) => ({
    id: `exp_${i}`,
    account_id: 'acc_1',
    category_id: 'cat_1',
    amount: 250 + i,
    note: `Expense item #${i} with ₹ currency`,
    date: now - i * 3600_000,
    payment_mode: 'upi' as const,
    is_recurring: 0,
    created_at: now - i * 3600_000,
    updated_at: now - i * 3600_000,
  }));

  const recordCounts = {
    settings: 1,
    accounts: 1,
    categories: 1,
    expenses: expenses.length,
    receipts: 1,
    borrowers: 1,
    lendings: 1,
    payments: 1,
    recurring: 1,
    goals: 1,
    chat: 1,
  };
  const totalRecords = Object.values(recordCounts).reduce((a, b) => a + b, 0);

  return {
    version: 2,
    app: 'SpendSense',
    signature: 'SPENDSENSE_V2_BACKUP',
    exportedAt: now,
    metadata: {
      version: 2,
      appName: 'SpendSense v2',
      exportTimestamp: now,
      totalRecords,
      recordCounts,
    },
    data: {
      settings: [{ key: 'currency', value: '₹', updated_at: now }],
      accounts: [
        {
          id: 'acc_1',
          name: 'Primary UPI',
          type: 'bank',
          balance: 50000,
          currency: '₹',
          is_default: 1,
          created_at: now,
          updated_at: now,
        },
      ],
      categories: [
        {
          id: 'cat_1',
          name: 'Food',
          icon: 'utensils',
          color: '#10B981',
          type: 'expense',
          is_default: 1,
          sort_order: 0,
        },
      ],
      expenses,
      receipts: [
        {
          id: 'rcpt_1',
          expense_id: 'exp_0',
          file_path: 'receipts/r1.jpg',
          mime_type: 'image/jpeg',
          file_size: 1024,
          created_at: now,
        },
      ],
      borrowers: [
        {
          id: 'bor_1',
          name: 'Aarav',
          phone: '+91 9876543210',
          email: 'aarav@example.com',
          notes: 'College friend',
          created_at: now,
          updated_at: now,
        },
      ],
      lendings: [
        {
          id: 'len_1',
          borrower_id: 'bor_1',
          amount: 10000,
          type: 'lent',
          due_date: now + 86400_000,
          status: 'pending',
          note: 'Medical',
          created_at: now,
          updated_at: now,
        },
      ],
      payments: [
        {
          id: 'pmt_1',
          lending_id: 'len_1',
          amount: 2500,
          payment_date: now,
          note: 'Part paid',
          created_at: now,
        },
      ],
      recurring: [
        {
          id: 'rec_1',
          account_id: 'acc_1',
          category_id: 'cat_1',
          amount: 499,
          frequency: 'monthly',
          next_due_date: now + 86400_000,
          is_active: 1,
          note: 'Broadband',
          created_at: now,
        },
      ],
      goals: [
        {
          id: 'goal_1',
          name: 'Emergency Fund',
          target_amount: 100000,
          current_amount: 25000,
          deadline: null,
          color: '#1D1D1F',
          icon: 'shield',
          status: 'active',
          created_at: now,
        },
      ],
      chat: [
        {
          id: 'chat_1',
          role: 'user',
          content: 'How much did I spend?',
          metadata: null,
          created_at: now,
        },
      ],
    },
    attachments: {
      receipts: [],
    },
  };
}

function makeSampleRecap(): WeeklyRecapResult {
  return {
    startDate: '2026-11-16',
    endDate: '2026-11-22',
    dateRangeFormatted: '16 Nov – 22 Nov 2026',
    thisWeekTotal: 12450,
    lastWeekTotal: 15000,
    changeAmount: -2550,
    percentageChange: -17,
    direction: 'down',
    dailyBreakdown: [
      { dayName: 'Monday', shortDay: 'Mon', date: '2026-11-16', amount: 1200, isBestDay: false, isZeroSpend: false, isToday: false },
      { dayName: 'Tuesday', shortDay: 'Tue', date: '2026-11-17', amount: 0, isBestDay: true, isZeroSpend: true, isToday: true },
    ],
    topCategory: { name: 'Food', amount: 5400, percentage: 43, count: 4, color: '#1D1D1F' },
    bestDay: { dayName: 'Tuesday', shortDay: 'Tue', date: '2026-11-17', amount: 0, isZeroSpend: true },
    streakCount: 5,
    totalTransactionsThisWeek: 9,
    averageDailySpendThisWeek: 1779,
  };
}

function makeMockCanvas(dataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='): HTMLCanvasElement {
  return {
    width: 1080,
    height: 1350,
    toDataURL: () => dataUrl,
    toBlob: (cb: (b: Blob | null) => void) =>
      cb(new Blob([Buffer.from(dataUrl.split(',')[1], 'base64')], { type: 'image/png' })),
  } as any;
}

export async function runShareExportSweepTests() {
  console.log('\n======================================================');
  console.log('SpendSense v2: Stage 1 S11 Share / Export Sweep Tests');
  console.log('======================================================\n');

  // --- 1. FileProvider file_paths.xml Least-Privilege Coverage ---
  console.log('[Group 1: Android FileProvider file_paths.xml Least-Privilege Coverage]');

  await test('enforces least-privilege private subdirectories with zero external-path and zero path="." entries', () => {
    const xmlPath = path.resolve(
      process.cwd(),
      'android/app/src/main/res/xml/file_paths.xml'
    );
    const xml = fs.readFileSync(xmlPath, 'utf-8');

    assert.ok(xml.includes('xmlns:android="http://schemas.android.com/apk/res/android"'));

    const tagRegex = /<(files-path|cache-path|external-path|external-files-path|external-cache-path)\s+name="([^"]+)"\s+path="([^"]+)"\s*\/>/g;
    const entries: Array<{ tag: string; name: string; path: string }> = [];
    let match: RegExpExecArray | null;
    while ((match = tagRegex.exec(xml)) !== null) {
      entries.push({ tag: match[1], name: match[2], path: match[3] });
    }

    assert.ok(entries.length >= 5, `Expected >= 5 scoped FileProvider entries, got ${entries.length}`);

    // Unique names required by Android FileProvider
    const names = entries.map((e) => e.name);
    assert.strictEqual(new Set(names).size, names.length, 'All FileProvider entry names must be unique');

    // Hard least-privilege invariants: no shared external storage, and the only
    // app-specific external entry is the camera plugin's Pictures folder.
    assert.strictEqual(
      entries.some(
        (e) =>
          e.tag === 'external-path' ||
          e.tag === 'external-cache-path' ||
          (e.tag === 'external-files-path' && e.path !== 'Pictures')
      ),
      false,
      'file_paths.xml must NOT declare external-path or external-cache-path, and external-files-path only for Pictures'
    );
    assert.strictEqual(
      entries.some((e) => e.path === '.' || e.path === './' || e.path === '/'),
      false,
      'file_paths.xml must NOT declare broad root path="." anywhere'
    );

    // Exact private subpaths required by Share flows (share_cache, backups, statements, shares, receipts)
    assert.ok(
      entries.some((e) => e.tag === 'cache-path' && e.path === 'share_cache'),
      'Must declare <cache-path path="share_cache" />'
    );
    assert.ok(
      entries.some((e) => e.tag === 'files-path' && e.path === 'receipts'),
      'Must declare <files-path path="receipts" />'
    );
    assert.ok(
      entries.some((e) => e.tag === 'files-path' && e.path === 'backups'),
      'Must declare <files-path path="backups" />'
    );
    assert.ok(
      entries.some((e) => e.tag === 'files-path' && e.path === 'statements'),
      'Must declare <files-path path="statements" />'
    );
    assert.ok(
      entries.some((e) => e.tag === 'files-path' && e.path === 'shares'),
      'Must declare <files-path path="shares" />'
    );
  });

  // --- 2. Statement HTML/Text/PDF Payload Escaping & INR Integrity ---
  console.log('\n[Group 2: Statement HTML/Text/PDF Escaping & INR Integrity]');

  await test('escapes HTML special chars and preserves INR formatting in HTML & share text', () => {
    const xssLendings: Lending[] = [
      {
        id: 'len_xss',
        borrower_id: 'bor_xss',
        amount: 150000,
        type: 'lent',
        due_date: null,
        status: 'pending',
        note: '<script>alert("xss")</script> & "lunch"',
        created_at: 1700000000000,
        updated_at: 1700000000000,
      },
    ];
    const xssPayments: Payment[] = [
      {
        id: 'pmt_xss',
        lending_id: 'len_xss',
        amount: 25000,
        payment_date: 1700100000000,
        note: "O'Connor <img src=x onerror=alert(1)>",
        created_at: 1700100000000,
      },
    ];

    const data = buildStatementData({
      borrower: {
        name: 'Aarav <Admin> & "Co"',
        phone: '+91 98765 43210',
        email: 'aarav+test@example.com',
      },
      lendings: xssLendings,
      payments: xssPayments,
      statementDate: 1700200000000,
      customNote: 'Settle <soon> & thanks!',
    });

    const html = buildStatementHtml(data);
    assert.ok(!html.includes('<script>'), 'Raw <script> tag must never appear in HTML');
    assert.ok(!html.includes('<img'), 'Raw <img> tag must never appear in HTML');
    assert.ok(html.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'));
    assert.ok(html.includes('O&#39;Connor &lt;img src=x onerror=alert(1)&gt;'));
    assert.ok(html.includes('₹1,50,000.00'), 'Must keep Indian INR lakh grouping in HTML');
    assert.ok(html.includes('₹1,25,000.00'), 'Must keep Indian INR balance grouping in HTML');

    const shareText = buildStatementShareText(data);
    assert.ok(shareText.includes('₹1,50,000.00'));
    assert.ok(shareText.includes('₹25,000.00'));
    assert.ok(shareText.includes('₹1,25,000.00'));

    assert.strictEqual(escapeHtml(`<>&"'`), '&lt;&gt;&amp;&quot;&#39;');
    assert.strictEqual(formatCurrencyString(Number.NaN), '₹0.00');
    assert.strictEqual(formatCurrencyString(-0), '₹0.00');
    assert.strictEqual(formatStatementDate(Number.NaN), 'N/A');
  });

  await test('escapes PDF literals cleanly, maps ₹ & Unicode to 7-bit WinAnsi ASCII, and keeps exact xref byte offsets', () => {
    const escaped = escapePdfString('Test (parens) \\ slash\nline2 • ₹1,00,000 — 😊');
    assert.ok(escaped.includes('\\(parens\\)'), 'Must escape parentheses');
    assert.ok(escaped.includes('\\\\ slash'), 'Must escape backslashes');
    assert.ok(!escaped.includes('\n'), 'Must normalize raw newlines');
    assert.ok(escaped.includes('Rs. 1,00,000'), 'Must convert ₹ to Rs. for Type1 Helvetica');
    assert.ok(escaped.includes('\\225'), 'Must convert bullet to WinAnsi octal \\225');
    assert.ok(escaped.includes('\\227'), 'Must convert em-dash to WinAnsi octal \\227');
    for (let i = 0; i < escaped.length; i++) {
      assert.ok(escaped.charCodeAt(i) <= 0x7f, `Non-ASCII char left at index ${i}`);
    }

    assert.strictEqual(formatPdfCurrency(123456.78), 'Rs. 1,23,456.78');
    assert.strictEqual(formatPdfCurrency(Number.NaN), 'Rs. 0.00');
    assert.strictEqual(sanitizePdfText('₹ 500'), 'Rs. 500');

    const data = buildStatementData({
      borrower: { name: 'राम (Friend) \\ Test', phone: '+91 99999 00000' },
      lendings: [
        {
          id: 'l1',
          borrower_id: 'b1',
          amount: 123456,
          type: 'lent',
          due_date: null,
          status: 'pending',
          note: 'Rent (Nov) \\ ₹500 • Check 😊',
          created_at: 1700000000000,
          updated_at: 1700000000000,
        },
      ],
      payments: [],
      statementDate: Number.NaN, // verify invalid statementDate guard
      customNote: 'Note with (parentheses) and \\ backslash and multiple words '.repeat(4),
    });

    const pdfOut = generatePdfStatement(data, { mode: 'dark' });
    assert.ok(pdfOut.filename.endsWith('.pdf'));
    assert.ok(!pdfOut.filename.includes(' '), 'Filename must be sanitized without spaces');

    const base64 = pdfOut.dataUrl.replace('data:application/pdf;base64,', '');
    const rawBytes = Buffer.from(base64, 'base64');
    const pdfText = rawBytes.toString('latin1');

    // Pure 7-bit ASCII guarantees string index === byte offset
    for (let i = 0; i < rawBytes.length; i++) {
      assert.ok(rawBytes[i] <= 0x7f, `Byte ${i} (${rawBytes[i]}) must be pure 7-bit ASCII`);
    }

    assert.ok(pdfText.includes('/Encoding /WinAnsiEncoding'), 'Fonts must declare WinAnsiEncoding');
    assert.ok(pdfText.includes('Rs. 1,23,456.00'), 'PDF must contain INR-grouped Rs. amount');
    assert.ok(!pdfText.includes('1.000 1.000 1.000 RG\n1 w\n36.00'), 'Dark mode borders must composite against dark background, not pure white');

    // Verify startxref & every xref entry points to the exact byte offset of "N 0 obj"
    const startXrefMatch = pdfText.match(/startxref\n(\d+)\n%%EOF/);
    assert.ok(startXrefMatch, 'Must have valid startxref');
    const startXref = Number(startXrefMatch[1]);
    assert.strictEqual(pdfText.slice(startXref, startXref + 4), 'xref', 'startxref offset must point directly to xref');

    const xrefSection = pdfText.slice(startXref);
    const offsetLines = Array.from(xrefSection.matchAll(/^(\d{10}) 00000 n $/gm));
    assert.ok(offsetLines.length >= 6, 'Should have xref entries for catalog, pages, fonts, stream, page');
    offsetLines.forEach((m, idx) => {
      const offset = Number(m[1]);
      const expectedHeader = `${idx + 1} 0 obj`;
      assert.strictEqual(
        pdfText.slice(offset, offset + expectedHeader.length),
        expectedHeader,
        `xref entry ${idx + 1} at ${offset} must match "${expectedHeader}"`
      );
    });

    // Verify every stream /Length matches exact stream content byte length
    const streamRegex = /<< \/Length (\d+) >>\nstream\n([\s\S]*?)endstream/g;
    let streamMatch: RegExpExecArray | null;
    let streamCount = 0;
    while ((streamMatch = streamRegex.exec(pdfText)) !== null) {
      streamCount++;
      const declaredLen = Number(streamMatch[1]);
      const actualLen = Buffer.byteLength(streamMatch[2], 'latin1');
      assert.strictEqual(actualLen, declaredLen, 'Stream /Length must equal exact byte length');
    }
    assert.ok(streamCount >= 1);
  });

  await test('sanitizes edge-case filenames & non-ASCII borrower names safely', async () => {
    assert.strictEqual(sanitizeStatementFilename('../../evil name?.pdf', 'pdf'), 'evil_name.pdf');
    assert.strictEqual(sanitizeStatementFilename('राम', 'png'), 'Borrower.png');

    const data = buildStatementData({
      borrower: { name: 'राम 🙏' },
      lendings: [],
      statementDate: 1700000000000,
    });
    const img = await generateStatementImage(data);
    assert.strictEqual(img.filename, 'SpendSense_Statement_Borrower_2023-11-14.png');
  });

  // --- 3. JSON Export Schema Completeness & Large Dataset Export ---
  console.log('\n[Group 3: JSON Export Schema & Large Dataset Native Export]');

  await test('validates complete 11-table backup schema and rejects unrecognized data objects', () => {
    const payload = makeSamplePayload(3);
    const validRes = validateBackupPayload(payload);
    assert.strictEqual(validRes.isValid, true);
    assert.strictEqual(validRes.summary?.totalRecords, 13);
    assert.strictEqual(validRes.summary?.expensesCount, 3);

    // Reject arbitrary non-SpendSense objects that happen to have a "data" key
    const invalidRes = validateBackupPayload({ data: { randomKey: [1, 2, 3] } });
    assert.strictEqual(invalidRes.isValid, false);

    // Reject array / null / primitive
    assert.strictEqual(validateBackupPayload([]).isValid, false);
    assert.strictEqual(validateBackupPayload(null).isValid, false);
  });

  await test('uses compact JSON for large datasets and writes chunked UTF-8 + Share.share on Native Android', async () => {
    // > 1000 records and > 512 KB serialized payload to exercise both compaction and chunked writeFile+appendFile
    const largePayload = makeSamplePayload(2500);
    const compact = serializeBackupPayload(largePayload);
    const pretty = serializeBackupPayload(largePayload, { pretty: true });

    assert.ok(compact.length < pretty.length, 'Compact auto-serialization must shrink large JSON');
    assert.ok(compact.length > 512 * 1024, `Expected > 512KB payload for chunking test, got ${compact.length}`);
    assert.strictEqual(getUtf8ByteLength('₹'), 3);
    assert.strictEqual(formatBytes(0), '0 B');
    assert.strictEqual(formatBytes(Number.NaN), '0 B');
    assert.strictEqual(formatBytes(1024 * 1024 * 1024 * 1024), '1024 GB');

    const writtenCalls: Array<{ op: string; path: string; directory?: Directory; encoding?: Encoding; len: number }> = [];
    const sharedCalls: any[] = [];

    const runtime: ExportRuntime = {
      isNativePlatform: () => true,
      generatePayload: async () => largePayload,
      filesystem: {
        writeFile: async (opts) => {
          const dataStr = typeof opts.data === 'string' ? opts.data : '';
          writtenCalls.push({
            op: 'writeFile',
            path: opts.path,
            directory: opts.directory,
            encoding: opts.encoding,
            len: dataStr.length,
          });
          const dirPrefix =
            opts.directory === Directory.Cache
              ? '/data/user/0/app/cache'
              : '/storage/emulated/0/Documents';
          return { uri: `file://${dirPrefix}/${opts.path}` };
        },
        appendFile: async (opts) => {
          writtenCalls.push({
            op: 'appendFile',
            path: opts.path,
            directory: opts.directory,
            encoding: opts.encoding,
            len: opts.data.length,
          });
        },
      },
      sharePlugin: {
        share: async (opts) => {
          sharedCalls.push(opts);
          return { activityType: 'com.google.android.apps.docs' };
        },
      },
    };

    const res = await exportAllData({ filename: '../my backup.json', runtime });
    assert.strictEqual(res.filename, 'my_backup.json');
    assert.strictEqual(res.method, 'capacitor');
    assert.strictEqual(res.shared, true);
    assert.ok(res.uri?.startsWith('file://'));

    // Verify UTF-8 encoding & chunking for Documents write + Cache share write
    const docsWrites = writtenCalls.filter((c) => c.directory === Directory.Documents);
    assert.ok(docsWrites.some((c) => c.op === 'writeFile'), 'Must write first chunk');
    assert.ok(docsWrites.some((c) => c.op === 'appendFile'), 'Must append remaining chunks on >512KB export');
    docsWrites.forEach((c) => assert.strictEqual(c.encoding, Encoding.UTF8));
    const totalWrittenChars = docsWrites.reduce((acc, c) => acc + c.len, 0);
    assert.strictEqual(totalWrittenChars, compact.length, 'Chunked writes must reconstruct exact JSON byte-for-byte');

    // Verify Share.share received files array pointing to Cache file:// URI
    assert.strictEqual(sharedCalls.length, 1);
    assert.ok(Array.isArray(sharedCalls[0].files));
    assert.ok(sharedCalls[0].files[0].startsWith('file:///data/user/0/app/cache/share_cache/'));
  });

  await test('falls back from Documents to Data on native permission failure and succeeds even if user cancels Share', async () => {
    const smallPayload = makeSamplePayload(2);
    const attemptedDirs: Array<Directory | undefined> = [];

    const runtime: ExportRuntime = {
      isNativePlatform: () => true,
      generatePayload: async () => smallPayload,
      filesystem: {
        writeFile: async (opts) => {
          attemptedDirs.push(opts.directory);
          if (opts.directory === Directory.Documents) {
            throw new Error('Permission denied for Documents');
          }
          return { uri: `file:///data/user/0/app/files/${opts.path}` };
        },
      },
      sharePlugin: {
        share: async () => {
          throw new Error('Share canceled');
        },
      },
    };

    const res = await exportAllData({ runtime });
    assert.deepStrictEqual(attemptedDirs, [Directory.Documents, Directory.Data, Directory.Cache]);
    assert.strictEqual(res.shared, false);
    assert.strictEqual(res.method, 'filesystem');
    assert.ok(res.uri?.includes('backups/'));
  });

  await test('exportAllData Share fallback routes through Directory.Data/backups when Cache fails (never Documents URI)', async () => {
    const smallPayload = makeSamplePayload(2);
    const sharedFiles: string[] = [];

    const runtime: ExportRuntime = {
      isNativePlatform: () => true,
      generatePayload: async () => smallPayload,
      filesystem: {
        writeFile: async (opts) => {
          if (opts.directory === Directory.Cache) {
            throw new Error('Cache directory unavailable');
          }
          const prefix =
            opts.directory === Directory.Documents
              ? '/storage/emulated/0/Documents'
              : '/data/user/0/app/files';
          return { uri: `file://${prefix}/${opts.path}` };
        },
      },
      sharePlugin: {
        share: async (opts) => {
          if (Array.isArray(opts.files)) sharedFiles.push(...opts.files);
          return { activityType: 'test' };
        },
      },
    };

    const res = await exportAllData({ runtime });
    assert.strictEqual(res.shared, true);
    assert.strictEqual(sharedFiles.length, 1);
    assert.ok(
      sharedFiles[0].startsWith('file:///data/user/0/app/files/backups/'),
      `Expected private Data/backups URI fallback, got: ${sharedFiles[0]}`
    );
  });

  await test('uses navigator.share({ files }) on Web when share:true & supported, else exportToDevice', async () => {
    const smallPayload = makeSamplePayload(2);
    const navShared: any[] = [];
    const exportedToDevice: any[] = [];

    const webShareRuntime: ExportRuntime = {
      isNativePlatform: () => false,
      generatePayload: async () => smallPayload,
      navigatorShare: {
        canShare: () => true,
        share: async (data) => {
          navShared.push(data);
        },
      },
      exportToDevice: async (fn, content, mime) => {
        exportedToDevice.push({ fn, content, mime });
        return fn;
      },
    };

    if (typeof File !== 'undefined') {
      const shareRes = await exportAllData({ share: true, runtime: webShareRuntime });
      assert.strictEqual(shareRes.method, 'navigator');
      assert.strictEqual(shareRes.shared, true);
      assert.strictEqual(navShared.length, 1);
      assert.strictEqual(exportedToDevice.length, 0);
    }

    const downloadRes = await exportAllData({ share: false, runtime: webShareRuntime });
    assert.strictEqual(downloadRes.method, 'download');
    assert.strictEqual(exportedToDevice.length, 1);
    assert.strictEqual(exportedToDevice[0].mime, 'application/json');
  });

  // --- 4. Web & Capacitor Share Fallback Paths ---
  console.log('\n[Group 4: Web & Capacitor Share Fallback Paths]');

  await test('shareStatement writes to Directory.Cache and calls Share.share({ files }) on Native Android', async () => {
    const writes: Array<{ path: string; directory?: Directory; data: any }> = [];
    const shares: any[] = [];

    const runtime: StatementPlatformRuntime = {
      isNativePlatform: () => true,
      filesystem: {
        writeFile: async (opts) => {
          writes.push({ path: opts.path, directory: opts.directory, data: opts.data });
          return { uri: `file:///data/user/0/app/cache/${opts.path}` };
        },
      },
      sharePlugin: {
        share: async (opts) => {
          shares.push(opts);
          return {};
        },
      },
    };

    const ok = await shareStatement(
      'Lending Statement',
      'SpendSense_Statement_Aarav.pdf',
      new Blob(['%PDF-1.4\n'], { type: 'application/pdf' }),
      'Summary text',
      { mimeType: 'application/pdf', runtime }
    );

    assert.strictEqual(ok, true);
    assert.strictEqual(writes.length, 1);
    assert.strictEqual(writes[0].directory, Directory.Cache);
    assert.strictEqual(writes[0].path, 'share_cache/SpendSense_Statement_Aarav.pdf');
    assert.strictEqual(shares.length, 1);
    assert.strictEqual(shares[0].url, undefined, 'Must pass files[] rather than url for @capacitor/share v7');
    assert.deepStrictEqual(shares[0].files, ['file:///data/user/0/app/cache/share_cache/SpendSense_Statement_Aarav.pdf']);
  });

  await test('shareStatement returns false on Native Share cancel and avoids Web fallback', async () => {
    let navCalled = false;
    const runtime: StatementPlatformRuntime = {
      isNativePlatform: () => true,
      filesystem: {
        writeFile: async (opts) => ({ uri: `file:///data/user/0/app/cache/${opts.path}` }),
      },
      sharePlugin: {
        share: async () => {
          throw new Error('Share canceled');
        },
      },
      navigatorShare: {
        canShare: () => true,
        share: async () => {
          navCalled = true;
        },
      },
    };

    const ok = await shareStatement(
      'Statement',
      'test.png',
      new Blob(['png'], { type: 'image/png' }),
      'text',
      { runtime }
    );

    assert.strictEqual(ok, false);
    assert.strictEqual(navCalled, false, 'Cancelled native share must not fall through to Web Share/Download');
  });

  await test('exportStatementToDevice on Native falls back from Documents to External/Data and never lies on total failure', async () => {
    const dirs: Array<Directory | undefined> = [];
    const runtime: StatementPlatformRuntime = {
      isNativePlatform: () => true,
      filesystem: {
        writeFile: async (opts) => {
          dirs.push(opts.directory);
          if (opts.directory !== Directory.Data) {
            throw new Error('Scoped storage error');
          }
          return { uri: `file:///data/user/0/app/files/${opts.path}` };
        },
      },
    };

    // Pass plain string containing commas to ensure base64 splitting bug does not corrupt it
    const uri = await exportStatementToDevice(
      'Note,Report.txt',
      'hello,world,₹100',
      'text/plain',
      runtime
    );
    assert.deepStrictEqual(dirs, [Directory.Documents, Directory.External, Directory.Data]);
    assert.ok(uri.startsWith('file://'));

    const failingRuntime: StatementPlatformRuntime = {
      isNativePlatform: () => true,
      filesystem: {
        writeFile: async () => {
          throw new Error('Disk full');
        },
      },
    };
    await assert.rejects(
      () => exportStatementToDevice('fail.png', new Blob(['x']), 'image/png', failingRuntime),
      /Disk full/
    );
  });

  await test('shareRecapImage writes PNG to Cache and passes files:[file://...] instead of data: URL to @capacitor/share', async () => {
    const canvas = makeMockCanvas();
    const recap = makeSampleRecap();
    const writes: any[] = [];
    const shares: any[] = [];

    const runtime: RecapShareRuntime = {
      isNativePlatform: () => true,
      filesystem: {
        writeFile: async (opts) => {
          writes.push(opts);
          return { uri: `file:///data/user/0/app/cache/${opts.path}` };
        },
      },
      sharePlugin: {
        share: async (opts) => {
          shares.push(opts);
          return {};
        },
      },
    };

    const res = await shareRecapImage(canvas, recap, runtime);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.method, 'capacitor');
    assert.strictEqual(writes.length, 1);
    assert.strictEqual(writes[0].directory, Directory.Cache);
    assert.ok(!String(writes[0].data).startsWith('data:'), 'Filesystem.writeFile must receive raw base64, not data URL prefix');
    assert.strictEqual(shares.length, 1);
    assert.strictEqual(shares[0].url, undefined, 'Must NEVER pass data:image/png URL to @capacitor/share v7');
    assert.deepStrictEqual(shares[0].files, ['file:///data/user/0/app/cache/share_cache/spendsense-weekly-recap-2026-11-22.png']);

    // Cancelled native share test
    const cancelRes = await shareRecapImage(canvas, recap, {
      ...runtime,
      sharePlugin: {
        share: async () => {
          throw new Error('Share canceled');
        },
      },
    });
    assert.strictEqual(cancelRes.success, false);
    assert.strictEqual(cancelRes.method, 'capacitor');
    assert.strictEqual(cancelRes.error, 'Share cancelled');
  });

  await test('shareStatement Web fallback skips broken blob: URL in navigator.share and handles AbortError', async () => {
    let navCalls = 0;
    const okAbort = await shareStatement(
      'Statement',
      'test.pdf',
      new Blob(['%PDF-1.4\n'], { type: 'application/pdf' }),
      'text',
      {
        mimeType: 'application/pdf',
        runtime: {
          isNativePlatform: () => false,
          navigatorShare: {
            canShare: () => true,
            share: async () => {
              const e = new Error('User cancelled');
              e.name = 'AbortError';
              throw e;
            },
          },
        },
      }
    );
    assert.strictEqual(okAbort, false);

    // When canShare({ files }) is false (typical Capacitor WebView / desktop browser), must NOT call navigator.share({ url: 'blob:...' })
    const noFilesResult = await shareStatement(
      'Statement',
      'test.pdf',
      new Blob(['%PDF-1.4\n'], { type: 'application/pdf' }),
      'text',
      {
        mimeType: 'application/pdf',
        runtime: {
          isNativePlatform: () => false,
          navigatorShare: {
            canShare: () => false,
            share: async () => {
              navCalls++;
            },
          },
        },
      }
    );
    assert.strictEqual(navCalls, 0, 'Must not send blob: URL to navigator.share');
    assert.strictEqual(noFilesResult, false);
  });

  await test('shareRecapImage supports Web Share API file sharing and AbortError handling', async () => {
    const canvas = makeMockCanvas();
    const recap = makeSampleRecap();

    if (typeof File !== 'undefined') {
      const okRes = await shareRecapImage(canvas, recap, {
        isNativePlatform: () => false,
        navigatorShare: {
          canShare: () => true,
          share: async () => {},
        },
      });
      assert.strictEqual(okRes.success, true);
      assert.strictEqual(okRes.method, 'navigator');

      const abortRes = await shareRecapImage(canvas, recap, {
        isNativePlatform: () => false,
        navigatorShare: {
          canShare: () => true,
          share: async () => {
            const err = new Error('Aborted');
            err.name = 'AbortError';
            throw err;
          },
        },
      });
      assert.strictEqual(abortRes.success, false);
      assert.strictEqual(abortRes.method, 'navigator');
      assert.strictEqual(abortRes.error, 'Share cancelled');
    }
  });

  const passedCount = results.filter((r) => r.passed).length;
  const failedCount = results.filter((r) => !r.passed).length;

  console.log('\n======================================================');
  console.log(`Sweep Test Results: ${passedCount} passed, ${failedCount} failed of ${results.length} total`);
  console.log('======================================================\n');

  if (failedCount > 0) {
    throw new Error(`${failedCount} test(s) failed in Share/Export sweep suite.`);
  }
}

if (
  typeof process !== 'undefined' &&
  process.argv[1] &&
  process.argv[1].includes('shareExportSweep.test')
) {
  runShareExportSweepTests().catch((err) => {
    console.error('Sweep Test Suite Failed:', err);
    process.exit(1);
  });
}
