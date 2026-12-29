import { spentAmount } from '@/core/format/spent';
import React, { useState, useMemo, useCallback, useRef, useEffect, lazy, Suspense } from 'react';
import {
  CaretLeft,
  CaretRight,
  MagnifyingGlass,
  SlidersHorizontal,
  Trash,
  CheckSquare,
  Square,
  Receipt,
  Plus,
} from '@/ui/icons';
import { Button, IconButton, Input, EmptyState, ConfirmDialog, toast, CategoryIcon, SelectMenu } from '@/ui';
import { HorizontalScrollFade } from '@/ui/HorizontalScrollFade';
import { Money } from '@/ui/Money';
import { FitMoney } from '@/ui/FitMoney';
import { formatMonthYear, formatIndianDate, isToday, isYesterday, SHORT_MONTH_NAMES } from '@/core/format';
import { hapticImpact, hapticNotification, hapticSelection } from '@/core/haptics';
import { useExpenses } from '@/core/data';
import type { ExpenseWithDetails } from '@/db';
import { ExpenseItemRow } from './ExpenseItemRow';
import { ExpenseDetailsSheet } from './ExpenseDetailsSheet';
import { useCategoryStyle } from './categoryStyle';
import { EXPENSE_CATEGORIES, type SortMode } from './types';
import { logError } from '@/core/logging';

const LazySplitBillSheet = lazy(() =>
  import('@/features/split/SplitBillSheet').then((m) => ({ default: m.SplitBillSheet }))
);

/** Sticky top bar of the Expenses tab. Leaves room for the status bar. */
export const EXPENSES_HEADER_CLASS =
  'glass-strong sticky top-0 z-20 -mt-px space-y-2 overflow-hidden rounded-b-[28px] border-t-0 px-4 pb-2 pt-[calc(var(--ss-inset-top,env(safe-area-inset-top,0px))+0.5rem)]';

export interface ExpensesListProps {
  /** The Expenses / SMS switch, shown at the top of the header. */
  viewSwitch?: React.ReactNode;
  onAddExpense: () => void;
  onEditExpense: (expense: ExpenseWithDetails) => void;
  onViewReceipt: (expense: ExpenseWithDetails) => void;
  onSelectModeChange?: (isSelect: boolean) => void;
}

export const ExpensesList: React.FC<ExpensesListProps> = ({
  viewSwitch,
  onAddExpense,
  onEditExpense,
  onViewReceipt,
  onSelectModeChange,
}) => {
  const loadMoreRef = useRef<HTMLDivElement>(null);

  // Calendar / Month State
  const now = useMemo(() => new Date(), []);
  const [currentYear, setCurrentYear] = useState<number>(now.getFullYear());
  const [currentMonth, setCurrentMonth] = useState<number>(now.getMonth()); // 0-indexed

  // Filter & Search State
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [sortMode, setSortMode] = useState<SortMode>('latest');
  const [visibleLimit, setVisibleLimit] = useState<number>(25);

  useEffect(() => {
    setVisibleLimit(25);
  }, [currentYear, currentMonth, selectedCategory, searchQuery, sortMode]);

  // Bulk Select Mode State
  const [isSelectMode, setIsSelectMode] = useState<boolean>(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Confirm Dialogs State
  const [expenseToDelete, setExpenseToDelete] = useState<ExpenseWithDetails | null>(null);
  const [isSingleDeleteOpen, setIsSingleDeleteOpen] = useState<boolean>(false);
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState<boolean>(false);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  // Split Bill Sheet State
  const [splittingExpense, setSplittingExpense] = useState<ExpenseWithDetails | null>(null);
  const [detailsExpense, setDetailsExpense] = useState<ExpenseWithDetails | null>(null);
  const iconsOnly = useCategoryStyle() === 'icons';

  // Month date boundaries
  const dateRange = useMemo(() => {
    const start = new Date(currentYear, currentMonth, 1, 0, 0, 0, 0).getTime();
    const end = new Date(currentYear, currentMonth + 1, 0, 23, 59, 59, 999).getTime();
    return { startDate: start, endDate: end };
  }, [currentYear, currentMonth]);

  // Load expenses for selected month
  const { expenses, deleteExpense, bulkDeleteExpenses, loading } = useExpenses(dateRange);

  // Future month blocking check
  const isCurrentOrFutureMonth = useMemo(() => {
    const today = new Date();
    return (
      currentYear > today.getFullYear() ||
      (currentYear === today.getFullYear() && currentMonth >= today.getMonth())
    );
  }, [currentYear, currentMonth]);

  // Month Navigator Handlers
  const handlePrevMonth = () => {
    hapticImpact('light');
    if (currentMonth === 0) {
      setCurrentMonth(11);
      setCurrentYear((prev) => prev - 1);
    } else {
      setCurrentMonth((prev) => prev - 1);
    }
    setSelectedIds(new Set());
    if (isSelectMode) {
      setIsSelectMode(false);
      onSelectModeChange?.(false);
    }
  };

  const handleNextMonth = () => {
    if (isCurrentOrFutureMonth) return;
    hapticImpact('light');
    if (currentMonth === 11) {
      setCurrentMonth(0);
      setCurrentYear((prev) => prev + 1);
    } else {
      setCurrentMonth((prev) => prev + 1);
    }
    setSelectedIds(new Set());
    if (isSelectMode) {
      setIsSelectMode(false);
      onSelectModeChange?.(false);
    }
  };

  const selectedMonthDate = useMemo(() => {
    return new Date(currentYear, currentMonth, 1);
  }, [currentYear, currentMonth]);

  // Month Total (unfiltered within month)
  const monthStats = useMemo(() => {
    const total = expenses.reduce((sum, item) => sum + spentAmount(item), 0);
    return { total };
  }, [expenses]);

  // Filtered & Sorted Expenses
  const filteredExpenses = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return expenses
      .filter((item) => {
        // Category Filter
        if (selectedCategory !== 'all' && item.category_id !== selectedCategory) {
          return false;
        }

        // Search Query (note, category_name, payment_mode)
        if (query) {
          const matchNote = item.note?.toLowerCase().includes(query) ?? false;
          const matchCat = item.category_name?.toLowerCase().includes(query) ?? false;
          const matchMode = item.payment_mode?.toLowerCase().includes(query) ?? false;
          if (!matchNote && !matchCat && !matchMode) {
            return false;
          }
        }

        return true;
      })
      .sort((a, b) => {
        switch (sortMode) {
          case 'latest':
            return b.date - a.date;
          case 'oldest':
            return a.date - b.date;
          case 'highest':
            return spentAmount(b) - spentAmount(a);
          case 'lowest':
            return spentAmount(a) - spentAmount(b);
          default:
            return b.date - a.date;
        }
      });
  }, [expenses, selectedCategory, searchQuery, sortMode]);

  // Selected Stats for Bulk Bar
  const selectedStats = useMemo(() => {
    const selectedList = expenses.filter((e) => selectedIds.has(e.id));
    const total = selectedList.reduce((sum, e) => sum + spentAmount(e), 0);
    return { count: selectedIds.size, total };
  }, [expenses, selectedIds]);

  const filteredTotal = useMemo(
    () => filteredExpenses.reduce((sum, item) => sum + spentAmount(item), 0),
    [filteredExpenses]
  );

  const visibleExpenses = useMemo(
    () => filteredExpenses.slice(0, visibleLimit),
    [filteredExpenses, visibleLimit]
  );

  // Passive intersection observer for smooth infinite incremental pagination (+50 rows)
  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    if (visibleLimit >= filteredExpenses.length) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleLimit((prev) => Math.min(filteredExpenses.length, prev + 50));
        }
      },
      { rootMargin: '200px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [visibleLimit, filteredExpenses.length]);

  // Grouped by Date (Sticky Headers)
  const groupedExpenses = useMemo(() => {
    const groups: { [key: string]: { label: string; date: number; total: number; items: ExpenseWithDetails[] } } =
      {};

    visibleExpenses.forEach((exp) => {
      let groupLabel: string;
      if (isToday(exp.date)) {
        groupLabel = 'Today';
      } else if (isYesterday(exp.date)) {
        groupLabel = 'Yesterday';
      } else {
        groupLabel = formatIndianDate(exp.date, 'medium');
      }

      const d = new Date(exp.date);
      const groupKey = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

      if (!groups[groupKey]) {
        groups[groupKey] = {
          label: groupLabel,
          date: exp.date,
          total: 0,
          items: [],
        };
      }
      groups[groupKey].items.push(exp);
      groups[groupKey].total += spentAmount(exp);
    });

    // Sort groups according to sort mode
    return Object.values(groups).sort((a, b) => {
      if (sortMode === 'oldest') {
        return a.date - b.date;
      }
      return b.date - a.date;
    });
  }, [visibleExpenses, sortMode]);

  // Bulk Select Toggle
  const handleToggleSelectMode = () => {
    hapticImpact('light');
    setIsSelectMode((prev) => {
      const next = !prev;
      if (!next) {
        setSelectedIds(new Set());
      }
      onSelectModeChange?.(next);
      return next;
    });
  };

  const handleToggleItemSelect = useCallback((id: string) => {
    hapticSelection();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const handleSelectAll = () => {
    hapticImpact('light');
    if (selectedIds.size === filteredExpenses.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredExpenses.map((e) => e.id)));
    }
  };

  // Single Delete Trigger
  const handleInitiateSingleDelete = useCallback((expense: ExpenseWithDetails) => {
    hapticImpact('medium');
    setExpenseToDelete(expense);
    setIsSingleDeleteOpen(true);
  }, []);

  const handleSplitExpense = useCallback((expense: ExpenseWithDetails) => {
    setSplittingExpense(expense);
  }, []);

  const handleConfirmSingleDelete = async () => {
    if (!expenseToDelete) return;
    try {
      setIsDeleting(true);
      await deleteExpense(expenseToDelete.id);
      toast.success('Expense deleted');
      hapticNotification('success');
      setIsSingleDeleteOpen(false);
      setExpenseToDelete(null);
    } catch (err) {
      void logError('APP', err, { where: 'ExpensesList.handleConfirmSingleDelete' });
      toast.error("Couldn't delete expense");
    } finally {
      setIsDeleting(false);
    }
  };

  // Bulk Delete Trigger
  const handleConfirmBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    try {
      setIsDeleting(true);
      const count = selectedIds.size;
      await bulkDeleteExpenses(Array.from(selectedIds));
      toast.success(`${count} deleted`);
      hapticNotification('success');
      setSelectedIds(new Set());
      setIsSelectMode(false);
      onSelectModeChange?.(false);
      setIsBulkDeleteOpen(false);
    } catch (err) {
      void logError('APP', err, { where: 'ExpensesList.handleConfirmBulkDelete' });
      toast.error("Couldn't delete selected expenses");
    } finally {
      setIsDeleting(false);
    }
  };

  const hasActiveFilters = searchQuery.trim().length > 0 || selectedCategory !== 'all';

  const monthLabel = formatMonthYear(selectedMonthDate);
  const chipBase =
    'relative min-h-[44px] min-w-[44px] shrink-0 flex items-center justify-center select-none outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-full';
  const chipInner = (selected: boolean) =>
    `inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 type-footnote font-medium whitespace-nowrap transition-colors ${
      selected
        ? 'bg-[var(--accent)] text-[var(--accent-foreground)] font-semibold'
        : 'bg-[var(--bg-glass-elevated)] text-[var(--text-secondary)] border border-[var(--glass-border)]'
    }`;

  return (
    <div className="flex flex-col min-h-full">
      {/* Sticky glass header: month, actions, search, category filters */}
      <div className={EXPENSES_HEADER_CLASS}>
        {viewSwitch}
        <div className="flex items-center justify-between gap-1">
          <div className="flex min-w-0 items-center">
            <IconButton
              aria-label="Previous month"
              variant="ghost"
              size="sm"
              onClick={handlePrevMonth}
              className="h-11 w-11 min-h-[44px] min-w-[44px] text-[var(--text-secondary)] transition-transform hover:text-[var(--text-primary)] active:scale-95"
            >
              <CaretLeft size={16} weight="regular" />
            </IconButton>

            <span className="min-w-0 select-none truncate type-subhead font-semibold text-[var(--text-primary)]">
              <span className="min-[360px]:hidden">{`${SHORT_MONTH_NAMES[currentMonth]} ${currentYear}`}</span>
              <span className="hidden min-[360px]:inline">{monthLabel}</span>
            </span>

            <IconButton
              aria-label="Next month"
              variant="ghost"
              size="sm"
              onClick={handleNextMonth}
              disabled={isCurrentOrFutureMonth}
              className={`h-11 w-11 min-h-[44px] min-w-[44px] transition-transform active:scale-95 ${
                isCurrentOrFutureMonth
                  ? 'cursor-not-allowed text-[var(--text-tertiary)] opacity-30'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <CaretRight size={16} weight="regular" />
            </IconButton>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {isSelectMode ? (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={handleSelectAll}
                  aria-label={selectedIds.size === filteredExpenses.length ? 'Deselect all' : 'Select all'}
                  className="min-h-[44px] min-w-[44px] whitespace-nowrap px-2 min-[390px]:px-3 type-footnote font-semibold"
                >
                  {selectedIds.size === filteredExpenses.length ? (
                    <Square size={14} weight="regular" className="mr-1.5 shrink-0" />
                  ) : (
                    <CheckSquare size={14} weight="regular" className="mr-1.5 shrink-0" />
                  )}
                  {selectedIds.size === filteredExpenses.length ? 'None' : 'All'}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={handleToggleSelectMode}
                  className="min-h-[44px] min-w-[44px] px-2.5 min-[390px]:px-3.5 type-footnote font-semibold"
                >
                  Done
                </Button>
              </>
            ) : (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={handleToggleSelectMode}
                  disabled={filteredExpenses.length === 0}
                  className="min-h-[44px] min-w-[44px] px-2 type-footnote font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  Select
                </Button>
                <button
                  type="button"
                  aria-label="Add"
                  onClick={onAddExpense}
                  className="flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-foreground)] shadow-[0_6px_18px_-6px_var(--accent-glow)] outline-none transition-transform active:scale-95 focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2"
                >
                  <Plus size={22} weight="regular" />
                </button>
              </>
            )}
          </div>
        </div>

        <Input
          placeholder="Search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          prefixIcon={<MagnifyingGlass size={16} weight="regular" className="text-[var(--text-tertiary)]" />}
          showClear={Boolean(searchQuery)}
          onClear={() => setSearchQuery('')}
          containerClassName="w-full"
          className="type-subhead"
          aria-label="Search expenses"
        />

        <HorizontalScrollFade
          className="-mx-4"
          scrollerClassName="gap-1 px-4 scroll-px-4"
          role="tablist"
          aria-label="Category filters"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedCategory === 'all'}
            aria-label="All"
            onClick={() => {
              hapticSelection();
              setSelectedCategory('all');
            }}
            className={chipBase}
          >
            <span className={chipInner(selectedCategory === 'all')}>All</span>
          </button>

          {EXPENSE_CATEGORIES.map((cat) => {
            const isSelected = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-label={cat.name}
                onClick={() => {
                  hapticSelection();
                  setSelectedCategory(cat.id);
                }}
                className={chipBase}
              >
                <span className={chipInner(isSelected)}>
                  <CategoryIcon category={cat.id} size={16} weight="regular" />
                  {(!iconsOnly || isSelected) && cat.name}
                </span>
              </button>
            );
          })}
        </HorizontalScrollFade>
      </div>

      <div className="space-y-4 px-4 pt-4">
        {/* Month total + sort */}
        <div className="flex items-end justify-between gap-3 px-1">
          <div className="min-w-0 flex-1">
            <p className="type-footnote text-[var(--text-tertiary)]">
              {isSelectMode
                ? `${selectedIds.size} selected`
                : hasActiveFilters
                ? `${filteredExpenses.length} matching`
                : isCurrentOrFutureMonth
                ? 'Spent this month'
                : `Spent in ${monthLabel}`}
            </p>
            <p className="type-large-title font-bold font-tabular text-[var(--text-primary)]">
              {(() => {
                const headerTotal = isSelectMode
                  ? selectedStats.total
                  : hasActiveFilters
                  ? filteredTotal
                  : monthStats.total;
                return <FitMoney amount={headerTotal} showDecimals={!Number.isInteger(headerTotal)} />;
              })()}
            </p>
          </div>

          <div className="shrink-0">
            <SelectMenu<SortMode>
              ariaLabel="Sort"
              value={sortMode}
              onChange={setSortMode}
              menuWidth={176}
              icon={<SlidersHorizontal size={14} weight="regular" aria-hidden="true" className="text-[var(--text-secondary)]" />}
              options={[
                { value: 'latest', label: 'Latest' },
                { value: 'oldest', label: 'Oldest' },
                { value: 'highest', label: 'Highest' },
                { value: 'lowest', label: 'Lowest' },
              ]}
              className="rounded-full px-3 type-footnote font-semibold text-[var(--text-primary)]"
            />
          </div>
        </div>

        {loading ? (
          <div className="p-12 text-center type-footnote text-[var(--text-tertiary)]">Loading...</div>
        ) : filteredExpenses.length === 0 ? (
          hasActiveFilters ? (
            <EmptyState
              icon={<MagnifyingGlass size={32} weight="regular" className="text-[var(--text-secondary)]" />}
              title="No matches"
              description="Try a different search or category."
              action={{
                label: 'Clear filters',
                onClick: () => {
                  setSearchQuery('');
                  setSelectedCategory('all');
                },
              }}
            />
          ) : (
            <EmptyState
              icon={<Receipt size={32} weight="regular" className="text-[var(--text-secondary)]" />}
              title="No expenses this month"
              description="Tap + to add one."
              action={{
                label: 'Add expense',
                onClick: onAddExpense,
                variant: 'primary',
                icon: <Plus size={16} weight="regular" />,
              }}
            />
          )
        ) : (
          <div className="space-y-5">
            {groupedExpenses.map((group) => (
              <section key={group.label}>
                <div className="mb-1.5 flex items-center justify-between px-3">
                  <span className="type-footnote font-semibold text-[var(--text-secondary)]">{group.label}</span>
                  <span className="type-footnote font-tabular text-[var(--text-tertiary)]">
                    <Money amount={group.total} prefix="-" />
                  </span>
                </div>

                <div className="glass-flat divide-y divide-[var(--border-hairline)] overflow-hidden rounded-[24px]">
                  {group.items.map((item) => (
                    <ExpenseItemRow
                      key={item.id}
                      expense={item}
                      isSelected={selectedIds.has(item.id)}
                      isSelectMode={isSelectMode}
                      onToggleSelect={handleToggleItemSelect}
                      onEdit={onEditExpense}
                      onOpen={setDetailsExpense}
                      onDelete={handleInitiateSingleDelete}
                      onViewReceipt={onViewReceipt}
                      onSplit={handleSplitExpense}
                    />
                  ))}
                </div>
              </section>
            ))}
            {filteredExpenses.length > visibleLimit && (
              <div ref={loadMoreRef} className="flex justify-center pt-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setVisibleLimit((prev) => prev + 50)}
                  className="min-h-[44px]"
                >
                  Show more ({filteredExpenses.length - visibleLimit})
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Floating Bulk Delete Action Bar */}
      {isSelectMode && selectedIds.size > 0 && (
        <div
          key="bulk-floating-bar"
          className="fixed bottom-[calc(var(--ss-inset-bottom,env(safe-area-inset-bottom,0px))+6rem)] left-4 right-4 z-40 max-w-[398px] mx-auto"
        >
          <div className="glass-strong flex items-center justify-between gap-3 rounded-[28px] p-3.5">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-[12px] bg-[var(--semantic-expense-subtle)] text-[var(--semantic-expense)] flex items-center justify-center shrink-0">
                <Trash size={20} weight="regular" />
              </div>
              <div className="min-w-0">
                <div className="type-footnote font-semibold text-[var(--text-primary)]">
                  {selectedStats.count} selected
                </div>
                <div className="type-caption font-medium text-[var(--semantic-expense)] font-tabular truncate">
                  Total: <Money amount={selectedStats.total} showDecimals prefix="-" />
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                size="sm"
                variant="danger"
                onClick={() => setIsBulkDeleteOpen(true)}
                leftIcon={<Trash size={16} weight="regular" />}
                className="min-h-[44px] px-4 font-semibold"
              >
                Delete ({selectedStats.count})
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Single Expense Delete Confirmation */}
      <ConfirmDialog
        isOpen={isSingleDeleteOpen}
        onClose={() => {
          setIsSingleDeleteOpen(false);
          setExpenseToDelete(null);
        }}
        onConfirm={handleConfirmSingleDelete}
        title="Delete expense?"
        description={
          expenseToDelete ? (
            <span>
              Are you sure you want to delete{' '}
              <strong>{expenseToDelete.note || expenseToDelete.category_name}</strong> of{' '}
              <strong className="text-[var(--semantic-expense)]">
                <Money amount={expenseToDelete.amount} showDecimals />
              </strong>?
            </span>
          ) : undefined
        }
        confirmText="Delete"
        cancelText="Cancel"
        isDestructive
        isLoading={isDeleting}
      />

      {/* Bulk Delete Confirmation */}
      <ConfirmDialog
        isOpen={isBulkDeleteOpen}
        onClose={() => setIsBulkDeleteOpen(false)}
        onConfirm={handleConfirmBulkDelete}
        title={`Delete ${selectedIds.size} expenses?`}
        description={`This will permanently remove ${selectedIds.size} expenses.`}
        confirmText="Delete"
        cancelText="Cancel"
        isDestructive
        isLoading={isDeleting}
      />

      {/* Tapping an expense shows its details first */}
      <ExpenseDetailsSheet
        expense={detailsExpense}
        onClose={() => setDetailsExpense(null)}
        onEdit={onEditExpense}
        onDelete={handleInitiateSingleDelete}
        onSplit={(exp) => setSplittingExpense(exp)}
        onViewReceipt={onViewReceipt}
      />

      {/* Split Bill Sheet (lazy-mounted on open) */}
      {splittingExpense && (
        <Suspense fallback={null}>
          <LazySplitBillSheet
            isOpen={Boolean(splittingExpense)}
            onClose={() => setSplittingExpense(null)}
            expense={splittingExpense}
          />
        </Suspense>
      )}
    </div>
  );
};
