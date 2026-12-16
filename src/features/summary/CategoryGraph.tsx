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

import React, { useState, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Stack, X, ChartBar } from '@/ui/icons';
import { useExpenses } from '../../core/data';
import { formatINR } from '../../core/format/currency';
import { SHORT_MONTH_NAMES } from '../../core/format/date';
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
  onPointSelect?: (point: ActivePointData | null) => void;
}

const CATEGORY_SERIES_COLORS = [
  'hsl(var(--primary))',
  'hsl(var(--accent))',
  'hsl(var(--muted-foreground))',
];

export const CategoryGraph: React.FC<CategoryGraphProps> = ({
  height = 230,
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

  const now = useMemo(() => new Date(), []);
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();
  const currentDay = now.getDate();

  // Process expenses for current month
  const { seriesList, daysCount, maxAmount } = useMemo(() => {
    const startOfMonth = new Date(currentYear, currentMonth, 1, 0, 0, 0, 0).getTime();
    const endOfMonth = new Date(currentYear, currentMonth + 1, 0, 23, 59, 59, 999).getTime();

    const monthExpenses = expenses.filter(
      (e) => e.date >= startOfMonth && e.date <= endOfMonth
    );

    const categoriesMap = new Map<
      string,
      { id: string; name: string; total: number }
    >();

    monthExpenses.forEach((e) => {
      const catId = e.category_id || 'other';
      const existing = categoriesMap.get(catId);
      if (existing) {
        existing.total += e.amount;
      } else {
        categoriesMap.set(catId, {
          id: catId,
          name: e.category_name || 'Other',
          total: e.amount,
        });
      }
    });

    const activeCats = Array.from(categoriesMap.values()).sort(
      (a, b) => b.total - a.total
    );

    const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
    const daysToPlot = Math.max(7, Math.min(currentDay, daysInMonth));

    const dayTotals: Record<string, Record<number, number>> = {};
    monthExpenses.forEach((e) => {
      const catId = e.category_id || 'other';
      const day = new Date(e.date).getDate();
      if (!dayTotals[catId]) dayTotals[catId] = {};
      dayTotals[catId][day] = (dayTotals[catId][day] || 0) + e.amount;
    });

    let overallMax = 100;
    const seriesResult: CategorySeries[] = activeCats.slice(0, 3).map((cat, idx) => {
      const data: CategoryPoint[] = [];
      for (let d = 1; d <= daysToPlot; d++) {
        const amt = dayTotals[cat.id]?.[d] || 0;
        if (amt > overallMax) overallMax = amt;
        data.push({
          day: d,
          amount: amt,
          dateStr: `${d} ${SHORT_MONTH_NAMES[currentMonth]}`,
        });
      }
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
      daysCount: daysToPlot,
      maxAmount: Math.ceil(overallMax * 1.15),
    };
  }, [expenses, currentYear, currentMonth, currentDay]);

  // SVG Chart Geometry
  const svgWidth = 380;
  const paddingLeft = 45;
  const paddingRight = 48; // Leave room for direct line labels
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
      <div className="w-full h-56 rounded-[16px] surface-glass animate-pulse flex items-center justify-center text-muted-foreground type-caption">
        Loading category trends...
      </div>
    );
  }

  if (seriesList.length === 0) {
    return (
      <div className="p-6 rounded-[24px] surface-glass border border-border text-center space-y-2">
        <div className="w-10 h-10 mx-auto rounded-[12px] bg-muted/50 text-muted-foreground border border-border flex items-center justify-center">
          <Stack size={20} weight="regular" />
        </div>
        <h4 className="type-headline text-foreground">No Category Spending</h4>
        <p className="type-caption text-muted-foreground max-w-xs mx-auto">
          No expenses recorded for {SHORT_MONTH_NAMES[currentMonth]} {currentYear}. Add transactions to view trends.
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
                  ? 'bg-muted/30 border-transparent text-muted-foreground opacity-50'
                  : 'surface-glass border-border text-foreground shadow-xs'
              }`}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: series.color }}
              />
              <CategoryIcon category={series.id} size={14} weight="regular" />
              <span className="truncate max-w-[120px]">{series.name}</span>
            </button>
          );
        })}
      </div>

      {/* Main SVG Chart Canvas Area */}
      <div className="relative w-full overflow-hidden rounded-[16px] surface-glass border border-border p-2">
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
                    stroke="hsl(var(--border))"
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
                  {day} {SHORT_MONTH_NAMES[currentMonth]}
                </text>
              );
            })}
          </g>

          {/* Series Paths: Stroke Draw-In Animation */}
          {seriesList.map((series, sIndex) => {
            if (hiddenSeries.has(series.id)) return null;

            const points = series.data.map((pt) => ({
              x: getX(pt.day),
              y: getY(pt.amount),
            }));

            const pathD = generateSmoothPath(points);
            const lastPt = points[points.length - 1];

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

                {/* Direct Label at end of line */}
                {lastPt && (
                  <text
                    x={lastPt.x + 6}
                    y={lastPt.y + 3}
                    textAnchor="start"
                    className="text-[12px] font-semibold pointer-events-none select-none"
                    style={{ fill: series.color }}
                  >
                    {series.name}
                  </text>
                )}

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
                        fill={isPointActive ? series.color : 'hsl(var(--card))'}
                        stroke={series.color}
                        strokeWidth={isPointActive ? 2.5 : 1.5}
                        className="transition-all duration-150 pointer-events-none"
                      />

                      {/* Active Point Specular Pulse */}
                      {isPointActive && (
                        <circle
                          cx={xPos}
                          cy={yPos}
                          r={10}
                          fill="none"
                          stroke={series.color}
                          strokeWidth="1.5"
                          strokeOpacity="0.45"
                          className="pointer-events-none animate-ping"
                        />
                      )}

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

        {/* Tap-Point Popup Glass Tooltip */}
        <AnimatePresence>
          {activePoint && (
            <motion.div
              key={`popup-${activePoint.seriesId}-${activePoint.day}`}
              initial={isReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.85, y: 6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={isReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.85, y: 4 }}
              transition={{ type: 'spring', stiffness: 500, damping: 28 }}
              className="absolute z-30 pointer-events-auto"
              style={{
                left: `${Math.max(16, Math.min(84, (activePoint.svgX / svgWidth) * 100))}%`,
                top: `${Math.max(8, (activePoint.svgY / height) * 100 - 18)}%`,
                transform: 'translate(-50%, -100%)',
              }}
            >
              {/* Glass Tooltip Card */}
              <div className="relative rounded-[16px] p-3 surface-glass-elevated border border-border shadow-elevated min-w-[160px] text-left space-y-1.5">
                {/* Header row with date and close button */}
                <div className="flex items-center justify-between gap-2 border-b border-border/80 pb-1.5">
                  <span className="type-caption font-semibold tracking-wider uppercase text-muted-foreground">
                    {activePoint.dateStr}
                  </span>
                  <button
                    type="button"
                    onClick={handleDismissTooltip}
                    className="w-5 h-5 -mr-1 rounded-[6px] text-muted-foreground hover:text-foreground hover:bg-muted/40 flex items-center justify-center transition-colors"
                    aria-label="Close tooltip"
                  >
                    <X size={12} weight="bold" />
                  </button>
                </div>

                {/* Series Info & Amount */}
                <div className="flex items-center gap-1.5">
                  <span
                    className="w-2 h-2 rounded-full shrink-0 shadow-xs"
                    style={{ backgroundColor: activePoint.seriesColor }}
                  />
                  <span className="type-caption font-medium text-foreground truncate max-w-[130px]">
                    {activePoint.seriesName}
                  </span>
                </div>

                <div className="type-headline font-bold font-tabular text-foreground">
                  {formatINR(activePoint.amount, { showDecimals: false })}
                </div>

                {/* Touch Pointer: Downward pointer caret */}
                <div
                  className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-3 h-3 rotate-45 bg-popover border-r border-b border-border pointer-events-none"
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Selected Point Status Bar */}
      {activePoint && (
        <div className="flex items-center justify-between px-3.5 py-2 rounded-[16px] surface-glass border border-border type-caption shadow-xs">
          <div className="flex items-center gap-2">
            <ChartBar size={20} className="text-primary" />
            <span className="text-muted-foreground">
              <strong className="text-foreground">{activePoint.seriesName}</strong> on{' '}
              <strong className="text-foreground">{activePoint.dateStr}</strong>:
            </span>
            <span className="font-bold font-tabular text-foreground">
              {formatINR(activePoint.amount, { showDecimals: false })}
            </span>
          </div>
          <button
            type="button"
            onClick={handleDismissTooltip}
            className="min-h-[44px] min-w-[44px] -my-2 -mr-2 flex items-center justify-center rounded-[12px] text-muted-foreground hover:text-foreground transition-colors"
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
