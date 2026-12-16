/**
 * SpendSense v2 - BudgetsSettingsSection
 * Settings section to view, configure, and manage all category budget limits.
 *
 * Complies with:
 * - Liquid Glass look with Light and Dark mode
 * - Tokens only (CSS variables)
 * - Phosphor icons only
 * - 7-step typography scale + .font-tabular
 */

import React, { useState } from 'react';
import {
  SlidersHorizontal,
  Plus,
  WarningCircle,
  CaretRight,
  TrendDown,
} from '@/ui/icons';
import { formatINR } from '../../core/format/currency';
import { hapticSelection } from '../../core/haptics/haptics';
import { Button, Skeleton, CategoryIcon, SegmentedControl } from '../../ui';
import { useBudgets } from './useBudgets';
import { EditBudgetModal } from './EditBudgetModal';
import type {
  BudgetPeriod,
  CategoryBudgetProgress,
} from './types';
import type { Category } from '../../db/types';

export interface BudgetsSettingsSectionProps {
  className?: string;
  defaultPeriod?: BudgetPeriod;
}

export const BudgetsSettingsSection: React.FC<BudgetsSettingsSectionProps> = ({
  className = '',
  defaultPeriod = 'monthly',
}) => {
  const {
    period,
    setPeriod,
    progressList,
    budgetedList,
    unbudgetedList,
    overallSummary,
    isLoading,
    saveBudget,
    deleteBudget,
  } = useBudgets({ initialPeriod: defaultPeriod });

  const [selectedCategory, setSelectedCategory] = useState<CategoryBudgetProgress | null>(null);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);

  const handleEditCategory = (item: CategoryBudgetProgress) => {
    hapticSelection();
    setSelectedCategory(item);
    setIsModalOpen(true);
  };

  const handleAddNewBudget = () => {
    hapticSelection();
    const firstUnbudgeted = unbudgetedList[0] || progressList[0] || null;
    setSelectedCategory(firstUnbudgeted);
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
      {/* Section Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[var(--accent-subtle)] border border-[var(--border-hairline)] flex items-center justify-center text-[var(--accent)]">
            <SlidersHorizontal className="w-5 h-5" />
          </div>
          <div>
            <h3 className="type-headline text-[var(--text-primary)]">Category Budgets</h3>
            <p className="type-caption text-[var(--text-secondary)]">
              Thresholds and alerts
            </p>
          </div>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={handleAddNewBudget}
          className="min-h-[44px] min-w-[44px] type-caption font-semibold text-[var(--accent)] border-[var(--border-glass)]"
        >
          <Plus className="w-3.5 h-3.5 mr-1" />
          Add Budget
        </Button>
      </div>

      {/* Period Tabs & Quick Switcher */}
      <SegmentedControl
        options={[
          { value: 'monthly', label: 'Monthly' },
          { value: 'weekly', label: 'Weekly' },
        ]}
        value={period}
        onChange={(val) => {
          hapticSelection();
          setPeriod(val as BudgetPeriod);
        }}
        size="md"
      />

      {/* Aggregated Overview Card */}
      {isLoading ? (
        <div className="p-4 rounded-2xl bg-[var(--bg-glass)] border border-[var(--border-hairline)] space-y-3">
          <Skeleton className="w-32 h-4" />
          <Skeleton className="w-48 h-6" />
          <Skeleton className="w-full h-2 rounded-full" />
        </div>
      ) : overallSummary && overallSummary.budgetedCategoriesCount > 0 ? (
        <div className="p-4 rounded-2xl bg-[var(--bg-glass)] border border-[var(--border-hairline)] space-y-3 shadow-xs">
          <div className="flex items-start justify-between">
            <div>
              <span className="type-caption text-[var(--text-secondary)]">
                Allocated ({period})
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

          {/* Progress Bar */}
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
            <div className="flex items-center justify-between type-caption text-[var(--text-secondary)]">
              <span>{overallSummary.budgetedCategoriesCount} active</span>
              <span className="font-tabular">
                {overallSummary.isOverBudget
                  ? 'Over budget'
                  : `${formatINR(overallSummary.remaining, { showDecimals: false })} left`}
              </span>
            </div>
          </div>

          {/* Status Breakdown Pills */}
          <div className="grid grid-cols-4 gap-1.5 pt-1 text-center">
            <div className="p-1.5 rounded-xl bg-[var(--semantic-success-subtle)] border border-[var(--semantic-success)] text-[var(--semantic-success)]">
              <div className="font-bold type-footnote font-tabular">{overallSummary.statusCounts.normal}</div>
              <div className="type-caption">Normal</div>
            </div>
            <div className="p-1.5 rounded-xl bg-[var(--semantic-warning-subtle)] border border-[var(--semantic-warning)] text-[var(--semantic-warning)]">
              <div className="font-bold type-footnote font-tabular">{overallSummary.statusCounts.warning}</div>
              <div className="type-caption">Warning</div>
            </div>
            <div className="p-1.5 rounded-xl bg-[var(--semantic-expense-subtle)] border border-[var(--semantic-expense)] text-[var(--semantic-expense)]">
              <div className="font-bold type-footnote font-tabular">{overallSummary.statusCounts.critical}</div>
              <div className="type-caption">Critical</div>
            </div>
            <div className="p-1.5 rounded-xl bg-[var(--semantic-expense-subtle)] border border-[var(--semantic-expense)] text-[var(--semantic-expense)]">
              <div className="font-bold type-footnote font-tabular">{overallSummary.statusCounts.over_budget}</div>
              <div className="type-caption">Over</div>
            </div>
          </div>
        </div>
      ) : (
        <div className="p-4 rounded-2xl bg-[var(--bg-glass)] border border-[var(--border-hairline)] border-dashed text-center space-y-2">
          <p className="type-footnote text-[var(--text-secondary)]">
            No {period} budgets set yet.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={handleAddNewBudget}
            className="min-h-[44px] type-caption font-semibold"
          >
            <Plus className="w-3.5 h-3.5 mr-1" />
            Set Budget
          </Button>
        </div>
      )}

      {/* Categories Manage List */}
      <div className="space-y-2">
        <div className="flex items-center justify-between type-caption uppercase tracking-wider text-[var(--text-secondary)] px-1">
          <span>Active ({budgetedList.length})</span>
          <span>Spent / Limit</span>
        </div>

        {budgetedList.length === 0 ? (
          <div className="p-4 rounded-2xl bg-[var(--bg-glass)] border border-[var(--border-hairline)] text-center type-footnote text-[var(--text-secondary)]">
            No active category budgets.
          </div>
        ) : (
          <div className="space-y-2">
            {budgetedList.map((item) => (
              <div
                key={item.categoryId}
                onClick={() => handleEditCategory(item)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleEditCategory(item);
                  }
                }}
                className="flex items-center justify-between p-3 rounded-2xl bg-[var(--bg-glass)] border border-[var(--border-hairline)] hover:border-[var(--accent)] transition-colors cursor-pointer min-h-[44px]"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-[var(--accent-subtle)] flex items-center justify-center text-[var(--accent)] shrink-0">
                    <CategoryIcon category={item.categoryName} size={18} />
                  </div>
                  <div className="min-w-0">
                    <h5 className="type-body font-semibold text-[var(--text-primary)] truncate">
                      {item.categoryName}
                    </h5>
                    <div className="flex items-center gap-1.5 type-footnote text-[var(--text-secondary)]">
                      <span className="font-tabular">{item.percentage}%</span>
                      {item.status === 'over_budget' && (
                        <span className="text-[var(--semantic-expense)] font-semibold font-tabular">
                          (+{formatINR(item.excess, { showDecimals: false })})
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="type-footnote font-medium text-[var(--text-primary)] font-tabular">
                    {formatINR(item.limit, { showDecimals: false })}
                  </span>
                  <CaretRight className="w-4 h-4 text-[var(--text-secondary)]" />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Unbudgeted Categories preview */}
        {unbudgetedList.length > 0 && (
          <div className="pt-2 space-y-2">
            <span className="type-caption uppercase tracking-wider text-[var(--text-secondary)] px-1">
              Unbudgeted ({unbudgetedList.length})
            </span>
            <div className="grid grid-cols-2 gap-2">
              {unbudgetedList.map((item) => (
                <button
                  key={item.categoryId}
                  type="button"
                  onClick={() => handleEditCategory(item)}
                  className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--bg-glass)] border border-[var(--border-hairline)] hover:border-[var(--accent)] transition-all text-left min-h-[40px]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <CategoryIcon category={item.categoryName} size={16} />
                    <span className="type-caption font-medium text-[var(--text-primary)] truncate">
                      {item.categoryName}
                    </span>
                  </div>
                  <span className="text-[var(--accent)] font-semibold flex items-center">
                    <Plus className="w-3.5 h-3.5" />
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Edit Budget Modal */}
      <EditBudgetModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setSelectedCategory(null);
        }}
        category={selectedCategory}
        allCategories={categoriesList}
        initialPeriod={period}
        onSave={async (catId, limit, targetPeriod) => {
          await saveBudget(catId, limit, targetPeriod);
        }}
        onDelete={async (catId, targetPeriod) => {
          return await deleteBudget(catId, targetPeriod);
        }}
      />
    </div>
  );
};
