import React, { useMemo } from 'react';
import { PencilSimple, Trash, Camera, Check, Users } from '@/ui/icons';
import { CategoryIcon } from '@/ui/CategoryIcon';
import { RowActionMenu } from '@/ui/RowActionMenu';
import { formatINR, formatIndianTime } from '@/core/format';
import { hapticImpact } from '@/core/haptics';
import { SplitBadge } from '@/features/split';
import type { ExpenseWithDetails } from '@/db';

export interface ExpenseItemRowProps {
  expense: ExpenseWithDetails;
  isSelected?: boolean;
  isSelectMode?: boolean;
  onToggleSelect?: (id: string) => void;
  onEdit?: (expense: ExpenseWithDetails) => void;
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
  onDelete,
  onViewReceipt,
  onSplit,
}) => {
  const categoryName = expense.category_name || 'Expense';
  const hasReceipt = Boolean(expense.receipt_count && expense.receipt_count > 0);
  const hasSplit = expense.split_count === undefined ? true : expense.split_count > 0;
  const formattedTime = useMemo(() => formatIndianTime(expense.date), [expense.date]);
  const formattedAmount = useMemo(() => formatINR(expense.amount), [expense.amount]);
  const rowTitle = expense.note?.trim() ? expense.note : categoryName;

  const handleRowClick = () => {
    if (isSelectMode) {
      hapticImpact('light');
      onToggleSelect?.(expense.id);
      return;
    }
    onEdit?.(expense);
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
        label: hasSplit && expense.split_count ? 'Edit Split' : 'Split with friends',
        icon: <Users size={16} weight="regular" />,
        disabled: !onSplit,
        onSelect: () => onSplit?.(expense),
      },
      {
        id: 'receipt',
        label: 'View Receipt',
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

  return (
    <div
      data-expense-id={expense.id}
      className="relative rounded-[20px] select-none touch-pan-y ss-list-row"
    >
      <div
        className={`relative z-10 w-full flex items-center justify-between gap-2 px-3 py-2.5 min-h-[64px] rounded-[20px] transition-colors touch-pan-y ${
          isSelected
            ? 'bg-[var(--accent-subtle)] border border-[var(--accent)]'
            : 'bg-[var(--bg-glass)] border border-[var(--border-hairline)] hover:border-[var(--border-subtle)]'
        }`}
      >
        <div className="flex flex-col min-w-0 flex-1">
          <button
            type="button"
            onClick={handleRowClick}
            className="w-full text-left flex items-center gap-3 min-w-0 min-h-[44px] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-[12px]"
          >
            {isSelectMode && (
              <div
                className={`w-5 h-5 rounded-full flex items-center justify-center border transition-colors shrink-0 ${
                  isSelected
                    ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                    : 'border-[var(--border-subtle)] bg-transparent'
                }`}
              >
                {isSelected && <Check size={12} weight="bold" />}
              </div>
            )}

            {/* Category Icon */}
            <div className="w-9 h-9 rounded-[12px] bg-[var(--color-surface-subtle,rgba(0,0,0,0.03))] dark:bg-[rgba(255,255,255,0.06)] border border-[var(--border-hairline)] flex items-center justify-center text-[var(--text-secondary)] shrink-0 select-none">
              <CategoryIcon category={expense.category_name || expense.category_icon} size={18} weight="regular" showDot />
            </div>

            {/* Details */}
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2 min-w-0">
                <p className="type-subhead font-semibold text-[var(--text-primary)] truncate">
                  {rowTitle}
                </p>
                <span className="type-caption text-[var(--text-tertiary)] shrink-0">
                  {categoryName}
                </span>
              </div>

              <div className="flex items-center flex-wrap gap-1.5 mt-0.5 type-caption text-[var(--text-secondary)]">
                <span className="font-tabular">{formattedTime}</span>
                <span>·</span>
                <span className="uppercase">{expense.payment_mode}</span>
                {expense.account_name && (
                  <>
                    <span>·</span>
                    <span className="truncate max-w-[100px]">{expense.account_name}</span>
                  </>
                )}
              </div>
            </div>
          </button>

          {(hasReceipt || hasSplit) && (
            <div className={`flex items-center flex-wrap gap-2 mt-1 empty:hidden ${isSelectMode ? 'pl-[76px]' : 'pl-12'}`}>
              {hasReceipt && (
                <button
                  type="button"
                  title="Receipt"
                  aria-label="Receipt"
                  onClick={() => onViewReceipt?.(expense)}
                  className="min-h-[44px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-glass-elevated)] type-caption font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <Camera size={12} weight="regular" />
                  <span>Receipt</span>
                </button>
              )}

              {hasSplit && (
                <SplitBadge
                  expenseId={expense.id}
                  onClick={() => onSplit?.(expense)}
                />
              )}
            </div>
          )}
        </div>

        {/* Right: Amount & 3-Dot Action Menu */}
        <div className="flex items-center gap-1 shrink-0">
          <span className="type-subhead font-bold font-tabular text-[var(--text-primary)] whitespace-nowrap">
            -{formattedAmount}
          </span>

          {!isSelectMode && (
            <RowActionMenu
              items={menuItems}
              ariaLabel={`Actions for ${rowTitle}`}
            />
          )}
        </div>
      </div>
    </div>
  );
});

ExpenseItemRow.displayName = 'ExpenseItemRow';

export default ExpenseItemRow;
