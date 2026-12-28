import React, { useState, useMemo, useRef } from 'react';
import {
  Check,
  Bell,
  Plus,
  PencilSimple,
  ArrowCounterClockwise,
  Calendar,
  ClockCounterClockwise,
  FileText,
  Trash,
} from '@/ui/icons';
import { Avatar } from '../../ui/Avatar';
import { RowActionMenu } from '../../ui/RowActionMenu';
import { PaymentHistory } from './PaymentHistory';
import { formatIndianDate } from '../../core/format/date';
import { Money } from '../../ui/Money';
import { formatFit, formatFitShort } from '../../core/format/currency';
import { cn } from '../../ui/utils';
import type { LendingWithDetails } from '../../db/types';
import {
  isLendingSettled,
  getLendingUiStatus,
  formatLendingStatusLabel,
  LENDING_UI_STATUS,
} from './types';
import { getDueInfo, DUE_TONE_CLASS } from './dueDate';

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
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const didDragRef = useRef(false);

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

  const due = useMemo(
    () => getDueInfo(item.due_date, isSettled),
    [item.due_date, isSettled]
  );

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
        id: 'history',
        label: isHistoryExpanded ? 'Hide payments' : 'Payments',
        icon: <ClockCounterClockwise size={16} weight="regular" />,
        onSelect: () => setIsHistoryExpanded((v) => !v),
      },
      {
        id: 'statement',
        label: 'Statement',
        icon: <FileText size={16} weight="regular" />,
        // A statement lists what they owe you, so there's none for money you borrowed.
        disabled: !onOpenStatement || item.type === 'borrowed',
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
    [item, isSettled, isHistoryExpanded, onDelete, onEdit, onOpenStatement, onScheduleReminder, onRemind, onUndoReturned]
  );

  const statusTextClass = {
    [LENDING_UI_STATUS.RETURNED]: 'text-[var(--semantic-success-fg)]',
    [LENDING_UI_STATUS.PARTIAL]: 'text-[var(--semantic-info-fg)]',
    [LENDING_UI_STATUS.OVERDUE]: 'text-[var(--semantic-expense-fg)]',
    [LENDING_UI_STATUS.PENDING]: 'text-[var(--text-tertiary)]',
  }[uiStatus] || 'text-[var(--text-tertiary)]';

  const progressFill = isSettled
    ? 'bg-[var(--semantic-success-fg)]'
    : due?.tone === 'danger'
    ? 'bg-[var(--semantic-expense-fg)]'
    : item.type === 'borrowed'
    ? 'bg-[var(--semantic-warning-fg)]'
    : 'bg-[var(--accent)]';

  const name = item.borrower_name || 'Someone';
  const statusLabel =
    due?.tone === 'danger'
      ? 'Overdue'
      : isSettled
      ? formatLendingStatusLabel(uiStatus)
      : item.type === 'borrowed'
      ? 'You owe'
      : uiStatus === LENDING_UI_STATUS.PARTIAL
      ? 'Part paid'
      : 'Owes you';
  const subline = compact
    ? formatIndianDate(item.created_at, 'medium')
    : item.note || formatIndianDate(item.created_at, 'medium');

  return (
    <div
      data-lending-id={item.id}
      className={cn(
        'relative select-none touch-pan-y',
        compact ? 'rounded-[18px]' : 'rounded-[22px]',
        isSettled && 'opacity-80 transition-opacity hover:opacity-100'
      )}
    >
      <div
        className={cn(
          'relative z-10 flex w-full touch-pan-y flex-col gap-1.5',
          compact ? 'rounded-[18px] bg-[var(--bg-base)] px-3 py-2' : 'glass-flat rounded-[22px] px-3 py-2.5'
        )}
      >
        {/* Row 1: who, how much is left, menu */}
        <div className="flex items-center gap-1">
          {compact ? (
            <div className="flex min-h-[44px] min-w-0 flex-1 flex-col justify-center">
              <span className="block truncate type-subhead font-semibold text-[var(--text-primary)]">
                {item.note || 'Loan'}
              </span>
              <span className="block truncate type-caption text-[var(--text-tertiary)]">
                {subline}
                {due && <span className={cn('font-semibold', DUE_TONE_CLASS[due.tone])}> · {due.label}</span>}
              </span>
            </div>
          ) : (
            <button
              type="button"
              data-testid="borrower-profile-btn"
              onPointerDown={(e) => {
                dragStartRef.current = { x: e.clientX, y: e.clientY };
                didDragRef.current = false;
              }}
              onPointerMove={(e) => {
                const start = dragStartRef.current;
                if (!start) return;
                if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) {
                  didDragRef.current = true;
                }
              }}
              onPointerUp={() => {
                dragStartRef.current = null;
              }}
              onPointerCancel={() => {
                dragStartRef.current = null;
                didDragRef.current = false;
              }}
              onClick={(e) => {
                if (didDragRef.current) {
                  didDragRef.current = false;
                  e.preventDefault();
                  return;
                }
                onOpenProfile?.(item.borrower_id);
              }}
              className="group flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 rounded-[14px] text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <span aria-hidden="true" className="shrink-0">
                <Avatar name={name} size="sm" className="shrink-0" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate type-subhead font-semibold text-[var(--text-primary)]">{name}</span>
                <span className="block truncate type-caption text-[var(--text-tertiary)]">
                  {due ? <span className={cn('font-semibold', DUE_TONE_CLASS[due.tone])}>{due.label}</span> : subline}
                  {due && item.note ? ` · ${item.note}` : ''}
                </span>
                <span className="sr-only"> — View profile</span>
              </span>
            </button>
          )}

          <div className="shrink-0 pl-1 text-right">
            <div className="type-subhead font-bold font-tabular text-[var(--text-primary)] whitespace-nowrap">
              <Money
                amount={isSettled ? originalAmount : remainingAmount}
                formatter={formatFit}
              />
            </div>
            <div className={cn('type-caption font-medium', due?.tone === 'danger' ? DUE_TONE_CLASS.danger : statusTextClass)}>
              {statusLabel}
            </div>
          </div>

          <RowActionMenu items={menuItems} ariaLabel={`Actions for ${item.borrower_name || 'loan'}`} />
        </div>

        {/* Row 2: progress and the main actions */}
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            <div
              role="progressbar"
              aria-valuenow={percentagePaid}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`Repayment progress: ${percentagePaid}%`}
              className="relative h-1 w-full overflow-hidden rounded-full bg-[var(--accent-subtle)]"
            >
              <div style={{ width: `${percentagePaid}%` }} className={cn('h-full rounded-full transition-[width]', progressFill)} />
            </div>
            <div className="truncate type-caption text-[var(--text-tertiary)] font-tabular">
              {totalPaid > 0 ? (
                <>
                  <Money amount={totalPaid} formatter={formatFitShort} /> of{' '}
                  <Money amount={originalAmount} formatter={formatFitShort} /> back
                </>
              ) : (
                <>
                  <Money amount={originalAmount} /> {item.type === 'borrowed' ? 'borrowed' : 'lent'}
                </>
              )}
            </div>
          </div>

          {isSettled ? (
            <button
              type="button"
              onClick={() => onUndoReturned(item)}
              aria-label={`Undo loan for ${name}`}
              className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-full px-3 type-footnote font-semibold text-[var(--text-secondary)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:scale-95"
            >
              <ArrowCounterClockwise size={14} weight="bold" />
              Undo
            </button>
          ) : (
            <div className="flex shrink-0 items-center gap-1.5">
              {item.type === 'lent' && !compact && (
                <button
                  type="button"
                  onClick={handleRemindClick}
                  aria-label={`Remind ${name}`}
                  title="WhatsApp reminder"
                  className="glass-flat flex h-11 w-11 items-center justify-center rounded-full text-[var(--text-secondary)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:scale-95"
                >
                  <Bell size={18} weight="regular" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onRecordPayment(item)}
                aria-label={`Record payment for ${name}`}
                title="Record payment"
                className="flex min-h-[44px] items-center gap-1 rounded-full bg-[var(--accent)] px-3.5 type-footnote font-semibold text-[var(--accent-foreground)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 active:scale-95"
              >
                <Plus size={14} weight="bold" />
                Payment
              </button>
            </div>
          )}
        </div>

        {isHistoryExpanded && (
          <div className="overflow-hidden border-t border-[var(--border-hairline)] pt-2">
            <PaymentHistory lendingId={item.id} />
          </div>
        )}
      </div>
    </div>
  );
});

LendingCard.displayName = 'LendingCard';

export default LendingCard;
