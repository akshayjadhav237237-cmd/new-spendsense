/**
 * Unit & Logic Verification for SpendSense v2 Data Feature (W1-17 & W1-18)
 */

import { validateBackupPayload, formatBytes } from './exportImport';
import type { SpendSenseExportPayload } from './types';

export function runDataEngineSelfTest(): { success: boolean; details: string[] } {
  const details: string[] = [];

  // 1. Test formatBytes
  const test1K = formatBytes(1024);
  const test1M = formatBytes(1024 * 1024);
  const test500B = formatBytes(500);

  if (test1K.includes('KB') && test1M.includes('MB') && test500B.includes('B')) {
    details.push('formatBytes helper: PASSED');
  } else {
    throw new Error(`formatBytes test failed: 1KB=${test1K}, 1MB=${test1M}`);
  }

  // 2. Test validateBackupPayload with valid v2 backup
  const mockPayload: SpendSenseExportPayload = {
    version: 2,
    app: 'SpendSense',
    signature: 'SPENDSENSE_V2_BACKUP',
    exportedAt: Date.now(),
    metadata: {
      version: 2,
      appName: 'SpendSense v2',
      exportTimestamp: Date.now(),
      totalRecords: 10,
      recordCounts: {
        settings: 1,
        accounts: 2,
        categories: 2,
        expenses: 3,
        receipts: 1,
        borrowers: 0,
        lendings: 0,
        payments: 0,
        recurring: 1,
        goals: 0,
        chat: 0,
      },
    },
    data: {
      settings: [{ key: 'theme', value: 'dark', updated_at: Date.now() }],
      accounts: [
        {
          id: 'acc_1',
          name: 'Main Bank',
          type: 'bank',
          balance: 50000,
          currency: '₹',
          is_default: 1,
          created_at: Date.now(),
          updated_at: Date.now(),
        },
      ],
      categories: [
        {
          id: 'cat_food',
          name: 'Food & Dining',
          icon: 'utensils',
          color: '#10B981',
          type: 'expense',
          is_default: 1,
          sort_order: 1,
        },
      ],
      expenses: [
        {
          id: 'exp_1',
          account_id: 'acc_1',
          category_id: 'cat_food',
          amount: 450,
          note: 'Dinner',
          date: Date.now(),
          payment_mode: 'upi',
          is_recurring: 0,
          created_at: Date.now(),
          updated_at: Date.now(),
        },
      ],
      receipts: [
        {
          id: 'rcpt_1',
          expense_id: 'exp_1',
          file_path: 'receipts/rcpt_exp1.jpg',
          mime_type: 'image/jpeg',
          file_size: 15420,
          created_at: Date.now(),
        },
      ],
      borrowers: [],
      lendings: [],
      payments: [],
      recurring: [],
      goals: [],
      chat: [],
    },
    attachments: {
      receipts: [
        {
          id: 'rcpt_1',
          expense_id: 'exp_1',
          file_path: 'receipts/rcpt_exp1.jpg',
          mime_type: 'image/jpeg',
          file_size: 15420,
          data: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
        },
      ],
    },
  };

  const validationRes = validateBackupPayload(mockPayload);
  if (
    validationRes.isValid &&
    validationRes.summary &&
    validationRes.summary.totalRecords >= 4 &&
    validationRes.summary.expensesCount === 1 &&
    validationRes.summary.attachmentsCount === 1
  ) {
    details.push('validateBackupPayload (valid payload): PASSED');
  } else {
    throw new Error(
      `validateBackupPayload failed: ${validationRes.error || 'Summary count mismatch'}`
    );
  }

  // 3. Test validateBackupPayload with invalid payload
  const invalidRes = validateBackupPayload({ random: 'data' });
  if (!invalidRes.isValid && invalidRes.error) {
    details.push('validateBackupPayload (rejection of corrupted payload): PASSED');
  } else {
    throw new Error('validateBackupPayload unexpectedly accepted an invalid payload.');
  }

  return { success: true, details };
}
