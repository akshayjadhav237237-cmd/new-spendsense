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
  generateStatementImagePages,
  generateStatementPdf,
  saveToPublicDownloads,
  statementFolderFor,
  shareStatementFiles,
  buildStatementShareText,
} from './statementGenerator';
import { toast } from '../../ui/useToast';
import { logError } from '@/core/logging';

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
      void logError('APP', err, { where: 'useBorrowerStatement.useBorrowerStatement' });
      setError(err instanceof Error ? err : new Error(String(err)));
      toast.error("Couldn't generate statement");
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
      toast.error('Still making it. One second.');
      return false;
    }

    try {
      const title = `Lending Statement - ${statementData.borrower.name}`;
      const text = buildStatementShareText(statementData);
      const mimeType = activeFormat === 'png' ? 'image/png' : 'application/pdf';
      // Long statements go out as page images so they stay sharp in chat apps.
      const files =
        activeFormat === 'png'
          ? await generateStatementImagePages(statementData, options)
          : [activeOutput];

      return await shareStatementFiles(title, files, text, mimeType);
    } catch (err: any) {
      void logError('APP', err, { where: 'useBorrowerStatement.useBorrowerStatement' });
      toast.error("Couldn't open share");
      return false;
    }
  }, [activeOutput, activeFormat, statementData, options]);

  // Save to downloads action
  const saveToDownloads = useCallback(async (): Promise<string | null> => {
    if (!activeOutput) {
      toast.error('Still making it. One second.');
      return null;
    }

    try {
      const mime = activeFormat === 'png' ? 'image/png' : 'application/pdf';
      const files =
        activeFormat === 'png'
          ? await generateStatementImagePages(statementData, options)
          : [activeOutput];
      // Download/SpendSense/Statements/<person>/<date>/
      const saveFolder = statementFolderFor(statementData.borrower.name);
      let where = '';
      for (const f of files) {
        where = await saveToPublicDownloads(f.filename, f.blob, mime, saveFolder);
      }
      const folder = where.includes('/') ? where.slice(0, where.lastIndexOf('/')) : 'Downloads';
      toast.success(
        files.length > 1 ? `Saved ${files.length} pages to ${folder}` : `Saved to ${folder}`
      );
      return where;
    } catch (err: any) {
      void logError('APP', err, { where: 'useBorrowerStatement.useBorrowerStatement' });
      toast.error("Couldn't save");
      return null;
    }
  }, [activeOutput, activeFormat, statementData, options]);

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
