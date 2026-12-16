/**
 * SpendSense v2 - useBorrowerStatement Hook
 * Manages reactive compilation of borrower ledger data, image/pdf generation,
 * zoom state, and share/download actions.
 */

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type {
  StatementBorrower,
  StatementData,
  StatementFormat,
  StatementDrawOptions,
  GeneratedStatement,
} from './types';
import type { Lending, LendingWithDetails, Payment } from '../../db/types';
import { buildStatementData } from './ledgerCalculator';
import {
  generateStatementImage,
  generateStatementPdf,
  exportStatementToDevice,
  shareStatement,
  buildStatementShareText,
} from './statementGenerator';
import { toast } from '../../ui/useToast';

export interface UseBorrowerStatementProps {
  borrower: StatementBorrower;
  lendings: (Lending | LendingWithDetails)[];
  payments?: Payment[];
  options?: StatementDrawOptions;
  autoGenerate?: boolean;
}

export interface UseBorrowerStatementResult {
  statementData: StatementData;
  activeFormat: StatementFormat;
  setActiveFormat: (format: StatementFormat) => void;
  isGenerating: boolean;
  activeOutput: GeneratedStatement | null;
  generatedImage: GeneratedStatement | null;
  generatedPdf: GeneratedStatement | null;
  zoom: number;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  share: () => Promise<boolean>;
  saveToDownloads: () => Promise<string | null>;
  regenerate: () => Promise<void>;
  error: Error | null;
}

export function useBorrowerStatement({
  borrower,
  lendings,
  payments = [],
  options,
  autoGenerate = true,
}: UseBorrowerStatementProps): UseBorrowerStatementResult {
  const [activeFormat, setActiveFormat] = useState<StatementFormat>('png');
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [generatedImage, setGeneratedImage] = useState<GeneratedStatement | null>(null);
  const [generatedPdf, setGeneratedPdf] = useState<GeneratedStatement | null>(null);
  const [zoom, setZoom] = useState<number>(1.0);
  const [error, setError] = useState<Error | null>(null);
  const generationIdRef = useRef(0);

  // Compile statement data ledger
  const statementData = useMemo(() => {
    return buildStatementData({
      borrower,
      lendings,
      payments,
      customNote: options?.customNote,
      currencySymbol: options?.currencySymbol,
    });
  }, [borrower, lendings, payments, options?.customNote, options?.currencySymbol]);

  // Generate artifacts with stale-run cancellation guard
  const regenerate = useCallback(async () => {
    const runId = ++generationIdRef.current;
    setIsGenerating(true);
    setError(null);

    try {
      const [imgOutput, pdfOutput] = await Promise.all([
        generateStatementImage(statementData, options),
        generateStatementPdf(statementData, options),
      ]);

      if (runId !== generationIdRef.current) return;
      setGeneratedImage(imgOutput);
      setGeneratedPdf(pdfOutput);
    } catch (err: any) {
      if (runId !== generationIdRef.current) return;
      console.error('[useBorrowerStatement] Generation error:', err);
      setError(err instanceof Error ? err : new Error(String(err)));
      toast.error('Failed to generate statement');
    } finally {
      if (runId === generationIdRef.current) {
        setIsGenerating(false);
      }
    }
  }, [statementData, options]);

  // Initial and reactive generation
  useEffect(() => {
    if (autoGenerate) {
      regenerate();
    }
  }, [regenerate, autoGenerate]);

  // Current active output
  const activeOutput = activeFormat === 'png' ? generatedImage : generatedPdf;

  // Zoom helpers (min 0.5, max 2.5)
  const zoomIn = useCallback(() => {
    setZoom((z) => Math.min(2.5, Math.round((z + 0.25) * 100) / 100));
  }, []);

  const zoomOut = useCallback(() => {
    setZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100));
  }, []);

  const resetZoom = useCallback(() => {
    setZoom(1.0);
  }, []);

  // Share action
  const share = useCallback(async (): Promise<boolean> => {
    if (!activeOutput) {
      toast.error('Statement is still generating. Please wait a moment.');
      return false;
    }

    try {
      const title = `Lending Statement - ${statementData.borrower.name}`;
      const text = buildStatementShareText(statementData);
      const mimeType = activeFormat === 'png' ? 'image/png' : 'application/pdf';

      const success = await shareStatement(
        title,
        activeOutput.filename,
        activeOutput.blob,
        text,
        { mimeType }
      );

      if (success) {
        toast.success('Statement shared successfully');
      }
      return success;
    } catch (err: any) {
      console.error('[useBorrowerStatement] Share error:', err);
      toast.error('Could not open share dialog');
      return false;
    }
  }, [activeOutput, activeFormat, statementData]);

  // Save to downloads action
  const saveToDownloads = useCallback(async (): Promise<string | null> => {
    if (!activeOutput) {
      toast.error('Statement is still generating. Please wait a moment.');
      return null;
    }

    try {
      const mime = activeFormat === 'png' ? 'image/png' : 'application/pdf';
      const pathOrUrl = await exportStatementToDevice(
        activeOutput.filename,
        activeOutput.blob,
        mime
      );

      toast.success(`Saved statement: ${activeOutput.filename}`);
      return pathOrUrl;
    } catch (err: any) {
      console.error('[useBorrowerStatement] Save error:', err);
      toast.error('Failed to save statement to device');
      return null;
    }
  }, [activeOutput, activeFormat]);

  return {
    statementData,
    activeFormat,
    setActiveFormat,
    isGenerating,
    activeOutput,
    generatedImage,
    generatedPdf,
    zoom,
    zoomIn,
    zoomOut,
    resetZoom,
    share,
    saveToDownloads,
    regenerate,
    error,
  };
}
