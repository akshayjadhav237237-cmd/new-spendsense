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

import React, { useState, useMemo } from 'react';
import {
  Warning,
  WarningCircle,
  CheckCircle,
  Plus,
  MagnifyingGlass,
  CaretRight,
  TrendDown,
  ChartPieSlice,
} from '@/ui/icons';
import { formatINR } from '../../core/format/currency';
import { hapticSelection } from '../../core/haptics/haptics';
import { Button, Input, Skeleton, CategoryIcon } from '../../ui';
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

type FilterTab = 'all' | 'budgeted' | 'alerts';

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

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [editingCategory, setEditingCategory] = useState<CategoryBudgetProgress | null>(null);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);

  // Filter and search
  const filteredList = useMemo(() => {
    return progressList.filter((item) => {
      // Search matching
      if (
        searchQuery.trim() &&
        !item.categoryName.toLowerCase().includes(searchQuery.toLowerCase().trim())
      ) {
        return false;
      }

      // Tab filter
      if (activeTab === 'budgeted') {
        return item.hasBudget;
      }
      if (activeTab === 'alerts') {
        return item.hasBudget && (item.status === 'warning' || item.status === 'critical' || item.status === 'over_budget');
      }

      return true;
    });
  }, [progressList, searchQuery, activeTab]);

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

  return (
    <div className={`space-y-4 ${className}`}>
      {/* Header with Switcher */}
      {showPeriodSwitcher && (
        <div className="flex items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Budget period"
            className="flex items-center gap-1 p-1 bg-[var(--bg-glass)] rounded-xl border border-[var(--border-hairline)] flex-1 max-w-xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={period === 'monthly'}
              onClick={() => {
                hapticSelection();
                setPeriod('monthly');
              }}
              className={`flex-1 py-2 px-3 type-subhead font-semibold rounded-lg min-h-[44px] min-w-[44px] transition-all select-none ${
                period === 'monthly'
                  ? 'bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={period === 'weekly'}
              onClick={() => {
                hapticSelection();
                setPeriod('weekly');
              }}
              className={`flex-1 py-2 px-3 type-subhead font-semibold rounded-lg min-h-[44px] min-w-[44px] transition-all select-none ${
                period === 'weekly'
                  ? 'bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Weekly
            </button>
          </div>

          <Button
            variant="primary"
            size="sm"
            onClick={handleOpenNewBudget}
            className="min-h-[44px] min-w-[44px] type-caption font-semibold"
          >
            <Plus className="w-3.5 h-3.5 mr-1" />
            Add Budget
          </Button>
        </div>
      )}

      {/* Overview Aggregate Header Card */}
      {showOverviewHeader && overallSummary && overallSummary.budgetedCategoriesCount > 0 && (
        <div className="p-4 rounded-2xl bg-[var(--bg-glass)] border border-[var(--border-hairline)] space-y-3 shadow-xs">
          <div className="flex items-start justify-between">
            <div>
              <span className="type-caption text-[var(--text-secondary)]">
                Total Budgeted ({period})
              </span>
              <div className="type-title font-bold text-[var(--text-primary)] font-tabular">
                {formatINR(overallSummary.totalSpent, { showDecimals: false })}{' '}
                <span className="type-caption font-normal text-[var(--text-secondary)]">
                  / {formatINR(overallSummary.totalLimit, { showDecimals: false })}
                </span>
              </div>
            </div>

            <div
              className={`px-2.5 py-1 rounded-full type-caption font-bold border flex items-center gap-1 ${
                overallSummary.isOverBudget
                  ? 'bg-[var(--semantic-expense-subtle)] text-[var(--semantic-expense)] border-[var(--semantic-expense)]'
                  : overallSummary.status === 'critical'
                  ? 'bg-[var(--semantic-expense-subtle)] text-[var(--semantic-expense)] border-[var(--semantic-expense)]'
                  : overallSummary.status === 'warning'
                  ? 'bg-[var(--semantic-warning-subtle)] text-[var(--semantic-warning)] border-[var(--semantic-warning)]'
                  : 'bg-[var(--semantic-success-subtle)] text-[var(--semantic-success)] border-[var(--semantic-success)]'
              }`}
            >
              {overallSummary.isOverBudget ? (
                <>
                  <WarningCircle className="w-3.5 h-3.5" weight="fill" />
                  <span className="font-tabular">+{formatINR(overallSummary.excess, { showDecimals: false })}</span>
                </>
              ) : (
                <>
                  <TrendDown className="w-3.5 h-3.5" />
                  <span className="font-tabular">{overallSummary.percentage}%</span>
                </>
              )}
            </div>
          </div>

          {/* Overall Progress Bar */}
          <div className="space-y-1">
            <div className="w-full bg-[var(--bg-glass-elevated)] rounded-full h-2 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  overallSummary.isOverBudget
                    ? 'bg-[var(--semantic-expense)]'
                    : overallSummary.status === 'critical'
                    ? 'bg-[var(--semantic-expense)]'
                    : overallSummary.status === 'warning'
                    ? 'bg-[var(--semantic-warning)]'
                    : 'bg-[var(--semantic-success)]'
                }`}
                style={{ width: `${Math.min(100, overallSummary.percentage)}%` }}
              />
            </div>
            <div className="flex items-center justify-between type-caption text-[var(--text-secondary)] font-medium">
              <span>{overallSummary.budgetedCategoriesCount} active</span>
              <span className="font-tabular">
                {overallSummary.isOverBudget
                  ? 'Exceeded limit'
                  : `${formatINR(overallSummary.remaining, { showDecimals: false })} remaining`}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Filter / Search Bar */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="flex-1 relative">
          <Input
            placeholder="Search categories..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            prefixIcon={<MagnifyingGlass className="w-4 h-4 text-[var(--text-secondary)]" />}
            className="w-full"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 p-1.5 bg-[var(--bg-glass)] rounded-xl border border-[var(--border-hairline)]">
          <button
            type="button"
            onClick={() => {
              hapticSelection();
              setActiveTab('all');
            }}
            className={`px-3 py-2 type-caption font-semibold rounded-lg min-h-[44px] min-w-[44px] transition-all select-none ${
              activeTab === 'all'
                ? 'bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            All ({progressList.length})
          </button>
          <button
            type="button"
            onClick={() => {
              hapticSelection();
              setActiveTab('budgeted');
            }}
            className={`px-3 py-2 type-caption font-semibold rounded-lg min-h-[44px] min-w-[44px] transition-all select-none ${
              activeTab === 'budgeted'
                ? 'bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Budgeted ({progressList.filter((p) => p.hasBudget).length})
          </button>
          <button
            type="button"
            onClick={() => {
              hapticSelection();
              setActiveTab('alerts');
            }}
            className={`px-3 py-2 type-caption font-semibold rounded-lg min-h-[44px] min-w-[44px] transition-all select-none ${
              activeTab === 'alerts'
                ? 'bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Alerts (
            {
              progressList.filter(
                (p) =>
                  p.hasBudget &&
                  (p.status === 'warning' || p.status === 'critical' || p.status === 'over_budget')
              ).length
            }
            )
          </button>
        </div>
      </div>

      {/* Category List */}
      {isLoading ? (
        <div className="space-y-2.5">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="p-3.5 rounded-2xl bg-[var(--bg-glass)] border border-[var(--border-hairline)] space-y-2">
              <div className="flex items-center gap-3">
                <Skeleton className="w-10 h-10 rounded-xl" />
                <div className="space-y-1.5 flex-1">
                  <Skeleton className="w-24 h-4" />
                  <Skeleton className="w-40 h-3" />
                </div>
              </div>
              <Skeleton className="w-full h-2 rounded-full" />
            </div>
          ))}
        </div>
      ) : filteredList.length === 0 ? (
        <div className="p-8 text-center rounded-2xl bg-[var(--bg-glass)] border border-[var(--border-hairline)] border-dashed space-y-3">
          <div className="w-12 h-12 mx-auto rounded-xl bg-[var(--accent-subtle)] flex items-center justify-center text-[var(--accent)]">
            <ChartPieSlice className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="type-headline text-[var(--text-primary)]">No Categories</h3>
            <p className="type-caption text-[var(--text-secondary)] max-w-xs mx-auto">
              {searchQuery
                ? `No categories match "${searchQuery}".`
                : activeTab === 'alerts'
                ? 'No category budgets are currently in warning or exceeded.'
                : 'No budgets configured for this filter.'}
            </p>
          </div>
          {activeTab !== 'all' && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setActiveTab('all')}
              className="min-h-[44px] min-w-[44px] type-caption"
            >
              Show All
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-2.5" role="list" aria-label="Category Budgets">
          {filteredList.map((item) => (
            <div key={item.categoryId} role="listitem" className="ss-list-row">
              <CategoryBudgetItemRow
                item={item}
                onEdit={() => handleOpenEdit(item)}
              />
            </div>
          ))}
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
}

const CategoryBudgetItemRow: React.FC<CategoryBudgetItemRowProps> = React.memo(({ item, onEdit }) => {
  const getStatusBadge = () => {
    if (!item.hasBudget) {
      return (
        <span className="type-caption text-[var(--text-tertiary)] flex items-center gap-1">
          No limit
        </span>
      );
    }

    if (item.status === 'over_budget') {
      return (
        <span className="px-2 py-0.5 rounded-full type-caption font-bold border flex items-center gap-1 bg-[var(--semantic-expense-subtle)] text-[var(--semantic-expense)] border-[var(--semantic-expense)] font-tabular">
          <WarningCircle className="w-3 h-3" weight="fill" />
          +{formatINR(item.excess, { showDecimals: false })}
        </span>
      );
    }

    if (item.status === 'critical') {
      return (
        <span className="px-2 py-0.5 rounded-full type-caption font-bold border flex items-center gap-1 bg-[var(--semantic-expense-subtle)] text-[var(--semantic-expense)] border-[var(--semantic-expense)] font-tabular">
          <Warning className="w-3 h-3" weight="fill" />
          {item.percentage}%
        </span>
      );
    }

    if (item.status === 'warning') {
      return (
        <span className="px-2 py-0.5 rounded-full type-caption font-bold border flex items-center gap-1 bg-[var(--semantic-warning-subtle)] text-[var(--semantic-warning)] border-[var(--semantic-warning)] font-tabular">
          <Warning className="w-3 h-3" />
          {item.percentage}%
        </span>
      );
    }

    return (
      <span className="px-2 py-0.5 rounded-full type-caption font-bold border flex items-center gap-1 bg-[var(--semantic-success-subtle)] text-[var(--semantic-success)] border-[var(--semantic-success)] font-tabular">
        <CheckCircle className="w-3 h-3" />
        {item.percentage}%
      </span>
    );
  };

  const getProgressBarColor = () => {
    if (!item.hasBudget) return 'bg-[var(--border-hairline)]';
    if (item.status === 'over_budget') return 'bg-[var(--semantic-expense)]';
    if (item.status === 'critical') return 'bg-[var(--semantic-expense)]';
    if (item.status === 'warning') return 'bg-[var(--semantic-warning)]';
    return 'bg-[var(--semantic-success)]';
  };

  return (
    <div
      onClick={onEdit}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onEdit();
        }
      }}
      className={`p-3.5 rounded-2xl bg-[var(--bg-surface)] border transition-colors duration-150 cursor-pointer select-none space-y-2 min-h-[44px] hover:border-[var(--accent)] ${
        item.status === 'over_budget'
          ? 'border-[var(--semantic-expense)] bg-[var(--semantic-expense-subtle)]'
          : item.status === 'critical'
          ? 'border-[var(--semantic-expense)]'
          : 'border-[var(--border-hairline)]'
      }`}
    >
      {/* Top Header: Icon + Name + Status Badge */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[var(--accent-subtle)] flex items-center justify-center text-[var(--accent)] shrink-0">
            <CategoryIcon category={item.categoryName} size={20} />
          </div>
          <div className="min-w-0">
            <h4 className="type-body font-semibold text-[var(--text-primary)] truncate">
              {item.categoryName}
            </h4>
            <p className="type-footnote text-[var(--text-secondary)] font-tabular">
              {item.hasBudget ? (
                <>
                  <strong className="text-[var(--text-primary)]">
                    {formatINR(item.spent, { showDecimals: false })}
                  </strong>{' '}
                  / {formatINR(item.limit, { showDecimals: false })}
                </>
              ) : (
                <>
                  Spent{' '}
                  <strong className="text-[var(--text-primary)]">
                    {formatINR(item.spent, { showDecimals: false })}
                  </strong>
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-shrink-0">
          {getStatusBadge()}
          <CaretRight className="w-4 h-4 text-[var(--text-secondary)]" />
        </div>
      </div>

      {/* Progress Bar & Details */}
      {item.hasBudget ? (
        <div className="space-y-1">
          <div className="w-full bg-[var(--bg-glass-elevated)] rounded-full h-2 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${getProgressBarColor()}`}
              style={{ width: `${Math.min(100, item.percentage)}%` }}
            />
          </div>
          <div className="flex items-center justify-between type-caption text-[var(--text-secondary)] font-tabular">
            <span>
              {item.isOverBudget
                ? `Over by ${formatINR(item.excess, { showDecimals: false })}`
                : `${formatINR(item.remaining, { showDecimals: false })} left`}
            </span>
            <span className="font-semibold">{item.percentage}%</span>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between type-caption text-[var(--text-secondary)] pt-0.5">
          <span>No budget limit</span>
          <span className="text-[var(--accent)] font-semibold flex items-center gap-0.5">
            <Plus className="w-3 h-3" /> Set Limit
          </span>
        </div>
      )}
    </div>
  );
});
