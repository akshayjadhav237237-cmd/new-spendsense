/**
 * SpendSense v2 - OCR Feature Types & Interfaces
 */

export interface OcrConfidence {
  amount: number;
  date: number;
  merchant: number;
}

export interface BoundingBox {
  x: number; // percentage from left (0 - 100)
  y: number; // percentage from top (0 - 100)
  width: number; // percentage width (0 - 100)
  height: number; // percentage height (0 - 100)
}

export type OcrBlockType =
  | 'merchant'
  | 'date'
  | 'amount'
  | 'item'
  | 'header'
  | 'tax'
  | 'other';

export interface OcrTextBlock {
  id: string;
  text: string;
  type: OcrBlockType;
  confidence: number;
  boundingBox?: BoundingBox;
  lineNumber: number;
}

export interface OcrResult {
  amount: number | null;
  date: number | null;
  merchant: string | null;
  confidence: OcrConfidence;
  rawText?: string;
  suggestedCategory?: string | null;
  blocks?: OcrTextBlock[];
}

export interface PrefilledExpenseData {
  amount: number | null;
  date: number | null;
  note: string;
  categoryId: string;
  receiptPath: string | null;
}

export interface UseReceiptOcrOptions {
  onScanComplete?: (result: OcrResult) => void;
  autoExtract?: boolean;
}

export interface UseReceiptOcrReturn {
  isScanning: boolean;
  progress: number;
  error: string | null;
  ocrResult: OcrResult | null;
  receiptFile: Blob | File | string | null;
  receiptPath: string | null;
  scanImage: (fileOrUri: Blob | File | string, rawTextOverride?: string) => Promise<OcrResult | null>;
  scanText: (text: string) => Promise<OcrResult>;
  reset: () => void;
}
