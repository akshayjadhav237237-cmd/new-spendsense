import React, { useState, useMemo } from 'react';
import {
  Clock,
  Check,
  Bell,
  Plus,
  PencilSimple,
  CaretDown,
  ArrowCounterClockwise,
  Calendar,
  FileText,
  Trash,
} from '@/ui/icons';
import { Avatar } from '../../ui/Avatar';
import { Button } from '../../ui/button';
import { RowActionMenu } from '../../ui/RowActionMenu';
import { PaymentHistory } from './PaymentHistory';
import { sendWhatsAppReminder } from './reminders';
import { formatIndianDate } from '../../core/format/date';
import { formatINR } from '../../core/format/currency';
import { cn } from '../../ui/utils';
import type { LendingWithDetails } from '../../db/types';
import {
  isLendingSettled,
  getLendingUiStatus,
  formatLendingStatusLabel,
  LENDING_UI_STATUS,
} from './types';

export interface LendingCardProps {
  item: LendingWithDetails;
  onEdit: (item: LendingWithDetails) => void;
  onRecordPayment: (item: LendingWithDetails) => void;
  onQuickSettle: (item: LendingWithDetails) => Promise<void>;
  onUndoReturned: (item: LendingWithDetails) => Promise<void>;
  onScheduleReminder?: (item: LendingWithDetails) => void;
  onOpenProfile?: (borrowerId: string) => void;
  onOpenStatement?: (borrowerId: string) => void;
  onDelete?: (item: LendingWithDetails) => void;
}

export const LendingCard: React.FC<LendingCardProps> = React.memo(({
  item,
  onEdit,
  onRecordPayment,
  onQuickSettle,
  onUndoReturned,
  onScheduleReminder,
  onOpenProfile,
  onOpenStatement,
  onDelete,
}) => {
  const [isHistoryExpanded, setIsHistoryExpanded] = useState(false);
  const [isSettling, setIsSettling] = useState(false);
  const [isReminding, setIsReminding] = useState(false);

  const originalAmount = item.amount || 0;
  const totalPaid = item.total_paid || 0;
  const remainingAmount =
    item.remaining_amount !== undefined ? item.remaining_amount : originalAmount;

  const uiStatus = getLendingUiStatus(item);
  const isSettled = isLendingSettled(uiStatus);

  const percentagePaid =
    originalAmount > 0
      ? Math.min(100, Math.max(0, Math.round(((originalAmount - remainingAmount) / originalAmount) * 100)))
      : 0;

  const overdueInfo = useMemo(() => {
    if (isSettled) return null;

    const targetDate = item.due_date || item.created_at;
    const now = Date.now();
    const diffTime = now - targetDate;
    const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays >= 7 && diffDays <= 30) {
      return { text: `${diffDays}d ago`, isDanger: false };
    }
    if (diffDays > 30) {
      return { text: `${diffDays}d overdue`, isDanger: true };
    }
    return null;
  }, [isSettled, item.due_date, item.created_at]);

  const handleQuickSettleClick = async () => {
    if (isSettling) return;
    try {
      setIsSettling(true);
      await onQuickSettle(item);
    } catch {
      setIsSettling(false);
    }
  };

  const handleRemindClick = async () => {
    if (isReminding) return;
    try {
      setIsReminding(true);
      await sendWhatsAppReminder(item);
    } catch (err) {
      console.error('[LendingCard] Failed to send WhatsApp reminder:', err);
    } finally {
      setIsReminding(false);
    }
  };

  const menuItems = useMemo(
    () => [
      {
        id: 'edit',
        label: 'Edit',
        icon: <PencilSimple size={16} weight="regular" />,
        onSelect: () => onEdit(item),
      },
      {
        id: 'settle',
        label: isSettled ? 'Undo Settle' : 'Settle in Full',
        icon: isSettled
          ? <ArrowCounterClockwise size={16} weight="regular" />
          : <Check size={16} weight="regular" />,
        onSelect: () => {
          if (isSettled) {
            onUndoReturned(item);
          } else {
            handleQuickSettleClick();
          }
        },
      },
      {
        id: 'statement',
        label: 'Statement',
        icon: <FileText size={16} weight="regular" />,
        disabled: !onOpenStatement,
        onSelect: () => onOpenStatement?.(item.borrower_id),
      },
      {
        id: 'reminder',
        label: 'Auto Reminders',
        icon: <Calendar size={16} weight="regular" />,
        disabled: isSettled || item.type !== 'lent' || !onScheduleReminder,
        onSelect: () => onScheduleReminder?.(item),
      },
      {
        id: 'delete',
        label: 'Delete',
        icon: <Trash size={16} weight="regular" />,
        destructive: true,
        disabled: !onDelete,
        onSelect: () => onDelete?.(item),
      },
    ],
    [item, isSettled, onDelete, onEdit, onOpenStatement, onScheduleReminder, onUndoReturned]
  );

  const renderStatusBadge = () => {
    let containerClass = '';
    let dotClass = '';

    switch (uiStatus) {
      case LENDING_UI_STATUS.RETURNED:
        containerClass =
          'bg-[var(--semantic-success-bg)] text-[var(--semantic-success-fg)] border-[var(--semantic-success-border)]';
        dotClass = 'bg-[var(--semantic-success-fg)]';
        break;
      case LENDING_UI_STATUS.PARTIAL:
        containerClass =
          'bg-[var(--semantic-info-bg)] text-[var(--semantic-info-fg)] border-[var(--semantic-info-border)]';
        dotClass = 'bg-[var(--semantic-info-fg)]';
        break;
      case LENDING_UI_STATUS.OVERDUE:
        containerClass =
          'bg-[var(--semantic-expense-bg)] text-[var(--semantic-expense-fg)] border-[var(--semantic-expense-border)]';
        dotClass = 'bg-[var(--semantic-expense-fg)]';
        break;
      case LENDING_UI_STATUS.PENDING:
      default:
        containerClass =
          'bg-[var(--semantic-warning-bg)] text-[var(--semantic-warning-fg)] border-[var(--semantic-warning-border)]';
        dotClass = 'bg-[var(--semantic-warning-fg)]';
        break;
    }

    return (
      <span
        className={cn(
          'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[12px] border type-caption font-semibold tracking-wide select-none',
          containerClass
        )}
      >
        <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', dotClass)} aria-hidden="true" />
        <span>{formatLendingStatusLabel(uiStatus)}</span>
      </span>
    );
  };

  return (
    <div
      data-lending-id={item.id}
      className={cn(
        'relative rounded-[20px] select-none touch-pan-y ss-list-row-lg',
        isSettled && 'opacity-75 hover:opacity-100 transition-opacity'
      )}
    >
      <div
        className={cn(
          'relative z-10 w-full rounded-[20px] p-4 flex flex-col gap-3 touch-pan-y',
          'bg-[var(--bg-glass)] border border-[var(--border-hairline)]',
          'hover:border-[var(--border-subtle)] transition-colors'
        )}
      >
        {/* Top Row: Avatar, Borrower Info, Status + Amount + 3-Dot Menu */}
        <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
          <div className="flex items-start gap-3 min-w-[155px] flex-1">
            <button
              type="button"
              data-testid="borrower-profile-btn"
              onClick={() => onOpenProfile?.(item.borrower_id)}
              className="flex items-center gap-2.5 min-w-[44px] w-full text-left group outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-xl min-h-[44px]"
            >
              <span aria-hidden="true" className="shrink-0">
                <Avatar
                  name={item.borrower_name || 'Borrower'}
                  size="md"
                  className="shrink-0 rounded-[12px]"
                />
              </span>
              <div className="min-w-0 flex-1">
                <div className="type-headline font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors break-words leading-snug">
                  {item.borrower_name || 'Borrower'}
                </div>
                <div className="type-footnote text-[var(--text-secondary)] truncate max-w-full mt-0.5">
                  {item.note || 'No note'}
                </div>
                <div className="flex items-center gap-1 type-caption text-[var(--text-tertiary)] mt-0.5 font-tabular">
                  <Clock size={12} weight="regular" aria-hidden="true" />
                  <span>{formatIndianDate(item.created_at, 'medium')}</span>
                </div>
                <span className="sr-only"> — View profile</span>
              </div>
            </button>
          </div>

          <div className="flex items-start gap-2 ml-auto shrink-0 max-w-full">
            <div className="text-right flex flex-col items-end gap-1 min-w-0">
              <div className="flex items-center gap-1 flex-wrap justify-end">
                {overdueInfo && (
                  <span
                    className={cn(
                      'inline-flex items-center px-2 py-0.5 rounded-[12px] border type-caption font-bold tracking-wide select-none font-tabular',
                      overdueInfo.isDanger
                        ? 'bg-[var(--semantic-expense-bg)] text-[var(--semantic-expense-fg)] border-[var(--semantic-expense-border)]'
                        : 'bg-[var(--semantic-warning-bg)] text-[var(--semantic-warning-fg)] border-[var(--semantic-warning-border)]'
                    )}
                  >
                    {overdueInfo.text}
                  </span>
                )}
                {renderStatusBadge()}
              </div>

              <div className="mt-0.5 max-w-full">
                <div className="type-headline font-bold font-tabular text-[var(--text-primary)] break-all">
                  {formatINR(remainingAmount)}
                </div>
                <div className="type-caption text-[var(--text-tertiary)] font-tabular break-all">
                  of {formatINR(originalAmount)}
                </div>
              </div>
            </div>

            <RowActionMenu
              items={menuItems}
              ariaLabel={`Actions for ${item.borrower_name || 'loan'}`}
            />
          </div>
        </div>

        {/* Repayment Progress Bar */}
        <div className="space-y-1.5">
          <div
            role="progressbar"
            aria-valuenow={percentagePaid}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`Repayment progress: ${percentagePaid}%`}
            className="w-full h-2 rounded-[12px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden relative"
          >
            <div
              style={{ width: `${percentagePaid}%` }}
              className={cn(
                'h-full rounded-[12px] transition-colors',
                isSettled
                  ? 'bg-[var(--semantic-success-fg)]'
                  : item.type === 'borrowed'
                  ? 'bg-[var(--semantic-warning-fg)]'
                  : 'bg-[var(--accent)]'
              )}
            />
          </div>
          <div className="flex items-center justify-between type-caption text-[var(--text-tertiary)] px-0.5 font-tabular">
            <span>{percentagePaid}% returned</span>
            {totalPaid > 0 && <span>Paid: {formatINR(totalPaid)}</span>}
          </div>
        </div>

        {/* Action Controls Footer */}
        <div className="pt-2.5 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 min-h-[44px]">
          <button
            type="button"
            onClick={() => setIsHistoryExpanded(!isHistoryExpanded)}
            aria-expanded={isHistoryExpanded}
            aria-label={isHistoryExpanded ? 'Hide History' : 'Payment History'}
            className="min-h-[44px] px-2.5 type-caption font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-[12px] select-none cursor-pointer"
          >
            <CaretDown
              size={14}
              weight="bold"
              className={cn('transition-transform duration-150', isHistoryExpanded && 'rotate-180')}
            />
            <span>{isHistoryExpanded ? 'Hide History' : 'Payment History'}</span>
          </button>

          <div className="flex items-center gap-2 flex-wrap">
            {isSettled ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => onUndoReturned(item)}
                aria-label={`Undo loan for ${item.borrower_name || 'borrower'}`}
                className="min-h-[44px] type-caption px-3.5 gap-1.5 rounded-[12px] font-semibold"
                leftIcon={<ArrowCounterClockwise size={14} weight="bold" />}
              >
                Undo Settle
              </Button>
            ) : (
              <>
                {item.type === 'lent' && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleRemindClick}
                    disabled={isReminding}
                    isLoading={isReminding}
                    aria-label={`Remind ${item.borrower_name || 'borrower'}`}
                    className="min-h-[44px] type-caption px-3 gap-1.5 rounded-[12px] font-semibold"
                    leftIcon={<Bell size={14} weight="regular" />}
                    title="WhatsApp reminder"
                  >
                    Remind
                  </Button>
                )}

                <Button
                  size="sm"
                  onClick={() => onRecordPayment(item)}
                  aria-label={`Record payment for ${item.borrower_name || 'borrower'}`}
                  className="min-h-[44px] type-caption px-3 gap-1 rounded-[12px] font-semibold"
                  leftIcon={<Plus size={14} weight="bold" />}
                  title="Record payment"
                >
                  Payment
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Payment History Accordion */}
        {isHistoryExpanded && (
          <div className="pt-2.5 border-t border-[var(--border-hairline)] overflow-hidden">
            <PaymentHistory lendingId={item.id} />
          </div>
        )}
      </div>
    </div>
  );
});

LendingCard.displayName = 'LendingCard';

export default LendingCard;
