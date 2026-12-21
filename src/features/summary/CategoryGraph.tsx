/**
 * SpendSense - spending per day (or month) for one category at a time.
 * Pick a category from the chips; tap or drag across bars to inspect a day.
 */

import { spentAmount } from '@/core/format/spent';
import React, { useState, useMemo, useEffect } from 'react';
import { Stack } from '@/ui/icons';
import { useExpenses } from '../../core/data';
import { SHORT_MONTH_NAMES, MONTH_NAMES } from '../../core/format/date';
import { getPeriodDateRange } from './dateUtils';
import type { SummaryPeriod } from './types';
import { CategoryIcon } from '../../ui/CategoryIcon';
import { HorizontalScrollFade } from '../../ui/HorizontalScrollFade';
import { SpendBarChart } from './SpendBarChart';

export interface CategoryPoint {
  day: number;
  amount: number;
  dateStr: string;
}

export interface CategorySeries {
  id: string;
  name: string;
  color: string;
  total: number;
  data: CategoryPoint[];
}

export interface ActivePointData {
  seriesId: string;
  seriesName: string;
  seriesColor: string;
  day: number;
  amount: number;
  dateStr: string;
  svgX: number;
  svgY: number;
}

export interface CategoryGraphProps {
  height?: number;
  /** Which period to chart; follows the selector at the top of Summary. */
  period?: SummaryPeriod;
  onPointSelect?: (point: ActivePointData | null) => void;
}

export const CategoryGraph: React.FC<CategoryGraphProps> = ({
  height = 220,
  period = 'this-month',
  onPointSelect,
}) => {
  const { expenses, loading } = useExpenses();
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  const range = useMemo(() => getPeriodDateRange(period), [period]);

  const buckets = useMemo(() => {
    const now = new Date();
    const start = new Date(range.startDate);
    const list: Array<{ start: number; end: number; tick: string; label: string }> = [];
    if (period === 'this-year') {
      const lastMonth = Math.max(2, now.getMonth());
      for (let m = 0; m <= lastMonth; m++) {
        const s0 = new Date(start.getFullYear(), m, 1).getTime();
        const e0 = new Date(start.getFullYear(), m + 1, 0, 23, 59, 59, 999).getTime();
        list.push({ start: s0, end: e0, tick: SHORT_MONTH_NAMES[m], label: `${MONTH_NAMES[m]} ${start.getFullYear()}` });
      }
    } else {
      const y = start.getFullYear();
      const m = start.getMonth();
      const daysInMonth = new Date(y, m + 1, 0).getDate();
      const days = period === 'this-month' ? Math.max(7, Math.min(now.getDate(), daysInMonth)) : daysInMonth;
      for (let d = 1; d <= days; d++) {
        const s0 = new Date(y, m, d).getTime();
        list.push({
          start: s0,
          end: s0 + 86_399_999,
          tick: `${d} ${SHORT_MONTH_NAMES[m]}`,
          label: `${d} ${SHORT_MONTH_NAMES[m]}`,
        });
      }
    }
    return list;
  }, [period, range]);

  const periodName = useMemo(() => {
    const d = new Date(range.startDate);
    return period === 'this-year' ? String(d.getFullYear()) : `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`;
  }, [period, range]);

  const { seriesList } = useMemo(() => {
    const periodExpenses = expenses.filter((e) => e.date >= range.startDate && e.date <= range.endDate);

    const categoriesMap = new Map<string, { id: string; name: string; total: number }>();
    periodExpenses.forEach((e) => {
      const catId = e.category_id || 'other';
      const existing = categoriesMap.get(catId);
      if (existing) existing.total += spentAmount(e);
      else categoriesMap.set(catId, { id: catId, name: e.category_name || 'Other', total: spentAmount(e) });
    });
    const activeCats = Array.from(categoriesMap.values()).sort((a, b) => b.total - a.total);

    const bucketIndex = (ts: number) => buckets.findIndex((b) => ts >= b.start && ts <= b.end);
    const totals: Record<string, number[]> = {};
    periodExpenses.forEach((e) => {
      const idx = bucketIndex(e.date);
      if (idx < 0) return;
      const catId = e.category_id || 'other';
      if (!totals[catId]) totals[catId] = new Array(buckets.length).fill(0);
      totals[catId][idx] += spentAmount(e);
    });

    const seriesResult: CategorySeries[] = activeCats.slice(0, 4).map((cat) => ({
      id: cat.id,
      name: cat.name,
      color: 'var(--accent)',
      total: cat.total,
      data: buckets.map((b, i) => ({ day: i + 1, amount: totals[cat.id]?.[i] || 0, dateStr: b.label })),
    }));

    return { seriesList: seriesResult };
  }, [expenses, range, buckets]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const series = seriesList.find((s) => s.id === selectedId) ?? seriesList[0];

  useEffect(() => {
    setSelectedIndex(null);
    onPointSelect?.(null);
  }, [period, series?.id]);

  const handleSelectIndex = (idx: number | null) => {
    setSelectedIndex(idx);
    if (!onPointSelect) return;
    if (idx === null || !series || !series.data[idx]) {
      onPointSelect(null);
      return;
    }
    const pt = series.data[idx];
    onPointSelect({
      seriesId: series.id,
      seriesName: series.name,
      seriesColor: series.color,
      day: pt.day,
      amount: pt.amount,
      dateStr: pt.dateStr,
      svgX: 0,
      svgY: 0,
    });
  };

  if (loading) {
    return (
      <div className="w-full h-56 rounded-[16px] glass-flat animate-pulse flex items-center justify-center text-[var(--text-secondary)] type-caption">
        Loading...
      </div>
    );
  }

  if (!series) {
    return (
      <div className="p-6 rounded-[24px] glass-flat text-center space-y-2">
        <div className="w-10 h-10 mx-auto rounded-[12px] bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] text-[var(--text-secondary)] border border-[var(--border-subtle)] flex items-center justify-center">
          <Stack size={20} weight="regular" />
        </div>
        <h4 className="type-headline text-[var(--text-primary)]">Nothing spent yet</h4>
        <p className="type-caption text-[var(--text-secondary)] max-w-xs mx-auto">No expenses in {periodName}.</p>
      </div>
    );
  }

  const unit = period === 'this-year' ? 'month' : 'day';
  const barItems = series.data.map((pt, i) => ({
    key: `${series.id}-${pt.day}`,
    amount: pt.amount,
    dateStr: pt.dateStr,
    tick: buckets[i]?.tick || pt.dateStr,
  }));

  return (
    <div className="relative w-full space-y-3">
      <HorizontalScrollFade
        role="radiogroup"
        aria-label="Category"
        scrollerClassName="gap-1.5 scroll-px-1"
      >
        {seriesList.map((s) => {
          const on = s.id === series.id;
          return (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => setSelectedId(s.id)}
              className={`flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full px-3 type-caption font-semibold transition-colors select-none ${
                on ? 'bg-[var(--accent)] text-[var(--accent-foreground)]' : 'glass-flat text-[var(--text-secondary)]'
              }`}
            >
              <CategoryIcon category={s.id} size={14} weight="bold" />
              <span className="truncate max-w-[110px]">{s.name}</span>
            </button>
          );
        })}
      </HorizontalScrollFade>

      <SpendBarChart
        items={barItems}
        headerLabel={`${series.name} in ${periodName}`}
        totalAmount={series.total}
        ariaLabel={`${series.name} spending per ${unit} in ${periodName}`}
        height={height}
        selectedIndex={selectedIndex}
        onSelectIndex={handleSelectIndex}
      />
    </div>
  );
};
