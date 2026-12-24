/**
 * SpendSense v2.2.0 - PaymentSheet Component (W1-7)
 * "+ Payment" bottom sheet with zero-overpayment enforcement,
 * prefilled balance, quick-amount chips, and atomic SQLite transaction writes.
 */

import React, { useState, useEffect, useMemo } from 'react';
import { Calendar, Note, CheckCircle } from '@/ui/icons';
import { BottomSheet } from '../../ui/BottomSheet';
import { Input } from '../../ui/Input';
import { Button } from '../../ui/button';
import { Chip } from '../../ui/Chip';
import { toast } from '../../ui/useToast';
import { formatINR, getActiveCurrencySymbol } from '../../core/format/currency';
import { toLocalDateInputValue } from '../../core/format/date';
import { addPaymentWithTx, addPaymentsWithTx } from '../../core/data/usePayments';
import type { LendingWithDetails } from '../../db/types';
import { logError } from '@/core/logging';

export interface PaymentSheetProps {
  isOpen: boolean;
  onClose: () => void;
  lending: LendingWithDetails | null;
  /**
   * All open loans of one person. When given, the payment is spread over
   * them, oldest first, so "Krishna paid ₹500" needs no loan picking.
   */
  group?: LendingWithDetails[];
  onSuccess?: (isFullSettlement: boolean) => void;
}

export const PaymentSheet: React.FC<PaymentSheetProps> = ({
  isOpen,
  onClose,
  lending,
  group,
  onSuccess,
}) => {
  const [amountStr, setAmountStr] = useState<string>('');
  const [dateStr, setDateStr] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const remainingOf = (l: LendingWithDetails) =>
    Math.max(0, Math.round((l.remaining_amount ?? l.amount) * 100)) / 100;

  const openGroup = useMemo(
    () =>
      (group || [])
        .filter((l) => remainingOf(l) > 0)
        .sort((a, b) => a.created_at - b.created_at),
    [group]
  );
  const isGroup = openGroup.length > 1;

  const remainingBalance = useMemo(() => {
    if (isGroup) {
      return Math.round(openGroup.reduce((s, l) => s + remainingOf(l), 0) * 100) / 100;
    }
    if (!lending) return 0;
    return remainingOf(lending);
  }, [lending, isGroup, openGroup]);

  const halfBalance = Math.round(Math.round(remainingBalance * 100) / 2) / 100;
  const totalLent = isGroup ? openGroup.reduce((s, l) => s + (l.amount || 0), 0) : lending?.amount || 0;

  // Reset form when opened or lending changes
  useEffect(() => {
    if (isOpen && lending) {
      setAmountStr(String(remainingBalance));
      const today = toLocalDateInputValue();
      setDateStr(today);
      setNote('');
    }
  }, [isOpen, lending, remainingBalance]);

  const parsedAmount = parseFloat(amountStr) || 0;
  const isOverpayment = parsedAmount > remainingBalance;
  const isZeroOrNegative = parsedAmount <= 0;
  const tooPrecise = Math.round(parsedAmount * 100) / 100 !== parsedAmount;
  const isInvalid = tooPrecise || isOverpayment || isZeroOrNegative || isNaN(parsedAmount);

  const errorMessage = useMemo(() => {
    if (!amountStr) return undefined;
    if (isZeroOrNegative) return 'Enter positive amount';
    if (tooPrecise) return 'Use at most two decimal places';
    if (isOverpayment) {
      return `Exceeds balance of ${formatINR(remainingBalance)}`;
    }
    return undefined;
  }, [amountStr, isZeroOrNegative, isOverpayment, remainingBalance, tooPrecise]);

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!lending || isInvalid || isSubmitting) return;

    try {
      setIsSubmitting(true);

      const paymentTimestamp = dateStr
        ? new Date(dateStr + 'T12:00:00').getTime()
        : Date.now();

      if (isGroup) {
        // Oldest loans get paid off first.
        const payments = [];
        let left = Math.round(parsedAmount * 100) / 100;
        for (const loan of openGroup) {
          if (left <= 0) break;
          const part = Math.min(left, Math.round(remainingOf(loan) * 100) / 100);
          if (part <= 0) continue;
          payments.push({
            lending_id: loan.id,
            amount: part,
            payment_date: paymentTimestamp,
            note: note.trim() || undefined,
          });
          left = Math.round((left - part) * 100) / 100;
        }
        if (left > 0) throw new Error('The balance changed. Please review the payment.');
        await addPaymentsWithTx(payments);
      } else {
        await addPaymentWithTx({
          lending_id: lending.id,
          amount: parsedAmount,
          payment_date: paymentTimestamp,
          note: note.trim() || undefined,
        });
      }

      const isFull = parsedAmount >= remainingBalance;
      toast.success(
        isFull
          ? `Settled: ${lending.borrower_name || 'Someone'}`
          : `Paid ${formatINR(parsedAmount)}`
      );

      onSuccess?.(isFull);
      onClose();
    } catch (err: any) {
      void logError('APP', err, { where: 'PaymentSheet.handleSubmit' });
      toast.error(err.message || 'Payment failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!lending) return null;

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      detents={['half', 'full']}
      defaultDetent="half"
      title={
        <div className="flex items-center gap-2">
          <span>Record payment</span>
          <span className="type-caption px-2 py-0.5 rounded-[12px] bg-[var(--accent-subtle)] text-[var(--accent)] border border-[var(--border-hairline)] font-medium">
            {lending.borrower_name || 'Someone'}
          </span>
        </div>
      }
      description={
        <span>
          Left <strong className="text-[var(--text-primary)] font-tabular">{formatINR(remainingBalance)}</strong> (of {formatINR(totalLent)}){isGroup ? ` across ${openGroup.length} loans. Oldest are paid off first.` : ''}
        </span>
      }
      footer={
        <Button
          type="submit"
          form="payment-sheet-form"
          variant="primary"
          className="w-full h-11 min-h-[44px] type-headline font-semibold rounded-[12px]"
          disabled={isInvalid || isSubmitting}
          isLoading={isSubmitting}
          leftIcon={<CheckCircle size={18} weight="fill" />}
        >
          {parsedAmount >= remainingBalance ? 'Settle loan' : 'Save payment'}
        </Button>
      }
    >
      <form id="payment-sheet-form" onSubmit={handleSubmit} className="space-y-3 pt-1 pb-3">
        {/* Amount Input */}
        <div>
          <Input
            label={`Amount (${getActiveCurrencySymbol()})`}
            type="number"
            step="any"
            min="0"
            max={remainingBalance}
            value={amountStr}
            onChange={(e) => setAmountStr(e.target.value)}
            error={errorMessage}
            prefixIcon={
              <span className="type-subhead font-bold text-[var(--text-secondary)]">
                {getActiveCurrencySymbol()}
              </span>
            }
            placeholder="0.00"
            helperText={
              parsedAmount > 0
                ? parsedAmount >= remainingBalance
                  ? 'Full loan payoff'
                  : 'Partial payment towards balance'
                : `Enter payment amount in ${getActiveCurrencySymbol()}`
            }
            autoFocus
            required
          />

          {/* Quick amount suggestion chips with 44px min touch targets */}
          <div className="flex flex-wrap items-center gap-2 mt-2.5">
            <Chip
              variant="outline"
              selected={parsedAmount === remainingBalance}
              onSelect={() => setAmountStr(String(remainingBalance))}
              className="type-caption min-h-[44px] py-2 px-3.5 rounded-[12px] font-medium font-tabular"
            >
              Full ({formatINR(remainingBalance)})
            </Chip>

            {remainingBalance > 100 && (
              <Chip
                variant="outline"
                selected={parsedAmount === halfBalance}
                onSelect={() => setAmountStr(String(halfBalance))}
                className="type-caption min-h-[44px] py-2 px-3.5 rounded-[12px] font-medium font-tabular"
              >
                50% ({formatINR(halfBalance)})
              </Chip>
            )}

            {remainingBalance >= 500 && parsedAmount !== 500 && (
              <Chip
                variant="outline"
                onSelect={() => setAmountStr('500')}
                className="type-caption min-h-[44px] py-2 px-3.5 rounded-[12px] font-medium font-tabular"
              >
                {formatINR(500, { showDecimals: false })}
              </Chip>
            )}

            {remainingBalance >= 1000 && parsedAmount !== 1000 && (
              <Chip
                variant="outline"
                onSelect={() => setAmountStr('1000')}
                className="type-caption min-h-[44px] py-2 px-3.5 rounded-[12px] font-medium font-tabular"
              >
                {formatINR(1000, { showDecimals: false })}
              </Chip>
            )}
          </div>
        </div>

        {/* Payment Date */}
        <div>
          <label
            htmlFor="payment-date-input"
            className="type-footnote font-medium text-[var(--text-secondary)] select-none flex items-center gap-1.5 mb-1.5"
          >
            <Calendar size={14} weight="regular" />
            <span>Date</span>
          </label>
          <input
            id="payment-date-input"
            type="date"
            value={dateStr}
            onChange={(e) => setDateStr(e.target.value)}
            className="w-full min-h-[44px] px-3.5 py-2.5 type-body glass-flat rounded-[12px] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
          />
        </div>

        {/* Optional Note */}
        <div>
          <Input
            label="Note (optional)"
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            prefixIcon={<Note size={16} weight="regular" className="text-[var(--text-secondary)]" />}
            placeholder="e.g. GPay, cash"
          />
        </div>

        {/* Balance After Payment Preview */}
        {!isInvalid && (
          <div className="p-3.5 rounded-[16px] glass-flat type-footnote flex items-center justify-between">
            <span className="text-[var(--text-secondary)]">Left after this</span>
            <span className="font-semibold text-[var(--text-primary)] font-tabular">
              {formatINR(Math.max(0, remainingBalance - parsedAmount))}
              {parsedAmount >= remainingBalance && (
                <span className="ml-1.5 text-[var(--semantic-success)] font-semibold">(Settled)</span>
              )}
            </span>
          </div>
        )}
      </form>
    </BottomSheet>
  );
};
