/**
 * SpendSense v2 - DayTransactionsSheet
 * 
 * BottomSheet displaying all transactions recorded on a tapped calendar day.
 * Includes category icons, payment modes, timestamps, total spend, and empty states.
 *
 * Complies with:
 * - Liquid Glass look with Light and Dark mode
 * - Tokens only (CSS variables)
 * - Phosphor icons only
 * - 7-step typography scale + .font-tabular
 */

import React from 'react';
import {
  Calendar,
  Receipt,
  CreditCard,
  Money,
  DeviceMobile,
  Globe,
} from '@/ui/icons';
import { BottomSheet, CategoryIcon } from '../../ui';
import { formatINR, formatIndianDate, formatIndianTime } from '../../core/format';
import type { ExpenseWithDetails } from '../../db/types';
import type { HeatmapDay } from './heatmapEngine';

export interface DayTransactionsSheetProps {
  isOpen: boolean;
  onClose: () => void;
  day: HeatmapDay | null;
  onSelectExpense?: (expense: ExpenseWithDetails) => void;
}

function getPaymentModeIcon(mode?: string) {
  switch (mode?.toLowerCase()) {
    case 'upi':
      return <DeviceMobile className="w-3.5 h-3.5" />;
    case 'card':
      return <CreditCard className="w-3.5 h-3.5" />;
    case 'cash':
      return <Money className="w-3.5 h-3.5" />;
    case 'netbanking':
      return <Globe className="w-3.5 h-3.5" />;
    default:
      return <CreditCard className="w-3.5 h-3.5" />;
  }
}

export const DayTransactionsSheet: React.FC<DayTransactionsSheetProps> = ({
  isOpen,
  onClose,
  day,
  onSelectExpense,
}) => {
  if (!day) return null;

  const dateLabel = formatIndianDate(day.date, 'long');
  const formattedTotal = formatINR(day.totalSpend, { showDecimals: false });
  const expenseCount = day.expenses.length;

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2">
          <Calendar className="w-5 h-5 text-[var(--accent)]" />
          <span className="type-headline text-[var(--text-primary)]">{dateLabel}</span>
        </div>
      }
      description={
        <div className="flex items-center gap-2 type-footnote text-[var(--text-secondary)] mt-0.5">
          <span className="font-semibold text-[var(--text-primary)] font-tabular">{formattedTotal}</span>
          <span>•</span>
          <span>
            {expenseCount} {expenseCount === 1 ? 'transaction' : 'transactions'}
          </span>
          {day.isToday && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full type-caption font-semibold bg-[var(--accent-subtle)] text-[var(--accent)]">
              Today
            </span>
          )}
        </div>
      }
    >
      <div className="py-2 space-y-3">
        {expenseCount === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 px-4 text-center">
            <div className="w-12 h-12 rounded-2xl bg-[var(--accent-subtle)] flex items-center justify-center text-[var(--accent)] mb-3">
              <Calendar size={24} />
            </div>
            <h4 className="type-headline text-[var(--text-primary)] mb-1">Zero Spend</h4>
            <p className="type-footnote text-[var(--text-secondary)] max-w-xs">
              No transactions recorded for this day.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-between type-caption text-[var(--text-secondary)] px-1">
              <span>Transactions</span>
              <span className="font-tabular font-medium">Total: {formattedTotal}</span>
            </div>

            <div className="divide-y divide-[var(--border-hairline)] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-glass)] overflow-hidden">
              {day.expenses.map((expense) => {
                const categoryName = expense.category_name || 'Expense';
                const timeStr = formatIndianTime(expense.date);
                const hasReceipt = Boolean(expense.receipt_count && expense.receipt_count > 0);

                return (
                  <div
                    key={expense.id}
                    onClick={() => onSelectExpense?.(expense)}
                    className={`flex items-center justify-between p-3.5 transition-colors ${
                      onSelectExpense
                        ? 'cursor-pointer hover:bg-[var(--bg-glass-elevated)] min-h-[52px]'
                        : 'min-h-[48px]'
                    }`}
                    role={onSelectExpense ? 'button' : 'listitem'}
                    tabIndex={onSelectExpense ? 0 : undefined}
                    onKeyDown={(e) => {
                      if (onSelectExpense && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        onSelectExpense(expense);
                      }
                    }}
                    aria-label={`${categoryName}, ${formatINR(expense.amount, { showDecimals: false })}, ${timeStr}`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {/* Category Icon Badge */}
                      <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-[var(--accent-subtle)] text-[var(--accent)] shrink-0">
                        <CategoryIcon category={categoryName} size={18} />
                      </div>

                      {/* Title & Details */}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="type-body font-semibold text-[var(--text-primary)] truncate">
                            {categoryName}
                          </p>
                          {hasReceipt && (
                            <Receipt
                              className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0"
                              aria-label="Receipt attached"
                            />
                          )}
                        </div>
                        <div className="flex items-center gap-2 type-footnote text-[var(--text-secondary)] mt-0.5">
                          {expense.note && (
                            <span className="truncate max-w-[140px] sm:max-w-[200px]">
                              {expense.note}
                            </span>
                          )}
                          {expense.note && <span>•</span>}
                          <span>{timeStr}</span>
                          {expense.payment_mode && (
                            <>
                              <span>•</span>
                              <span className="inline-flex items-center gap-1 uppercase type-caption tracking-wider px-1.5 py-0.5 rounded-md bg-[var(--bg-glass-elevated)] text-[var(--text-secondary)] font-semibold">
                                {getPaymentModeIcon(expense.payment_mode)}
                                {expense.payment_mode}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Amount */}
                    <div className="text-right shrink-0 ml-3">
                      <span className="type-body font-bold text-[var(--text-primary)] font-tabular">
                        {formatINR(expense.amount, { showDecimals: false })}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </BottomSheet>
  );
};
