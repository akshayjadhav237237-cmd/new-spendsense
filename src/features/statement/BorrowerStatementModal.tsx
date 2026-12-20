/**
 * SpendSense v2 - BorrowerStatementModal Component
 * Full-featured statement preview sheet with zoom/scroll, PNG/PDF format toggle,
 * on-device generation, 44px touch targets, and native Share / Downloads integration.
 */

import { getActiveCurrencySymbol } from '@/core/format/currency';
import { STATEMENT_ROWS_PER_PAGE } from './statementGenerator';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  FileText,
  Image as ImageIcon,
  ShareNetwork,
  DownloadSimple,
  MagnifyingGlassPlus,
  MagnifyingGlassMinus,
  ArrowCounterClockwise,
  CheckCircle,
  WarningCircle,
  Clock,
} from '@/ui/icons';
import { BottomSheet } from '../../ui/BottomSheet';
import { Button } from '../../ui/button';
import { IconButton } from '../../ui/IconButton';
import { Skeleton } from '../../ui/Skeleton';
import { cn } from '../../ui/utils';
import { useTheme } from '../../theme/useTheme';
import { paymentsRepo } from '../../db/repositories/payments';
import type { Lending, LendingWithDetails, Payment } from '../../db/types';
import type {
  StatementBorrower,
  StatementFormat,
  StatementDrawOptions,
} from './types';
import { useBorrowerStatement } from './useBorrowerStatement';
import { formatCurrencyString } from './statementGenerator';
import { logWarn } from '@/core/logging';

export interface BorrowerStatementModalProps {
  isOpen: boolean;
  onClose: () => void;
  borrower: StatementBorrower;
  lendings: (Lending | LendingWithDetails)[];
  payments?: Payment[];
  className?: string;
  defaultFormat?: StatementFormat;
  customNote?: string;
}

export const BorrowerStatementModal: React.FC<BorrowerStatementModalProps> = ({
  isOpen,
  onClose,
  borrower,
  lendings,
  payments: initialPayments,
  className,
  defaultFormat = 'png',
  customNote,
}) => {
  // Theme awareness
  let isDarkMode = false;
  try {
    const { theme } = useTheme();
    isDarkMode = theme.resolvedMode === 'dark';
  } catch {
    if (typeof document !== 'undefined') {
      isDarkMode = document.documentElement.classList.contains('dark');
    }
  }

  // State for fetched payments if not supplied
  const [fetchedPayments, setFetchedPayments] = useState<Payment[]>([]);
  const [isFetchingPayments, setIsFetchingPayments] = useState(false);
  const [paymentsFailed, setPaymentsFailed] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Fetch payments for all loans if not provided as props
  useEffect(() => {
    if (initialPayments && initialPayments.length > 0) {
      setFetchedPayments(initialPayments);
      return;
    }

    if (!isOpen || lendings.length === 0) {
      setFetchedPayments([]);
      return;
    }

    let isMounted = true;
    const fetchPayments = async () => {
      try {
        setIsFetchingPayments(true);
        setPaymentsFailed(false);
        const paymentPromises = lendings.map((loan) =>
          paymentsRepo.getByLendingId(loan.id)
        );
        const results = await Promise.all(paymentPromises);
        const combined = results.flat();
        if (isMounted) {
          setFetchedPayments(combined);
        }
      } catch (err) {
        void logWarn('APP', '[BorrowerStatementModal] Error loading payments:', { where: 'BorrowerStatementModal.fetchPayments' });
        // A statement without payments would show the wrong balance, so don't show one.
        if (isMounted) setPaymentsFailed(true);
      } finally {
        if (isMounted) setIsFetchingPayments(false);
      }
    };

    fetchPayments();

    return () => {
      isMounted = false;
    };
  }, [isOpen, lendings, initialPayments]);

  const activePayments = useMemo(() => {
    return initialPayments && initialPayments.length > 0
      ? initialPayments
      : fetchedPayments;
  }, [initialPayments, fetchedPayments]);

  // Statement generator hook
  const drawOptions = useMemo<StatementDrawOptions>(() => {
    return {
      mode: isDarkMode ? 'dark' : 'light',
      scale: 2,
      width: 800,
      customNote,
      currencySymbol: getActiveCurrencySymbol(),
    };
  }, [isDarkMode, customNote]);

  const {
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
  } = useBorrowerStatement({
    borrower,
    lendings,
    payments: activePayments,
    options: drawOptions,
    autoGenerate: isOpen,
  });

  // Keep format synced with defaultFormat initially
  useEffect(() => {
    if (isOpen && defaultFormat) {
      setActiveFormat(defaultFormat);
    }
  }, [isOpen, defaultFormat, setActiveFormat]);

  // Actions
  const handleShare = async () => {
    try {
      setIsSharing(true);
      await share();
    } finally {
      setIsSharing(false);
    }
  };

  const handleSave = async () => {
    try {
      setIsSaving(true);
      await saveToDownloads();
    } finally {
      setIsSaving(false);
    }
  };

  const previewContainerRef = useRef<HTMLDivElement>(null);

  const isOutstanding = statementData.summary.outstandingBalance > 0;
  const isSettled = statementData.summary.settlementStatus === 'settled';

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      maxHeight="94vh"
      className={className}
      title={
        <div className="flex items-center gap-2">
          <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-[color-mix(in_oklab,var(--accent)_10%,transparent)] text-[var(--accent)]">
            <FileText className="w-4 h-4 stroke-[2.2]" />
          </div>
          <div>
            <h2 className="type-body !font-semibold text-[var(--text-primary)]">Lending statement</h2>
            <p className="type-caption text-[var(--text-secondary)] font-normal">
              {borrower.name} • {statementData.items.length} entries
            </p>
          </div>
        </div>
      }
      footer={
        <div className="w-full flex items-center gap-3 pt-2 pb-safe">
          {/* Save to Downloads Action */}
          <Button
            type="button"
            variant="outline"
            className="flex-1 min-h-[44px] h-11 type-footnote !font-medium border-[var(--border-subtle)] hover:bg-[color-mix(in_oklab,var(--text-primary)_10%,transparent)]"
            onClick={handleSave}
            disabled={isGenerating || isFetchingPayments || paymentsFailed || !activeOutput || isSaving}
            isLoading={isSaving}
            leftIcon={<DownloadSimple className="w-4 h-4" />}
          >
            Save
          </Button>

          {/* Share Statement Action */}
          <Button
            type="button"
            variant="primary"
            className="flex-1 min-h-[44px] h-11 type-footnote !font-medium shadow-md shadow-primary/20"
            onClick={handleShare}
            disabled={isGenerating || isFetchingPayments || paymentsFailed || !activeOutput || isSharing}
            isLoading={isSharing}
            leftIcon={<ShareNetwork className="w-4 h-4" />}
          >
            Share
          </Button>
        </div>
      }
    >
      <div className="space-y-4 pt-1 pb-4">
        {/* Format Selector & Zoom Controls Bar */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          {/* Segmented Format Toggle */}
          <div
            role="tablist"
            aria-label="Statement format"
            className="inline-flex p-1 bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] rounded-[16px] border border-[var(--border-subtle)]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeFormat === 'png'}
              onClick={() => setActiveFormat('png')}
              className={cn(
                'inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] type-caption !font-semibold rounded-lg transition-all',
                activeFormat === 'png'
                  ? 'bg-[var(--bg-base)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              )}
            >
              <ImageIcon className="w-4 h-4 stroke-[2]" />
              Image (PNG)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeFormat === 'pdf'}
              onClick={() => setActiveFormat('pdf')}
              className={cn(
                'inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] type-caption !font-semibold rounded-lg transition-all',
                activeFormat === 'pdf'
                  ? 'bg-[var(--bg-base)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              )}
            >
              <FileText className="w-4 h-4 stroke-[2]" />
              PDF document
            </button>
          </div>

          {/* Zoom Controls */}
          <div className="flex items-center gap-0.5 bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] p-1 rounded-[16px] border border-[var(--border-subtle)]">
            <IconButton
              aria-label="Zoom out"
              size="sm"
              variant="ghost"
              className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              onClick={zoomOut}
              disabled={zoom <= 0.5}
            >
              <MagnifyingGlassMinus className="w-4 h-4" />
            </IconButton>

            <button
              type="button"
              onClick={resetZoom}
              aria-label="Reset zoom to 100%"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center px-2 py-1 type-caption !font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] tabular-nums select-none"
            >
              {Math.round(zoom * 100)}%
            </button>

            <IconButton
              aria-label="Zoom in"
              size="sm"
              variant="ghost"
              className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              onClick={zoomIn}
              disabled={zoom >= 2.5}
            >
              <MagnifyingGlassPlus className="w-4 h-4" />
            </IconButton>

            {zoom !== 1.0 && (
              <IconButton
                aria-label="Reset zoom"
                size="sm"
                variant="ghost"
                className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] ml-0.5"
                onClick={resetZoom}
              >
                <ArrowCounterClockwise className="w-4 h-4" />
              </IconButton>
            )}
          </div>
        </div>

        {/* Financial Overview Card */}
        <div className="grid grid-cols-3 gap-2 p-3 bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] rounded-[24px] border border-[var(--border-subtle)]">
          <div>
            <span className="type-caption !font-semibold text-[var(--text-secondary)]">
              Total lent
            </span>
            <div className="type-caption !font-bold text-lend mt-0.5 tabular-nums">
              {formatCurrencyString(statementData.summary.totalLent, getActiveCurrencySymbol())}
            </div>
          </div>
          <div>
            <span className="type-caption !font-semibold text-[var(--text-secondary)]">
              Total paid
            </span>
            <div className="type-caption !font-bold text-income mt-0.5 tabular-nums">
              {formatCurrencyString(statementData.summary.totalPaid, getActiveCurrencySymbol())}
            </div>
          </div>
          <div>
            <span className="type-caption !font-semibold text-[var(--text-secondary)]">
              Balance
            </span>
            <div
              className={cn(
                'type-caption !font-bold mt-0.5 tabular-nums',
                isOutstanding ? 'text-borrow' : 'text-income'
              )}
            >
              {formatCurrencyString(statementData.summary.outstandingBalance, getActiveCurrencySymbol())}
            </div>
          </div>
        </div>

        {/* Statement Preview Sheet with Zoom & Scroll */}
        <div
          ref={previewContainerRef}
          tabIndex={0}
          aria-label="Statement document preview"
          className="relative w-full h-[52vh] sm:h-[58vh] overflow-auto rounded-[24px] bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] border border-[var(--border-subtle)] p-3 sm:p-4 focus:outline-none focus:ring-1 focus:ring-[color:color-mix(in_oklab,var(--accent)_40%,transparent)]"
        >
          {paymentsFailed ? (
            <div className="flex flex-col items-center justify-center h-full gap-2 py-12 text-center" role="alert">
              <p className="type-subhead font-medium text-[var(--text-primary)]">Couldn't load the payments</p>
              <p className="type-footnote text-[var(--text-secondary)]">Close this and try again, so the statement shows the right balance.</p>
            </div>
          ) : isGenerating || isFetchingPayments ? (
            <div className="flex flex-col items-center justify-center h-full space-y-3 py-12">
              <div className="w-12 h-12 rounded-[24px] bg-[color-mix(in_oklab,var(--accent)_10%,transparent)] flex items-center justify-center text-[var(--accent)]">
                <Clock size={24} />
              </div>
              <p className="type-footnote !font-medium text-[var(--text-primary)]">Making statement...</p>
              <p className="type-caption text-[var(--text-secondary)]">
                One moment
              </p>
              <div className="w-48 space-y-2 pt-2">
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-3/4 mx-auto" />
              </div>
            </div>
          ) : activeFormat === 'png' && generatedImage ? (
            <div
              className="flex justify-center transition-transform duration-150 ease-out"
              style={{
                transform: `scale(${zoom})`,
                transformOrigin: 'top center',
              }}
            >
              <img
                src={generatedImage.dataUrl}
                alt={`Statement for ${borrower.name}`}
                className="w-full max-w-[760px] rounded-[16px] border border-[var(--border-subtle)] select-none"
              />
            </div>
          ) : activeFormat === 'pdf' && generatedPdf ? (
            <div
              className="flex flex-col items-center transition-transform duration-150 ease-out space-y-3"
              style={{
                transform: `scale(${zoom})`,
                transformOrigin: 'top center',
              }}
            >
              {/* PDF Preview container */}
              {generatedImage ? (
                // Use crisp 2x rendering of the statement for the PDF visual preview
                <div className="relative w-full max-w-[760px] rounded-[16px] border border-[var(--border-subtle)] overflow-hidden bg-[var(--bg-base)]">
                  <div className="bg-[color-mix(in_oklab,var(--accent)_10%,transparent)] text-[var(--accent)] type-caption !font-semibold px-3 py-1.5 flex items-center justify-between border-b border-[color:color-mix(in_oklab,var(--accent)_20%,transparent)]">
                    <span className="flex items-center gap-1.5">
                      <FileText size={20} />
                      PDF ready
                    </span>
                    <span className="type-caption text-[var(--text-secondary)] tabular-nums">
                      {generatedPdf.filename}
                    </span>
                  </div>
                  <img
                    src={generatedImage.dataUrl}
                    alt={`PDF Statement preview for ${borrower.name}`}
                    className="w-full select-none"
                  />
                </div>
              ) : (
                <div className="w-full max-w-[760px] h-[480px] bg-[var(--bg-surface)] rounded-[16px] border border-[var(--border-subtle)] flex flex-col items-center justify-center p-6 text-center space-y-3">
                  <FileText size={24} className="text-[var(--accent)]" />
                  <div className="type-footnote !font-semibold text-[var(--text-primary)]">
                    {generatedPdf.filename}
                  </div>
                  <div className="type-caption text-[var(--text-secondary)] max-w-sm">
                    Share it or save it.
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center h-full text-center p-6 space-y-2">
              <WarningCircle className="w-8 h-8 text-[var(--text-secondary)]" />
              <p className="type-footnote !font-medium text-[var(--text-primary)]">No statement</p>
              <p className="type-caption text-[var(--text-secondary)]">
                Couldn't make a statement for this person.
              </p>
            </div>
          )}
        </div>

        {/* Settlement Status Note */}
        <div
          className={cn(
            'flex items-start gap-2.5 p-3 rounded-[16px] border type-caption',
            isSettled
              ? 'bg-income/10 border-income/20 text-income-dark dark:text-income'
              : isOutstanding
              ? 'bg-borrow/10 border-borrow/20 text-borrow-dark dark:text-borrow'
              : 'bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
          )}
        >
          {isSettled ? (
            <CheckCircle className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <Clock className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <p className="leading-relaxed">
            {statementData.settlementNote}
          </p>
        </div>
        {activeFormat === 'png' && statementData.items.length > STATEMENT_ROWS_PER_PAGE + 4 && (
          <p className="type-caption text-[var(--text-tertiary)] text-center">
            Long statement: it's shared and saved as{' '}
            {Math.ceil(statementData.items.length / STATEMENT_ROWS_PER_PAGE)} page images so the text stays sharp.
            Pick PDF to keep it in one file.
          </p>
        )}
      </div>
    </BottomSheet>
  );
};
