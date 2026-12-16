/**
 * SpendSense v2 - OCR Feature Module
 * 
 * Public API for Receipt OCR scanning, on-device parsing,
 * confidence scoring, and interactive visual modal.
 */

export { ScanReceiptModal } from './ScanReceiptModal';
export type { ScanReceiptModalProps } from './ScanReceiptModal';

export { extractFromOcr } from './ocrExtractor';

export { useReceiptOcr } from './useReceiptOcr';

export { scanReceiptWithNativeOcr, openNativeAppSettings } from './nativeOcr';
export type { NativeOcrBlock, NativeOcrResponse } from './nativeOcr';

export type {
  OcrResult,
  OcrConfidence,
  BoundingBox,
  OcrTextBlock,
  OcrBlockType,
  PrefilledExpenseData,
  UseReceiptOcrOptions,
  UseReceiptOcrReturn,
} from './types';
