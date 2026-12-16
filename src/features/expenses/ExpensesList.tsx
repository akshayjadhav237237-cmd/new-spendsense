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
  Layers,
} from '@/ui/icons';
import { Button, IconButton, Input, EmptyState, ConfirmDialog, toast, CategoryIcon } from '@/ui';
import { formatINR, formatMonthYear, formatIndianDate, isToday, isYesterday } from '@/core/format';
import { hapticImpact, hapticNotification, hapticSelection } from '@/core/haptics';
import { useExpenses } from '@/core/data';
import type { ExpenseWithDetails } from '@/db';
import { ExpenseItemRow } from './ExpenseItemRow';
import { EXPENSE_CATEGORIES, type SortMode } from './types';

const LazySplitBillSheet = lazy(() =>
  import('@/features/split').then((m) => ({ default: m.SplitBillSheet }))
);

export interface ExpensesListProps {
  onAddExpense: () => void;
  onEditExpense: (expense: ExpenseWithDetails) => void;
  onViewReceipt: (expense: ExpenseWithDetails) => void;
  onSelectModeChange?: (isSelect: boolean) => void;
}

export const ExpensesList: React.FC<ExpensesListProps> = ({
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
  const [visibleLimit, setVisibleLimit] = useState<number>(50);

  useEffect(() => {
    setVisibleLimit(50);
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

  // Month Total & Count (unfiltered within month)
  const monthStats = useMemo(() => {
    const total = expenses.reduce((sum, item) => sum + item.amount, 0);
    return { total, count: expenses.length };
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
            return b.amount - a.amount;
          case 'lowest':
            return a.amount - b.amount;
          default:
            return b.date - a.date;
        }
      });
  }, [expenses, selectedCategory, searchQuery, sortMode]);

  // Selected Stats for Bulk Bar
  const selectedStats = useMemo(() => {
    const selectedList = expenses.filter((e) => selectedIds.has(e.id));
    const total = selectedList.reduce((sum, e) => sum + e.amount, 0);
    return { count: selectedIds.size, total };
  }, [expenses, selectedIds]);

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
    const groups: { [key: string]: { label: string; date: number; items: ExpenseWithDetails[] } } =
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
          items: [],
        };
      }
      groups[groupKey].items.push(exp);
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
      console.error('[ExpensesList] Failed to delete expense:', err);
      toast.error('Failed to delete expense');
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
      console.error('[ExpensesList] Bulk delete failed:', err);
      toast.error('Failed to delete selected expenses');
    } finally {
      setIsDeleting(false);
    }
  };

  const hasActiveFilters = searchQuery.trim().length > 0 || selectedCategory !== 'all';

  return (
    <div className="flex flex-col min-h-full pb-28 overflow-y-auto">
      {/* Month Navigator & Search Toolbar - Flat Sticky Container */}
      <div
        className="px-4 pt-3 pb-3 border-b border-[var(--border-hairline)] bg-[var(--bg-base)] sticky top-0 z-20 space-y-3"
      >
        {/* Row 1: Month Navigator & Bulk Select Trigger */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1">
            <IconButton
              aria-label="Previous Month"
              variant="ghost"
              size="sm"
              onClick={handlePrevMonth}
              className="w-11 h-11 min-w-[44px] min-h-[44px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-95 transition-transform"
            >
              <CaretLeft size={16} weight="regular" />
            </IconButton>

            <span className="type-headline font-semibold text-[var(--text-primary)] select-none px-1">
              {formatMonthYear(selectedMonthDate)}
            </span>

            <IconButton
              aria-label="Next Month"
              variant="ghost"
              size="sm"
              onClick={handleNextMonth}
              disabled={isCurrentOrFutureMonth}
              className={`w-11 h-11 min-w-[44px] min-h-[44px] active:scale-95 transition-transform ${
                isCurrentOrFutureMonth
                  ? 'opacity-30 cursor-not-allowed text-[var(--text-tertiary)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <CaretRight size={16} weight="regular" />
            </IconButton>
          </div>

          <div className="flex items-center gap-2">
            {isSelectMode ? (
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={handleSelectAll}
                  className="type-caption min-h-[44px] min-w-[44px] px-3 font-semibold"
                >
                  {selectedIds.size === filteredExpenses.length ? (
                    <Square size={14} weight="regular" className="mr-1.5" />
                  ) : (
                    <CheckSquare size={14} weight="regular" className="mr-1.5" />
                  )}
                  {selectedIds.size === filteredExpenses.length ? 'Deselect' : 'Select All'}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleToggleSelectMode}
                  className="type-caption min-h-[44px] min-w-[44px] px-3.5 font-semibold"
                >
                  Done
                </Button>
              </div>
            ) : (
              <div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={handleToggleSelectMode}
                  disabled={filteredExpenses.length === 0}
                  className="type-caption min-h-[44px] min-w-[44px] px-3 text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-semibold"
                >
                  Select
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Row 2: Search Input Bar */}
        <div className="relative">
          <Input
            placeholder="Search expenses by note, merchant, or category..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            prefixIcon={<MagnifyingGlass size={16} weight="regular" className="text-[var(--text-tertiary)]" />}
            showClear={Boolean(searchQuery)}
            onClear={() => setSearchQuery('')}
            containerClassName="w-full"
            className="h-11 type-subhead min-h-[44px] rounded-[12px] bg-[var(--bg-glass)] border-[var(--border-hairline)]"
            aria-label="Search expenses"
          />
        </div>

        {/* Row 3: Horizontal 12 Category Filter Chips + 'All' */}
        <div
          role="tablist"
          aria-label="Category filters"
          className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1 -mx-4 px-4"
        >
          {/* 'All' filter chip */}
          <button
            type="button"
            role="tab"
            aria-selected={selectedCategory === 'all'}
            aria-label="All"
            onClick={() => {
              hapticSelection();
              setSelectedCategory('all');
            }}
            className={`relative min-h-[44px] min-w-[44px] px-3.5 py-2 rounded-[12px] shrink-0 type-caption font-medium flex items-center gap-1.5 select-none border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
              selectedCategory === 'all'
                ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-foreground)] font-semibold'
                : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Layers size={20} />
            <span>All</span>
          </button>

          {/* 12 Category Filter Chips with Monochrome Line Icons */}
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
                className={`relative min-h-[44px] min-w-[44px] px-3.5 py-2 rounded-[12px] shrink-0 type-caption font-medium flex items-center gap-1.5 select-none border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                  isSelected
                    ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-foreground)] font-semibold'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <CategoryIcon category={cat.id} size={20} weight="regular" showDot />
                <span>{cat.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Content Area */}
      <div className="px-4 py-3 space-y-3">
        {/* Concentric Outer Card (24px radius) Month Banner */}
        <div className="relative overflow-hidden rounded-[24px] glass-card p-4 border border-[var(--border-hairline)] transition-all">

          <div className="relative z-10 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 min-w-0">
            <div className="space-y-1 min-w-0 max-w-full">
              <span className="type-caption font-semibold uppercase tracking-wider text-[var(--text-tertiary)] block">
                Total Monthly Spending
              </span>
              <div className="type-large-title font-bold text-[var(--text-primary)] font-tabular break-all">
                {formatINR(monthStats.total)}
              </div>
            </div>

            <div className="text-right shrink-0">
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-card border border-[var(--border-hairline)] text-[var(--text-secondary)] type-caption font-medium shadow-xs">
                <Receipt size={14} weight="regular" className="text-[var(--accent)]" />
                <span className="font-tabular">
                  {monthStats.count} {monthStats.count === 1 ? 'transaction' : 'transactions'}
                </span>
              </span>
            </div>
          </div>
        </div>

        {/* Sort & Results Bar (pr-20 on small viewports prevents overlap with bottom-right FAB) */}
        <div className="flex flex-wrap items-center justify-between gap-2 type-caption text-[var(--text-secondary)] px-1 pr-20 min-[380px]:pr-1">
          <div className="flex items-center gap-1.5">
            {isSelectMode ? (
              <span className="font-semibold text-[var(--accent)]">
                {selectedIds.size} selected
              </span>
            ) : (
              <span>
                {filteredExpenses.length} {filteredExpenses.length === 1 ? 'transaction' : 'transactions'}
                {hasActiveFilters && ` (filtered)`}
              </span>
            )}
          </div>

          {/* Sort Selector */}
          <div className="flex items-center gap-1 min-h-[44px]">
            <SlidersHorizontal size={14} weight="regular" className="text-[var(--text-tertiary)]" />
            <select
              aria-label="Sort"
              value={sortMode}
              onChange={(e) => {
                hapticSelection();
                setSortMode(e.target.value as SortMode);
              }}
              className="bg-transparent type-caption font-semibold text-[var(--text-primary)] border-0 focus:ring-0 min-h-[44px] min-w-[44px] py-2 pr-6 cursor-pointer"
            >
              <option value="latest">Latest</option>
              <option value="oldest">Oldest</option>
              <option value="highest">Highest</option>
              <option value="lowest">Lowest</option>
            </select>
          </div>
        </div>

        {/* Grouped List or Empty State */}
        {loading ? (
          <div className="p-12 text-center type-footnote text-[var(--text-tertiary)]">
            Loading...
          </div>
        ) : filteredExpenses.length === 0 ? (
          /* Per-filter Empty State */
          hasActiveFilters ? (
            <EmptyState
              icon={<MagnifyingGlass size={32} weight="regular" className="text-[var(--text-secondary)]" />}
              title="No matching transactions found"
              description="No expenses match your search query or selected category filter."
              action={{
                label: 'Clear Filters',
                onClick: () => {
                  setSearchQuery('');
                  setSelectedCategory('all');
                },
              }}
            />
          ) : (
            <EmptyState
              icon={<Receipt size={32} weight="regular" className="text-[var(--text-secondary)]" />}
              title="No expenses logged for this month"
              description="Start tracking your spending by adding your daily transactions."
              action={{
                label: 'Add Expense',
                onClick: onAddExpense,
                variant: 'primary',
                icon: <Plus size={16} weight="regular" />,
              }}
            />
          )
        ) : (
          /* Grouped Expenses List (flat date headers + paginated rows with content-visibility) */
          <div className="space-y-6">
            {groupedExpenses.map((group) => (
              <div key={group.label} className="space-y-2">
                {/* Date Group Header */}
                <div className="py-1.5 px-3 my-1 flex items-center justify-between rounded-[12px] bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
                  <div className="flex items-center gap-2">
                    <span className="type-caption font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                      {group.label}
                    </span>
                    <span className="type-caption px-1.5 py-0.5 rounded-[6px] bg-[var(--color-surface-subtle,rgba(0,0,0,0.03))] dark:bg-[rgba(255,255,255,0.06)] text-[var(--text-tertiary)] font-tabular">
                      {group.items.length}
                    </span>
                  </div>
                  <span className="type-footnote font-medium text-[var(--text-secondary)] font-tabular">
                    - {formatINR(group.items.reduce((sum, item) => sum + item.amount, 0))}
                  </span>
                </div>

                {/* Memoized Expense Rows */}
                <div className="space-y-2">
                  {group.items.map((item) => (
                    <ExpenseItemRow
                      key={item.id}
                      expense={item}
                      isSelected={selectedIds.has(item.id)}
                      isSelectMode={isSelectMode}
                      onToggleSelect={handleToggleItemSelect}
                      onEdit={onEditExpense}
                      onDelete={handleInitiateSingleDelete}
                      onViewReceipt={onViewReceipt}
                      onSplit={(exp) => setSplittingExpense(exp)}
                    />
                  ))}
                </div>
              </div>
            ))}
            {filteredExpenses.length > visibleLimit && (
              <div ref={loadMoreRef} className="pt-2 flex justify-center">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setVisibleLimit((prev) => prev + 50)}
                  className="min-h-[44px] rounded-[12px]"
                >
                  Show more ({filteredExpenses.length - visibleLimit} remaining)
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
          className="fixed bottom-[calc(var(--ss-inset-bottom,env(safe-area-inset-bottom,0px))+5rem)] left-4 right-4 z-40 max-w-lg mx-auto"
        >
          <div className="p-3.5 rounded-[24px] bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] shadow-[var(--shadow-elevated)] flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-[12px] bg-[var(--semantic-expense-subtle)] text-[var(--semantic-expense)] flex items-center justify-center shrink-0">
                <Trash size={20} weight="regular" />
              </div>
              <div className="min-w-0">
                <div className="type-footnote font-semibold text-[var(--text-primary)]">
                  {selectedStats.count} selected
                </div>
                <div className="type-caption font-medium text-[var(--semantic-expense)] font-tabular truncate">
                  Total: - {formatINR(selectedStats.total)}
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
        title="Delete Expense?"
        description={
          expenseToDelete ? (
            <span>
              Are you sure you want to delete{' '}
              <strong>{expenseToDelete.note || expenseToDelete.category_name}</strong> of{' '}
              <strong className="text-[var(--semantic-expense)]">{formatINR(expenseToDelete.amount)}</strong>?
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
        title={`Delete ${selectedIds.size} Expenses?`}
        description={`This will permanently remove ${selectedIds.size} transactions.`}
        confirmText="Delete"
        cancelText="Cancel"
        isDestructive
        isLoading={isDeleting}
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
