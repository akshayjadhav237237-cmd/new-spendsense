/**
 * SpendSense v2.2.0 - CategoryGraph (Design Reset)
 * 
 * Interactive Category Spend Trend SVG Line Chart:
 *  - Multi-series smooth bezier curves for top categories this month
 *  - Stroke Draw-In Animation on first render
 *  - Tap-Point Popup Glass Tooltip
 *  - Direct labels on lines and 44px min touch targets
 *  - Phosphor icons, max 3 coordinated hues, strict tokens only
 */

import { spentAmount } from '@/core/format/spent';
import React, { useState, useMemo, useEffect } from 'react';
import { Stack, X, ChartBar } from '@/ui/icons';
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

const CATEGORY_SERIES_COLORS = [
  'var(--accent)',
  'var(--accent)',
  'var(--text-secondary)',
];

export const CategoryGraph: React.FC<CategoryGraphProps> = ({
  height = 230,
  period = 'this-month',
  onPointSelect,
}) => {
  const { expenses, loading } = useExpenses();
  const isReducedMotion = useReducedMotion();
  const [activePoint, setActivePoint] = useState<ActivePointData | null>(null);
  const [hiddenSeries, setHiddenSeries] = useState<Set<string>>(new Set());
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

  // Top three categories in the period, spread over the buckets
  const { seriesList, daysCount, maxAmount } = useMemo(() => {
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

    let overallMax = 100;
    const seriesResult: CategorySeries[] = activeCats.slice(0, 3).map((cat, idx) => {
      const data: CategoryPoint[] = buckets.map((b, i) => {
        const amt = totals[cat.id]?.[i] || 0;
        if (amt > overallMax) overallMax = amt;
        return { day: i + 1, amount: amt, dateStr: b.label };
      });
      return {
        id: cat.id,
        name: cat.name,
        color: CATEGORY_SERIES_COLORS[idx % CATEGORY_SERIES_COLORS.length],
        total: cat.total,
        data,
      };
    });

    return {
      seriesList: seriesResult,
      daysCount: buckets.length,
      maxAmount: Math.ceil(overallMax * 1.15),
    };
  }, [expenses, range, buckets]);

  // Selection belongs to the period it was made in.
  useEffect(() => {
    setActivePoint(null);
  }, [period]);

  // SVG Chart Geometry
  const svgWidth = 380;
  const paddingLeft = 45;
  const paddingRight = 16; // Leave room for direct line labels
  const paddingTop = 20;
  const paddingBottom = 32;

  const chartAreaWidth = svgWidth - paddingLeft - paddingRight;
  const chartAreaHeight = height - paddingTop - paddingBottom;

  const getX = (day: number) => {
    if (daysCount <= 1) return paddingLeft + chartAreaWidth / 2;
    return paddingLeft + ((day - 1) / (daysCount - 1)) * chartAreaWidth;
  };

  const getY = (amount: number) => {
    const clamped = Math.max(0, Math.min(amount, maxAmount));
    return paddingTop + chartAreaHeight - (clamped / maxAmount) * chartAreaHeight;
  };

  // Build cubic bezier smooth path
  const generateSmoothPath = (points: { x: number; y: number }[]) => {
    if (points.length === 0) return '';
    if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
    if (points.length === 2) {
      return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
    }

    let d = `M ${points[0].x} ${points[0].y}`;
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = i > 0 ? points[i - 1] : points[i];
      const p1 = points[i];
      const p2 = points[i + 1];
      const p3 = i < points.length - 2 ? points[i + 2] : p2;

      const cp1x = p1.x + (p2.x - p0.x) / 6;
      const cp1y = p1.y + (p2.y - p0.y) / 6;
      const cp2x = p2.x - (p3.x - p1.x) / 6;
      const cp2y = p2.y - (p3.y - p1.y) / 6;

      d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }
    return d;
  };

  const handlePointTap = (ptData: ActivePointData) => {
    setActivePoint(ptData);
    if (onPointSelect) onPointSelect(ptData);
  };

  const handleDismissTooltip = () => {
    setActivePoint(null);
    if (onPointSelect) onPointSelect(null);
  };

  const toggleSeries = (id: string) => {
    setHiddenSeries((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
    if (activePoint?.seriesId === id) {
      handleDismissTooltip();
    }
  };

  // Y-axis tick intervals
  const yTicks = [0, maxAmount * 0.5, maxAmount];

  // X-axis tick intervals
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

  if (seriesList.length === 0) {
    return (
      <div className="p-6 rounded-[24px] glass-flat text-center space-y-2">
        <div className="w-10 h-10 mx-auto rounded-[12px] bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] text-[var(--text-secondary)] border border-[var(--border-subtle)] flex items-center justify-center">
          <Stack size={20} weight="regular" />
        </div>
        <h4 className="type-headline text-[var(--text-primary)]">Nothing spent yet</h4>
        <p className="type-caption text-[var(--text-secondary)] max-w-xs mx-auto">
          No expenses in {periodName}.
        </p>
      </div>
    );
  }

  return (
    <div className="relative w-full space-y-3">
      {/* Interactive Legend - 44px min touch target buttons, concentric control radii */}
      <div
        role="group"
        aria-label="Toggle category series"
        className="flex flex-wrap items-center gap-2"
      >
        {seriesList.map((series) => {
          const isHidden = hiddenSeries.has(series.id);
          return (
            <button
              key={series.id}
              type="button"
              role="switch"
              aria-checked={!isHidden}
              onClick={() => toggleSeries(series.id)}
              className={`min-h-[44px] px-3.5 py-1.5 rounded-[12px] type-caption font-semibold flex items-center gap-2 transition-all duration-200 select-none border ${
                isHidden
                  ? 'bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] border-transparent text-[var(--text-secondary)] opacity-50'
                  : 'glass-flat text-[var(--text-primary)] shadow-xs'
              }`}
            >
              <span className="inline-flex shrink-0" style={{ color: series.color }}>
                <CategoryIcon category={series.id} size={14} weight="bold" />
              </span>
              <span className="truncate max-w-[120px]">{series.name}</span>
            </button>
          );
        })}
      </div>

      {/* Main SVG Chart Canvas Area */}
      <div className="relative w-full overflow-hidden rounded-[16px] glass-flat p-2">
        <svg
          viewBox={`0 0 ${svgWidth} ${height}`}
          className="w-full h-auto overflow-visible select-none"
          role="region"
          aria-label="Category spend trend line chart"
        >
          {/* Subtle Horizontal Grid Lines */}
          <g className="grid-lines" strokeDasharray="3 3">
            {yTicks.map((val, idx) => {
              const yPos = getY(val);
              return (
                <g key={`ytick-${idx}`}>
                  <line
                    x1={paddingLeft}
                    y1={yPos}
                    x2={svgWidth - paddingRight}
                    y2={yPos}
                    stroke="var(--border-subtle)"
                    strokeWidth="1"
                    strokeOpacity="0.7"
                  />
                  <text
                    x={paddingLeft - 8}
                    y={yPos + 3.5}
                    textAnchor="end"
                    className="text-[12px] font-mono fill-[var(--text-chart-tick)] font-semibold font-tabular select-none"
                  >
                    {formatINR(val, { compact: true, showDecimals: false })}
                  </text>
                </g>
              );
            })}
          </g>

          {/* X-axis Ticks */}
          <g className="x-ticks">
            {xTicks.map((day) => {
              const xPos = getX(day);
              return (
                <text
                  key={`xtick-${day}`}
                  x={xPos}
                  y={height - paddingBottom + 18}
                  textAnchor="middle"
                  className="text-[12px] font-semibold fill-[var(--text-chart-tick)] select-none"
                >
                  {buckets[day - 1]?.tick}
                </text>
              );
            })}
          </g>

          {activePoint && (
            <line
              x1={activePoint.svgX}
              y1={paddingTop}
              x2={activePoint.svgX}
              y2={height - paddingBottom}
              stroke="var(--accent)"
              strokeWidth="1"
              strokeOpacity="0.35"
              strokeDasharray="3 3"
              className="pointer-events-none"
            />
          )}

          {/* Series Paths: Stroke Draw-In Animation */}
          {seriesList.map((series, sIndex) => {
            if (hiddenSeries.has(series.id)) return null;

            const points = series.data.map((pt) => ({
              x: getX(pt.day),
              y: getY(pt.amount),
            }));

            const pathD = generateSmoothPath(points);

            return (
              <g key={`series-${series.id}`}>
                {/* Animated Line Stroke with draw-in */}
                <path
                  d={pathD}
                  fill="none"
                  stroke={series.color}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{
                    strokeDasharray: isReducedMotion ? 'none' : '1000',
                    strokeDashoffset: isReducedMotion ? '0' : isRendered ? '0' : '1000',
                    transition: isReducedMotion
                      ? 'none'
                      : `stroke-dashoffset 1.2s cubic-bezier(0.16, 1, 0.3, 1) ${sIndex * 120}ms`,
                  }}
                  className="pointer-events-none"
                />

                {/* Data Points & 44px Min Touch Targets */}
                {series.data.map((pt) => {
                  const xPos = getX(pt.day);
                  const yPos = getY(pt.amount);
                  const isPointActive =
                    activePoint?.seriesId === series.id && activePoint?.day === pt.day;

                  return (
                    <g key={`pt-${series.id}-${pt.day}`}>
                      {/* Visual Dot */}
                      <circle
                        cx={xPos}
                        cy={yPos}
                        r={isPointActive ? 5.5 : 3}
                        fill={isPointActive ? series.color : 'var(--bg-surface)'}
                        stroke={series.color}
                        strokeWidth={isPointActive ? 2.5 : 1.5}
                        className="transition-all duration-150 pointer-events-none"
                      />

                      {/* Accessible 44px Touch Target (Radius = 22px) */}
                      <circle
                        cx={xPos}
                        cy={yPos}
                        r={22}
                        fill="transparent"
                        role="button"
                        tabIndex={0}
                        aria-label={`${series.name} on ${pt.dateStr}: ${formatINR(pt.amount, { showDecimals: false })}`}
                        onClick={() =>
                          handlePointTap({
                            seriesId: series.id,
                            seriesName: series.name,
                            seriesColor: series.color,
                            day: pt.day,
                            amount: pt.amount,
                            dateStr: pt.dateStr,
                            svgX: xPos,
                            svgY: yPos,
                          })
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handlePointTap({
                              seriesId: series.id,
                              seriesName: series.name,
                              seriesColor: series.color,
                              day: pt.day,
                              amount: pt.amount,
                              dateStr: pt.dateStr,
                              svgX: xPos,
                              svgY: yPos,
                            });
                          }
                        }}
                        className="cursor-pointer focus:outline-none"
                      />
                    </g>
                  );
                })}
              </g>
            );
          })}
        </svg>

      </div>

      {/* Selected Point Status Bar */}
      {activePoint && (
        <div className="flex items-center justify-between px-3.5 py-2 rounded-[16px] glass-flat type-caption shadow-xs">
          <div className="flex items-center gap-2">
            <ChartBar size={20} className="text-[var(--accent)]" />
            <span className="text-[var(--text-secondary)]">
              <strong className="text-[var(--text-primary)]">{activePoint.seriesName}</strong> on{' '}
              <strong className="text-[var(--text-primary)]">{activePoint.dateStr}</strong>:
            </span>
            <span className="font-bold font-tabular text-[var(--text-primary)]">
              {formatINR(activePoint.amount, { showDecimals: false })}
            </span>
          </div>
          <button
            type="button"
            onClick={handleDismissTooltip}
            className="min-h-[44px] min-w-[44px] -my-2 -mr-2 flex items-center justify-center rounded-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
            title="Clear selection"
            aria-label="Clear selection"
          >
            <X size={14} weight="bold" />
          </button>
        </div>
      )}
    </div>
  );
};
