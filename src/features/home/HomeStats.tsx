import React, { useMemo } from 'react';
import { Receipt, HandCoins, Warning, ArrowUpRight } from '@/ui/icons';
import { useSettings } from '../../core/data/useSettings';
import { useExpenses } from '../../core/data/useExpenses';
import { useLendings } from '../../core/data/useLendings';
import { isLendingSettled } from '../../core/data';
import { PrivacyAmount } from './PrivacyAmount';
import {
  GLASS_CARD_BASE_CLASS,
  GLASS_CARD_INTERACTIVE_CLASS,
  GLASS_INNER_HIGHLIGHT_STYLE,
} from './homeStyles';
import { cn } from '../../ui/utils';

export interface HomeStatsProps {
  onNavigateTab?: (tab: 'home' | 'expenses' | 'lend' | 'summary' | 'chat') => void;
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

export const HomeStats: React.FC<HomeStatsProps> = ({ onNavigateTab, className }) => {
  const { getSetting } = useSettings();
  const { expenses } = useExpenses();
  const { lendings, summary } = useLendings();

  // Monthly budget from settings (default 25000 if not set)
  const budgetRaw = getSetting('monthly_budget') || getSetting('budget');
  const monthlyBudget = budgetRaw ? Math.max(0, Number(budgetRaw) || 25000) : 25000;

  // Current month's spent total & transaction count
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();

  const { currentMonthSpent, transactionCount } = useMemo(() => {
    let spent = 0;
    let count = 0;
    expenses.forEach((e) => {
      const d = new Date(e.date);
      if (d.getFullYear() === currentYear && d.getMonth() === currentMonth) {
        spent += e.amount;
        count++;
      }
    });
    return { currentMonthSpent: spent, transactionCount: count };
  }, [expenses, currentYear, currentMonth]);

  // Budget calculations
  const rawPercentage = monthlyBudget > 0 ? (currentMonthSpent / monthlyBudget) * 100 : 0;
  const budgetPercent = Math.round(rawPercentage);
  const clampedPercentage = Math.min(Math.max(rawPercentage, 0), 100);
  const isOverBudget = monthlyBudget > 0 && currentMonthSpent > monthlyBudget;

  // Budget Bar Fluid Fill styling:
  // <70% emerald, 70-90% amber, >90% rose with specular glow
  const budgetBarStyle = useMemo(() => getBudgetBarStyle(budgetPercent), [budgetPercent]);

  // Active loans count (lent and not settled)
  const activeLoansCount = useMemo(() => {
    return lendings.filter((l) => l.type === 'lent' && !isLendingSettled(l)).length;
  }, [lendings]);

  // Pending to collect from lendings summary
  const pendingToCollect = summary?.pendingLent ?? 0;

  return (
    <div className={cn('space-y-4 relative z-10', className)}>
      {/* 1. Monthly Budget Card (flat surface) */}
      <div
        className={cn(GLASS_CARD_BASE_CLASS, 'p-4')}
        style={GLASS_INNER_HIGHLIGHT_STYLE as any}
      >
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mb-2.5 min-w-0">
          <span className="type-caption font-semibold text-[var(--text-secondary)]">
            Monthly Budget Allowance
          </span>
          <span className="type-caption font-semibold font-tabular text-[var(--text-primary)] inline-flex flex-wrap items-center gap-x-1 gap-y-0.5 max-w-full min-w-0 break-all">
            <PrivacyAmount amount={currentMonthSpent} countUp />
            <span className="text-[var(--text-tertiary)]">/</span>
            <PrivacyAmount amount={monthlyBudget} />
            <span
              className={cn(
                'ml-1 font-semibold type-caption',
                budgetBarStyle.accentText
              )}
            >
              ({budgetPercent}%)
            </span>
          </span>
        </div>

        {/* Custom Progress Bar */}
        <div
          role="progressbar"
          aria-valuenow={currentMonthSpent}
          aria-valuemin={0}
          aria-valuemax={monthlyBudget}
          aria-label="Monthly budget usage"
          className="w-full h-3 bg-[var(--bg-base)] rounded-full overflow-hidden border border-[var(--border-hairline)] relative"
        >
          <div
            style={{ width: `${clampedPercentage}%` }}
            className={cn(
              'h-full rounded-full relative transition-[width] duration-200',
              budgetBarStyle.bgGradient
            )}
          />
        </div>

        {/* Over-Budget Warning Banner */}
        {isOverBudget && (
          <div
            className="mt-3 flex items-center gap-2 p-2.5 rounded-[12px] bg-[var(--semantic-expense-bg)] border border-[var(--semantic-expense-border)] text-[var(--semantic-expense)] type-caption font-medium"
          >
            <Warning size={16} weight="regular" className="shrink-0" />
            <span>
              Over budget by{' '}
              <strong className="font-semibold font-tabular">
                <PrivacyAmount
                  amount={currentMonthSpent - monthlyBudget}
                  countUp
                />
              </strong>{' '}
              ({budgetPercent}%) &bull; Consider reducing non-essential expenses
            </span>
          </div>
        )}
      </div>

      {/* 2. Stat Cards: Spent This Month & Pending to Collect */}
      <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
        {/* Spent This Month Card */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => onNavigateTab?.('expenses')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onNavigateTab?.('expenses');
            }
          }}
          className={cn(
            GLASS_CARD_BASE_CLASS,
            GLASS_CARD_INTERACTIVE_CLASS,
            'p-4 group min-w-0'
          )}
          style={GLASS_INNER_HIGHLIGHT_STYLE as any}
        >
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="w-9 h-9 rounded-[12px] bg-[var(--semantic-expense-bg)] text-[var(--semantic-expense)] border border-[var(--semantic-expense-border)] flex items-center justify-center shrink-0">
              <Receipt size={18} weight="regular" />
            </div>
            <ArrowUpRight size={16} weight="regular" className="text-[var(--text-tertiary)] group-hover:text-[var(--text-primary)] transition-colors shrink-0" />
          </div>

          <div className="mt-3 min-w-0">
            <div className="type-footnote font-medium text-[var(--text-secondary)] leading-tight">
              Spent This Month
            </div>
            <div className="mt-1 type-title font-semibold tracking-tight text-[var(--text-primary)] font-tabular break-all min-w-0">
              <PrivacyAmount amount={currentMonthSpent} countUp />
            </div>
            <div className="mt-0.5 type-caption text-[var(--text-tertiary)]">
              {transactionCount} {transactionCount === 1 ? 'logged expense' : 'logged expenses'}
            </div>
          </div>
          <span className="sr-only"> — Tap to navigate to expenses tab.</span>
        </div>

        {/* Total Owed / Pending to Collect Card */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => onNavigateTab?.('lend')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onNavigateTab?.('lend');
            }
          }}
          className={cn(
            GLASS_CARD_BASE_CLASS,
            GLASS_CARD_INTERACTIVE_CLASS,
            'p-4 group min-w-0'
          )}
          style={GLASS_INNER_HIGHLIGHT_STYLE as any}
        >
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="w-9 h-9 rounded-[12px] bg-[var(--accent-subtle)] text-[var(--accent)] border border-[var(--border-hairline)] flex items-center justify-center shrink-0">
              <HandCoins size={18} weight="regular" />
            </div>
            <ArrowUpRight size={16} weight="regular" className="text-[var(--text-tertiary)] group-hover:text-[var(--text-primary)] transition-colors shrink-0" />
          </div>

          <div className="mt-3 min-w-0">
            <div className="type-footnote font-medium text-[var(--text-secondary)] leading-tight">
              Pending to Collect
            </div>
            <div className="mt-1 type-title font-semibold tracking-tight text-[var(--text-primary)] font-tabular break-all min-w-0">
              <PrivacyAmount amount={pendingToCollect} countUp />
            </div>
            <div className="mt-0.5 type-caption text-[var(--text-tertiary)]">
              {activeLoansCount} active {activeLoansCount === 1 ? 'peer loan' : 'peer loans'}
            </div>
          </div>
          <span className="sr-only"> — Tap to navigate to lending tab.</span>
        </div>
      </div>
    </div>
  );
};
