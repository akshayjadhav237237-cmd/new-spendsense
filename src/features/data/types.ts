/**
 * SpendSense v2 - Data Management & Backup Types
 */

import type {
  Account,
  Category,
  Expense,
  Receipt,
  Borrower,
  Lending,
  Payment,
  RecurringTransaction,
  Goal,
  ChatMessage,
  SettingItem,
  BackupRecord,
  SplitGroup,
  SplitShare,
  Subscription,
} from '@/db/types';
import type { CategoryBudget } from '@/features/budgets/types';

export interface ExportPayloadReceiptAttachment {
  id: string;
  expense_id: string;
  file_path: string;
  mime_type: string;
  file_size: number;
  data: string; // Base64 data URL (e.g. data:image/jpeg;base64,...)
}

export interface BackupManifestReceiptRef {
  id: string;
  expense_id: string;
  file_name: string;
  file_path: string;
  sha256: string;
  mime_type: string;
  file_size: number;
  pool_path?: string;
}

export interface SpendSenseBackupData {
  settings: SettingItem[];
  accounts: Account[];
  categories: Category[];
  expenses: Expense[];
  receipts: Receipt[];
  borrowers: Borrower[];
  lendings: Lending[];
  payments: Payment[];
  recurring: RecurringTransaction[];
  goals: Goal[];
  chat: ChatMessage[];
  budgets?: CategoryBudget[];
  split_groups?: SplitGroup[];
  split_shares?: SplitShare[];
  subscriptions?: Subscription[];
}

export interface BackupMetadata {
  version: number;
  appName: string;
  exportTimestamp: number;
  totalRecords: number;
  recordCounts: {
    settings: number;
    accounts: number;
    categories: number;
    expenses: number;
    receipts: number;
    borrowers: number;
    lendings: number;
    payments: number;
    recurring: number;
    goals: number;
    chat: number;
    budgets?: number;
    split_groups?: number;
    split_shares?: number;
    subscriptions?: number;
  };
}

export interface SpendSenseExportPayload {
  version: 2;
  app: 'SpendSense';
  signature: 'SPENDSENSE_V2_BACKUP';
  exportedAt: number;
  checksum?: string;
  checksumAlgorithm?: 'SHA-256';
  metadata: BackupMetadata;
  data: SpendSenseBackupData;
  receiptRefs?: BackupManifestReceiptRef[];
  attachments?: {
    receipts: ExportPayloadReceiptAttachment[];
  };
}

export interface ChecksumVerificationResult {
  hasChecksum: boolean;
  valid: boolean;
  algorithm?: 'SHA-256';
  expected?: string;
  actual?: string;
  reason?: string;
}

export interface BackupProgress {
  stage:
    | 'checking_storage'
    | 'preparing'
    | 'checksum'
    | 'writing'
    | 'parsing'
    | 'validating'
    | 'restoring'
    | 'verifying'
    | 'complete';
  percent: number;
  message: string;
}

export interface DeviceFolderBackupEntry {
  fileName: string;
  relativePath: string;
  uri?: string;
  size: number;
  modifiedAt?: number;
  source: 'documents' | 'webstore';
}

export interface DeviceFolderBackupsListResult {
  accessible: boolean;
  scopedStorageRestricted: boolean;
  files: DeviceFolderBackupEntry[];
  error?: string;
}

export interface MonthlyReconciliationTotal {
  month: string; // YYYY-MM
  expenseCount: number;
  expenseTotal: number;
}

export interface BorrowerReconciliationTotal {
  borrowerName: string;
  lendingCount: number;
  principalTotal: number;
  paidTotal: number;
  remainingTotal: number;
  directions: Array<'lent' | 'borrowed'>;
}

export interface ImportReconciliationSummary {
  totalExpensesAmount: number;
  totalLendingsPrincipal: number;
  totalPaymentsAmount: number;
  byMonth: MonthlyReconciliationTotal[];
  byBorrower: BorrowerReconciliationTotal[];
}

export interface ImportSummary {
  version: number;
  exportedAt: number;
  totalRecords: number;
  settingsCount: number;
  accountsCount: number;
  categoriesCount: number;
  expensesCount: number;
  receiptsCount: number;
  borrowersCount: number;
  lendingsCount: number;
  paymentsCount: number;
  recurringCount: number;
  goalsCount: number;
  chatCount: number;
  budgetsCount?: number;
  attachmentsCount: number;
  receiptRefsCount?: number;
  detectedFormat?: 'v1_legacy' | 'v2_backup';
  dateRange?: { min: number; max: number } | null;
  duplicatesCount?: number;
  warnings?: string[];
  unmappableFields?: string[];
  reconciliation?: ImportReconciliationSummary;
}

export interface ImportValidationResult {
  isValid: boolean;
  error?: string;
  detectedFormat?: 'v1_legacy' | 'v2_backup';
  warnings?: string[];
  unmappableFields?: string[];
  summary?: ImportSummary;
  payload?: SpendSenseExportPayload;
}

export interface ImportResult {
  success: boolean;
  importedAt: number;
  summary: ImportSummary;
  restoredReceiptsCount: number;
  error?: string;
}

export type { BackupRecord };
