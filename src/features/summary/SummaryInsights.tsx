/**
 * SpendSense v2.2.0 - SummaryInsights (Design Reset)
 * 
 * Insights Panel:
 *  - Top spending category this month (amount + percentage of total)
 *  - % change vs last month ("You spent 12% less on Food than in October")
 *  - Total pending loans to collect
 * 
 * Liquid glass surfaces, Phosphor icons (no emojis in categories),
 * strict tokens only, concentric radii, and .font-tabular currency.
 */

import React, { useMemo } from 'react';
import {
  ChartPieSlice,
  TrendDown,
  TrendUp,
  HandCoins,
  Minus,
} from '@/ui/icons';
import { useExpenses, useLendings, isLendingSettled } from '../../core/data';
import { formatINR } from '../../core/format/currency';
import { MONTH_NAMES } from '../../core/format/date';
import { getCategoryIconComponent } from '../../ui/icons';

export const SummaryInsights: React.FC = () => {
  const { expenses, loading: expensesLoading } = useExpenses();
  const { lendings, summary: lendingSummary, loading: lendingsLoading } = useLendings();

  const insights = useMemo(() => {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();

    // 1. Current month boundaries
    const startCurrent = new Date(currentYear, currentMonth, 1, 0, 0, 0, 0).getTime();
    const endCurrent = new Date(currentYear, currentMonth + 1, 0, 23, 59, 59, 999).getTime();

    // 2. Previous month boundaries
    const startPrev = new Date(currentYear, currentMonth - 1, 1, 0, 0, 0, 0).getTime();
    const endPrev = new Date(currentYear, currentMonth, 0, 23, 59, 59, 999).getTime();

    const prevMonthName = MONTH_NAMES[new Date(startPrev).getMonth()];

    // Current month expenses
    const currentExpenses = expenses.filter((e) => e.date >= startCurrent && e.date <= endCurrent);
    const totalCurrentSpent = currentExpenses.reduce((sum, e) => sum + e.amount, 0);

    // Group current expenses by category
    const categoryTotals: Record<
      string,
      { id: string; name: string; amount: number }
    > = {};

    currentExpenses.forEach((e) => {
      const catId = e.category_id || 'other';
      if (!categoryTotals[catId]) {
        categoryTotals[catId] = {
          id: catId,
          name: e.category_name || 'Other',
          amount: 0,
        };
      }
      categoryTotals[catId].amount += e.amount;
    });

    const sortedCats = Object.values(categoryTotals).sort((a, b) => b.amount - a.amount);
    const topCat = sortedCats[0] || null;

    let topCatPercentage = 0;
    let comparisonText = '';
    let comparisonType: 'decrease' | 'increase' | 'flat' | 'new' = 'new';

    if (topCat && totalCurrentSpent > 0) {
      topCatPercentage = Math.round((topCat.amount / totalCurrentSpent) * 100);

      // Previous month spend for this same category
      const prevCatExpenses = expenses.filter(
        (e) => e.category_id === topCat.id && e.date >= startPrev && e.date <= endPrev
      );
      const prevCatSpent = prevCatExpenses.reduce((sum, e) => sum + e.amount, 0);

      if (prevCatSpent > 0) {
        const diff = topCat.amount - prevCatSpent;
        const pct = Math.round((Math.abs(diff) / prevCatSpent) * 100);

        if (diff < 0) {
          comparisonType = 'decrease';
          comparisonText = `You spent ${pct}% less on ${topCat.name} than in ${prevMonthName}.`;
        } else if (diff > 0) {
          comparisonType = 'increase';
          comparisonText = `You spent ${pct}% more on ${topCat.name} than in ${prevMonthName}.`;
        } else {
          comparisonType = 'flat';
          comparisonText = `Your ${topCat.name} spending is identical to ${prevMonthName}.`;
        }
      } else {
        comparisonType = 'new';
        comparisonText = `You spent ${formatINR(topCat.amount, { showDecimals: false })} on ${topCat.name} (first active month).`;
      }
    }

    // Pending loans to collect
    let pendingToCollect = 0;
    let pendingLoansCount = 0;

    if (lendingSummary && typeof lendingSummary.pendingLent === 'number') {
      pendingToCollect = lendingSummary.pendingLent;
      pendingLoansCount = lendings.filter(
        (l) => l.type === 'lent' && !isLendingSettled(l)
      ).length;
    } else {
      const activeLents = lendings.filter((l) => l.type === 'lent' && !isLendingSettled(l));
      pendingLoansCount = activeLents.length;
      pendingToCollect = activeLents.reduce((sum, l) => {
        const remaining = l.remaining_amount ?? Math.max(0, l.amount - (l.total_paid || 0));
        return sum + remaining;
      }, 0);
    }

    return {
      topCat,
      topCatPercentage,
      totalCurrentSpent,
      comparisonText,
      comparisonType,
      pendingToCollect,
      pendingLoansCount,
    };
  }, [expenses, lendings, lendingSummary]);

  const isLoading = expensesLoading || lendingsLoading;

  return (
    <div className="surface-glass-card rounded-[24px] p-4 space-y-3.5 shadow-sm">
      {/* Header */}
      <div className="flex items-center justify-between relative z-10">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-[12px] bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shadow-xs">
            <ChartPieSlice size={20} weight="regular" />
          </div>
          <span className="type-headline text-foreground">
            Key Insights
          </span>
        </div>
        <span className="type-caption text-muted-foreground font-medium">This Month</span>
      </div>

      {isLoading ? (
        <div className="space-y-2 py-2">
          <div className="h-4 bg-muted/50 rounded-[8px] w-3/4 animate-pulse" />
          <div className="h-4 bg-muted/50 rounded-[8px] w-5/6 animate-pulse" />
          <div className="h-4 bg-muted/50 rounded-[8px] w-2/3 animate-pulse" />
        </div>
      ) : (
        <div className="space-y-2.5 relative z-10">
          {/* Insight 1: Top Category */}
          {insights.topCat ? (
            (() => {
              const TopCatIcon = getCategoryIconComponent(insights.topCat.name);
              return (
                <div className="flex items-start gap-3 p-3 rounded-[16px] surface-glass border border-border/80">
                  <div className="w-8 h-8 rounded-[12px] bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0 shadow-xs">
                    <TopCatIcon size={16} weight="regular" />
                  </div>
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="type-caption text-muted-foreground font-medium">
                        Top Spending Category
                      </span>
                      <span className="type-caption font-semibold font-tabular text-primary px-2 py-0.5 rounded-[12px] bg-primary/10 border border-primary/20">
                        {insights.topCatPercentage}% of total
                      </span>
                    </div>
                    <div className="type-subhead text-foreground flex items-center gap-1.5 flex-wrap">
                      <span className="font-semibold">{insights.topCat.name}</span>
                      <span className="text-muted-foreground">&bull;</span>
                      <span className="font-bold font-tabular text-foreground">
                        {formatINR(insights.topCat.amount, { showDecimals: false })}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })()
          ) : (
            <div className="flex items-start gap-3 p-3 rounded-[16px] surface-glass border border-border/80">
              <div className="w-8 h-8 rounded-[12px] bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
                <ChartPieSlice size={16} weight="regular" />
              </div>
              <div className="flex-1 min-w-0">
                <span className="type-caption text-muted-foreground block mb-0.5 font-medium">
                  Monthly Expenses
                </span>
                <p className="type-subhead text-foreground font-medium leading-snug">
                  No expenses logged for this month yet. Add expenses to track category spending.
                </p>
              </div>
            </div>
          )}

          {/* Insight 2: % change vs last month */}
          {insights.comparisonText && (
            <div className="flex items-start gap-3 p-3 rounded-[16px] surface-glass border border-border/80">
              <div
                className={`w-8 h-8 rounded-[12px] flex items-center justify-center shrink-0 shadow-xs ${
                  insights.comparisonType === 'decrease'
                    ? 'bg-accent/10 text-accent border border-accent/20'
                    : insights.comparisonType === 'increase'
                    ? 'bg-destructive/10 text-destructive border border-destructive/20'
                    : 'bg-muted text-muted-foreground border border-border'
                }`}
              >
                {insights.comparisonType === 'decrease' ? (
                  <TrendDown size={16} weight="bold" />
                ) : insights.comparisonType === 'increase' ? (
                  <TrendUp size={16} weight="bold" />
                ) : (
                  <Minus size={16} weight="bold" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <span className="type-caption text-muted-foreground block mb-0.5 font-medium">
                  Monthly Category Shift
                </span>
                <p className="type-subhead text-foreground font-medium leading-snug">
                  {insights.comparisonText}
                </p>
              </div>
            </div>
          )}

          {/* Insight 3: Pending loans to collect */}
          <div className="flex items-start gap-3 p-3 rounded-[16px] surface-glass border border-border/80">
            <div className="w-8 h-8 rounded-[12px] bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0 shadow-xs">
              <HandCoins size={16} weight="regular" />
            </div>
            <div className="flex-1 min-w-0">
              <span className="type-caption text-muted-foreground block mb-0.5 font-medium">
                Pending Loans to Recover
              </span>
              <p className="type-subhead text-foreground font-medium leading-snug">
                You have{' '}
                <strong className="text-foreground font-bold font-tabular">
                  {insights.pendingLoansCount} pending{' '}
                  {insights.pendingLoansCount === 1 ? 'loan' : 'loans'}
                </strong>{' '}
                with a total of{' '}
                <strong className="text-primary font-bold font-tabular">
                  {formatINR(insights.pendingToCollect, { showDecimals: false })}
                </strong>{' '}
                remaining to be collected.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
