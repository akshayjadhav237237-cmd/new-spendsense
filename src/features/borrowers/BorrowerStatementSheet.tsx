/**
 * SpendSense v2 - BorrowerStatementSheet
 * Formatted statement view showing account summary, itemized transactions ledger,
 * and quick export/share options.
 */

import React, { useState } from 'react';
import {
  FileText,
  Share2,
  Copy,
  Check,
  ArrowUpRight,
  ArrowDownLeft,
} from '@/ui/icons';
import { BottomSheet } from '../../ui/BottomSheet';
import { Button } from '../../ui/button';
import { toast } from '../../ui/useToast';
import { formatIndianDate } from '../../core/format/date';
import { formatINR } from '../../core/format/currency';
import { copyToClipboard, sendWhatsAppMessage } from '../lend/reminders';
import type { BorrowerStatement } from './types';
import { formatStatementAsText } from './borrowerAnalytics';

export interface BorrowerStatementSheetProps {
  isOpen: boolean;
  onClose: () => void;
  statement: BorrowerStatement | null;
}

export const BorrowerStatementSheet: React.FC<BorrowerStatementSheetProps> = ({
  isOpen,
  onClose,
  statement,
}) => {
  const [copied, setCopied] = useState<boolean>(false);
  const [isSharing, setIsSharing] = useState<boolean>(false);

  if (!statement) return null;

  const {
    borrower,
    generatedAt,
    totalLent,
    totalReturned,
    outstandingBalance,
    reliabilityScore,
    onTimePercentage,
    transactions,
  } = statement;

  const markCopied = () => {
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleCopy = async () => {
    const text = formatStatementAsText(statement);
    const ok = await copyToClipboard(text);
    if (ok) {
      markCopied();
      toast.success('Statement copied to clipboard!');
    } else {
      toast.error('Failed to copy statement');
    }
  };

  const handleShareWhatsApp = async () => {
    if (isSharing) return;
    const text = formatStatementAsText(statement);

    try {
      setIsSharing(true);
      const result = await sendWhatsAppMessage({
        phone: borrower.phone,
        message: text,
        successToast: `Opening WhatsApp for ${borrower.name}...`,
        fallbackToast: 'WhatsApp unavailable — statement copied to clipboard!',
        noPhoneToast: 'Statement copied to clipboard!',
      });
      if (result.method === 'clipboard' && result.success) {
        markCopied();
      }
    } finally {
      setIsSharing(false);
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2">
          <FileText className="w-5 h-5 text-primary" />
          <span className="font-semibold text-foreground">Borrower Statement</span>
        </div>
      }
      description={`Generated for ${borrower.name} on ${formatIndianDate(generatedAt, 'medium')}`}
      maxHeight="92vh"
      footer={
        <div className="flex items-center gap-2 w-full pt-2">
          <Button
            variant="outline"
            onClick={handleCopy}
            className="flex-1 min-h-[44px]"
            leftIcon={copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
          >
            {copied ? 'Copied' : 'Copy Text'}
          </Button>
          <Button
            variant="primary"
            onClick={handleShareWhatsApp}
            disabled={isSharing}
            isLoading={isSharing}
            className="flex-1 min-h-[44px]"
            leftIcon={<Share2 className="w-4 h-4" />}
          >
            Share on WhatsApp
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5 py-2">
        {/* Borrower Header Details */}
        <div className="p-4 rounded-[16px] border border-border bg-card/60 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Borrower</span>
            <span className="text-xs text-muted-foreground">ID: {borrower.id}</span>
          </div>
          <div className="text-lg font-bold text-foreground">{borrower.name}</div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {borrower.phone && <span>Phone: {borrower.phone}</span>}
            {borrower.email && <span>Email: {borrower.email}</span>}
          </div>
        </div>

        {/* Financial Summary 3-Box Grid */}
        <div className="grid grid-cols-3 gap-2">
          <div className="p-3 rounded-[16px] border border-border bg-card flex flex-col gap-1">
            <span className="text-[12px] font-medium text-muted-foreground">Total Lent</span>
            <span className="text-sm font-semibold text-blue-600 dark:text-blue-400">
              {formatINR(totalLent)}
            </span>
          </div>
          <div className="p-3 rounded-[16px] border border-border bg-card flex flex-col gap-1">
            <span className="text-[12px] font-medium text-muted-foreground">Returned</span>
            <span className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">
              {formatINR(totalReturned)}
            </span>
          </div>
          <div className="p-3 rounded-[16px] border border-border bg-card flex flex-col gap-1">
            <span className="text-[12px] font-medium text-muted-foreground">Outstanding</span>
            <span
              className={`text-sm font-semibold ${
                outstandingBalance > 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {formatINR(outstandingBalance)}
            </span>
          </div>
        </div>

        {/* Reliability & On-Time Performance */}
        <div className="flex items-center justify-between p-3 rounded-[16px] border border-border bg-secondary/30 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="text-muted-foreground">Reliability Score:</span>
            <span className="font-bold text-foreground">{reliabilityScore}/100</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-muted-foreground">On-Time Repayment:</span>
            <span className="font-bold text-foreground">{onTimePercentage}%</span>
          </div>
        </div>

        {/* Itemized Ledger Table */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between px-1">
            <h4 className="text-xs font-semibold text-muted-foreground">
              Transaction Ledger ({transactions.length})
            </h4>
          </div>

          {transactions.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted-foreground border border-dashed border-border rounded-[16px]">
              No transactions recorded for this borrower.
            </div>
          ) : (
            <div className="border border-border rounded-[16px] overflow-hidden divide-y divide-border bg-card">
              {/* Chronological order for statement reading */}
              {[...transactions].reverse().map((tx) => (
                <div key={tx.id} className="p-3 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                        tx.type === 'loan'
                          ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                          : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {tx.type === 'loan' ? (
                        <ArrowUpRight className="w-4 h-4" />
                      ) : (
                        <ArrowDownLeft className="w-4 h-4" />
                      )}
                    </div>
                    <div className="flex flex-col min-w-0">
                      <div className="font-medium text-foreground truncate">
                        {tx.type === 'loan' ? 'Loan Given' : 'Payment Received'}
                        {tx.note && <span className="font-normal text-muted-foreground"> • {tx.note}</span>}
                      </div>
                      <span className="text-[12px] text-muted-foreground">
                        {formatIndianDate(tx.date, 'medium')}
                      </span>
                    </div>
                  </div>

                  <div className="text-right shrink-0 flex flex-col items-end">
                    <span
                      className={`font-semibold ${
                        tx.type === 'loan'
                          ? 'text-blue-600 dark:text-blue-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {tx.type === 'loan' ? '+' : '-'}
                      {formatINR(tx.amount)}
                    </span>
                    <span className="text-[12px] text-muted-foreground">
                      Bal: {formatINR(tx.remainingBalance)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </BottomSheet>
  );
};
