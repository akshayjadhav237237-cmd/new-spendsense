import React, { useState, useMemo } from 'react';
import {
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
  /** Remind this person about everything they owe (not just this loan). */
  onRemind?: (item: LendingWithDetails) => void;
  /** Shown inside a person's card: no avatar or name, loan details instead. */
  compact?: boolean;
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
  onRemind,
  compact = false,
}) => {
  const [isHistoryExpanded, setIsHistoryExpanded] = useState(false);
  const [isSettling, setIsSettling] = useState(false);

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
    } finally {
      setIsSettling(false);
    }
  };

  const handleRemindClick = () => {
    if (onRemind) onRemind(item);
    else onScheduleReminder?.(item);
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
        label: isSettled ? 'Mark as unpaid' : 'Mark as paid',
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
        label: 'Remind',
        icon: <Calendar size={16} weight="regular" />,
        disabled: isSettled || item.type !== 'lent' || (!onRemind && !onScheduleReminder),
        onSelect: () => handleRemindClick(),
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
    [item, isSettled, onDelete, onEdit, onOpenStatement, onScheduleReminder, onRemind, onUndoReturned]
  );

  const statusTextClass = {
    [LENDING_UI_STATUS.RETURNED]: 'text-[var(--semantic-success-fg)]',
    [LENDING_UI_STATUS.PARTIAL]: 'text-[var(--semantic-info-fg)]',
    [LENDING_UI_STATUS.OVERDUE]: 'text-[var(--semantic-expense-fg)]',
    [LENDING_UI_STATUS.PENDING]: 'text-[var(--semantic-warning-fg)]',
  }[uiStatus] || 'text-[var(--semantic-warning-fg)]';

  const progressFill = isSettled
    ? 'bg-[var(--semantic-success-fg)]'
    : item.type === 'borrowed'
    ? 'bg-[var(--semantic-warning-fg)]'
    : 'bg-[var(--accent)]';

  return (
    <div
      data-lending-id={item.id}
      className={cn(
        'relative select-none touch-pan-y',
        compact ? 'rounded-[18px]' : 'rounded-[24px] ss-list-row-lg',
        isSettled && 'opacity-80 transition-opacity hover:opacity-100'
      )}
    >
      <div
        className={cn(
          'relative z-10 flex w-full touch-pan-y flex-col',
          compact
            ? 'gap-2 rounded-[18px] bg-[var(--bg-base)] p-3'
            : 'glass-flat gap-3 rounded-[24px] p-4'
        )}
      >
        {/* Borrower, amount remaining, menu */}
        <div className="flex items-center gap-1">
          {compact ? (
            <div className="flex min-h-[44px] min-w-0 flex-1 flex-col justify-center">
              <span className="block truncate type-subhead font-semibold text-[var(--text-primary)]">
                {item.note || 'Loan'}
              </span>
              <span className="block truncate type-caption text-[var(--text-tertiary)]">
                {formatIndianDate(item.created_at, 'medium')}
              </span>
            </div>
          ) : (
          <button
            type="button"
            data-testid="borrower-profile-btn"
            onClick={() => onOpenProfile?.(item.borrower_id)}
            className="group flex min-h-[48px] min-w-0 flex-1 items-center gap-3 rounded-[16px] text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <span aria-hidden="true" className="shrink-0">
              <Avatar name={item.borrower_name || 'Borrower'} size="md" className="shrink-0" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate type-headline font-semibold text-[var(--text-primary)]">
                {item.borrower_name || 'Borrower'}
              </span>
              <span className="block truncate type-footnote text-[var(--text-tertiary)]">
                {item.note || formatIndianDate(item.created_at, 'medium')}
              </span>
              <span className="sr-only"> — View profile</span>
            </span>
          </button>
          )}

          <div className="shrink-0 pl-1 text-right">
            <div className="type-headline font-bold font-tabular text-[var(--text-primary)] whitespace-nowrap">
              {formatINR(remainingAmount, { showDecimals: !Number.isInteger(remainingAmount) })}
            </div>
            <div className={cn('type-caption font-semibold', overdueInfo?.isDanger ? 'text-[var(--semantic-expense-fg)]' : statusTextClass)}>
              {overdueInfo?.isDanger ? overdueInfo.text : formatLendingStatusLabel(uiStatus)}
            </div>
          </div>

          <RowActionMenu items={menuItems} ariaLabel={`Actions for ${item.borrower_name || 'loan'}`} />
        </div>

        {/* Repayment progress */}
        <div className="space-y-1.5">
          <div
            role="progressbar"
            aria-valuenow={percentagePaid}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`Repayment progress: ${percentagePaid}%`}
            className="relative h-1.5 w-full overflow-hidden rounded-full bg-[var(--accent-subtle)]"
          >
            <div
              style={{ width: `${percentagePaid}%` }}
              className={cn('h-full rounded-full transition-[width]', progressFill)}
            />
          </div>
          <div className="flex items-center justify-between type-caption text-[var(--text-tertiary)] font-tabular">
            <span className="truncate">
              {totalPaid > 0
                ? `${formatINR(totalPaid, { showDecimals: false })} of ${formatINR(originalAmount, { showDecimals: false })}`
                : `${formatINR(originalAmount, { showDecimals: false })} ${item.type === 'borrowed' ? 'borrowed' : 'lent'}`}
            </span>
            <button
              type="button"
              onClick={() => setIsHistoryExpanded(!isHistoryExpanded)}
              aria-expanded={isHistoryExpanded}
              aria-label={isHistoryExpanded ? 'Hide History' : 'Payment History'}
              className="-mr-2 flex min-h-[44px] shrink-0 cursor-pointer select-none items-center gap-1 rounded-full px-2 type-caption font-medium text-[var(--text-secondary)] outline-none transition-colors hover:text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <span>History</span>
              <CaretDown
                size={12}
                weight="bold"
                className={cn('transition-transform duration-150', isHistoryExpanded && 'rotate-180')}
              />
            </button>
          </div>
        </div>

        {/* Actions */}
        {isSettled ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onUndoReturned(item)}
            aria-label={`Undo loan for ${item.borrower_name || 'borrower'}`}
            className="w-full gap-1.5 type-footnote font-semibold"
            leftIcon={<ArrowCounterClockwise size={14} weight="bold" />}
          >
            Undo settle
          </Button>
        ) : (
          <div className={cn('grid gap-2', item.type === 'lent' && !compact ? 'grid-cols-2' : 'grid-cols-1')}>
            {item.type === 'lent' && !compact && (
              <Button
                size="sm"
                variant="secondary"
                onClick={handleRemindClick}
                aria-label={`Remind ${item.borrower_name || 'borrower'}`}
                className="gap-1.5 type-footnote font-semibold"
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
              className="gap-1 type-footnote font-semibold"
              leftIcon={<Plus size={14} weight="bold" />}
              title="Record payment"
            >
              Payment
            </Button>
          </div>
        )}

        {isHistoryExpanded && (
          <div className="overflow-hidden border-t border-[var(--border-hairline)] pt-2.5">
            <PaymentHistory lendingId={item.id} />
          </div>
        )}
      </div>
    </div>
  );
});

LendingCard.displayName = 'LendingCard';

export default LendingCard;
