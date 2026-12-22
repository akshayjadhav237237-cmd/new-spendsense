/**
 * Summary breakdown for the selected period (this month, last month, the year):
 *  - Centered interactive donut with a clean legend below (top 5 + Other)
 *  - One-line comparison of the top category with the period before
 */

import { spentAmount } from '@/core/format/spent';
import React, { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { TrendDown, TrendUp, Minus, ChartPieSlice } from '@/ui/icons';
import { useExpenses } from '../../core/data';
import { useMoneyText } from '../../core/privacy';
import { Money } from '../../ui/Money';
import { getPeriodDateRange } from './dateUtils';
import type { SummaryPeriod } from './types';

export interface SummaryInsightsProps {
  period?: SummaryPeriod;
}

interface Slice {
  id: string;
  name: string;
  amount: number;
  pct: number;
}

// One hue, stepped down: the chart stays calm and still reads in order.
const SLICE_OPACITY = [1, 0.72, 0.5, 0.34, 0.22];
const MAX_SLICES = 5;
const NOTHING_SPENT: Partial<Record<SummaryPeriod, string>> = {
  'this-month': 'Nothing spent this month',
  'last-month': 'Nothing spent last month',
};
const SLICE_SPRING = { type: 'spring' as const, stiffness: 420, damping: 32 };

const sliceColor = (s: Slice) => (s.id === '__other' ? 'var(--text-secondary)' : 'var(--accent)');
const sliceOpacity = (s: Slice, i: number) => (s.id === '__other' ? 0.25 : SLICE_OPACITY[i] ?? 0.2);

const Donut: React.FC<{
  slices: Slice[];
  total: number;
  active: string | null;
  onPick: (id: string | null) => void;
}> = ({ slices, total, active, onPick }) => {
  const money = useMoneyText();
  const prefersReducedMotion = useReducedMotion();
  const size = 180;
  const stroke = 20;
  const grow = 8;
  // Leave padding inside the viewBox so the expanded active slice is never clipped.
  const r = (size - stroke - grow - 8) / 2;
  const c = 2 * Math.PI * r;
  let offset = 0;
  const activeSlice = slices.find((s) => s.id === active) || null;
  const displayAmount = activeSlice ? activeSlice.amount : total;

  return (
    <div className="relative mx-auto shrink-0" style={{ width: size, height: size }}>
      <svg
        viewBox={`0 0 ${size} ${size}`}
        width={size}
        height={size}
        role="img"
        aria-label="Spending by category"
        overflow="visible"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--accent-subtle)"
          strokeWidth={stroke}
        />
        {slices.map((s, i) => {
          const len = total > 0 ? (s.amount / total) * c : 0;
          const gap = slices.length > 1 ? Math.min(2, len / 3) : 0;
          const isActive = active === s.id;
          const targetOpacity = sliceOpacity(s, i) * (active && !isActive ? 0.3 : 1);
          const targetWidth = isActive ? stroke + grow : stroke;
          const el = (
            <motion.circle
              key={s.id}
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={sliceColor(s)}
              strokeDasharray={`${Math.max(0, len - gap)} ${c}`}
              strokeDashoffset={-offset}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
              initial={false}
              animate={{
                strokeWidth: targetWidth,
                strokeOpacity: targetOpacity,
              }}
              transition={prefersReducedMotion ? { duration: 0 } : SLICE_SPRING}
              onClick={() => onPick(isActive ? null : s.id)}
              className="cursor-pointer"
            />
          );
          offset += len;
          return el;
        })}
      </svg>

      {activeSlice ? (
        <button
          type="button"
          onClick={() => onPick(null)}
          aria-label={`Showing ${activeSlice.name}, ${money(activeSlice.amount, { showDecimals: false })}, ${activeSlice.pct}%. Tap to show total.`}
          className="absolute inset-[28px] flex flex-col items-center justify-center rounded-full px-2 text-center outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <span className="type-caption text-[var(--text-secondary)] leading-tight break-words max-w-full">
            {activeSlice.name}
          </span>
          <span className="type-headline font-bold font-tabular text-[var(--text-primary)] leading-tight mt-0.5">
            <Money
              amount={displayAmount}
              compact={displayAmount >= 1_000_000}
              noPeek
            />
          </span>
          <span className="type-caption font-tabular text-[var(--text-secondary)] mt-0.5">
            {activeSlice.pct}%
          </span>
        </button>
      ) : (
        <div className="pointer-events-none absolute inset-[28px] flex flex-col items-center justify-center px-2 text-center">
          <span className="type-caption text-[var(--text-secondary)] leading-tight">Total</span>
          <span className="type-headline font-bold font-tabular text-[var(--text-primary)] leading-tight mt-0.5">
            <Money
              amount={displayAmount}
              compact={displayAmount >= 1_000_000}
              noPeek
            />
          </span>
        </div>
      )}
    </div>
  );
};

export const SummaryInsights: React.FC<SummaryInsightsProps> = ({ period = 'this-month' }) => {
  const { expenses, loading } = useExpenses();
  const [activeSlice, setActiveSlice] = useState<string | null>(null);
  const range = useMemo(() => getPeriodDateRange(period), [period]);

  const insights = useMemo(() => {
    const inPeriod = expenses.filter((e) => e.date >= range.startDate && e.date <= range.endDate);
    const total = inPeriod.reduce((sum, e) => sum + spentAmount(e), 0);

    const byCat = new Map<string, { id: string; name: string; amount: number }>();
    inPeriod.forEach((e) => {
      const id = e.category_id || 'other';
      const cur = byCat.get(id) || { id, name: e.category_name || 'Other', amount: 0 };
      cur.amount += spentAmount(e);
      byCat.set(id, cur);
    });
    const sorted = Array.from(byCat.values()).sort((a, b) => b.amount - a.amount);
    const topCat = sorted[0] || null;

    const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);
    const rawSlices: Slice[] = sorted
      .slice(0, MAX_SLICES)
      .map((c) => ({ ...c, pct: pct(c.amount) }));
    const rest = sorted.slice(MAX_SLICES).reduce((s, c) => s + c.amount, 0);
    if (rest > 0) {
      rawSlices.push({ id: '__other', name: 'Other', amount: rest, pct: pct(rest) });
    }
    const slices = rawSlices.filter((s) => s.pct > 0);

    // Compare the top category with the period before
    const prevName = range.prevLabel;
    let comparisonNode: React.ReactNode = null;
    let comparisonType: 'decrease' | 'increase' | 'flat' | 'new' = 'new';
    if (topCat && total > 0) {
      const prevCatSpent = expenses
        .filter(
          (e) =>
            (e.category_id || 'other') === topCat.id &&
            e.date >= range.prevStartDate &&
            e.date <= range.prevEndDate
        )
        .reduce((sum, e) => sum + spentAmount(e), 0);
      if (prevCatSpent > 0) {
        const diff = topCat.amount - prevCatSpent;
        const p = Math.round((Math.abs(diff) / prevCatSpent) * 100);
        comparisonType = diff < 0 ? 'decrease' : diff > 0 ? 'increase' : 'flat';
        if (diff === 0) comparisonNode = <>Same as {prevName} on {topCat.name}.</>;
        else if (p > 150 || prevCatSpent < 500)
          comparisonNode = (
            <>
              <Money amount={topCat.amount} /> on {topCat.name}, {diff > 0 ? 'up' : 'down'} from{' '}
              <Money amount={prevCatSpent} /> in {prevName}.
            </>
          );
        else
          comparisonNode = (
            <>
              You spent {p}% {diff < 0 ? 'less' : 'more'} on {topCat.name} than in {prevName}.
            </>
          );
      } else {
        comparisonNode = (
          <>
            <Money amount={topCat.amount} /> on {topCat.name}. Nothing there in {prevName}.
          </>
        );
      }
    }

    return { total, topCat, slices, comparisonNode, comparisonType };
  }, [expenses, range]);

  if (loading) {
    return <div className="glass-flat rounded-[24px] h-[220px] animate-pulse" aria-hidden="true" />;
  }

  const ShiftIcon =
    insights.comparisonType === 'decrease'
      ? TrendDown
      : insights.comparisonType === 'increase'
        ? TrendUp
        : Minus;
  const shiftTone =
    insights.comparisonType === 'decrease'
      ? 'text-[var(--semantic-success-fg)]'
      : insights.comparisonType === 'increase'
        ? 'text-[var(--semantic-expense-fg)]'
        : 'text-[var(--text-secondary)]';

  if (insights.slices.length === 0) {
    return (
      <div className="glass-flat rounded-[24px] px-4 py-6 flex flex-col items-center gap-2 text-center">
        <div className="w-10 h-10 rounded-full bg-[var(--accent-subtle)] text-[var(--text-secondary)] flex items-center justify-center">
          <ChartPieSlice size={20} weight="regular" />
        </div>
        <p className="type-subhead font-semibold text-[var(--text-primary)]">
          {NOTHING_SPENT[period] ?? `Nothing spent in ${range.label}`}
        </p>
      </div>
    );
  }

  return (
    <div className="glass-flat rounded-[24px] overflow-hidden divide-y divide-[var(--border-subtle)]">
      <div className="px-4 py-5 space-y-5">
        <Donut
          slices={insights.slices}
          total={insights.total}
          active={activeSlice}
          onPick={setActiveSlice}
        />

        <ul className="w-full space-y-1">
          {insights.slices.map((s, i) => {
            const isActive = activeSlice === s.id;
            const dimmed = activeSlice !== null && !isActive;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => setActiveSlice(isActive ? null : s.id)}
                  aria-pressed={isActive}
                  className={`w-full min-h-[44px] px-3 py-2 rounded-[14px] flex items-center gap-3 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                    isActive
                      ? 'bg-[var(--accent-subtle)]'
                      : 'hover:bg-[color-mix(in_oklab,var(--text-primary)_4%,transparent)]'
                  } ${dimmed ? 'opacity-50' : ''}`}
                >
                  <span
                    aria-hidden="true"
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ background: sliceColor(s), opacity: sliceOpacity(s, i) }}
                  />
                  <span
                    className={`flex-1 min-w-0 break-words type-footnote text-[var(--text-primary)] ${
                      isActive ? 'font-semibold' : ''
                    }`}
                  >
                    {s.name}
                  </span>
                  <span className="shrink-0 type-footnote font-semibold font-tabular text-[var(--text-primary)]">
                    <Money amount={s.amount} noPeek />
                  </span>
                  <span className="shrink-0 w-10 text-right type-caption font-tabular text-[var(--text-secondary)]">
                    {s.pct}%
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {insights.comparisonNode && (
        <div className="flex items-center gap-3 px-4 py-3.5 min-h-[56px]">
          <div
            className={`w-10 h-10 rounded-full bg-[var(--accent-subtle)] flex items-center justify-center shrink-0 ${shiftTone}`}
          >
            <ShiftIcon size={20} weight="bold" />
          </div>
          <p className="type-footnote text-[var(--text-primary)] flex-1 min-w-0 break-words">
            {insights.comparisonNode}
          </p>
        </div>
      )}
    </div>
  );
};
