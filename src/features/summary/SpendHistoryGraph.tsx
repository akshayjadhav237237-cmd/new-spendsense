/**
 * SpendSense v2.2.0 - SpendHistoryGraph (Design Reset)
 * 
 * Interactive 90-Day Daily Spend Trajectory SVG Line Chart:
 *  - Stroke Draw-In Animation on first render
 *  - Area fill gradient with theme primary token
 *  - Tap-Point Popup Glass: Day inspection tooltip popup styled with liquid glass
 *  - 44px touch targets on interactive points
 *  - Direct labels on peak point
 *  - Phosphor icons, zero color literals, strict typography tokens
 */

import React, { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChartLine, X } from '@/ui/icons';
import { useExpenses } from '../../core/data';
import { formatINR } from '../../core/format/currency';
import { formatIndianDate } from '../../core/format/date';

export interface DailyPoint {
  timestamp: number;
  dateStr: string;
  total: number;
}

export interface ActiveDailyPointData {
  timestamp: number;
  dateStr: string;
  total: number;
  svgX: number;
  svgY: number;
}

export interface PeakPoint {
  timestamp: number;
  dateStr: string;
  total: number;
  index: number;
}

export interface SpendHistoryGraphProps {
  height?: number;
  onPointSelect?: (point: ActiveDailyPointData | null) => void;
}

export const SpendHistoryGraph: React.FC<SpendHistoryGraphProps> = ({
  height = 230,
  onPointSelect,
}) => {
  const { expenses, loading } = useExpenses();
  const [activePoint, setActivePoint] = useState<ActiveDailyPointData | null>(null);

  const now = useMemo(() => new Date(), []);

  // Process 90 days of daily expenses
  const { dailyPoints, hasTransactions, maxSpend, peakPoint } = useMemo(() => {
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    const ninetyDaysAgo = new Date(today.getTime() - 89 * 24 * 60 * 60 * 1000);
    ninetyDaysAgo.setHours(0, 0, 0, 0);

    const periodExpenses = expenses.filter(
      (e) => e.date >= ninetyDaysAgo.getTime() && e.date <= today.getTime()
    );

    const dailyMap = new Map<string, { timestamp: number; dateStr: string; total: number }>();

    for (let i = 0; i < 90; i++) {
      const d = new Date(ninetyDaysAgo.getTime() + i * 24 * 60 * 60 * 1000);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      dailyMap.set(key, {
        timestamp: d.getTime(),
        dateStr: formatIndianDate(d, 'short'),
        total: 0,
      });
    }

    let maxVal = 100;
    let peak: PeakPoint | null = null;

    periodExpenses.forEach((e) => {
      const d = new Date(e.date);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      const existing = dailyMap.get(key);
      if (existing) {
        existing.total += e.amount;
        if (existing.total > maxVal) maxVal = existing.total;
      }
    });

    const points: DailyPoint[] = Array.from(dailyMap.values());
    points.forEach((pt, idx) => {
      if (pt.total > 0 && (!peak || pt.total > peak.total)) {
        peak = { ...pt, index: idx };
      }
    });

    return {
      dailyPoints: points,
      hasTransactions: periodExpenses.length > 0,
      maxSpend: Math.ceil(maxVal * 1.15),
      peakPoint: peak as PeakPoint | null,
    };
  }, [expenses, now]);

  // SVG Chart Geometry
  const svgWidth = 380;
  const paddingLeft = 45;
  const paddingRight = 18;
  const paddingTop = 24;
  const paddingBottom = 32;

  const chartAreaWidth = svgWidth - paddingLeft - paddingRight;
  const chartAreaHeight = height - paddingTop - paddingBottom;

  const getX = (index: number) => {
    const total = dailyPoints.length;
    if (total <= 1) return paddingLeft + chartAreaWidth / 2;
    return paddingLeft + (index / (total - 1)) * chartAreaWidth;
  };

  const getY = (amount: number) => {
    const clamped = Math.max(0, Math.min(amount, maxSpend));
    return paddingTop + chartAreaHeight - (clamped / maxSpend) * chartAreaHeight;
  };

  // Build smooth cubic bezier path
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

  const linePoints = useMemo(() => {
    return dailyPoints.map((pt, idx) => ({
      x: getX(idx),
      y: getY(pt.total),
    }));
  }, [dailyPoints, maxSpend, chartAreaWidth, chartAreaHeight]);

  const linePathD = useMemo(() => generateSmoothPath(linePoints), [linePoints]);

  const handlePointTap = (ptData: ActiveDailyPointData) => {
    setActivePoint(ptData);
    if (onPointSelect) onPointSelect(ptData);
  };

  const handleDismissTooltip = () => {
    setActivePoint(null);
    if (onPointSelect) onPointSelect(null);
  };

  // Y-axis tick intervals
  const yTicks = [0, maxSpend * 0.5, maxSpend];

  // X-axis tick intervals (every ~30 days)
  const xTicks = useMemo(() => {
    if (dailyPoints.length === 0) return [];
    return [0, Math.floor(dailyPoints.length / 2), dailyPoints.length - 1];
  }, [dailyPoints]);

  if (loading) {
    return (
      <div className="w-full h-56 rounded-[16px] surface-glass animate-pulse flex items-center justify-center text-muted-foreground type-caption">
        Loading 90-day trajectory...
      </div>
    );
  }

  if (!hasTransactions) {
    return (
      <div className="p-6 rounded-[24px] surface-glass border border-border text-center space-y-2">
        <div className="w-10 h-10 mx-auto rounded-[12px] bg-muted/50 text-muted-foreground border border-border flex items-center justify-center">
          <ChartLine size={20} weight="regular" />
        </div>
        <h4 className="type-headline text-foreground">0 Transactions in 90 Days</h4>
        <p className="type-caption text-muted-foreground max-w-xs mx-auto">
          No transactions found within the last 90 days. Log expenses to view daily trajectories.
        </p>
      </div>
    );
  }

  return (
    <div className="relative w-full space-y-3">
      {/* Main SVG Chart Canvas Area */}
      <div className="relative w-full overflow-hidden rounded-[16px] surface-glass border border-border p-2">
        <svg
          viewBox={`0 0 ${svgWidth} ${height}`}
          className="w-full h-auto overflow-visible select-none"
          role="img"
          aria-label="90-day daily spend trajectory line chart"
        >
          {/* Grid lines */}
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
            {xTicks.map((idx) => {
              const pt = dailyPoints[idx];
              if (!pt) return null;
              const xPos = getX(idx);
              return (
                <text
                  key={`xtick-${idx}`}
                  x={xPos}
                  y={height - paddingBottom + 18}
                  textAnchor="middle"
                  className="text-[12px] font-semibold fill-[var(--text-chart-tick)] select-none"
                >
                  {pt.dateStr}
                </text>
              );
            })}
          </g>

          {/* Line Stroke */}
          <path
            d={linePathD}
            fill="none"
            stroke="hsl(var(--primary))"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="pointer-events-none"
          />

          {/* Direct Label on Peak Point */}
          {peakPoint && (
            <g className="pointer-events-none">
              <text
                x={getX((peakPoint as PeakPoint).index)}
                y={getY((peakPoint as PeakPoint).total) - 8}
                textAnchor="middle"
                className="text-[12px] font-semibold fill-primary font-tabular"
              >
                Peak: {formatINR((peakPoint as PeakPoint).total, { compact: true, showDecimals: false })}
              </text>
            </g>
          )}

          {/* Data Points with 44px accessible touch targets */}
          {dailyPoints.map((pt, idx) => {
            const xPos = getX(idx);
            const yPos = getY(pt.total);
            const isPointActive = activePoint?.timestamp === pt.timestamp;
            const hasSpend = pt.total > 0;

            return (
              <g key={`pt-${idx}`}>
                {/* Visual Dot on non-zero points */}
                {hasSpend && (
                  <circle
                    cx={xPos}
                    cy={yPos}
                    r={isPointActive ? 5.5 : 2.5}
                    fill={isPointActive ? 'hsl(var(--primary))' : 'hsl(var(--card))'}
                    stroke="hsl(var(--primary))"
                    strokeWidth={isPointActive ? 2.5 : 1.5}
                    className="transition-all duration-150 pointer-events-none"
                  />
                )}

                {/* Pulsing ring on active */}
                {isPointActive && (
                  <circle
                    cx={xPos}
                    cy={yPos}
                    r={9}
                    fill="none"
                    stroke="hsl(var(--primary))"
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
                  aria-label={`${pt.dateStr}: ${formatINR(pt.total, { showDecimals: false })}`}
                  onClick={() =>
                    handlePointTap({
                      timestamp: pt.timestamp,
                      dateStr: pt.dateStr,
                      total: pt.total,
                      svgX: xPos,
                      svgY: yPos,
                    })
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handlePointTap({
                        timestamp: pt.timestamp,
                        dateStr: pt.dateStr,
                        total: pt.total,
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
        </svg>

        {/* Tap-Point Popup Tooltip */}
        <AnimatePresence>
          {activePoint && (
            <motion.div
              key={`popup-${activePoint.timestamp}`}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.12 }}
              className="absolute z-30 pointer-events-auto"
              style={{
                left: `${Math.max(16, Math.min(84, (activePoint.svgX / svgWidth) * 100))}%`,
                top: `${Math.max(8, (activePoint.svgY / height) * 100 - 18)}%`,
                transform: 'translate(-50%, -100%)',
              }}
            >
              {/* Glass Tooltip Card */}
              <div className="relative rounded-[16px] p-3 surface-glass-elevated border border-border shadow-elevated min-w-[150px] text-left space-y-1.5">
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

                <div className="type-caption font-medium text-muted-foreground">Daily Spend</div>

                <div className="type-headline font-bold font-tabular text-foreground">
                  {formatINR(activePoint.total, { showDecimals: false })}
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
            <ChartLine size={20} className="text-primary" />
            <span className="text-muted-foreground">
              Daily Spend on <strong className="text-foreground">{activePoint.dateStr}</strong>:
            </span>
            <span className="font-bold font-tabular text-foreground">
              {formatINR(activePoint.total, { showDecimals: false })}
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
