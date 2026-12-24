/**
 * SpendSense v2 - SpendHeatmap Component
 *
 * Month calendar that shades each day by how much was spent.
 * - Round day markers on a quiet grid (no boxed tiles)
 * - Tapping a day lists its spends right under the calendar (no popup)
 * - Tap the same day again to clear it
 */

import React, { useEffect, useState } from 'react';
import { CaretLeft, CaretRight } from '@/ui/icons';
import { CategoryIcon } from '../../ui';
import { formatINR, formatIndianDate, formatIndianTime } from '../../core/format';
import { usePrivacy } from '@/core/privacy';
import { Money } from '../../ui/Money';
import type { ExpenseWithDetails } from '../../db/types';
import { WEEKDAY_LABELS, type HeatmapDay } from './heatmapEngine';
import { useHeatmap } from './useHeatmap';

export interface SpendHeatmapProps {
  expenses?: ExpenseWithDetails[];
  initialYear?: number;
  initialMonth?: number;
  maxDate?: Date;
  onSelectDay?: (day: HeatmapDay) => void;
  onSelectExpense?: (expense: ExpenseWithDetails) => void;
  className?: string;
  /** Kept for compatibility; the stat tiles were removed. */
  showSummaryCard?: boolean;
}

const LEVEL_CLASS: Record<number, string> = {
  0: 'text-[var(--text-secondary)]',
  1: 'bg-[color-mix(in_oklab,var(--accent)_14%,transparent)] text-[var(--text-primary)]',
  2: 'bg-[color-mix(in_oklab,var(--accent)_30%,transparent)] text-[var(--text-primary)]',
  3: 'bg-[color-mix(in_oklab,var(--accent)_68%,transparent)] text-[var(--accent-foreground)]',
  4: 'bg-[var(--accent)] text-[var(--accent-foreground)] font-semibold',
};

const money = (n: number) => formatINR(n, { showDecimals: false });

export const SpendHeatmap: React.FC<SpendHeatmapProps> = ({
  expenses,
  initialYear,
  initialMonth,
  maxDate,
  onSelectDay,
  onSelectExpense,
  className = '',
}) => {
  const { isAmountsHidden } = usePrivacy();
  const { year, month, monthName, gridResult, isNextDisabled, goToPreviousMonth, goToNextMonth } =
    useHeatmap({ initialYear, initialMonth, expenses, maxDate });

  const { weeks, summary, allDays } = gridResult;
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  // A new month starts with nothing selected.
  useEffect(() => setSelectedKey(null), [year, month]);

  const selected = selectedKey
    ? allDays.find((d) => d.isCurrentMonth && d.dateString === selectedKey) ?? null
    : null;

  const handleDayClick = (day: HeatmapDay) => {
    if (selectedKey === day.dateString) {
      setSelectedKey(null);
      return;
    }
    setSelectedKey(day.dateString);
    onSelectDay?.(day);
  };

  return (
    <section
      className={`w-full glass-card rounded-3xl p-4 ${className}`}
      aria-label={`Spending calendar for ${monthName} ${year}`}
    >
      {/* Month + total, with arrows */}
      <div className="flex items-center gap-2 min-w-0">
        <div className="min-w-0 flex-1">
          <h3 className="type-headline text-[var(--text-primary)] truncate">
            {monthName} {year}
          </h3>
          <p className="type-footnote text-[var(--text-secondary)] font-tabular">
            {summary.totalMonthSpend > 0 ? (
              <>
                <Money amount={summary.totalMonthSpend} /> spent
              </>
            ) : (
              'Nothing spent yet'
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={goToPreviousMonth}
          className="w-11 h-11 flex items-center justify-center rounded-full text-[var(--text-primary)] hover:bg-[var(--bg-glass-elevated)] active:scale-95 transition"
          aria-label="Previous month"
        >
          <CaretLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={goToNextMonth}
          disabled={isNextDisabled}
          className="w-11 h-11 flex items-center justify-center rounded-full text-[var(--text-primary)] hover:bg-[var(--bg-glass-elevated)] active:scale-95 transition disabled:opacity-30 disabled:pointer-events-none"
          aria-label="Next month"
        >
          <CaretRight className="w-4 h-4" />
        </button>
      </div>

      {/* Calendar */}
      <div className="mt-3 -mx-3 select-none overflow-x-auto" role="grid" aria-label={`${monthName} ${year}`}>
        <div className="grid min-w-[308px] grid-cols-7 text-center" role="row">
          {WEEKDAY_LABELS.map((w) => (
            <div
              key={w.full}
              role="columnheader"
              aria-label={w.full}
              className="py-1 type-caption text-[var(--text-tertiary)]"
            >
              {w.short}
            </div>
          ))}
        </div>

        {weeks.map((week, wIdx) => (
          <div key={`week-${wIdx}`} className="grid min-w-[308px] grid-cols-7" role="row">
            {week.map((day) => {
              if (!day.isCurrentMonth) {
                return <div key={day.dateString} role="gridcell" aria-hidden="true" className="h-11" />;
              }
              const isSelected = selected?.dateString === day.dateString;
              const isFutureEmpty = day.isFuture && day.totalSpend === 0;
              const label = `${day.isToday ? 'Today, ' : ''}${formatIndianDate(day.date, 'medium')}: ${
                day.totalSpend > 0
                  ? `${isAmountsHidden ? 'Amount hidden' : money(day.totalSpend)}, ${day.expenseCount} ${day.expenseCount === 1 ? 'expense' : 'expenses'}`
                  : 'nothing spent'
              }`;
              return (
                <button
                  key={day.dateString}
                  type="button"
                  role="gridcell"
                  onClick={() => handleDayClick(day)}
                  disabled={isFutureEmpty}
                  aria-label={label}
                  aria-selected={isSelected}
                  className="relative h-11 flex items-center justify-center disabled:pointer-events-none"
                >
                  <span
                    className={`w-9 h-9 rounded-full flex items-center justify-center type-footnote font-tabular transition-transform active:scale-90 ${
                      isFutureEmpty ? 'text-[var(--text-tertiary)] opacity-50' : LEVEL_CLASS[day.intensity] ?? LEVEL_CLASS[0]
                    } ${day.isToday && day.intensity < 4 ? 'font-semibold' : ''} ${
                      isSelected ? 'ring-2 ring-[var(--text-primary)] ring-offset-2 ring-offset-[var(--bg-base)]' : ''
                    }`}
                  >
                    {day.dayOfMonth}
                  </span>
                  {day.isToday && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0 w-1 h-1 rounded-full bg-[var(--text-primary)]"
                    />
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      {/* Selected day, inline */}
      {selected ? (
        <div className="mt-3 pt-3 border-t border-[var(--border-hairline)]" aria-live="polite">
          <div className="flex items-baseline justify-between gap-2">
            <p className="type-subhead font-semibold text-[var(--text-primary)]">
              {selected.isToday ? 'Today' : formatIndianDate(selected.date, 'medium')}
            </p>
            <p className="type-footnote text-[var(--text-secondary)] font-tabular">
              {selected.totalSpend > 0 ? <Money amount={selected.totalSpend} /> : 'Nothing spent'}
            </p>
          </div>
          {selected.expenses.length > 0 && (
            <ul className="mt-1.5">
              {selected.expenses.map((e) => {
                const cat = e.category_name || 'Expense';
                const title = e.note?.trim() || cat;
                const clickable = Boolean(onSelectExpense);
                return (
                  <li key={e.id}>
                    <button
                      type="button"
                      disabled={!clickable}
                      onClick={() => onSelectExpense?.(e)}
                      className="w-full flex items-center gap-3 py-2 text-left disabled:cursor-default"
                    >
                      <span className="w-8 h-8 rounded-full bg-[var(--bg-glass-elevated)] text-[var(--text-secondary)] flex items-center justify-center shrink-0">
                        <CategoryIcon category={cat} size={16} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block type-footnote font-medium text-[var(--text-primary)] truncate">{title}</span>
                        <span className="block type-caption text-[var(--text-tertiary)] truncate">
                          {title === cat ? formatIndianTime(e.date) : `${cat} · ${formatIndianTime(e.date)}`}
                        </span>
                      </span>
                      <span className="type-footnote font-semibold text-[var(--text-primary)] font-tabular shrink-0">
                        <Money amount={e.amount} />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : (
        <div className="mt-2 flex items-center justify-between type-caption text-[var(--text-tertiary)]">
          <span>Tap a day to see its expenses</span>
          <span className="flex items-center gap-1" aria-hidden="true">
            Less
            <span className="w-2.5 h-2.5 rounded-full bg-[color-mix(in_oklab,var(--accent)_14%,transparent)]" />
            <span className="w-2.5 h-2.5 rounded-full bg-[color-mix(in_oklab,var(--accent)_30%,transparent)]" />
            <span className="w-2.5 h-2.5 rounded-full bg-[color-mix(in_oklab,var(--accent)_55%,transparent)]" />
            <span className="w-2.5 h-2.5 rounded-full bg-[var(--accent)]" />
            More
          </span>
        </div>
      )}

      <p className="sr-only" role="status">
        {isAmountsHidden ? 'Amounts hidden' : summary.summaryText}
      </p>
    </section>
  );
};
