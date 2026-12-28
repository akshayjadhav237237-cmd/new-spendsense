/**
 * SpendSense v2 - Statement Feature Types
 * Definitions for borrower statements, ledger calculations, drawing options, and exports.
 */

export type StatementFormat = 'png' | 'pdf';

export type StatementEntryType = 'loan' | 'payment';

export interface StatementEntry {
  id: string;
  date: number; // Unix epoch ms
  type: StatementEntryType;
  description: string;
  referenceId?: string;
  lentAmount: number; // > 0 if loan, 0 if payment
  paidAmount: number; // > 0 if payment, 0 if loan
  runningBalance: number;
}

export interface StatementSummary {
  totalLent: number;
  totalPaid: number;
  outstandingBalance: number;
  /** 'none': no money was lent, so there is nothing to settle. */
  settlementStatus: 'none' | 'settled' | 'pending' | 'overdue';
}

export interface StatementBorrower {
  id?: string;
  name: string;
  phone?: string | null;
  email?: string | null;
}

export interface StatementData {
  borrower: StatementBorrower;
  statementDate: number; // Unix epoch ms
  items: StatementEntry[];
  summary: StatementSummary;
  settlementNote: string;
  currency: string;
}

export type StatementThemeMode = 'light' | 'dark';

export interface StatementDrawOptions {
  mode?: StatementThemeMode;
  scale?: number; // 2 for crisp 2x resolution
  width?: number; // Logical CSS width, e.g. 800
  customNote?: string;
  currencySymbol?: string;
  /** Draw one page of a long statement (rows already sliced). */
  page?: { index: number; count: number };
}

export interface GeneratedStatement {
  format: StatementFormat;
  blob: Blob;
  dataUrl: string;
  filename: string;
  width: number;
  height: number;
}

export interface StatementColorPalette {
  mode: StatementThemeMode;
  background: string;
  cardBackground: string;
  cardBorder: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  brandPrimary: string;
  brandSecondary: string;
  accent: string;
  lentColor: string;
  paidColor: string;
  outstandingColor: string;
  tableHeaderBg: string;
  tableRowAlt: string;
  tableBorder: string;
  badgeLentBg: string;
  badgeLentText: string;
  badgePaidBg: string;
  badgePaidText: string;
  noteBg: string;
  noteBorder: string;
  noteText: string;
}
