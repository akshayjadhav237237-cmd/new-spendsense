import { spentAmount } from '@/core/format/spent';
import React, { useMemo } from 'react';
import { ChevronRight } from '@/ui/icons';
import { useSettings } from '../../core/data/useSettings';
import { useExpenses } from '../../core/data/useExpenses';
import { useLendings } from '../../core/data/useLendings';
import { PrivacyAmount } from './PrivacyAmount';
import type { SafeToSpendResult } from '../recap/types';
import { GLASS_CARD_BASE_CLASS, GLASS_CARD_INTERACTIVE_CLASS } from './homeStyles';
import { cn } from '../../ui/utils';

export interface HomeStatsProps {
  onNavigateTab?: (tab: 'home' | 'expenses' | 'lend' | 'summary' | 'chat') => void;
  safeToSpend?: SafeToSpendResult;
  onOpenRecap?: () => void;
  className?: string;
}

export function getBudgetBarStyle(budgetPercent: number) {
  if (budgetPercent > 90) {
    return {
      bgGradient: 'bg-[var(--semantic-expense)]',
      accentText: 'text-[var(--semantic-expense)]',
    };
  }
  if (budgetPercent >= 70) {
    return {
      bgGradient: 'bg-[var(--semantic-warning)]',
      accentText: 'text-[var(--semantic-warning)]',
    };
  }
  return {
    bgGradient: 'bg-[var(--semantic-success)]',
    accentText: 'text-[var(--semantic-success)]',
  };
}

/**
 * Home summary: one gradient hero (safe to spend today + month progress)
 * and two quiet glass tiles (money to collect / money owed).
 */
export const HomeStats: React.FC<HomeStatsProps> = ({
  onNavigateTab,
  safeToSpend,
  onOpenRecap,
  className,
}) => {
  const { getSetting } = useSettings();
  const { expenses } = useExpenses();
  const { summary } = useLendings();

  const budgetRaw = getSetting('monthly_budget') || getSetting('budget');
  const monthlyBudget = budgetRaw ? Math.max(0, Number(budgetRaw) || 25000) : 25000;

  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();

  const currentMonthSpent = useMemo(() => {
    let spent = 0;
    expenses.forEach((e) => {
      const d = new Date(e.date);
      if (d.getFullYear() === currentYear && d.getMonth() === currentMonth) spent += spentAmount(e);
    });
    return spent;
  }, [expenses, currentYear, currentMonth]);

  const rawPercentage = monthlyBudget > 0 ? (currentMonthSpent / monthlyBudget) * 100 : 0;
  const clampedPercentage = Math.min(Math.max(rawPercentage, 0), 100);
  const isOverBudget = monthlyBudget > 0 && currentMonthSpent > monthlyBudget;

  const pendingToCollect = summary?.pendingLent ?? 0;
  const pendingToPay = summary?.pendingBorrowed ?? 0;

  const heroLabel = safeToSpend ? 'Safe to spend today' : 'Spent this month';

  return (
    <div className={cn('space-y-3 relative z-10', className)}>
      <section
        aria-label="Spending overview"
        className="glass-hero relative overflow-hidden rounded-[32px] p-5"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -top-14 h-44 w-44 rounded-full bg-[var(--hero-track)] blur-2xl"
        />
        <div className="relative flex items-center justify-between gap-2">
          <span className="type-footnote font-medium text-[var(--hero-foreground-soft)]">
            {heroLabel}
          </span>
          {onOpenRecap && (
            <button
              type="button"
              onClick={onOpenRecap}
              aria-label="Open weekly recap"
              className="-my-2.5 -mr-2 inline-flex min-h-[44px] items-center gap-0.5 rounded-full px-2 type-footnote font-medium text-[var(--hero-foreground-soft)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--hero-foreground)]"
            >
              Weekly recap
              <ChevronRight size={14} weight="regular" />
            </button>
          )}
        </div>

        <div className="relative mt-1 type-large-title font-tabular text-[var(--hero-foreground)]">
          <PrivacyAmount amount={safeToSpend ? safeToSpend.safeToSpendToday : currentMonthSpent} countUp />
        </div>
        {safeToSpend && (
          <div className="relative mt-0.5 type-footnote text-[var(--hero-foreground-soft)]">
            {safeToSpend.statusLabel} · {safeToSpend.daysRemainingInMonth}{' '}
            {safeToSpend.daysRemainingInMonth === 1 ? 'day' : 'days'} left
          </div>
        )}

        <div
          role="progressbar"
          aria-valuenow={currentMonthSpent}
          aria-valuemin={0}
          aria-valuemax={monthlyBudget}
          aria-label="Monthly budget usage"
          className="relative mt-5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--hero-track)]"
        >
          <div
            style={{ width: `${clampedPercentage}%` }}
            className="h-full rounded-full bg-[var(--hero-foreground)] transition-[width] duration-200"
          />
        </div>
        <div className="relative mt-2 flex items-center justify-between gap-3 type-caption font-tabular text-[var(--hero-foreground-soft)]">
          <span>
            <PrivacyAmount amount={currentMonthSpent} /> {isOverBudget ? 'spent, over budget' : 'spent'}
          </span>
          <span>
            of <PrivacyAmount amount={monthlyBudget} />
          </span>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => onNavigateTab?.('lend')}
          aria-label="To collect"
          className={cn(GLASS_CARD_BASE_CLASS, GLASS_CARD_INTERACTIVE_CLASS, 'min-w-0 p-4 text-left rounded-[24px] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]')}
        >
          <span className="type-footnote text-[var(--text-secondary)]">To collect</span>
          <span className="mt-1 block truncate type-title font-semibold font-tabular text-[var(--semantic-success)]">
            <PrivacyAmount amount={pendingToCollect} />
          </span>
        </button>
        <button
          type="button"
          onClick={() => onNavigateTab?.('lend')}
          aria-label="You owe"
          className={cn(GLASS_CARD_BASE_CLASS, GLASS_CARD_INTERACTIVE_CLASS, 'min-w-0 p-4 text-left rounded-[24px] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]')}
        >
          <span className="type-footnote text-[var(--text-secondary)]">You owe</span>
          <span className="mt-1 block truncate type-title font-semibold font-tabular text-[var(--text-primary)]">
            <PrivacyAmount amount={pendingToPay} />
          </span>
        </button>
      </div>
    </div>
  );
};
