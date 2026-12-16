/**
 * SpendSense v2 - InteractiveLineChart Component
 * 
 * Token-driven multi-series SVG line chart with smooth bezier/polyline paths,
 * interactive point inspection, responsive axes, and screen-reader accessible tables.
 */

import React, { useState, useMemo, useCallback } from 'react';
import { formatINR } from '../../core/format/currency';
import { formatIndianDate } from '../../core/format/date';
import { EmptyState } from '../EmptyState';
import { cn } from '../utils';

export interface ChartPoint {
  x: number | string | Date;
  y: number;
  label?: string;
  meta?: any;
}

export interface ChartSeries {
  id: string;
  label: string;
  data: ChartPoint[];
  color?: string; // Hex, token variable, or CSS color string
  gradientFill?: boolean;
  strokeWidth?: number;
  strokeDasharray?: string;
}

export interface PointSelectEvent {
  seriesId: string;
  seriesLabel: string;
  point: ChartPoint;
  index: number;
  x: number; // SVG pixel coordinate X
  y: number; // SVG pixel coordinate Y
  formattedX: string;
  formattedY: string;
}

export interface InteractiveLineChartProps {
  series: ChartSeries[];
  height?: number;
  width?: number; // Optional; defaults to 100% with viewBox
  curve?: 'bezier' | 'linear';
  showGrid?: boolean;
  showLegend?: boolean;
  showPoints?: boolean;
  gradientFill?: boolean;
  formatX?: (value: number | string | Date) => string;
  formatY?: (value: number) => string;
  onPointSelect?: (event: PointSelectEvent | null) => void;
  selectedPoint?: { seriesId: string; index: number } | null;
  emptyStateTitle?: string;
  emptyStateDescription?: string;
  className?: string;
  ariaLabel?: string;
}

/**
 * Standard default colors using theme tokens: Max 3 coordinated hues.
 */
const DEFAULT_SERIES_COLORS = [
  'hsl(var(--primary))',
  'hsl(var(--accent))',
  'hsl(var(--muted-foreground))',
];

/**
 * Helper to normalize x-axis values into comparable numbers and formatted strings.
 */
function normalizeX(val: number | string | Date, customFormat?: (v: any) => string): { numeric: number; formatted: string } {
  if (customFormat) {
    const formatted = customFormat(val);
    const numeric = typeof val === 'number' ? val : val instanceof Date ? val.getTime() : new Date(val).getTime() || 0;
    return { numeric, formatted };
  }

  if (val instanceof Date) {
    return { numeric: val.getTime(), formatted: formatIndianDate(val, 'short') };
  }

  if (typeof val === 'number') {
    // If it looks like an epoch timestamp (> 1e9)
    if (val > 1000000000) {
      return { numeric: val, formatted: formatIndianDate(val, 'short') };
    }
    return { numeric: val, formatted: String(val) };
  }

  const parsedDate = new Date(val);
  if (!isNaN(parsedDate.getTime()) && String(val).includes('-')) {
    return { numeric: parsedDate.getTime(), formatted: formatIndianDate(parsedDate, 'short') };
  }

  return { numeric: 0, formatted: String(val) };
}

/**
 * Computes smooth cubic bezier control points for a sequence of coordinate points.
 */
function createBezierPath(points: Array<{ x: number; y: number }>): string {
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

    const tension = 0.2;
    const cp1x = p1.x + (p2.x - p0.x) * tension;
    const cp1y = p1.y + (p2.y - p0.y) * tension;

    const cp2x = p2.x - (p3.x - p1.x) * tension;
    const cp2y = p2.y - (p3.y - p1.y) * tension;

    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }

  return d;
}

export const InteractiveLineChart: React.FC<InteractiveLineChartProps> = ({
  series,
  height = 240,
  width = 600,
  curve = 'bezier',
  showGrid = true,
  showLegend = true,
  showPoints = true,
  gradientFill: _gradientFill = false,
  formatX,
  formatY,
  onPointSelect,
  selectedPoint: controlledSelectedPoint,
  emptyStateTitle = 'No chart data available',
  emptyStateDescription = 'Add transactions or adjust your date filters to see financial trends.',
  className,
  ariaLabel = 'Interactive financial line chart',
}) => {
  const [internalHoverPoint, setInternalHoverPoint] = useState<PointSelectEvent | null>(null);
  const [hiddenSeriesIds, setHiddenSeriesIds] = useState<Set<string>>(new Set());

  // Filter out series that are toggled off in the legend
  const visibleSeries = useMemo(() => {
    return series.filter((s) => !hiddenSeriesIds.has(s.id));
  }, [series, hiddenSeriesIds]);

  // Check if all series are empty
  const hasData = useMemo(() => {
    return visibleSeries.some((s) => s.data && s.data.length > 0);
  }, [visibleSeries]);

  // Chart dimensions & layout margins
  const margin = { top: 20, right: 24, bottom: 36, left: 56 };
  const innerWidth = width - margin.left - margin.right;
  const innerHeight = height - margin.top - margin.bottom;

  // Calculate data bounds across all visible series
  const { minX, maxX, minY, maxY, allXPoints } = useMemo(() => {
    let minXVal = Infinity;
    let maxXVal = -Infinity;
    let minYVal = Infinity;
    let maxYVal = -Infinity;
    const xPointsMap = new Map<number | string, { numeric: number; formatted: string }>();

    visibleSeries.forEach((s) => {
      s.data.forEach((p) => {
        const { numeric, formatted } = normalizeX(p.x, formatX);
        const effectiveNumeric = p.x !== undefined && typeof p.x === 'number' && p.x <= 1000 ? p.x : numeric;
        
        if (effectiveNumeric < minXVal) minXVal = effectiveNumeric;
        if (effectiveNumeric > maxXVal) maxXVal = effectiveNumeric;
        if (p.y < minYVal) minYVal = p.y;
        if (p.y > maxYVal) maxYVal = p.y;

        const key = String(p.x instanceof Date ? p.x.getTime() : p.x);
        xPointsMap.set(key, { numeric: effectiveNumeric, formatted });
      });
    });

    if (!isFinite(minYVal)) minYVal = 0;
    if (!isFinite(maxYVal) || maxYVal === minYVal) maxYVal = minYVal + 100;
    if (!isFinite(minXVal)) minXVal = 0;
    if (!isFinite(maxXVal) || maxXVal === minXVal) maxXVal = minXVal + 1;

    // Pad Y axis slightly so points aren't cut off at edges
    const ySpan = maxYVal - minYVal || 100;
    const paddedMinY = Math.max(0, minYVal - ySpan * 0.05);
    const paddedMaxY = maxYVal + ySpan * 0.1;

    return {
      minX: minXVal,
      maxX: maxXVal,
      minY: paddedMinY,
      maxY: paddedMaxY,
      allXPoints: Array.from(xPointsMap.values()),
    };
  }, [visibleSeries, formatX]);

  // Default Y formatter uses Indian INR format
  const formatYValue = useCallback(
    (val: number): string => {
      if (formatY) return formatY(val);
      return formatINR(val, { compact: true, showDecimals: false });
    },
    [formatY]
  );

  // Coordinate mapping functions
  const scaleX = useCallback(
    (numericX: number): number => {
      if (maxX === minX) return margin.left + innerWidth / 2;
      return margin.left + ((numericX - minX) / (maxX - minX)) * innerWidth;
    },
    [minX, maxX, margin.left, innerWidth]
  );

  const scaleY = useCallback(
    (numericY: number): number => {
      if (maxY === minY) return margin.top + innerHeight / 2;
      return margin.top + innerHeight - ((numericY - minY) / (maxY - minY)) * innerHeight;
    },
    [minY, maxY, margin.top, innerHeight]
  );

  // Projected SVG coordinates for each series
  const seriesPlots = useMemo(() => {
    return visibleSeries.map((s, sIdx) => {
      const color = s.color || DEFAULT_SERIES_COLORS[sIdx % DEFAULT_SERIES_COLORS.length];
      const points = s.data.map((p, idx) => {
        const { numeric, formatted } = normalizeX(p.x, formatX);
        const effectiveNumeric = typeof p.x === 'number' && p.x <= 1000 ? p.x : numeric;
        const svgX = scaleX(effectiveNumeric);
        const svgY = scaleY(p.y);
        return {
          original: p,
          index: idx,
          x: svgX,
          y: svgY,
          formattedX: formatted,
          formattedY: formatYValue(p.y),
        };
      });

      const linePath =
        curve === 'bezier'
          ? createBezierPath(points)
          : points.length > 0
          ? `M ${points.map((pt) => `${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`).join(' L ')}`
          : '';

      const baselineY = margin.top + innerHeight;
      const areaPath =
        points.length > 0
          ? `${linePath} L ${points[points.length - 1].x.toFixed(2)} ${baselineY} L ${points[0].x.toFixed(2)} ${baselineY} Z`
          : '';

      return {
        ...s,
        color,
        points,
        linePath,
        areaPath,
      };
    });
  }, [visibleSeries, curve, scaleX, scaleY, margin.top, innerHeight, formatX, formatYValue]);

  // Generate 4 horizontal Y-axis grid ticks
  const yTicks = useMemo(() => {
    const ticks: Array<{ value: number; y: number; label: string }> = [];
    const tickCount = 4;
    for (let i = 0; i <= tickCount; i++) {
      const value = minY + ((maxY - minY) * i) / tickCount;
      const y = scaleY(value);
      ticks.push({
        value,
        y,
        label: formatYValue(Math.round(value)),
      });
    }
    return ticks;
  }, [minY, maxY, scaleY, formatYValue]);

  // Generate X-axis ticks (sample up to 6 distinct labels)
  const xTicks = useMemo(() => {
    if (allXPoints.length === 0) return [];
    if (allXPoints.length <= 6) {
      return allXPoints.map((pt) => ({
        x: scaleX(pt.numeric),
        label: pt.formatted,
      }));
    }

    const step = Math.ceil(allXPoints.length / 5);
    const selected: Array<{ x: number; label: string }> = [];
    for (let i = 0; i < allXPoints.length; i += step) {
      selected.push({
        x: scaleX(allXPoints[i].numeric),
        label: allXPoints[i].formatted,
      });
    }
    // Always include the last point
    const last = allXPoints[allXPoints.length - 1];
    if (selected[selected.length - 1]?.label !== last.formatted) {
      selected.push({
        x: scaleX(last.numeric),
        label: last.formatted,
      });
    }
    return selected;
  }, [allXPoints, scaleX]);

  // Determine active/hovered point
  const activePoint = useMemo(() => {
    if (controlledSelectedPoint) {
      const s = seriesPlots.find((sp) => sp.id === controlledSelectedPoint.seriesId);
      if (s && s.points[controlledSelectedPoint.index]) {
        const pt = s.points[controlledSelectedPoint.index];
        return {
          seriesId: s.id,
          seriesLabel: s.label,
          point: pt.original,
          index: pt.index,
          x: pt.x,
          y: pt.y,
          formattedX: pt.formattedX,
          formattedY: pt.formattedY,
        };
      }
    }
    return internalHoverPoint;
  }, [controlledSelectedPoint, internalHoverPoint, seriesPlots]);

  const handlePointSelect = (event: PointSelectEvent) => {
    setInternalHoverPoint(event);
    if (onPointSelect) {
      onPointSelect(event);
    }
  };

  const handlePointerLeave = () => {
    if (!controlledSelectedPoint) {
      setInternalHoverPoint(null);
      if (onPointSelect) {
        onPointSelect(null);
      }
    }
  };

  const toggleSeries = (seriesId: string) => {
    setHiddenSeriesIds((prev) => {
      const next = new Set(prev);
      if (next.has(seriesId)) {
        next.delete(seriesId);
      } else {
        // Prevent hiding all series
        if (next.size < series.length - 1) {
          next.add(seriesId);
        }
      }
      return next;
    });
  };

  if (!hasData) {
    return (
      <div className={cn('w-full py-6 flex items-center justify-center', className)}>
        <EmptyState
          title={emptyStateTitle}
          description={emptyStateDescription}
          className="border-dashed"
        />
      </div>
    );
  }

  return (
    <div className={cn('w-full flex flex-col', className)}>
      {/* Legend */}
      {showLegend && series.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-3 px-1">
          {series.map((s, idx) => {
            const isHidden = hiddenSeriesIds.has(s.id);
            const color = s.color || DEFAULT_SERIES_COLORS[idx % DEFAULT_SERIES_COLORS.length];
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => toggleSeries(s.id)}
                aria-pressed={!isHidden}
                className={cn(
                  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[12px] type-caption font-semibold transition-all min-h-[36px]',
                  'border cursor-pointer select-none',
                  isHidden
                    ? 'opacity-40 border-transparent bg-transparent text-muted-foreground'
                    : 'bg-card/60 border-border/80 text-foreground shadow-xs'
                )}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: color }}
                />
                <span>{s.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* SVG Chart Container */}
      <div className="relative w-full overflow-hidden select-none" onMouseLeave={handlePointerLeave}>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto overflow-visible"
          role="img"
          aria-label={ariaLabel}
        >
          {/* Grid lines & Y-axis labels */}
          {showGrid && (
            <g className="grid-lines" strokeDasharray="3 3">
              {yTicks.map((tick, i) => (
                <g key={`ytick-${i}`}>
                  <line
                    x1={margin.left}
                    y1={tick.y}
                    x2={width - margin.right}
                    y2={tick.y}
                    stroke="hsl(var(--border))"
                    strokeWidth="1"
                    strokeOpacity="0.7"
                  />
                  <text
                    x={margin.left - 8}
                    y={tick.y + 4}
                    textAnchor="end"
                    className="fill-[var(--text-chart-tick)] text-[12px] font-semibold font-mono tracking-tight font-tabular"
                  >
                    {tick.label}
                  </text>
                </g>
              ))}
            </g>
          )}

          {/* X-axis ticks & labels */}
          <g className="x-axis">
            {xTicks.map((tick, i) => (
              <text
                key={`xtick-${i}`}
                x={tick.x}
                y={height - margin.bottom + 18}
                textAnchor="middle"
                className="fill-[var(--text-chart-tick)] text-[12px] font-semibold"
              >
                {tick.label}
              </text>
            ))}
          </g>

          {/* Series Lines */}
          {seriesPlots.map((s) => (
            <path
              key={`line-${s.id}`}
              d={s.linePath}
              fill="none"
              stroke={s.color}
              strokeWidth={s.strokeWidth || 2.5}
              strokeDasharray={s.strokeDasharray}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="transition-all duration-150 pointer-events-none"
            />
          ))}

          {/* Active Crosshair Line */}
          {activePoint && (
            <line
              x1={activePoint.x}
              y1={margin.top}
              x2={activePoint.x}
              y2={height - margin.bottom}
              stroke="hsl(var(--primary))"
              strokeWidth="1.5"
              strokeDasharray="2 2"
              className="pointer-events-none opacity-80"
            />
          )}

          {/* Points & Interactive Hit Targets */}
          {seriesPlots.map((s) =>
            s.points.map((pt) => {
              const isActive =
                activePoint?.seriesId === s.id && activePoint?.index === pt.index;

              return (
                <g key={`pt-${s.id}-${pt.index}`}>
                  {/* Visual Point */}
                  {showPoints && (
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isActive ? 6 : 3.5}
                      fill={isActive ? s.color : 'hsl(var(--card))'}
                      stroke={s.color}
                      strokeWidth={isActive ? 3 : 2}
                      className="transition-all duration-150 pointer-events-none"
                    />
                  )}

                  {/* Active point outer ring */}
                  {isActive && (
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={10}
                      fill="none"
                      stroke={s.color}
                      strokeWidth="1.5"
                      strokeOpacity="0.4"
                      className="pointer-events-none"
                    />
                  )}

                  {/* Accessible invisible hit target */}
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={18}
                    fill="transparent"
                    className="cursor-pointer"
                    onMouseEnter={() =>
                      handlePointSelect({
                        seriesId: s.id,
                        seriesLabel: s.label,
                        point: pt.original,
                        index: pt.index,
                        x: pt.x,
                        y: pt.y,
                        formattedX: pt.formattedX,
                        formattedY: pt.formattedY,
                      })
                    }
                    onTouchStart={() =>
                      handlePointSelect({
                        seriesId: s.id,
                        seriesLabel: s.label,
                        point: pt.original,
                        index: pt.index,
                        x: pt.x,
                        y: pt.y,
                        formattedX: pt.formattedX,
                        formattedY: pt.formattedY,
                      })
                    }
                  />
                </g>
              );
            })
          )}
        </svg>

        {/* Floating Tooltip Popover */}
        {activePoint && (
          <div
            className="absolute z-20 pointer-events-none transform -translate-x-1/2 -translate-y-full transition-all duration-75"
            style={{
              left: `${(activePoint.x / width) * 100}%`,
              top: `${(activePoint.y / height) * 100 - 4}%`,
            }}
          >
            <div
              className={cn(
                'px-3 py-2 rounded-[12px] border text-xs',
                'bg-card/95 border-border/80 text-foreground whitespace-nowrap'
              )}
            >
              <div className="flex items-center gap-1.5 font-medium">
                <span
                  className="w-2 h-2 rounded-full inline-block shrink-0"
                  style={{
                    backgroundColor:
                      series.find((s) => s.id === activePoint.seriesId)?.color ||
                      'hsl(var(--primary))',
                  }}
                />
                <span className="type-caption text-muted-foreground">{activePoint.seriesLabel}</span>
              </div>
              <div className="type-subhead font-semibold font-tabular tracking-tight text-foreground mt-0.5">
                {activePoint.formattedY}
              </div>
              <div className="type-caption text-muted-foreground">{activePoint.formattedX}</div>
            </div>
          </div>
        )}
      </div>

      {/* A11y hidden text summary for screen readers */}
      <div className="sr-only">
        <h4>{ariaLabel}</h4>
        <table>
          <caption>Summary of series data</caption>
          <thead>
            <tr>
              <th scope="col">Series</th>
              <th scope="col">Date / Period</th>
              <th scope="col">Value</th>
            </tr>
          </thead>
          <tbody>
            {visibleSeries.flatMap((s) =>
              s.data.map((p, idx) => {
                const { formatted } = normalizeX(p.x, formatX);
                return (
                  <tr key={`${s.id}-${idx}`}>
                    <td>{s.label}</td>
                    <td>{formatted}</td>
                    <td>{formatYValue(p.y)}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
