/**
 * SpendSense v2.2.0 - PaymentHistory Component (W1-7, W3-3)
 * Displays collapsible list of partial payments for a lending record with
 * smooth spring accordion expansion, liquid glass surfaces, 44px touch targets,
 * strict typography scale, and atomic SQLite deletion.
 */

import { cleanPaymentNote, isSmsPaymentNote } from '../statement/ledgerCalculator';
import React, { useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { Receipt, Trash, Calendar, WarningCircle, ChatCircleDots } from '@/ui/icons';
import { usePayments } from '../../core/data/usePayments';
import { formatIndianDate } from '../../core/format/date';
import { Money } from '../../ui/Money';
import { useMoneyText } from '../../core/privacy';
import { IconButton } from '../../ui/IconButton';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { Skeleton } from '../../ui/Skeleton';
import { toast } from '../../ui/useToast';
import { cn } from '../../ui/utils';
import { logError } from '@/core/logging';

export interface PaymentHistoryProps {
  lendingId: string;
  onPaymentDeleted?: () => void;
  className?: string;
}

export const PaymentHistory: React.FC<PaymentHistoryProps> = ({
  lendingId,
  onPaymentDeleted,
  className,
}) => {
  const reducedMotion = useReducedMotion();
  const money = useMoneyText();
  const { payments, loading, error, deletePayment } = usePayments(lendingId);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleDeleteConfirm = async () => {
    if (!deleteTargetId) return;
    try {
      setIsDeleting(true);
      await deletePayment(deleteTargetId);
      toast.success('Payment removed');
      onPaymentDeleted?.();
    } catch (err: any) {
      void logError('APP', err, { where: 'PaymentHistory.handleDeleteConfirm' });
      toast.error(err.message || 'Removal failed');
    } finally {
      setIsDeleting(false);
      setDeleteTargetId(null);
    }
  };

  if (loading) {
    return (
      <div className={cn('p-3 space-y-2 rounded-[16px] glass-flat', className)}>
        <Skeleton className="h-4 w-28 rounded-[8px]" />
        <Skeleton className="h-10 w-full rounded-[12px]" />
        <Skeleton className="h-10 w-full rounded-[12px]" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-3 type-footnote text-[var(--semantic-expense)] flex items-center gap-2 bg-[var(--semantic-expense-bg)] rounded-[16px] border border-[var(--semantic-expense-border)]">
        <WarningCircle size={16} weight="regular" className="shrink-0" />
        <span>Failed to load history</span>
      </div>
    );
  }

  if (payments.length === 0) {
    return (
      <div className={cn('p-3.5 text-center rounded-[16px] glass-flat type-caption text-[var(--text-secondary)]', className)}>
        <Receipt size={16} weight="regular" className="mx-auto mb-1 opacity-60 text-[var(--text-tertiary)]" />
        <span>No payments yet</span>
      </div>
    );
  }

  const totalPaid = payments.reduce((acc, p) => acc + p.amount, 0);

  return (
    <div className={cn('space-y-2', className)}>
      <div className="flex items-center justify-between px-1 type-caption font-semibold text-[var(--text-tertiary)] select-none">
        <span>Payments ({payments.length})</span>
        <span className="text-[var(--text-secondary)]">
          Total: <strong className="font-semibold font-tabular text-[var(--semantic-success)]"><Money amount={totalPaid} showDecimals /></strong>
        </span>
      </div>

      <div className="space-y-1.5">
        <AnimatePresence initial={false}>
          {payments.map((p) => (
            <motion.div
              key={p.id}
              initial={{ opacity: 0, height: 0 }}
              animate={{
                opacity: 1,
                height: 'auto',
                transition: reducedMotion
                  ? { duration: 0.15 }
                  : {
                      height: { type: 'spring', stiffness: 380, damping: 28 },
                      opacity: { duration: 0.2 },
                    },
              }}
              exit={{
                opacity: 0,
                height: 0,
                transition: reducedMotion
                  ? { duration: 0.1 }
                  : {
                      height: { type: 'spring', stiffness: 400, damping: 32 },
                      opacity: { duration: 0.15 },
                    },
              }}
              className="flex items-center justify-between p-2.5 rounded-[16px] bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] transition-all overflow-hidden min-h-[52px]"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-[12px] bg-[var(--accent-subtle)] text-[var(--accent)] flex items-center justify-center shrink-0 border border-[var(--border-hairline)]">
                  {isSmsPaymentNote(p.note) ? (
                    <ChatCircleDots size={16} weight="regular" aria-label="From bank SMS" />
                  ) : (
                    <Receipt size={16} weight="regular" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="type-footnote font-semibold text-[var(--text-primary)] truncate">
                    {cleanPaymentNote(p.note) || 'Paid back'}
                  </div>
                  <div className="type-caption text-[var(--text-tertiary)] flex items-center gap-1 font-medium">
                    <Calendar size={12} weight="regular" />
                    <span>{formatIndianDate(p.payment_date, 'medium')}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="type-footnote font-bold font-tabular text-[var(--semantic-success)]">
                  <Money amount={p.amount} showDecimals prefix="+" />
                </span>
                <IconButton
                  aria-label={`Delete payment ${money(p.amount)}`}
                  variant="ghost"
                  size="sm"
                  onClick={() => setDeleteTargetId(p.id)}
                  className="w-11 h-11 min-w-[44px] min-h-[44px] text-[var(--text-tertiary)] hover:text-[var(--semantic-expense)] rounded-[12px]"
                  title="Remove payment"
                >
                  <Trash size={15} weight="regular" />
                </IconButton>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {/* Delete Payment Confirm Dialog */}
      <ConfirmDialog
        isOpen={!!deleteTargetId}
        onClose={() => setDeleteTargetId(null)}
        onConfirm={handleDeleteConfirm}
        title="Delete payment?"
        description="The amount goes back on the loan."
        confirmText="Delete"
        cancelText="Cancel"
        isDestructive
        isLoading={isDeleting}
      />
    </div>
  );
};
