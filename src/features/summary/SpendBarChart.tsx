import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { formatINR } from '../../core/format/currency';
import { useReducedMotion } from '../../core/motion';
import { usePrivacy } from '../../core/privacy';
import { Money } from '../../ui/Money';

export interface SpendBarItem {
  key: string;
  amount: number;
  dateStr: string;
  tick: string;
}

export interface SpendBarChartProps {
  items: SpendBarItem[];
  headerLabel: string;
  totalAmount: number;
  ariaLabel: string;
  height?: number;
  selectedIndex: number | null;
  onSelectIndex: (index: number | null) => void;
  /** Optional hook to expose SVG coordinates on selection changes. */
  onGeometry?: (geom: { getX: (idx: number) => number; getY: (val: number) => number }) => void;
  formatValue?: (amount: number, opts?: { compact?: boolean }) => string;
}

export const SpendBarChart: React.FC<SpendBarChartProps> = ({
  items,
  headerLabel,
  totalAmount,
  ariaLabel,
  height = 220,
  selectedIndex,
  onSelectIndex,
  formatValue,
}) => {
  const isReducedMotion = useReducedMotion();
  const { isAmountsHidden } = usePrivacy();
  const filterId = useId();
  const [isRendered, setIsRendered] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const isPointerDownRef = useRef(false);
  const didDragRef = useRef(false);
  const startIndexRef = useRef<number | null>(null);
  const prevSelectedRef = useRef<number | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setIsRendered(true), 50);
    return () => clearTimeout(timer);
  }, []);

  const maxAmount = useMemo(() => {
    const m = Math.max(0, ...items.map((p) => p.amount));
    if (m <= 0) return 100;
    // Round the half-way gridline up to 1, 2, 2.5 or 5 x 10^n so all three labels read cleanly.
    const half = (m * 1.05) / 2;
    const pow = Math.pow(10, Math.floor(Math.log10(half)));
    const step = [1, 2, 2.5, 5, 10].find((s) => s * pow >= half) ?? 10;
    return step * pow * 2;
  }, [items]);

  const svgWidth = 380;
  const paddingLeft = 40;
  const paddingRight = 8;
  const paddingTop = 12;
  const paddingBottom = 26;
  const chartAreaWidth = svgWidth - paddingLeft - paddingRight;
  const chartAreaHeight = height - paddingTop - paddingBottom;
  const count = Math.max(1, items.length);
  const slot = chartAreaWidth / count;
  const barWidth = Math.max(1.5, Math.min(18, slot * 0.62));
  const getX = (idx: number) => paddingLeft + (idx + 0.5) * slot;
  const getY = (amount: number) =>
    paddingTop + chartAreaHeight - (Math.max(0, Math.min(amount, maxAmount)) / maxAmount) * chartAreaHeight;

  const xTicks = useMemo(() => {
    if (items.length === 0) return [];
    const ticks: number[] = [0];
    if (items.length >= 10) ticks.push(Math.floor((items.length - 1) / 2));
    if (items.length > 1) ticks.push(items.length - 1);
    return Array.from(new Set(ticks));
  }, [items.length]);

  const fmt = (val: number, compact = false) =>
    formatValue
      ? formatValue(val, { compact })
      : formatINR(val, compact ? { compact } : { showDecimals: false });

  const activeItem =
    selectedIndex !== null && selectedIndex >= 0 && selectedIndex < items.length
      ? items[selectedIndex]
      : null;

  const clientXToIndex = (clientX: number): number => {
    const el = svgRef.current;
    if (!el || items.length === 0) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    const svgX = ((clientX - rect.left) / rect.width) * svgWidth;
    const raw = Math.floor((svgX - paddingLeft) / slot);
    return Math.max(0, Math.min(items.length - 1, raw));
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (items.length === 0) return;
    isPointerDownRef.current = true;
    didDragRef.current = false;
    const idx = clientXToIndex(e.clientX);
    startIndexRef.current = idx;
    prevSelectedRef.current = selectedIndex;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointer
    }
    if (idx !== selectedIndex) {
      onSelectIndex(idx);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isPointerDownRef.current || items.length === 0) return;
    const idx = clientXToIndex(e.clientX);
    if (startIndexRef.current !== null && idx !== startIndexRef.current) {
      didDragRef.current = true;
    }
    if (idx !== selectedIndex) {
      onSelectIndex(idx);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isPointerDownRef.current) return;
    isPointerDownRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    if (!didDragRef.current && startIndexRef.current !== null && startIndexRef.current === prevSelectedRef.current) {
      onSelectIndex(null);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<SVGSVGElement>) => {
    if (items.length === 0) return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const next = selectedIndex === null ? items.length - 1 : Math.max(0, selectedIndex - 1);
      onSelectIndex(next);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = selectedIndex === null ? 0 : Math.min(items.length - 1, selectedIndex + 1);
      onSelectIndex(next);
    } else if (e.key === 'Home') {
      e.preventDefault();
      onSelectIndex(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      onSelectIndex(items.length - 1);
    } else if (e.key === 'Escape' && selectedIndex !== null) {
      e.preventDefault();
      onSelectIndex(null);
    }
  };

  const activeX = selectedIndex !== null && activeItem ? getX(selectedIndex) : null;

  return (
    <div className="rounded-[16px] glass-flat px-3 pt-3 pb-2">
      <div className="flex items-baseline justify-between gap-2 px-1" aria-live="polite">
        <span className="type-caption text-[var(--text-secondary)] truncate">
          {activeItem ? activeItem.dateStr : headerLabel}
        </span>
        <span className="type-headline font-bold font-tabular text-[var(--text-primary)]">
          <Money formatted={fmt(activeItem ? activeItem.amount : totalAmount)} />
        </span>
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${svgWidth} ${height}`}
        className="w-full h-auto select-none cursor-crosshair rounded-[12px] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        style={{ touchAction: 'pan-y' }}
        role="slider"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-valuemin={1}
        aria-valuemax={count}
        aria-valuenow={selectedIndex !== null ? selectedIndex + 1 : count}
        aria-valuetext={
          activeItem
            ? `${activeItem.dateStr}: ${fmt(activeItem.amount)}`
            : `${headerLabel}: ${fmt(totalAmount)}`
        }
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={handleKeyDown}
      >
        {isAmountsHidden && (
          <defs>
            <filter id={filterId} x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="3.5" />
            </filter>
          </defs>
        )}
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
              {isAmountsHidden ? (
                <rect
                  x={4}
                  y={yPos - 6}
                  width={paddingLeft - 10}
                  height={12}
                  rx={6}
                  fill="var(--text-chart-tick)"
                  opacity={0.18}
                  filter={`url(#${filterId})`}
                  aria-hidden="true"
                />
              ) : (
                <text
                  x={paddingLeft - 6}
                  y={yPos + 3.5}
                  textAnchor="end"
                  className="type-caption fill-[var(--text-chart-tick)] font-tabular select-none"
                >
                  {fmt(val, true)}
                </text>
              )}
            </g>
          );
        })}

        {xTicks.map((idx, i) => (
          <text
            key={`xtick-${idx}`}
            x={getX(idx)}
            y={height - 6}
            textAnchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'}
            className="type-caption fill-[var(--text-chart-tick)] select-none"
          >
            {items[idx]?.tick}
          </text>
        ))}

        {activeX !== null && (
          <line
            x1={activeX}
            y1={paddingTop}
            x2={activeX}
            y2={paddingTop + chartAreaHeight}
            stroke="var(--accent)"
            strokeWidth="1"
            strokeOpacity="0.4"
            strokeDasharray="3 3"
            className="pointer-events-none"
          />
        )}

        {items.map((pt, idx) => {
          if (pt.amount <= 0) return null;
          const x = getX(idx);
          const y = getY(pt.amount);
          const h = paddingTop + chartAreaHeight - y;
          const active = selectedIndex === idx;
          const dim = selectedIndex !== null && !active;
          return (
            <rect
              key={pt.key}
              x={x - barWidth / 2}
              y={y}
              width={barWidth}
              height={Math.max(2, h)}
              rx={Math.min(3, barWidth / 2)}
              fill="var(--accent)"
              opacity={dim ? 0.35 : 1}
              className="pointer-events-none"
              style={{
                transformOrigin: `${x}px ${paddingTop + chartAreaHeight}px`,
                transform: isRendered || isReducedMotion ? 'scaleY(1)' : 'scaleY(0)',
                transition: isReducedMotion ? 'none' : 'transform 450ms cubic-bezier(0.32, 0.72, 0, 1), opacity 120ms',
              }}
            />
          );
        })}
      </svg>
    </div>
  );
};
