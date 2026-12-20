/**
 * SpendSense - spending per day (or month) for one category at a time.
 * Pick a category from the chips; tap a bar to see that day in the header.
 */

import { spentAmount } from '@/core/format/spent';
import React, { useState, useMemo, useEffect } from 'react';
import { Stack } from '@/ui/icons';
import { useExpenses } from '../../core/data';
import { formatINR } from '../../core/format/currency';
import { SHORT_MONTH_NAMES, MONTH_NAMES } from '../../core/format/date';
import { getPeriodDateRange } from './dateUtils';
import type { SummaryPeriod } from './types';
import { useReducedMotion } from '../../core/motion';
import { CategoryIcon } from '../../ui/CategoryIcon';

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
  height = 230,
  period = 'this-month',
  onPointSelect,
}) => {
  const { expenses, loading } = useExpenses();
  const isReducedMotion = useReducedMotion();
  const [activePoint, setActivePoint] = useState<ActivePointData | null>(null);
  const [isRendered, setIsRendered] = useState(false);

  useEffect(() => {
    // Trigger stroke draw-in animation on mount
    const timer = setTimeout(() => setIsRendered(true), 50);
    return () => clearTimeout(timer);
  }, []);

  const range = useMemo(() => getPeriodDateRange(period), [period]);

  // Buckets on the x axis: days for a month, months for the year.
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

  // Top categories in the period, each spread over the buckets
  const { seriesList, daysCount } = useMemo(() => {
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

    return { seriesList: seriesResult, daysCount: buckets.length };
  }, [expenses, range, buckets]);

  // One category at a time: overlapping lines were unreadable.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const series = seriesList.find((s) => s.id === selectedId) ?? seriesList[0];

  // Selection belongs to the period and category it was made in.
  useEffect(() => {
    setActivePoint(null);
  }, [period, series?.id]);

  const maxAmount = useMemo(() => {
    const m = Math.max(0, ...(series?.data.map((p) => p.amount) ?? [0]));
    return m > 0 ? m * 1.1 : 100;
  }, [series]);

  // SVG geometry
  const svgWidth = 380;
  const paddingLeft = 40;
  const paddingRight = 8;
  const paddingTop = 12;
  const paddingBottom = 26;
  const chartAreaWidth = svgWidth - paddingLeft - paddingRight;
  const chartAreaHeight = height - paddingTop - paddingBottom;
  const slot = chartAreaWidth / Math.max(1, daysCount);
  const barWidth = Math.max(2, Math.min(18, slot * 0.62));
  const getX = (day: number) => paddingLeft + (day - 0.5) * slot;
  const getY = (amount: number) =>
    paddingTop + chartAreaHeight - (Math.max(0, Math.min(amount, maxAmount)) / maxAmount) * chartAreaHeight;

  const selectPoint = (pt: CategoryPoint | null) => {
    if (!series || !pt || (activePoint && activePoint.day === pt.day)) {
      setActivePoint(null);
      onPointSelect?.(null);
      return;
    }
    const data: ActivePointData = {
      seriesId: series.id,
      seriesName: series.name,
      seriesColor: series.color,
      day: pt.day,
      amount: pt.amount,
      dateStr: pt.dateStr,
      svgX: getX(pt.day),
      svgY: getY(pt.amount),
    };
    setActivePoint(data);
    onPointSelect?.(data);
  };

  const xTicks = useMemo(() => {
    const ticks: number[] = [1];
    if (daysCount >= 10) ticks.push(Math.round(daysCount / 2));
    if (daysCount > 1) ticks.push(daysCount);
    return Array.from(new Set(ticks));
  }, [daysCount]);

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

  return (
    <div className="relative w-full space-y-3">
      {/* Pick a category */}
      <div role="radiogroup" aria-label="Category" className="flex gap-1.5 overflow-x-auto no-scrollbar">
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
      </div>

      <div className="rounded-[16px] glass-flat px-3 pt-3 pb-2">
        {/* Header: the selected bar, or the period total */}
        <div className="flex items-baseline justify-between gap-2 px-1" aria-live="polite">
          <span className="type-caption text-[var(--text-secondary)] truncate">
            {activePoint ? activePoint.dateStr : `${series.name} in ${periodName}`}
          </span>
          <span className="type-headline font-bold font-tabular text-[var(--text-primary)]">
            {formatINR(activePoint ? activePoint.amount : series.total, { showDecimals: false })}
          </span>
        </div>

        <svg
          viewBox={`0 0 ${svgWidth} ${height}`}
          className="w-full h-auto select-none"
          role="img"
          aria-label={`${series.name} spending per ${unit} in ${periodName}`}
        >
          {[0, maxAmount / 2, maxAmount].map((val, idx) => {
            const yPos = getY(val);
            return (
              <g key={`ytick-${idx}`}>
                <line
                  x1={paddingLeft}
                  y1={yPos}
                  x2={svgWidth - paddingRight}
                  y2={yPos}
                  stroke="var(--border-hairline)"
                  strokeWidth="1"
                  strokeDasharray={idx === 0 ? undefined : '3 3'}
                />
                <text
                  x={paddingLeft - 6}
                  y={yPos + 3.5}
                  textAnchor="end"
                  className="type-caption fill-[var(--text-chart-tick)] font-tabular select-none"
                >
                  {formatINR(val, { compact: true, showDecimals: false })}
                </text>
              </g>
            );
          })}

          {xTicks.map((day, i) => (
            <text
              key={`xtick-${day}`}
              x={getX(day)}
              y={height - 6}
              // The last label hangs left of its bar so it isn't cut off at the edge.
              textAnchor={i > 0 && i === xTicks.length - 1 ? 'end' : 'middle'}
              className="type-caption fill-[var(--text-chart-tick)] select-none"
            >
              {buckets[day - 1]?.tick}
            </text>
          ))}

          {series.data.map((pt) => {
            const x = getX(pt.day);
            const y = getY(pt.amount);
            const h = paddingTop + chartAreaHeight - y;
            const active = activePoint?.day === pt.day;
            const dim = activePoint && !active;
            return (
              <g key={`bar-${pt.day}`}>
                {pt.amount > 0 && (
                  <rect
                    x={x - barWidth / 2}
                    y={y}
                    width={barWidth}
                    height={Math.max(2, h)}
                    rx={Math.min(3, barWidth / 2)}
                    fill="var(--accent)"
                    opacity={dim ? 0.35 : 1}
                    style={{
                      transformOrigin: `${x}px ${paddingTop + chartAreaHeight}px`,
                      transform: isRendered || isReducedMotion ? 'scaleY(1)' : 'scaleY(0)',
                      transition: isReducedMotion ? 'none' : 'transform 500ms cubic-bezier(0.32, 0.72, 0, 1), opacity 150ms',
                    }}
                  />
                )}
                {/* Whole column is the tap target */}
                <rect
                  x={x - slot / 2}
                  y={paddingTop}
                  width={slot}
                  height={chartAreaHeight}
                  fill="transparent"
                  role="button"
                  tabIndex={pt.amount > 0 ? 0 : -1}
                  aria-label={`${pt.dateStr}: ${formatINR(pt.amount, { showDecimals: false })}`}
                  onClick={() => selectPoint(pt)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      selectPoint(pt);
                    }
                  }}
                  className="cursor-pointer focus:outline-none"
                />
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
