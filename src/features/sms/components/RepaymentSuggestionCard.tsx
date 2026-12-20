/**
 * SpendSense v2 - Repayment Suggestion Card
 * Intelligent prompt when an incoming credit matches an active loan/lending.
 * Liquid Glass look with design tokens and Phosphor icons.
 */

import React, { useState } from 'react';
import { X, HandCoins } from '@/ui/icons';
import { Button } from '../../../ui/button';
import { formatINR } from '../../../core/format/currency';
import type { RepaymentSuggestion } from '../useSmsInbox';
import { logError } from '@/core/logging';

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
      void logError('PLUGIN_SMS', err, { where: 'RepaymentSuggestionCard.handleRecord' });
    } finally {
      setIsRecording(false);
    }
  };

  return (
    <div className="p-4 rounded-[24px] glass-flat">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-full bg-[var(--semantic-success-subtle)] text-[var(--semantic-success)] flex items-center justify-center shrink-0">
            <HandCoins size={20} weight="regular" />
          </div>

          <div className="flex-1 min-w-0">
            <p className="type-caption text-[var(--text-secondary)]">Looks like a repayment</p>
            <h4 className="type-subhead font-semibold text-[var(--text-primary)] mt-0.5 leading-snug">
              <span className="font-tabular">{formatINR(smsItem.amount, { showDecimals: false })}</span> from{' '}
              <span>{borrowerName}</span>
            </h4>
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

      <div className="mt-3 flex items-center justify-end gap-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={onDismiss}
          disabled={isRecording}
          className="type-footnote min-h-[44px] px-3.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] rounded-[16px]"
        >
          Not now
        </Button>

        <Button
          variant="primary"
          size="sm"
          onClick={handleRecord}
          isLoading={isRecording}
          className="min-h-[44px] px-4 rounded-[16px] type-footnote"
        >
          Record payment
        </Button>
      </div>
    </div>
  );
};
