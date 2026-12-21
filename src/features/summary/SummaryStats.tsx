/**
 * SpendSense v2.2.0 - SummaryStats (Design Reset)
 * 
 * Period selector (this month, last month, this year)
 * Liquid Glass 2×2 metric grid:
 *  1. Total Spent with animated MoM trend arrow
 *  2. Total Lent with subtle primary accent
 *  3. Recovered with subtle accent indicator
 *  4. Still Owed with neutral indicator
 * 
 * Strict tokens only, Phosphor icons, concentric radii, 7-step type scale, .font-tabular.
 */

import { spentAmount } from '@/core/format/spent';
import React, { useMemo } from 'react';
import { TrendDown, TrendUp, Minus } from '@/ui/icons';
import { useExpenses, useLendings, usePayments, isLendingSettled } from '../../core/data';
import { formatINR } from '../../core/format/currency';
import { getPeriodDateRange } from './dateUtils';
import { MONTH_NAMES } from '../../core/format/date';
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
        spent += spentAmount(e);
      } else if (e.date >= dateRange.prevStartDate && e.date <= dateRange.prevEndDate) {
        prev += spentAmount(e);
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
      if (pct > 150) {
        // "794% more" means nothing to anyone; show the amounts instead.
        trendObj = {
          direction: diff > 0 ? 'up' : 'down',
          pct,
          label: `${diff > 0 ? 'Up' : 'Down'} from ${formatINR(prev, { showDecimals: false })} in ${dateRange.prevLabel}`,
        };
      } else if (diff > 0) {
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

  const periods: { id: SummaryPeriod; tabId: string; label: string }[] = [
    { id: 'this-month', tabId: 'tab-this-month', label: 'This month' },
    { id: 'last-month', tabId: 'tab-last-month', label: 'Last month' },
    { id: 'this-year', tabId: 'tab-this-year', label: String(new Date().getFullYear()) },
  ];

 const heroLabel = useMemo(() => {
    const d = new Date(dateRange.startDate);
    return period === 'this-year' ? String(d.getFullYear()) : MONTH_NAMES[d.getMonth()];
  }, [period, dateRange]);

  const skeleton = <span className="inline-block w-16 h-5 bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] rounded-[8px]" />;

  return (
    <div className="space-y-4">
      {/* Period selector: glass segmented control */}
      <div
        role="tablist"
        aria-label="Summary time periods"
        className="flex p-1 rounded-[20px] bg-[var(--accent-subtle)]"
      >
        {periods.map((p) => (
          <button
            key={p.id}
            type="button"
            role="tab"
            id={p.tabId}
            aria-selected={period === p.id}
            onClick={() => onPeriodChange(p.id)}
            className={`flex-1 min-h-[44px] px-2 flex items-center justify-center type-footnote font-semibold rounded-[16px] transition-all duration-200 select-none whitespace-nowrap ${
              period === p.id
                ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-sm'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Hero: total spent */}
      <div className="glass-hero rounded-[28px] p-5 min-w-0">
        <p className="type-footnote font-medium text-[var(--hero-foreground-soft)]">
          Spent in {heroLabel}
        </p>
        <div className="type-large-title font-tabular font-bold text-[var(--hero-foreground)] mt-1 break-words">
          {isLoading ? skeleton : formatINR(totalSpent, { showDecimals: false })}
        </div>
        <div className={`mt-2 inline-flex items-center gap-1.5 type-footnote font-medium text-[var(--hero-foreground-soft)]`}>
          {trend.direction === 'up' && (
            <TrendUp size={16} weight="bold" className="shrink-0" aria-label={`Spending increased: ${trend.label}`} />
          )}
          {trend.direction === 'down' && (
            <TrendDown size={16} weight="bold" className="shrink-0" aria-label={`Spending decreased: ${trend.label}`} />
          )}
          {trend.direction === 'flat' && <Minus size={16} weight="bold" className="shrink-0" />}
          <span className="break-words">{trend.label}</span>
        </div>
      </div>

      {/* Lending trio: one glass panel, three columns */}
      <div className="glass-flat rounded-[24px] grid grid-cols-3 divide-x divide-[var(--border-subtle)]">
        {[
          { label: 'Lent', value: totalLent },
          { label: 'Recovered', value: recovered },
          { label: 'Owed', value: stillOwed },
        ].map((m) => (
          <div key={m.label} className="px-3 py-4 min-w-0 text-center">
            <div className="type-subhead font-semibold font-tabular text-[var(--text-primary)] truncate">
              {isLoading ? skeleton : formatINR(m.value, { showDecimals: false })}
            </div>
            <div className="type-caption text-[var(--text-secondary)] mt-0.5">{m.label}</div>
          </div>
        ))}
      </div>
    </div>
  );
};
