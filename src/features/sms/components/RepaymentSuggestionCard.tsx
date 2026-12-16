/**
 * SpendSense v2 - Repayment Suggestion Card
 * Intelligent prompt when an incoming credit matches an active loan/lending.
 * Liquid Glass look with design tokens and Phosphor icons.
 */

import React, { useState } from 'react';
import { ArrowDownLeft, CheckCircle, X, HandCoins } from '@/ui/icons';
import { Button } from '../../../ui/button';
import { formatINR } from '../../../core/format/currency';
import type { RepaymentSuggestion } from '../useSmsInbox';

interface RepaymentSuggestionCardProps {
  suggestion: RepaymentSuggestion;
  onRecordPayment: (smsItem: any, lendingId: string) => Promise<void>;
  onDismiss: () => void;
}

export const RepaymentSuggestionCard: React.FC<RepaymentSuggestionCardProps> = ({
  suggestion,
  onRecordPayment,
  onDismiss,
}) => {
  const [isRecording, setIsRecording] = useState(false);
  const { smsItem, lending, borrowerName } = suggestion;

  const handleRecord = async () => {
    try {
      setIsRecording(true);
      await onRecordPayment(smsItem, lending.id);
    } catch (err) {
      console.error('[RepaymentSuggestionCard] Failed to record payment:', err);
    } finally {
      setIsRecording(false);
    }
  };

  return (
    <div className="p-4 rounded-2xl bg-[var(--semantic-success-subtle)] border border-[var(--semantic-success)]/30 shadow-xs transition-all">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[var(--semantic-success-subtle)] border border-[var(--semantic-success)]/30 text-[var(--semantic-success)] flex items-center justify-center shrink-0 mt-0.5">
            <HandCoins size={20} weight="regular" />
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="inline-flex items-center gap-1 type-caption font-semibold uppercase tracking-wider text-[var(--semantic-success)] bg-[var(--semantic-success-subtle)] border border-[var(--semantic-success)]/20 px-2 py-0.5 rounded-full">
                <ArrowDownLeft size={12} weight="bold" />
                Loan Match
              </span>
              <span className="type-caption text-[var(--text-secondary)] truncate">
                {suggestion.matchedReason}
              </span>
            </div>

            <h4 className="type-subhead font-semibold text-[var(--text-primary)] mt-1.5 leading-snug">
              <span className="font-tabular">{formatINR(smsItem.amount)}</span> credit from{' '}
              <span className="text-[var(--semantic-success)]">{borrowerName}</span> matches loan
            </h4>

            <p className="type-caption text-[var(--text-secondary)] mt-1">
              Active loan balance: <span className="font-tabular font-medium text-[var(--text-primary)]">{formatINR(lending.amount)}</span> • Record payment?
            </p>
          </div>
        </div>

        <button
          onClick={onDismiss}
          aria-label="Dismiss suggestion"
          className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 p-2.5 inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] rounded-full transition-colors active:scale-95"
        >
          <X size={16} weight="bold" />
        </button>
      </div>

      <div className="mt-3.5 pt-3 border-t border-[var(--semantic-success)]/20 flex items-center justify-end gap-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={onDismiss}
          disabled={isRecording}
          className="type-footnote min-h-[44px] px-3.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] rounded-xl"
        >
          Not Now
        </Button>

        <Button
          variant="primary"
          size="sm"
          onClick={handleRecord}
          isLoading={isRecording}
          leftIcon={<CheckCircle size={16} weight="bold" />}
          className="bg-[var(--accent)] hover:opacity-90 text-white min-h-[44px] px-4 rounded-xl type-footnote"
        >
          Record Payment
        </Button>
      </div>
    </div>
  );
};
