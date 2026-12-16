/**
 * SpendSense v2 - EditBudgetModal
 * Accessible BottomSheet modal for setting or updating a category budget limit.
 * Features quick chips (₹1,000, ₹5,000, ₹10,000), custom amount input,
 * period selection, live threshold preview, and delete capability.
 *
 * Complies with:
 * - Liquid Glass look with Light and Dark mode
 * - Tokens only (CSS variables)
 * - Phosphor icons only
 * - 7-step typography scale + .font-tabular
 */

import React, { useState, useEffect, useMemo } from 'react';
import {
  Check,
  Trash,
  Calendar,
  WarningCircle,
  TrendUp,
} from '@/ui/icons';
import { BottomSheet, Button, Input, Chip, CategoryIcon } from '../../ui';
import { formatINR } from '../../core/format/currency';
import { hapticSelection, hapticNotification } from '../../core/haptics/haptics';
import { toast } from '../../ui/useToast';
import { calculateBudgetStatus } from './budgetsEngine';
import type {
  BudgetPeriod,
  CategoryBudget,
  CategoryBudgetProgress,
} from './types';
import type { Category } from '../../db/types';

export interface EditBudgetModalProps {
  isOpen: boolean;
  onClose: () => void;
  category?: CategoryBudgetProgress | Category | null;
  allCategories?: Category[];
  initialPeriod?: BudgetPeriod;
  onSave: (categoryId: string, limit: number, period: BudgetPeriod) => Promise<CategoryBudget | void>;
  onDelete?: (categoryId: string, period: BudgetPeriod) => Promise<boolean | void>;
}

const QUICK_CHIP_AMOUNTS = [1000, 2000, 5000, 10000, 15000, 25000];

export const EditBudgetModal: React.FC<EditBudgetModalProps> = ({
  isOpen,
  onClose,
  category,
  allCategories = [],
  initialPeriod = 'monthly',
  onSave,
  onDelete,
}) => {
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('');
  const [period, setPeriod] = useState<BudgetPeriod>(initialPeriod);
  const [limitInput, setLimitInput] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Sync state when modal opens or category changes
  useEffect(() => {
    if (isOpen) {
      setError(null);
      setPeriod(initialPeriod);

      const catId = category ? ('categoryId' in category ? category.categoryId : category.id) : '';
      setSelectedCategoryId(catId || (allCategories[0]?.id ?? ''));

      const initialLimit = category && 'limit' in category && typeof category.limit === 'number' ? category.limit : 0;
      if (initialLimit > 0) {
        setLimitInput(String(initialLimit));
      } else {
        setLimitInput('');
      }
    }
  }, [isOpen, category, allCategories, initialPeriod]);

  // Resolve current active category info
  const activeCategory = useMemo(() => {
    if (category && ('name' in category || 'categoryName' in category)) {
      return {
        id: ('categoryId' in category ? category.categoryId : category.id) || selectedCategoryId,
        name: ('categoryName' in category ? category.categoryName : category.name) || 'Category',
        icon: ('categoryIcon' in category ? category.categoryIcon : category.icon) || 'DotsThree',
        color: ('categoryColor' in category ? category.categoryColor : category.color) || 'var(--accent)',
        spent: ('spent' in category ? category.spent : 0) || 0,
        hasBudget: ('hasBudget' in category ? category.hasBudget : false) || false,
      };
    }
    const found = allCategories.find((c) => c.id === selectedCategoryId);
    if (found) {
      return {
        id: found.id,
        name: found.name,
        icon: found.icon,
        color: found.color,
        spent: 0,
        hasBudget: false,
      };
    }
    return null;
  }, [category, allCategories, selectedCategoryId]);

  const numericLimit = useMemo(() => {
    const parsed = parseFloat(limitInput.replace(/,/g, ''));
    return isNaN(parsed) || parsed < 0 ? 0 : parsed;
  }, [limitInput]);

  // Live preview calculation against spent amount
  const livePreview = useMemo(() => {
    if (!activeCategory || numericLimit <= 0) return null;
    return calculateBudgetStatus(activeCategory.spent, numericLimit);
  }, [activeCategory, numericLimit]);

  const handleChipClick = (amount: number) => {
    hapticSelection();
    setLimitInput(String(amount));
    if (error) setError(null);
  };

  const handlePeriodChange = (newPeriod: BudgetPeriod) => {
    hapticSelection();
    setPeriod(newPeriod);
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    if (!selectedCategoryId && !activeCategory?.id) {
      setError('Select a category');
      return;
    }

    if (numericLimit <= 0) {
      setError('Enter a budget limit greater than ₹0');
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);
      const targetCatId = activeCategory?.id || selectedCategoryId;
      await onSave(targetCatId, numericLimit, period);
      hapticNotification('success');
      toast.success(
        `Budget set: ${formatINR(numericLimit, { showDecimals: false })} / ${period}`
      );
      onClose();
    } catch (err) {
      console.error('[EditBudgetModal] Failed to save budget:', err);
      setError('Failed to save budget limit.');
      hapticNotification('error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!onDelete || !activeCategory?.id) return;

    try {
      setIsDeleting(true);
      setError(null);
      await onDelete(activeCategory.id, period);
      hapticNotification('success');
      toast.info(`Budget removed for ${activeCategory.name}`);
      onClose();
    } catch (err) {
      console.error('[EditBudgetModal] Failed to remove budget:', err);
      setError('Failed to delete budget.');
      hapticNotification('error');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl flex items-center justify-center bg-[var(--accent-subtle)] text-[var(--accent)]">
            <CategoryIcon category={activeCategory?.name || activeCategory?.id} size={18} />
          </div>
          <span className="type-headline text-[var(--text-primary)]">
            {activeCategory?.hasBudget ? 'Edit Budget' : 'Set Budget'}
          </span>
        </div>
      }
      description={
        activeCategory
          ? `${period === 'monthly' ? 'Monthly' : 'Weekly'} limit for ${activeCategory.name}`
          : 'Define a spending threshold'
      }
      footer={
        <div className="flex items-center gap-2.5 w-full">
          {activeCategory?.hasBudget && onDelete && (
            <Button
              type="button"
              variant="outline"
              size="lg"
              disabled={isSubmitting || isDeleting}
              isLoading={isDeleting}
              onClick={handleDelete}
              className="text-[var(--semantic-expense)] border-[var(--semantic-expense)] hover:bg-[var(--semantic-expense-subtle)] min-h-[44px] min-w-[44px] px-3.5"
              aria-label="Delete budget"
            >
              <Trash className="w-4 h-4" />
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            size="lg"
            disabled={isSubmitting || isDeleting}
            onClick={onClose}
            className="flex-1 min-h-[44px]"
          >
            Cancel
          </Button>

          <Button
            type="button"
            variant="primary"
            size="lg"
            disabled={isSubmitting || isDeleting || numericLimit <= 0}
            isLoading={isSubmitting}
            onClick={() => handleSubmit()}
            className="flex-1 min-h-[44px]"
          >
            <Check className="w-4 h-4 mr-1.5" weight="bold" />
            Save
          </Button>
        </div>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4 pt-1 pb-2">
        {/* Category Picker (if category was not predetermined) */}
        {!category && allCategories.length > 0 && (
          <div className="space-y-1.5">
            <label
              htmlFor="budget-category-select"
              className="type-caption uppercase tracking-wider text-[var(--text-secondary)] select-none"
            >
              Category
            </label>
            <div className="grid grid-cols-3 gap-2 max-h-36 overflow-y-auto p-1 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-glass)]">
              {allCategories.map((cat) => {
                const isSelected = selectedCategoryId === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      setSelectedCategoryId(cat.id);
                    }}
                    className={`flex items-center gap-2 p-2 rounded-xl text-left type-caption font-medium min-h-[40px] transition-all border ${
                      isSelected
                        ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--accent)] font-semibold'
                        : 'border-transparent bg-[var(--bg-glass-elevated)] hover:bg-[var(--bg-glass)] text-[var(--text-primary)]'
                    }`}
                  >
                    <CategoryIcon category={cat.name} size={16} />
                    <span className="truncate">{cat.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Period Selector Tabs */}
        <div className="space-y-1.5">
          <label className="type-caption uppercase tracking-wider text-[var(--text-secondary)] select-none flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5" />
            <span>Period</span>
          </label>
          <div
            role="tablist"
            aria-label="Budget period"
            className="grid grid-cols-2 gap-2 p-1 bg-[var(--bg-glass)] rounded-xl border border-[var(--border-hairline)]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={period === 'monthly'}
              onClick={() => handlePeriodChange('monthly')}
              className={`flex items-center justify-center py-2 px-3 type-subhead font-semibold rounded-lg min-h-[44px] transition-all select-none ${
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
              onClick={() => handlePeriodChange('weekly')}
              className={`flex items-center justify-center py-2 px-3 type-subhead font-semibold rounded-lg min-h-[44px] transition-all select-none ${
                period === 'weekly'
                  ? 'bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Weekly
            </button>
          </div>
        </div>

        {/* Budget Limit Input */}
        <div>
          <Input
            label="Spending Limit (₹)"
            type="number"
            inputMode="numeric"
            step="100"
            min="1"
            placeholder="e.g. 5000"
            prefixText="₹"
            value={limitInput}
            onChange={(e) => {
              setLimitInput(e.target.value);
              if (error) setError(null);
            }}
            error={error || undefined}
            helperText={
              numericLimit > 0
                ? `${formatINR(numericLimit, { showDecimals: false })} per ${period === 'monthly' ? 'month' : 'week'}`
                : 'Enter a realistic limit'
            }
            autoFocus
            required
          />
        </div>

        {/* Quick Amount Chips */}
        <div className="space-y-1.5">
          <label className="type-caption uppercase tracking-wider text-[var(--text-secondary)] select-none">
            Quick Suggestions
          </label>
          <div className="flex flex-wrap gap-2">
            {QUICK_CHIP_AMOUNTS.map((amt) => {
              const isSelected = numericLimit === amt;
              return (
                <Chip
                  key={amt}
                  selected={isSelected}
                  onSelect={() => handleChipClick(amt)}
                  variant={isSelected ? 'primary' : 'outline'}
                  label={formatINR(amt, { showDecimals: false })}
                  className="min-h-[44px]"
                />
              );
            })}
          </div>
        </div>

        {/* Live Threshold Preview */}
        {livePreview && activeCategory && activeCategory.spent > 0 && (
          <div
            className={`p-3.5 rounded-2xl border type-footnote space-y-1.5 transition-colors ${livePreview.bgColor} ${livePreview.borderColor}`}
          >
            <div className="flex items-center justify-between font-semibold">
              <span className="flex items-center gap-1.5 text-[var(--text-primary)]">
                <TrendUp className="w-3.5 h-3.5" />
                Current Period
              </span>
              <span
                className={`px-2 py-0.5 rounded-full border type-caption font-bold ${livePreview.badgeClass}`}
              >
                {livePreview.percentage}% • {livePreview.label}
              </span>
            </div>

            <p className="text-[var(--text-secondary)] leading-relaxed">
              Spent{' '}
              <strong className="text-[var(--text-primary)] font-tabular">
                {formatINR(activeCategory.spent, { showDecimals: false })}
              </strong>{' '}
              this {period}.{' '}
              {livePreview.isOverBudget ? (
                <span className="text-[var(--semantic-expense)] font-semibold">
                  Exceeded by{' '}
                  <span className="font-tabular">
                    {formatINR(livePreview.excess, { showDecimals: false })}
                  </span>
                  !
                </span>
              ) : (
                <span>
                  Remaining:{' '}
                  <strong className="text-[var(--text-primary)] font-tabular">
                    {formatINR(livePreview.remaining, { showDecimals: false })}
                  </strong>
                  .
                </span>
              )}
            </p>
          </div>
        )}

        {/* Threshold Reference Legend */}
        <div className="p-3 bg-[var(--bg-glass)] rounded-2xl border border-[var(--border-hairline)] type-caption text-[var(--text-secondary)] space-y-1.5">
          <div className="font-semibold text-[var(--text-primary)] flex items-center gap-1">
            <WarningCircle className="w-3.5 h-3.5 text-[var(--accent)]" />
            Budget Thresholds
          </div>
          <div className="grid grid-cols-2 gap-x-2 gap-y-1 pt-0.5">
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[var(--semantic-success)]" />
              <span>&lt; 70%: Normal</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[var(--semantic-warning)]" />
              <span>70%–90%: Warning</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[var(--semantic-expense)]" />
              <span>&gt; 90%: Critical</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[var(--semantic-expense)]" />
              <span>&gt; 100%: Over Budget</span>
            </div>
          </div>
        </div>
      </form>
    </BottomSheet>
  );
};
