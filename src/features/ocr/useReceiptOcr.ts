/**
 * SpendSense v2 - useReceiptOcr Hook
 * 
 * Local, zero-external-network React hook for capturing receipt images,
 * storing them in persistent local storage, and extracting structured data
 * (amount, merchant, date, confidence, blocks) using the on-device extractor.
 */

import { useState, useCallback, useEffect } from 'react';
import { saveReceipt } from '@/core/files';
import { extractFromOcr } from './ocrExtractor';
import { scanReceiptWithNativeOcr } from './nativeOcr';
import { logPluginError } from '@/core/logging';
import type { OcrResult, UseReceiptOcrOptions, UseReceiptOcrReturn } from './types';

export function useReceiptOcr(options: UseReceiptOcrOptions = {}): UseReceiptOcrReturn {
  const { onScanComplete } = options;

  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);
  const [ocrResult, setOcrResult] = useState<OcrResult | null>(null);
  const [receiptFile, setReceiptFile] = useState<Blob | File | string | null>(null);
  const [receiptPath, setReceiptPath] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      // Clean unmount hook
    };
  }, []);

  /**
   * Scans a receipt text dump directly
   */
  const scanText = useCallback(
    async (text: string): Promise<OcrResult> => {
      setIsScanning(true);
      setError(null);
      setProgress(30);

      try {
        await new Promise((r) => setTimeout(r, 60));
        setProgress(75);
        const result = extractFromOcr(text);
        setProgress(100);
        setOcrResult(result);
        onScanComplete?.(result);
        return result;
      } catch (err: any) {
        logPluginError('OCR', err, { context: 'scanText' });
        const msg = err?.message || 'Failed to process receipt text';
        setError(msg);
        throw err;
      } finally {
        setIsScanning(false);
      }
    },
    [onScanComplete]
  );

  /**
   * Scans a receipt file or image URI, persists it cleanly, invokes native ML Kit OCR
   * when available, and extracts structured receipt fields.
   */
  const scanImage = useCallback(
    async (
      fileOrUri: Blob | File | string,
      rawTextOverride?: string
    ): Promise<OcrResult | null> => {
      setIsScanning(true);
      setError(null);
      setProgress(15);
      setReceiptFile(fileOrUri);

      try {
        // 1. Compress/rotate EXIF upright & persist receipt to Directory.Data / IndexedDB
        setProgress(35);
        const tempExpenseId = `scan_${Date.now()}`;
        const saved = await saveReceipt(fileOrUri, tempExpenseId);
        setReceiptPath(saved.filePath);
        setProgress(65);

        // 2. Run on-device native ML Kit OCR if no override text was provided
        let textToExtract = rawTextOverride || '';
        if (!textToExtract) {
          const nativeOcr = await scanReceiptWithNativeOcr(saved.filePath);
          if (nativeOcr?.rawText) {
            textToExtract = nativeOcr.rawText;
          }
        }

        await new Promise((r) => setTimeout(r, 60));
        setProgress(90);

        const result = extractFromOcr(textToExtract);
        setProgress(100);
        setOcrResult(result);
        onScanComplete?.(result);

        return result;
      } catch (err: any) {
        logPluginError('OCR', err, { context: 'scanImage' });
        console.error('[useReceiptOcr] OCR Scan failed:', err);
        const msg = err?.message || 'Could not process receipt image';
        setError(msg);
        return null;
      } finally {
        setIsScanning(false);
      }
    },
    [onScanComplete]
  );

  /**
   * Resets all OCR state
   */
  const reset = useCallback(() => {
    setIsScanning(false);
    setProgress(0);
    setError(null);
    setOcrResult(null);
    setReceiptFile(null);
    setReceiptPath(null);
  }, []);

  return {
    isScanning,
    progress,
    error,
    ocrResult,
    receiptFile,
    receiptPath,
    scanImage,
    scanText,
    reset,
  };
}
