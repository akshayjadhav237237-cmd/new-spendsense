/**
 * Summary insights for the selected period (this month, last month, the year):
 *  - Top category, with a donut showing how spending splits across categories
 *  - How the top category compares with the period before
 */

import { spentAmount } from '@/core/format/spent';
import React, { useMemo, useState } from 'react';
import { ChartPieSlice, TrendDown, TrendUp, Minus } from '@/ui/icons';
import { useExpenses } from '../../core/data';
import { formatINR } from '../../core/format/currency';
import { MONTH_NAMES } from '../../core/format/date';
import { getCategoryIconComponent } from '../../ui/icons';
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

const sliceColor = (s: Slice) => (s.id === '__other' ? 'var(--text-secondary)' : 'var(--accent)');
const sliceOpacity = (s: Slice, i: number) => (s.id === '__other' ? 0.25 : SLICE_OPACITY[i] ?? 0.2);

function periodNoun(period: SummaryPeriod, start: number): string {
  const d = new Date(start);
  return period === 'this-year' ? String(d.getFullYear()) : MONTH_NAMES[d.getMonth()];
}

const Donut: React.FC<{ slices: Slice[]; total: number; active: string | null; onPick: (id: string | null) => void }> = ({
  slices,
  total,
  active,
  onPick,
}) => {
  const size = 136;
  const stroke = 16;
  const grow = 6; // the picked slice gets this much thicker
  // Leave room for the thicker picked slice so its edge isn't cut off.
  const r = (size - stroke - grow) / 2;
  const c = 2 * Math.PI * r;
  let offset = 0;
  const activeSlice = slices.find((s) => s.id === active) || null;

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} role="img" aria-label="Spending by category" overflow="visible">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--accent-subtle)" strokeWidth={stroke} />
        {slices.map((s, i) => {
          const len = (s.amount / total) * c;
          const gap = slices.length > 1 ? Math.min(2, len / 3) : 0;
          const el = (
            <circle
              key={s.id}
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={sliceColor(s)}
              strokeOpacity={(sliceOpacity(s, i)) * (active && active !== s.id ? 0.35 : 1)}
              strokeWidth={active === s.id ? stroke + grow : stroke}
              strokeDasharray={`${Math.max(0, len - gap)} ${c}`}
              strokeDashoffset={-offset}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
              onClick={() => onPick(active === s.id ? null : s.id)}
              className="cursor-pointer transition-[stroke-width,stroke-opacity] duration-150"
            />
          );
          offset += len;
          return el;
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-4">
        <span className="type-caption text-[var(--text-secondary)] truncate max-w-full">
          {activeSlice ? activeSlice.name : 'Total'}
        </span>
        <span className="type-subhead font-semibold font-tabular text-[var(--text-primary)]">
          {formatINR(activeSlice ? activeSlice.amount : total, {
            compact: (activeSlice ? activeSlice.amount : total) >= 1_000_000,
            showDecimals: false,
          })}
        </span>
      </div>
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
    const slices: Slice[] = sorted.slice(0, MAX_SLICES).map((c) => ({ ...c, pct: pct(c.amount) }));
    const rest = sorted.slice(MAX_SLICES).reduce((s, c) => s + c.amount, 0);
    if (rest > 0) slices.push({ id: '__other', name: 'Everything else', amount: rest, pct: pct(rest) });

    // Compare the top category with the period before
    const prevName = range.prevLabel;
    let comparisonText = '';
    let comparisonType: 'decrease' | 'increase' | 'flat' | 'new' = 'new';
    if (topCat && total > 0) {
      const prevCatSpent = expenses
        .filter((e) => (e.category_id || 'other') === topCat.id && e.date >= range.prevStartDate && e.date <= range.prevEndDate)
        .reduce((sum, e) => sum + spentAmount(e), 0);
      const nowStr = formatINR(topCat.amount, { showDecimals: false });
      const prevStr = formatINR(prevCatSpent, { showDecimals: false });
      if (prevCatSpent > 0) {
        const diff = topCat.amount - prevCatSpent;
        const p = Math.round((Math.abs(diff) / prevCatSpent) * 100);
        comparisonType = diff < 0 ? 'decrease' : diff > 0 ? 'increase' : 'flat';
        if (diff === 0) comparisonText = `Same as ${prevName} on ${topCat.name}.`;
        else if (p > 150 || prevCatSpent < 500)
          comparisonText = `${nowStr} on ${topCat.name}, ${diff > 0 ? 'up' : 'down'} from ${prevStr} in ${prevName}.`;
        else comparisonText = `You spent ${p}% ${diff < 0 ? 'less' : 'more'} on ${topCat.name} than in ${prevName}.`;
      } else {
        comparisonText = `${nowStr} on ${topCat.name}. Nothing there in ${prevName}.`;
      }
    }

    return { total, topCat, slices, comparisonText, comparisonType };
  }, [expenses, range]);

  if (loading) {
    return <div className="glass-flat rounded-[24px] h-[120px] animate-pulse" aria-hidden="true" />;
  }

  const noun = periodNoun(period, range.startDate);
  const TopCatIcon = insights.topCat ? getCategoryIconComponent(insights.topCat.name) : ChartPieSlice;
  const ShiftIcon =
    insights.comparisonType === 'decrease' ? TrendDown : insights.comparisonType === 'increase' ? TrendUp : Minus;
  const shiftTone =
    insights.comparisonType === 'decrease'
      ? 'text-[var(--semantic-success-fg)]'
      : insights.comparisonType === 'increase'
        ? 'text-[var(--semantic-expense-fg)]'
        : 'text-[var(--text-secondary)]';

  return (
    <div className="glass-flat rounded-[24px] divide-y divide-[var(--border-subtle)]">
      <div className="flex items-center gap-3 px-4 py-3.5 min-h-[56px]">
        <div className="w-10 h-10 rounded-full bg-[var(--accent-subtle)] text-[var(--accent)] flex items-center justify-center shrink-0">
          <TopCatIcon size={20} weight="regular" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="type-caption text-[var(--text-secondary)]">Top category in {noun}</p>
          <p className="type-subhead text-[var(--text-primary)] font-semibold truncate">
            {insights.topCat ? insights.topCat.name : `Nothing spent in ${noun}`}
          </p>
        </div>
        {insights.topCat && (
          <div className="text-right shrink-0">
            <p className="type-subhead font-semibold font-tabular text-[var(--text-primary)]">
              {formatINR(insights.topCat.amount, { showDecimals: false })}
            </p>
            <p className="type-caption text-[var(--text-secondary)] font-tabular">{insights.slices[0]?.pct ?? 0}%</p>
          </div>
        )}
      </div>

      {insights.slices.length > 0 && (
        <div className="flex items-center gap-4 px-4 py-4">
          <Donut slices={insights.slices} total={insights.total} active={activeSlice} onPick={setActiveSlice} />
          <ul className="flex-1 min-w-0">
            {insights.slices.map((s, i) => {
              const dimmed = activeSlice !== null && activeSlice !== s.id;
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => setActiveSlice(activeSlice === s.id ? null : s.id)}
                    aria-pressed={activeSlice === s.id}
                    className={`w-full min-h-[44px] flex items-center gap-2.5 text-left transition-opacity ${
                      dimmed ? 'opacity-40' : ''
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ background: sliceColor(s), opacity: sliceOpacity(s, i) }}
                    />
                    <span
                      className={`flex-1 min-w-0 truncate type-footnote text-[var(--text-primary)] ${
                        activeSlice === s.id ? 'font-semibold' : ''
                      }`}
                    >
                      {s.name}
                    </span>
                    <span className="shrink-0 type-footnote font-tabular text-[var(--text-secondary)]">{s.pct}%</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {insights.comparisonText && (
        <div className="flex items-center gap-3 px-4 py-3.5 min-h-[56px]">
          <div className={`w-10 h-10 rounded-full bg-[var(--accent-subtle)] flex items-center justify-center shrink-0 ${shiftTone}`}>
            <ShiftIcon size={20} weight="bold" />
          </div>
          <p className="type-footnote text-[var(--text-primary)] flex-1 min-w-0 break-words">{insights.comparisonText}</p>
        </div>
      )}
    </div>
  );
};
