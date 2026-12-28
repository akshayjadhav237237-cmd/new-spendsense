import { spentAmount } from '@/core/format/spent';
import React, { useMemo } from 'react';
import { ChevronRight } from '@/ui/icons';
import { useSettings } from '../../core/data/useSettings';
import { useExpenses } from '../../core/data/useExpenses';
import { useLendings } from '../../core/data/useLendings';
import { PrivacyAmount } from './PrivacyAmount';
import { FitMoney } from '../../ui/FitMoney';
import { useMoneyText } from '../../core/privacy';
import { getMonthlyBudget } from '../budgets/monthlyBudget';
import type { SafeToSpendResult } from '../recap/types';
import { GLASS_CARD_BASE_CLASS, GLASS_CARD_INTERACTIVE_CLASS } from './homeStyles';
import { cn } from '../../ui/utils';

export interface HomeStatsProps {
  onNavigateTab?: (tab: 'home' | 'expenses' | 'lend' | 'summary' | 'chat') => void;
  safeToSpend?: SafeToSpendResult;
  onOpenRecap?: () => void;
  onSetBudget?: () => void;
  className?: string;
}

/**
 * Home summary: one gradient hero (safe to spend today + month progress)
 * and two quiet glass tiles (money to collect / money owed).
 */
export const HomeStats: React.FC<HomeStatsProps> = ({
  onNavigateTab,
  safeToSpend,
  onOpenRecap,
  onSetBudget,
  className,
}) => {
  const { getSetting, loading: settingsLoading } = useSettings();
  const money = useMoneyText();
  const { expenses } = useExpenses();
  const { summary } = useLendings();

  const monthlyBudget = getMonthlyBudget(getSetting);
  // Until settings load, keep the budget layout so the card doesn't jump for people who have one.
  const showsBudget = settingsLoading || monthlyBudget !== null;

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

  const rawPercentage = monthlyBudget !== null ? (currentMonthSpent / monthlyBudget) * 100 : 0;
  const clampedPercentage = Math.min(Math.max(rawPercentage, 0), 100);
  const isOverBudget = monthlyBudget !== null && currentMonthSpent > monthlyBudget;

  const pendingToCollect = summary?.pendingLent ?? 0;
  const pendingToPay = summary?.pendingBorrowed ?? 0;

  const dailyLimit = showsBudget ? safeToSpend : undefined;
  const heroLabel = dailyLimit ? 'Safe to spend today' : 'Spent this month';

  return (
    <div className={cn('space-y-3 relative z-10', className)}>
      <section
        aria-label="Spending overview"
        className="glass-hero relative overflow-hidden rounded-[32px] p-5"
      >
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
          <FitMoney amount={dailyLimit ? dailyLimit.safeToSpendToday : currentMonthSpent} />
        </div>
        {dailyLimit && (
          <div className="relative mt-0.5 type-footnote text-[var(--hero-foreground-soft)]">
            {monthlyBudget === null ? (
              '\u00a0'
            ) : (
              <>
                {dailyLimit.statusLabel} · {dailyLimit.daysRemainingInMonth}{' '}
                {dailyLimit.daysRemainingInMonth === 1 ? 'day' : 'days'} left
              </>
            )}
          </div>
        )}

        {showsBudget ? (
          <>
            <div
              role="progressbar"
              aria-valuenow={Math.round(clampedPercentage)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuetext={`${Math.round(rawPercentage)}% of your budget used`}
              aria-label="Monthly budget usage"
              className="relative mt-5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--hero-track)]"
            >
              <div
                style={{ width: `${clampedPercentage}%` }}
                className="h-full rounded-full bg-[var(--hero-foreground)] transition-[width] duration-200"
              />
            </div>
            <div className="relative mt-2 flex items-start justify-between gap-3 type-caption font-tabular text-[var(--hero-foreground-soft)]">
              <span>
                <PrivacyAmount amount={currentMonthSpent} /> {isOverBudget ? 'spent, over budget' : 'spent'}
              </span>
              {monthlyBudget !== null && (
                <span className="shrink-0 whitespace-nowrap">
                  of <PrivacyAmount amount={monthlyBudget} />
                </span>
              )}
            </div>
          </>
        ) : (
          onSetBudget && (
            <button
              type="button"
              onClick={onSetBudget}
              className="relative -mb-2 -ml-2 mt-1 inline-flex min-h-[44px] items-center gap-0.5 rounded-full px-2 type-footnote font-medium text-[var(--hero-foreground-soft)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--hero-foreground)]"
            >
              Set a budget
              <ChevronRight size={14} weight="regular" />
            </button>
          )
        )}
      </section>

      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => onNavigateTab?.('lend')}
          aria-label={`To collect, ${money(pendingToCollect, { showDecimals: false })}`}
          className={cn(GLASS_CARD_BASE_CLASS, GLASS_CARD_INTERACTIVE_CLASS, 'min-w-0 p-4 text-left rounded-[24px] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]')}
        >
          <span className="type-footnote text-[var(--text-secondary)]">To collect</span>
          <span className="mt-1 block type-title font-semibold font-tabular text-[var(--semantic-success)]">
            <FitMoney amount={pendingToCollect} noPeek />
          </span>
        </button>
        <button
          type="button"
          onClick={() => onNavigateTab?.('lend')}
          aria-label={`You owe, ${money(pendingToPay, { showDecimals: false })}`}
          className={cn(GLASS_CARD_BASE_CLASS, GLASS_CARD_INTERACTIVE_CLASS, 'min-w-0 p-4 text-left rounded-[24px] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]')}
        >
          <span className="type-footnote text-[var(--text-secondary)]">You owe</span>
          <span className="mt-1 block type-title font-semibold font-tabular text-[var(--text-primary)]">
            <FitMoney amount={pendingToPay} noPeek />
          </span>
        </button>
      </div>
    </div>
  );
};
