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
import { ChartPieSlice, TrendDown, TrendUp, Minus } from '@/ui/icons';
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

        const nowStr = formatINR(topCat.amount, { showDecimals: false });
        const prevStr = formatINR(prevCatSpent, { showDecimals: false });
        if (pct > 150 || prevCatSpent < 500) {
          // Percentages get silly when last month was tiny. Show amounts instead.
          comparisonType = diff < 0 ? 'decrease' : diff > 0 ? 'increase' : 'flat';
          comparisonText =
            diff === 0
              ? `Same as ${prevMonthName} on ${topCat.name}.`
              : `${nowStr} on ${topCat.name} this month, ${diff > 0 ? 'up' : 'down'} from ${prevStr} in ${prevMonthName}.`;
        } else if (diff < 0) {
          comparisonType = 'decrease';
          comparisonText = `You spent ${pct}% less on ${topCat.name} than in ${prevMonthName}.`;
        } else if (diff > 0) {
          comparisonType = 'increase';
          comparisonText = `You spent ${pct}% more on ${topCat.name} than in ${prevMonthName}.`;
        } else {
          comparisonType = 'flat';
          comparisonText = `Same as ${prevMonthName} on ${topCat.name}.`;
        }
      } else {
        comparisonType = 'new';
        comparisonText = `You spent ${formatINR(topCat.amount, { showDecimals: false })} on ${topCat.name} so far. Nothing here last month.`;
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

  if (isLoading) {
    return <div className="glass-flat rounded-[24px] h-[120px] animate-pulse" aria-hidden="true" />;
  }

  const TopCatIcon = insights.topCat ? getCategoryIconComponent(insights.topCat.name) : ChartPieSlice;
  const ShiftIcon =
    insights.comparisonType === 'decrease' ? TrendDown : insights.comparisonType === 'increase' ? TrendUp : Minus;
  const shiftTone =
    insights.comparisonType === 'decrease'
      ? 'text-[var(--semantic-success-fg)]'
      : insights.comparisonType === 'increase'
        ? 'text-[var(--semantic-expense-fg)]'
        : 'text-muted-foreground';

  return (
    <div className="glass-flat rounded-[24px] divide-y divide-[var(--glass-border)]">
      <div className="flex items-center gap-3 px-4 py-3.5 min-h-[56px]">
        <div className="w-10 h-10 rounded-full bg-[var(--accent-subtle)] text-primary flex items-center justify-center shrink-0">
          <TopCatIcon size={20} weight="regular" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="type-caption text-muted-foreground">Top category</p>
          <p className="type-subhead text-foreground font-semibold truncate">
            {insights.topCat ? insights.topCat.name : 'No expenses yet'}
          </p>
        </div>
        {insights.topCat && (
          <div className="text-right shrink-0">
            <p className="type-subhead font-semibold font-tabular text-foreground">
              {formatINR(insights.topCat.amount, { showDecimals: false })}
            </p>
            <p className="type-caption text-muted-foreground font-tabular">{insights.topCatPercentage}%</p>
          </div>
        )}
      </div>

      {insights.comparisonText && (
        <div className="flex items-center gap-3 px-4 py-3.5 min-h-[56px]">
          <div className={`w-10 h-10 rounded-full bg-[var(--accent-subtle)] flex items-center justify-center shrink-0 ${shiftTone}`}>
            <ShiftIcon size={20} weight="bold" />
          </div>
          <p className="type-footnote text-foreground flex-1 min-w-0 break-words">{insights.comparisonText}</p>
        </div>
      )}
    </div>
  );
};
