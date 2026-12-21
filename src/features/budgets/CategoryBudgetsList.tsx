/**
 * SpendSense v2 - CategoryBudgetsList
 * Displays categories with spend progress bars, threshold-colored indicators,
 * spent / limit text, period switcher, and quick edit triggers.
 *
 * Complies with:
 * - Liquid Glass look with Light and Dark mode
 * - Tokens only (CSS variables)
 * - Phosphor icons only
 * - 7-step typography scale + .font-tabular
 */

import React, { useMemo, useState } from 'react';
import { Plus, ChartPieSlice, CaretDown } from '@/ui/icons';
import { formatINR } from '../../core/format/currency';
import { hapticSelection } from '../../core/haptics/haptics';
import { CategoryIcon } from '../../ui';
import { useBudgets } from './useBudgets';
import { EditBudgetModal } from './EditBudgetModal';
import type {
  BudgetPeriod,
  CategoryBudgetProgress,
} from './types';
import type { Category } from '../../db/types';

export interface CategoryBudgetsListProps {
  initialPeriod?: BudgetPeriod;
  onCategorySelect?: (category: CategoryBudgetProgress) => void;
  className?: string;
  showPeriodSwitcher?: boolean;
  showOverviewHeader?: boolean;
}

export const CategoryBudgetsList: React.FC<CategoryBudgetsListProps> = ({
  initialPeriod = 'monthly',
  onCategorySelect,
  className = '',
  showPeriodSwitcher = true,
  showOverviewHeader = true,
}) => {
  const {
    period,
    setPeriod,
    progressList,
    overallSummary,
    isLoading,
    saveBudget,
    deleteBudget,
  } = useBudgets({ initialPeriod });

  const [editingCategory, setEditingCategory] = useState<CategoryBudgetProgress | null>(null);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);

  // Collapsed: only the few that matter (budgeted first, then by spend). Remembered.
  const COLLAPSED_COUNT = 3;
  const [expanded, setExpanded] = useState<boolean>(() => {
    try {
      return localStorage.getItem('spendsense_budgets_expanded') === '1';
    } catch {
      return false;
    }
  });
  const toggleExpanded = () => {
    hapticSelection();
    setExpanded((v) => {
      try {
        localStorage.setItem('spendsense_budgets_expanded', v ? '0' : '1');
      } catch {
        // ignore
      }
      return !v;
    });
  };
  const sortedList = useMemo(
    () =>
      [...progressList].sort(
        (a, b) => Number(b.hasBudget) - Number(a.hasBudget) || b.spent - a.spent
      ),
    [progressList]
  );
  const canCollapse = sortedList.length > COLLAPSED_COUNT;
  const filteredList = expanded || !canCollapse ? sortedList : sortedList.slice(0, COLLAPSED_COUNT);

  const handleOpenEdit = (item: CategoryBudgetProgress) => {
    hapticSelection();
    setEditingCategory(item);
    setIsModalOpen(true);
    if (onCategorySelect) {
      onCategorySelect(item);
    }
  };

  const handleOpenNewBudget = () => {
    hapticSelection();
    const unbudgeted = progressList.find((p) => !p.hasBudget);
    setEditingCategory(unbudgeted || progressList[0] || null);
    setIsModalOpen(true);
  };

  const categoriesList: Category[] = progressList.map((p) => ({
    id: p.categoryId,
    name: p.categoryName,
    icon: p.categoryIcon,
    color: p.categoryColor,
    type: 'expense',
    is_default: 1,
    sort_order: 0,
  }));

  const segCls = (on: boolean) =>
    `flex-1 min-h-[44px] px-3 type-footnote font-semibold rounded-[16px] transition-all select-none whitespace-nowrap ${
      on ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-sm' : 'text-[var(--text-secondary)]'
    }`;

  const statusTone = (st: string) =>
    st === 'over_budget' || st === 'critical'
      ? 'text-[var(--semantic-expense-fg)]'
      : st === 'warning'
        ? 'text-[var(--semantic-warning-fg)]'
        : 'text-[var(--semantic-success-fg)]';

  return (
    <div className={`space-y-3 ${className}`}>
      <div className="flex items-center justify-between px-1">
        <h2 className="type-headline text-[var(--text-primary)]">Budgets</h2>
        <div className="flex items-center -mr-1">
          <button
            type="button"
            onClick={handleOpenNewBudget}
            aria-label="Add budget"
            className="w-11 h-11 rounded-full flex items-center justify-center text-[var(--accent)] active:bg-[var(--accent-subtle)] transition-colors"
          >
            <Plus className="w-5 h-5" />
          </button>
          {canCollapse && (
            <button
              type="button"
              onClick={toggleExpanded}
              aria-expanded={expanded}
              aria-label={expanded ? 'Show fewer budgets' : 'Show all budgets'}
              className="w-11 h-11 rounded-full flex items-center justify-center text-[var(--text-secondary)] active:bg-[var(--accent-subtle)] transition-colors"
            >
              <CaretDown size={18} weight="bold" className={`transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`} />
            </button>
          )}
        </div>
      </div>

      {showPeriodSwitcher && (
        <div
          role="tablist"
          aria-label="Budget period"
          className="flex p-1 rounded-[20px] glass-flat"
        >
          {(['monthly', 'weekly'] as const).map((p) => (
            <button
              key={p}
              type="button"
              role="tab"
              aria-selected={period === p}
              onClick={() => {
                hapticSelection();
                setPeriod(p);
              }}
              className={segCls(period === p)}
            >
              {p === 'monthly' ? 'Monthly' : 'Weekly'}
            </button>
          ))}
        </div>
      )}

      {/* Overall summary */}
      {showOverviewHeader && overallSummary && overallSummary.budgetedCategoriesCount > 0 && (
        <div className="glass-flat rounded-[24px] p-4 space-y-3">
          <div className="flex items-end justify-between gap-3">
            <div className="min-w-0">
              <div className="type-title font-bold text-[var(--text-primary)] font-tabular">
                {formatINR(overallSummary.totalSpent, { showDecimals: false })}
              </div>
              <div className="type-caption text-[var(--text-secondary)] font-tabular">
                of {formatINR(overallSummary.totalLimit, { showDecimals: false })} {period}
              </div>
            </div>
            <span className={`type-subhead font-semibold font-tabular ${statusTone(overallSummary.isOverBudget ? 'over_budget' : overallSummary.status)}`}>
              {overallSummary.isOverBudget
                ? `+${formatINR(overallSummary.excess, { showDecimals: false })}`
                : `${formatINR(overallSummary.remaining, { showDecimals: false })} left`}
            </span>
          </div>
          <div className="w-full bg-[var(--accent-subtle)] rounded-full h-1.5 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                overallSummary.isOverBudget || overallSummary.status === 'critical'
                  ? 'bg-[var(--semantic-expense)]'
                  : overallSummary.status === 'warning'
                    ? 'bg-[var(--semantic-warning)]'
                    : 'bg-[var(--accent)]'
              }`}
              style={{ width: `${Math.min(100, overallSummary.percentage)}%` }}
            />
          </div>
        </div>
      )}

      {/* Category list */}
      {isLoading ? (
        <div className="glass-flat rounded-[24px] h-[160px] animate-pulse" aria-hidden="true" />
      ) : filteredList.length === 0 ? (
        <div className="glass-flat rounded-[24px] p-6 text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-full bg-[var(--accent-subtle)] flex items-center justify-center text-[var(--accent)]">
            <ChartPieSlice className="w-6 h-6" />
          </div>
          <p className="type-footnote text-[var(--text-secondary)]">No categories to show.</p>
        </div>
      ) : (
        <div className="glass-flat rounded-[24px] divide-y divide-[var(--border-subtle)] overflow-hidden" role="list" aria-label="Category budgets">
          {filteredList.map((item) => (
            <div key={item.categoryId} role="listitem" className="ss-list-row">
              <CategoryBudgetItemRow item={item} onEdit={() => handleOpenEdit(item)} statusTone={statusTone(item.status)} />
            </div>
          ))}
          {canCollapse && (
            <button
              type="button"
              onClick={toggleExpanded}
              aria-expanded={expanded}
              className="flex w-full min-h-[44px] items-center justify-center gap-1 type-footnote font-semibold text-[var(--accent)]"
            >
              {expanded ? 'Show fewer' : `Show all ${sortedList.length}`}
              <CaretDown size={14} weight="bold" className={`transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`} />
            </button>
          )}
        </div>
      )}

      {/* Edit / Set Modal (mounted only when open) */}
      {isModalOpen && (
        <EditBudgetModal
          isOpen={isModalOpen}
          onClose={() => {
            setIsModalOpen(false);
            setEditingCategory(null);
          }}
          category={editingCategory}
          allCategories={categoriesList}
          initialPeriod={period}
          onSave={async (catId, limit, targetPeriod) => {
            await saveBudget(catId, limit, targetPeriod);
          }}
          onDelete={async (catId, targetPeriod) => {
            return await deleteBudget(catId, targetPeriod);
          }}
        />
      )}
    </div>
  );
};

// ============================================================================
// Row Component
// ============================================================================

interface CategoryBudgetItemRowProps {
  item: CategoryBudgetProgress;
  onEdit: () => void;
  statusTone: string;
}

const CategoryBudgetItemRow: React.FC<CategoryBudgetItemRowProps> = React.memo(({ item, onEdit, statusTone }) => {
  const barColor =
    item.status === 'over_budget' || item.status === 'critical'
      ? 'bg-[var(--semantic-expense)]'
      : item.status === 'warning'
        ? 'bg-[var(--semantic-warning)]'
        : 'bg-[var(--accent)]';

  return (
    <div
      onClick={onEdit}
      role="button"
      tabIndex={0}
      aria-label={`${item.categoryName} budget`}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onEdit();
        }
      }}
      className="px-4 py-3 min-h-[60px] cursor-pointer select-none active:bg-[var(--accent-subtle)] transition-colors"
    >
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-full bg-[var(--accent-subtle)] flex items-center justify-center text-[var(--accent)] shrink-0">
          <CategoryIcon category={item.categoryName} size={20} />
        </div>
        <h4 className="flex-1 min-w-0 type-subhead font-semibold text-[var(--text-primary)] truncate">
          {item.categoryName}
        </h4>
        <div className="text-right shrink-0 font-tabular">
          <div className="type-subhead font-semibold text-[var(--text-primary)]">
            {formatINR(item.spent, { showDecimals: false })}
          </div>
          {item.hasBudget && (
            <div className={`type-caption ${statusTone}`}>
              {item.isOverBudget
                ? `Over ${formatINR(item.excess, { showDecimals: false })}`
                : `of ${formatINR(item.limit, { showDecimals: false })}`}
            </div>
          )}
        </div>
      </div>
      {item.hasBudget && (
        <div className="mt-2.5 ml-[52px] bg-[var(--accent-subtle)] rounded-full h-1.5 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${barColor}`}
            style={{ width: `${Math.min(100, item.percentage)}%` }}
          />
        </div>
      )}
    </div>
  );
});
