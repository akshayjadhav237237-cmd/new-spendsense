/**
 * SpendSense v2 - Statement Feature Module
 * Public exports for statement generation engine, PDF exporter, and UI preview modal.
 */

// UI Components
export { BorrowerStatementModal } from './BorrowerStatementModal';
export type { BorrowerStatementModalProps } from './BorrowerStatementModal';

// Hooks
export { useBorrowerStatement } from './useBorrowerStatement';
export type {
  UseBorrowerStatementProps,
  UseBorrowerStatementResult,
} from './useBorrowerStatement';

// Statement Generator Engine
export {
  generateStatementImage,
  generateStatementPdf,
  exportStatementToDevice,
  shareStatement,
  calculateStatementLayout,
  formatCurrencyString,
  formatStatementDate,
  dataUrlToBlob,
  blobToBase64,
  escapeHtml,
  buildStatementHtml,
  buildStatementShareText,
  sanitizeStatementFilename,
  sanitizeStatementFilenamePart,
} from './statementGenerator';
export type { StatementPlatformRuntime } from './statementGenerator';

// Ledger Calculation
export { buildStatementData } from './ledgerCalculator';
export type { BuildStatementDataInput } from './ledgerCalculator';

// Offline PDF Generator
export {
  generatePdfStatement,
  escapePdfString,
  sanitizePdfText,
  formatPdfCurrency,
} from './pdfGenerator';

// Themes & Palettes
export {
  LIGHT_PALETTE,
  DARK_PALETTE,
  getStatementPalette,
} from './statementThemes';

// Types
export * from './types';
