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
import { Money } from '../../ui/Money';
import { formatFit } from '../../core/format/currency';
import { copyToClipboard, sendWhatsAppMessage } from '../lend/reminders';
import type { BorrowerStatement } from './types';
import { formatStatementAsText } from './borrowerAnalytics';

export interface BorrowerStatementSheetProps {
  isOpen: boolean;
  onClose: () => void;
  statement: BorrowerStatement | null;
}

const fitTotal = (amount: number) => formatFit(amount, 9);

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
      toast.success('Copied');
    } else {
      toast.error("Couldn't copy");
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
        fallbackToast: "WhatsApp isn't installed, so the statement was copied",
        noPhoneToast: 'Copied',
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
          <FileText className="w-5 h-5 text-[var(--accent)]" />
          <span className="font-semibold text-[var(--text-primary)]">Borrower statement</span>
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
            leftIcon={copied ? <Check className="w-4 h-4 text-[var(--semantic-success-fg)]" /> : <Copy className="w-4 h-4" />}
          >
            {copied ? 'Copied' : 'Copy text'}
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
        <div className="p-4 rounded-[16px] border border-[var(--border-subtle)] bg-[var(--bg-glass)] flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="type-caption !font-medium text-[var(--text-secondary)]">Borrower</span>
          </div>
          <div className="type-title !font-bold text-[var(--text-primary)]">{borrower.name}</div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 type-caption text-[var(--text-secondary)]">
            {borrower.phone && <span>Phone: {borrower.phone}</span>}
            {borrower.email && <span>Email: {borrower.email}</span>}
          </div>
        </div>

        {/* Financial Summary 3-Box Grid */}
        <div className="grid grid-cols-3 gap-2">
          <div className="p-3 rounded-[16px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-col gap-1">
            <span className="type-caption !font-medium text-[var(--text-secondary)]">Total lent</span>
            <span className="type-footnote !font-semibold text-[var(--accent)]">
              <Money amount={totalLent} formatter={fitTotal} />
            </span>
          </div>
          <div className="p-3 rounded-[16px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-col gap-1">
            <span className="type-caption !font-medium text-[var(--text-secondary)]">Returned</span>
            <span className="type-footnote !font-semibold text-[var(--semantic-success-fg)]">
              <Money amount={totalReturned} formatter={fitTotal} />
            </span>
          </div>
          <div className="p-3 rounded-[16px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-col gap-1">
            <span className="type-caption !font-medium text-[var(--text-secondary)]">Outstanding</span>
            <span
              className={`type-footnote !font-semibold ${
                outstandingBalance > 0
                  ? 'text-[var(--semantic-expense-fg)]'
                  : 'text-[var(--semantic-success-fg)]'
              }`}
            >
              <Money amount={outstandingBalance} formatter={fitTotal} />
            </span>
          </div>
        </div>

        {/* Reliability & On-Time Performance */}
        <div className="flex items-center justify-between p-3 rounded-[16px] border border-[var(--border-subtle)] bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] type-caption">
          <div className="flex items-center gap-1.5">
            <span className="text-[var(--text-secondary)]">Score</span>
            <span className="font-bold text-[var(--text-primary)]">
              {reliabilityScore !== null ? `${reliabilityScore}/100` : 'No score yet'}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[var(--text-secondary)]">On time</span>
            <span className="font-bold text-[var(--text-primary)]">
              {onTimePercentage !== null ? `${onTimePercentage}%` : '—'}
            </span>
          </div>
        </div>

        {/* Itemized Ledger Table */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between px-1">
            <h4 className="type-caption !font-semibold text-[var(--text-secondary)]">
              History ({transactions.length})
            </h4>
          </div>

          {transactions.length === 0 ? (
            <div className="p-6 text-center type-caption text-[var(--text-secondary)] border border-dashed border-[var(--border-subtle)] rounded-[16px]">
              Nothing here yet.
            </div>
          ) : (
            <div className="border border-[var(--border-subtle)] rounded-[16px] overflow-hidden divide-y divide-[var(--border-subtle)] bg-[var(--bg-surface)]">
              {/* Chronological order for statement reading */}
              {[...transactions].reverse().map((tx) => (
                <div key={tx.id} className="p-3 flex items-center justify-between gap-3 type-caption">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                        tx.type === 'loan'
                          ? 'bg-[var(--accent-subtle)] text-[var(--accent)]'
                          : 'bg-[var(--semantic-success-subtle)] text-[var(--semantic-success-fg)]'
                      }`}
                    >
                      {tx.type === 'loan' ? (
                        <ArrowUpRight className="w-4 h-4" />
                      ) : (
                        <ArrowDownLeft className="w-4 h-4" />
                      )}
                    </div>
                    <div className="flex flex-col min-w-0">
                      <div className="font-medium text-[var(--text-primary)] truncate">
                        {tx.type === 'loan' ? 'Lent' : 'Paid back'}
                        {tx.note && <span className="font-normal text-[var(--text-secondary)]"> • {tx.note}</span>}
                      </div>
                      <span className="type-caption text-[var(--text-secondary)]">
                        {formatIndianDate(tx.date, 'medium')}
                      </span>
                    </div>
                  </div>

                  <div className="text-right shrink-0 flex flex-col items-end">
                    <span
                      className={`font-semibold ${
                        tx.type === 'loan'
                          ? 'text-[var(--accent)]'
                          : 'text-[var(--semantic-success-fg)]'
                      }`}
                    >
                      <Money amount={tx.amount} showDecimals prefix={tx.type === 'loan' ? '+' : '-'} />
                    </span>
                    <span className="type-caption text-[var(--text-secondary)]">
                      Bal: <Money amount={tx.remainingBalance} showDecimals />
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
