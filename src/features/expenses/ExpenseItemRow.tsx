import React, { useMemo } from 'react';
import { PencilSimple, Trash, Camera, Check, Users } from '@/ui/icons';
import { CategoryIcon } from '@/ui/CategoryIcon';
import { RowActionMenu } from '@/ui/RowActionMenu';
import { Money } from '@/ui/Money';
import { formatINR, formatIndianTime, spentAmount } from '@/core/format';
import { useMoneyText } from '@/core/privacy';
import { hapticImpact } from '@/core/haptics';
import type { ExpenseWithDetails } from '@/db';

export interface ExpenseItemRowProps {
  expense: ExpenseWithDetails;
  isSelected?: boolean;
  isSelectMode?: boolean;
  onToggleSelect?: (id: string) => void;
  onEdit?: (expense: ExpenseWithDetails) => void;
  /** Tapping the row opens the details; falls back to edit when not given. */
  onOpen?: (expense: ExpenseWithDetails) => void;
  onDelete?: (expense: ExpenseWithDetails) => void;
  onViewReceipt?: (expense: ExpenseWithDetails) => void;
  onSplit?: (expense: ExpenseWithDetails) => void;
}

export const ExpenseItemRow: React.FC<ExpenseItemRowProps> = React.memo(({
  expense,
  isSelected = false,
  isSelectMode = false,
  onToggleSelect,
  onEdit,
  onOpen,
  onDelete,
  onViewReceipt,
  onSplit,
}) => {
  const categoryName = expense.category_name || 'Expense';
  const hasReceipt = Boolean(expense.receipt_count && expense.receipt_count > 0);
  const hasSplit = Boolean(expense.split_count && expense.split_count > 0);
  const formattedTime = useMemo(() => formatIndianTime(expense.date), [expense.date]);
  const myAmount = spentAmount(expense);
  const isShared = myAmount !== Number(expense.amount);
  const money = useMoneyText();
  const formattedAmount = useMemo(
    () => formatINR(myAmount, { showDecimals: !Number.isInteger(myAmount) }),
    [myAmount]
  );
  const formattedFull = isShared
    ? formatINR(expense.amount, { showDecimals: !Number.isInteger(Number(expense.amount)) })
    : '';
  const rowTitle = expense.note?.trim() ? expense.note : categoryName;

  const handleRowClick = () => {
    if (isSelectMode) {
      hapticImpact('light');
      onToggleSelect?.(expense.id);
      return;
    }
    if (onOpen) onOpen(expense);
    else onEdit?.(expense);
  };

  const menuItems = useMemo(
    () => [
      {
        id: 'edit',
        label: 'Edit',
        icon: <PencilSimple size={16} weight="regular" />,
        disabled: !onEdit,
        onSelect: () => onEdit?.(expense),
      },
      {
        id: 'split',
        label: hasSplit && expense.split_count ? 'Edit split' : 'Split with friends',
        icon: <Users size={16} weight="regular" />,
        disabled: !onSplit,
        onSelect: () => onSplit?.(expense),
      },
      {
        id: 'receipt',
        label: 'View receipt',
        icon: <Camera size={16} weight="regular" />,
        disabled: !hasReceipt || !onViewReceipt,
        onSelect: () => onViewReceipt?.(expense),
      },
      {
        id: 'delete',
        label: 'Delete',
        icon: <Trash size={16} weight="regular" />,
        destructive: true,
        disabled: !onDelete,
        onSelect: () => onDelete?.(expense),
      },
    ],
    [expense, hasReceipt, hasSplit, onDelete, onEdit, onSplit, onViewReceipt]
  );

  const subtitle = rowTitle === categoryName ? formattedTime : `${categoryName} · ${formattedTime}`;

  return (
    <div data-expense-id={expense.id} className="relative select-none touch-pan-y ss-list-row">
      <div
        className={`relative z-10 flex min-h-[68px] w-full items-center gap-1 pl-4 pr-1 transition-colors touch-pan-y ${
          isSelected ? 'bg-[var(--accent-subtle)]' : ''
        }`}
      >
        <button
          type="button"
          onClick={handleRowClick}
          className="flex min-h-[56px] min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-[16px] text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          {isSelectMode && (
            <div
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                isSelected
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]'
                  : 'border-[var(--border-subtle)] bg-transparent'
              }`}
            >
              {isSelected && <Check size={12} weight="bold" />}
            </div>
          )}

          <div className="flex h-10 w-10 shrink-0 select-none items-center justify-center rounded-full bg-[var(--accent-subtle)] text-[var(--accent)]">
            <CategoryIcon category={expense.category_name || expense.category_icon} size={20} weight="regular" />
          </div>

          <div className="min-w-0 flex-1">
            <p className="truncate type-subhead font-medium text-[var(--text-primary)]">{rowTitle}</p>
            <div className="flex min-w-0 items-center gap-1.5 overflow-hidden type-caption text-[var(--text-tertiary)]">
              <span className="min-w-0 truncate font-tabular">{subtitle}</span>
              {hasReceipt && <Camera size={12} weight="regular" className="shrink-0" aria-label="Has receipt" />}
              {hasSplit && <Users size={12} weight="regular" className="shrink-0 text-[var(--accent)]" aria-label="Split expense" />}
            </div>
          </div>
        </button>

        <span className="flex shrink-0 flex-col items-end pl-2 whitespace-nowrap">
          <span
            className="type-subhead font-semibold font-tabular text-[var(--text-primary)]"
            aria-label={
              isShared
                ? `Your share ${money(myAmount, { showDecimals: !Number.isInteger(myAmount) })} of ${money(
                    Number(expense.amount),
                    { showDecimals: !Number.isInteger(Number(expense.amount)) }
                  )}`
                : undefined
            }
          >
            <Money formatted={formattedAmount} prefix="-" />
          </span>
          {isShared && (
            <span className="type-caption font-tabular text-[var(--text-tertiary)]">
              of <Money formatted={formattedFull} />
            </span>
          )}
        </span>

        {!isSelectMode ? (
          <RowActionMenu items={menuItems} ariaLabel={`Actions for ${rowTitle}`} />
        ) : (
          <span className="w-3 shrink-0" aria-hidden="true" />
        )}
      </div>
    </div>
  );
});

ExpenseItemRow.displayName = 'ExpenseItemRow';

export default ExpenseItemRow;
