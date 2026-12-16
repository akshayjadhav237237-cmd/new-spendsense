/**
 * SpendSense v2.2.0 - SummaryStats (Design Reset)
 * 
 * Period selector ("This Month", "Last Month", "Year 2026")
 * Liquid Glass 2×2 metric grid:
 *  1. Total Spent with animated MoM trend arrow
 *  2. Total Lent with subtle primary accent
 *  3. Recovered with subtle accent indicator
 *  4. Still Owed with neutral indicator
 * 
 * Strict tokens only, Phosphor icons, concentric radii, 7-step type scale, .font-tabular.
 */

import React, { useMemo } from 'react';
import {
  TrendDown,
  TrendUp,
  Minus,
  CreditCard,
  HandCoins,
  CheckCircle,
  Clock,
} from '@/ui/icons';
import { useExpenses, useLendings, usePayments, isLendingSettled } from '../../core/data';
import { formatINR } from '../../core/format/currency';
import { getPeriodDateRange } from './dateUtils';
import type { SummaryPeriod } from './types';

export interface SummaryStatsProps {
  period: SummaryPeriod;
  onPeriodChange: (period: SummaryPeriod) => void;
}

export const SummaryStats: React.FC<SummaryStatsProps> = ({
  period,
  onPeriodChange,
}) => {
  const { expenses, loading: expensesLoading } = useExpenses();
  const { lendings, summary: lendingSummary, loading: lendingsLoading } = useLendings();
  const { payments, loading: paymentsLoading } = usePayments();

  const isLoading = expensesLoading || lendingsLoading || paymentsLoading;
  const dateRange = useMemo(() => getPeriodDateRange(period), [period]);

  // 1. Total Spent in selected period & previous period
  const { totalSpent, trend } = useMemo(() => {
    let spent = 0;
    let prev = 0;

    expenses.forEach((e) => {
      if (e.date >= dateRange.startDate && e.date <= dateRange.endDate) {
        spent += e.amount;
      } else if (e.date >= dateRange.prevStartDate && e.date <= dateRange.prevEndDate) {
        prev += e.amount;
      }
    });

    let trendObj: {
      direction: 'up' | 'down' | 'flat' | 'new';
      pct: number;
      label: string;
    };

    if (prev > 0) {
      const diff = spent - prev;
      const pct = Math.round((Math.abs(diff) / prev) * 100);
      if (diff > 0) {
        trendObj = {
          direction: 'up',
          pct,
          label: `${pct}% more than ${dateRange.prevLabel}`,
        };
      } else if (diff < 0) {
        trendObj = {
          direction: 'down',
          pct,
          label: `${pct}% less than ${dateRange.prevLabel}`,
        };
      } else {
        trendObj = {
          direction: 'flat',
          pct: 0,
          label: `Same as ${dateRange.prevLabel}`,
        };
      }
    } else {
      trendObj = {
        direction: 'new',
        pct: 0,
        label: dateRange.label,
      };
    }

    return { totalSpent: spent, prevSpent: prev, trend: trendObj };
  }, [expenses, dateRange]);

  // 2. Total Lent in selected period
  const totalLent = useMemo(() => {
    return lendings
      .filter(
        (l) =>
          l.type === 'lent' &&
          l.created_at >= dateRange.startDate &&
          l.created_at <= dateRange.endDate
      )
      .reduce((sum, l) => sum + l.amount, 0);
  }, [lendings, dateRange]);

  // 3. Recovered (Payments received for loans lent during selected period)
  const recovered = useMemo(() => {
    const lentIds = new Set(lendings.filter((l) => l.type === 'lent').map((l) => l.id));
    return payments
      .filter(
        (p) =>
          lentIds.has(p.lending_id) &&
          p.payment_date >= dateRange.startDate &&
          p.payment_date <= dateRange.endDate
      )
      .reduce((sum, p) => sum + p.amount, 0);
  }, [lendings, payments, dateRange]);

  // 4. Still Owed (All time pending loans lent)
  const stillOwed = useMemo(() => {
    if (lendingSummary && typeof lendingSummary.pendingLent === 'number') {
      return lendingSummary.pendingLent;
    }
    return lendings
      .filter((l) => l.type === 'lent' && !isLendingSettled(l))
      .reduce((sum, l) => {
        const remaining = l.remaining_amount ?? Math.max(0, l.amount - (l.total_paid || 0));
        return sum + remaining;
      }, 0);
  }, [lendingSummary, lendings]);

  return (
    <div className="space-y-4">
      {/* Period Selector Tabs - Min 44px touch targets, concentric control radii */}
      <div
        role="tablist"
        aria-label="Summary time periods"
        className="flex p-1 rounded-[16px] surface-glass border border-border shadow-xs"
      >
        <button
          type="button"
          role="tab"
          id="tab-this-month"
          aria-selected={period === 'this-month'}
          onClick={() => onPeriodChange('this-month')}
          className={`flex-1 min-h-[44px] px-3 flex items-center justify-center type-footnote font-semibold rounded-[12px] transition-all duration-200 select-none ${
            period === 'this-month'
              ? 'bg-primary text-primary-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/30'
          }`}
        >
          This Month
        </button>
        <button
          type="button"
          role="tab"
          id="tab-last-month"
          aria-selected={period === 'last-month'}
          onClick={() => onPeriodChange('last-month')}
          className={`flex-1 min-h-[44px] px-3 flex items-center justify-center type-footnote font-semibold rounded-[12px] transition-all duration-200 select-none ${
            period === 'last-month'
              ? 'bg-primary text-primary-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/30'
          }`}
        >
          Last Month
        </button>
        <button
          type="button"
          role="tab"
          id="tab-year-2026"
          aria-selected={period === 'year-2026'}
          onClick={() => onPeriodChange('year-2026')}
          className={`flex-1 min-h-[44px] px-3 flex items-center justify-center type-footnote font-semibold rounded-[12px] transition-all duration-200 select-none ${
            period === 'year-2026'
              ? 'bg-primary text-primary-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/30'
          }`}
        >
          Year 2026
        </button>
      </div>

      {/* 2×2 Metric Grid - Concentric radii card 24px, inner 16px, control 12px */}
      <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
        {/* Card 1: Total Spent with Animated MoM Trend Arrow */}
        <div className="surface-glass-card rounded-[24px] p-4 flex flex-col justify-between space-y-3 group shadow-sm min-w-0">
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground relative z-10 min-w-0">
            <span className="type-caption text-muted-foreground font-medium truncate">Total Spent</span>
            <div className="w-8 h-8 shrink-0 rounded-[12px] bg-destructive/10 text-destructive border border-destructive/20 flex items-center justify-center">
              <CreditCard size={20} weight="regular" />
            </div>
          </div>

          <div className="type-title text-foreground relative z-10 font-tabular font-bold break-all min-w-0">
            {isLoading ? (
              <span className="inline-block w-20 h-6 bg-muted/60 rounded-[8px]" />
            ) : (
              formatINR(totalSpent, { showDecimals: false })
            )}
          </div>

          {/* Month-over-month trend arrow */}
          <div className="relative z-10 pt-0.5 min-w-0">
            <div className="min-w-0">
              {trend.direction === 'up' && (
                <div
                  className="inline-flex items-start gap-1.5 px-2 py-0.5 rounded-[12px] bg-destructive/10 border border-destructive/20 text-destructive type-caption font-medium max-w-full"
                  aria-label={`Spending increased: ${trend.label}`}
                >
                  <TrendUp size={16} weight="regular" className="shrink-0 mt-0.5" />
                  <span className="break-words leading-snug">{trend.label}</span>
                </div>
              )}
              {trend.direction === 'down' && (
                <div
                  className="inline-flex items-start gap-1.5 px-2 py-0.5 rounded-[12px] bg-accent/10 border border-accent/20 text-accent type-caption font-medium max-w-full"
                  aria-label={`Spending decreased: ${trend.label}`}
                >
                  <TrendDown size={16} weight="regular" className="shrink-0 mt-0.5" />
                  <span className="break-words leading-snug">{trend.label}</span>
                </div>
              )}
              {trend.direction === 'flat' && (
                <div className="inline-flex items-start gap-1.5 px-2 py-0.5 rounded-[12px] bg-muted/50 border border-border text-muted-foreground type-caption font-medium max-w-full">
                  <Minus size={16} weight="regular" className="shrink-0 mt-0.5" />
                  <span className="break-words leading-snug">{trend.label}</span>
                </div>
              )}
              {trend.direction === 'new' && (
                <div className="inline-flex items-start gap-1 px-2 py-0.5 rounded-[12px] bg-muted/50 border border-border text-muted-foreground type-caption font-medium max-w-full">
                  <span className="break-words leading-snug">{trend.label}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Card 2: Total Lent */}
        <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[24px] p-4 flex flex-col justify-between space-y-3 group min-w-0">
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground min-w-0">
            <span className="type-caption text-muted-foreground font-medium truncate">Total Lent</span>
            <div className="w-8 h-8 shrink-0 rounded-[12px] bg-primary/10 text-primary border border-primary/20 flex items-center justify-center">
              <HandCoins size={16} weight="regular" />
            </div>
          </div>

          <div className="type-title text-foreground font-tabular font-bold break-all min-w-0">
            {isLoading ? (
              <span className="inline-block w-20 h-6 bg-muted/60 rounded-[8px]" />
            ) : (
              formatINR(totalLent, { showDecimals: false })
            )}
          </div>

          <div className="pt-0.5 min-w-0">
            <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[12px] bg-primary/10 border border-primary/20 text-primary type-caption font-medium max-w-full">
              <span className="break-words leading-snug">Lent in {dateRange.label}</span>
            </div>
          </div>
        </div>

        {/* Card 3: Recovered */}
        <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[24px] p-4 flex flex-col justify-between space-y-3 group min-w-0">
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground min-w-0">
            <span className="type-caption text-muted-foreground font-medium truncate">Recovered</span>
            <div className="w-8 h-8 shrink-0 rounded-[12px] bg-accent/10 text-accent border border-accent/20 flex items-center justify-center">
              <CheckCircle size={16} weight="regular" />
            </div>
          </div>

          <div className="type-title text-foreground font-tabular font-bold break-all min-w-0">
            {isLoading ? (
              <span className="inline-block w-20 h-6 bg-muted/60 rounded-[8px]" />
            ) : (
              formatINR(recovered, { showDecimals: false })
            )}
          </div>

          <div className="pt-0.5 min-w-0">
            <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[12px] bg-accent/10 border border-accent/20 text-accent type-caption font-medium max-w-full">
              <span className="break-words leading-snug">
                {totalLent > 0
                  ? `${Math.round((recovered / totalLent) * 100)}% returned`
                  : 'Settled payments'}
              </span>
            </div>
          </div>
        </div>

        {/* Card 4: Still Owed */}
        <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[24px] p-4 flex flex-col justify-between space-y-3 group min-w-0">
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground min-w-0">
            <span className="type-caption text-muted-foreground font-medium truncate">Outstanding</span>
            <div className="w-8 h-8 shrink-0 rounded-[12px] bg-muted text-muted-foreground border border-border flex items-center justify-center">
              <Clock size={16} weight="regular" />
            </div>
          </div>

          <div className="type-title text-foreground font-tabular font-bold break-all min-w-0">
            {isLoading ? (
              <span className="inline-block w-20 h-6 bg-muted/60 rounded-[8px]" />
            ) : (
              formatINR(stillOwed, { showDecimals: false })
            )}
          </div>

          <div className="pt-0.5 min-w-0">
            <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[12px] bg-muted border border-border text-muted-foreground type-caption font-medium max-w-full">
              <span className="break-words leading-snug">All time pending</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
