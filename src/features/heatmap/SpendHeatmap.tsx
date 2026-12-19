/**
 * SpendSense v2 - SpendHeatmap Component
 * 
 * Interactive calendar month heatmap showing daily spending intensity.
 * Features:
 * - Responsive 7-column layout (Mon..Sun)
 * - Month navigator with clamped future navigation
 * - Single tonal ramp based on calm neutral accent (zero rainbow tiles)
 * - Quantile legend bar with spend thresholds
 * - DayTransactionsSheet on date click
 * - Accessible screen-reader text & weekly summaries
 */

import React, { useMemo, useState } from 'react';
import {
  CaretLeft,
  CaretRight,
  Calendar,
  Flame,
  Info,
  TrendUp,
} from '@/ui/icons';
import { formatINR, formatIndianDate } from '../../core/format';
import type { ExpenseWithDetails } from '../../db/types';
import {
  WEEKDAY_LABELS,
  type HeatmapDay,
} from './heatmapEngine';
import { useHeatmap } from './useHeatmap';
import { DayTransactionsSheet } from './DayTransactionsSheet';

export interface SpendHeatmapProps {
  expenses?: ExpenseWithDetails[];
  initialYear?: number;
  initialMonth?: number;
  maxDate?: Date;
  onSelectDay?: (day: HeatmapDay) => void;
  onSelectExpense?: (expense: ExpenseWithDetails) => void;
  className?: string;
  showSummaryCard?: boolean;
}

export const SpendHeatmap: React.FC<SpendHeatmapProps> = ({
  expenses,
  initialYear,
  initialMonth,
  maxDate,
  onSelectDay,
  onSelectExpense,
  className = '',
  showSummaryCard = true,
}) => {
  const {
    year,
    monthName,
    gridResult,
    selectedDay,
    isSheetOpen,
    isNextDisabled,
    goToPreviousMonth,
    goToNextMonth,
    selectDay,
    closeSheet,
  } = useHeatmap({
    initialYear,
    initialMonth,
    expenses,
    maxDate,
  });

  const [showA11yDetails, setShowA11yDetails] = useState(false);

  const { weeks, summary, thresholds } = gridResult;

  // A few short lines instead of one long generated paragraph.
  const weeklyLines = useMemo(() => {
    if (summary.totalMonthSpend <= 0) return [];
    const inr = (n: number) => formatINR(n, { showDecimals: false });
    const lines: string[] = [
      `You spent ${inr(summary.totalMonthSpend)} on ${summary.activeSpendingDaysCount} of ${summary.totalDaysInMonth} days.`,
      `That's about ${inr(summary.dailyAverageSpend)} a day.`,
    ];
    if (summary.peakSpendDay) {
      lines.push(
        `Biggest day: ${summary.peakSpendDay.weekdayName}, ${summary.peakSpendDay.dayOfMonth} ${monthName} (${inr(summary.peakSpendDay.amount)}).`
      );
    }
    const heaviest = [...summary.weeklySummaries].sort((a, b) => b.totalSpend - a.totalSpend)[0];
    if (heaviest && heaviest.totalSpend > 0 && summary.weeklySummaries.length > 1) {
      lines.push(`${heaviest.weekLabel} was the heaviest at ${inr(heaviest.totalSpend)}.`);
    }
    return lines;
  }, [summary, monthName]);

  const weekRange = (start: string, end: string) => {
    const s = new Date(`${start}T00:00:00`);
    const e = new Date(`${end}T00:00:00`);
    if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return '';
    const mon = monthName.slice(0, 3);
    return s.getDate() === e.getDate() ? `${s.getDate()} ${mon}` : `${s.getDate()}–${e.getDate()} ${mon}`;
  };

  const handleDayClick = (day: HeatmapDay) => {
    if (!day.isCurrentMonth) return;
    selectDay(day);
    onSelectDay?.(day);
  };

  /**
   * Returns single tonal ramp CSS classes based on calm neutral accent (0..4).
   * Strict adherence to Rule 3: Single tonal ramp, NOT colorful rainbow tiles.
   */
  const getIntensityClasses = (day: HeatmapDay): string => {
    if (!day.isCurrentMonth) {
      return 'opacity-20 pointer-events-none border-transparent text-[var(--text-tertiary)] bg-transparent';
    }

    if (day.isFuture && day.totalSpend === 0) {
      return 'opacity-40 border border-dashed border-[var(--border-hairline)] text-[var(--text-tertiary)] bg-transparent cursor-not-allowed';
    }

    switch (day.intensity) {
      case 0:
        return 'glass-flat text-[var(--text-tertiary)] hover:bg-[var(--bg-glass-elevated)]';
      case 1:
        return 'bg-[var(--accent-subtle)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:border-[var(--accent)]';
      case 2:
        return 'bg-[oklch(0.50_0.05_250_/_0.30)] dark:bg-[oklch(0.74_0.05_250_/_0.35)] border border-[var(--border-glass)] text-[var(--text-primary)] font-medium';
      case 3:
        return 'bg-[oklch(0.50_0.05_250_/_0.60)] dark:bg-[oklch(0.74_0.05_250_/_0.65)] border border-[var(--accent)] text-[var(--accent-foreground)] font-semibold';
      case 4:
        return 'bg-[var(--accent)] border border-[var(--accent)] text-[var(--accent-foreground)] font-bold shadow-xs';
      default:
        return 'glass-flat text-[var(--text-tertiary)]';
    }
  };

  return (
    <div
      className={`w-full glass-card rounded-3xl p-3 sm:p-5 shadow-xs space-y-4 ${className}`}
      role="region"
      aria-label={`Spend Heatmap for ${monthName} ${year}`}
    >
      {/* 1. Month Navigator Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className="w-10 h-10 rounded-[16px] bg-[var(--accent-subtle)] border border-[var(--border-hairline)] flex items-center justify-center text-[var(--accent)] shrink-0">
            <Calendar className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="type-headline text-[var(--text-primary)] truncate">
              {monthName} {year}
            </h3>
            <p className="type-caption text-[var(--text-secondary)] break-words whitespace-normal">
              Total:{' '}
              <span className="font-semibold text-[var(--text-primary)] font-tabular">
                {formatINR(summary.totalMonthSpend, { showDecimals: false })}
              </span>
            </p>
          </div>
        </div>

        {/* Previous / Next Month Arrows */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={goToPreviousMonth}
            className="w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-[16px] border border-[var(--border-glass)] bg-[var(--bg-glass)] hover:bg-[var(--bg-glass-elevated)] active:scale-95 text-[var(--text-primary)] transition-all"
            aria-label="Previous month"
          >
            <CaretLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={goToNextMonth}
            disabled={isNextDisabled}
            className={`w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-[16px] border border-[var(--border-glass)] bg-[var(--bg-glass)] text-[var(--text-primary)] transition-all ${
              isNextDisabled
                ? 'opacity-35 cursor-not-allowed border-dashed'
                : 'hover:bg-[var(--bg-glass-elevated)] active:scale-95'
            }`}
            aria-label="Next month"
            aria-disabled={isNextDisabled}
          >
            <CaretRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 2. Calendar Grid (7 Columns Mon..Sun, min-w ensures 44px day cells even on 320dp) */}
      {/* Seven equal columns that shrink with the screen, so nothing gets cut off. */}
      <div className="pb-1">
        <div className="w-full space-y-2 select-none" role="grid" aria-label={`Calendar grid for ${monthName} ${year}`}>
          {/* Weekday Labels (Mon..Sun) */}
          <div className="grid grid-cols-7 gap-1 sm:gap-2 text-center" role="row">
            {WEEKDAY_LABELS.map((w, idx) => {
              const isWeekend = idx >= 5;
              return (
                <div
                  key={w.full}
                  className={`py-1 type-caption font-semibold ${
                    isWeekend ? 'text-[var(--text-tertiary)]' : 'text-[var(--text-secondary)]'
                  }`}
                  role="columnheader"
                  aria-label={w.full}
                >
                  <span className="sm:hidden">{w.short}</span>
                  <span className="hidden sm:inline">{w.medium}</span>
                </div>
              );
            })}
          </div>

          {/* Calendar Day Rows */}
          <div className="space-y-1.5 sm:space-y-2">
            {weeks.map((week, wIdx) => (
              <div key={`week-${wIdx}`} className="grid grid-cols-7 gap-1 sm:gap-2" role="row">
                {week.map((day) => {
                  const isSelected = selectedDay?.dateString === day.dateString;
                  const isInteractive = day.isCurrentMonth && (!day.isFuture || day.totalSpend > 0);

                  const accessibleLabel = day.isCurrentMonth
                    ? `${day.isToday ? 'Today, ' : ''}${formatIndianDate(day.date, 'medium')}: ${
                        day.totalSpend > 0
                          ? `${formatINR(day.totalSpend, { showDecimals: false })} across ${day.expenseCount} transactions`
                          : 'No expenses'
                      }`
                    : `Padding day ${day.dayOfMonth}`;

                  return (
                    <button
                      key={day.dateString}
                      type="button"
                      onClick={() => handleDayClick(day)}
                      disabled={!isInteractive}
                      role="gridcell"
                      aria-label={accessibleLabel}
                      aria-selected={isSelected}
                      tabIndex={isInteractive ? 0 : -1}
                      className={`relative w-full min-w-0 h-11 sm:h-12 min-h-[44px] flex flex-col items-center justify-center rounded-[14px] text-xs transition-all active:scale-95 ${getIntensityClasses(
                        day
                      )} ${
                        isSelected
                          ? 'ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-base)]'
                          : ''
                      }`}
                    >
                    {/* Day number */}
                    <span className="leading-none type-caption font-medium font-tabular">{day.dayOfMonth}</span>


                    {/* Today badge outline */}
                    {day.isToday && (
                      <span
                        className="absolute inset-0 rounded-[14px] ring-1.5 ring-[var(--accent)] ring-offset-1 ring-offset-[var(--bg-base)] pointer-events-none"
                        aria-hidden="true"
                      />
                    )}
                  </button>
              );
              })}
            </div>
          ))}
          </div>
        </div>
      </div>

      {/* 3. Single Tonal Ramp Legend Bar (0 -> Max) */}
      <div className="flex items-center justify-between pt-1 border-t border-[var(--border-hairline)] type-caption text-[var(--text-secondary)]">
        <span className="font-medium">Less</span>

        <div
          className="flex items-center gap-1.5"
          role="group"
          aria-label="Heatmap intensity scale from 0 spend to max spend"
        >
          <span className="type-caption text-[var(--text-tertiary)]">₹0</span>

          {/* Level 0 */}
          <div
            className="w-5 h-5 rounded-md glass-flat"
            role="img"
            title="₹0"
            aria-label="Level 0: ₹0 spend"
          />

          {/* Level 1 */}
          <div
            className="w-5 h-5 rounded-md bg-[var(--accent-subtle)] border border-[var(--border-hairline)]"
            role="img"
            title={`Level 1: Low (≤ ${formatINR(thresholds.q1, { showDecimals: false })})`}
            aria-label={`Level 1: Low`}
          />

          {/* Level 2 */}
          <div
            className="w-5 h-5 rounded-md bg-[oklch(0.50_0.05_250_/_0.30)] dark:bg-[oklch(0.74_0.05_250_/_0.35)] border border-[var(--border-glass)]"
            role="img"
            title={`Level 2: Medium (≤ ${formatINR(thresholds.q2, { showDecimals: false })})`}
            aria-label={`Level 2: Medium`}
          />

          {/* Level 3 */}
          <div
            className="w-5 h-5 rounded-md bg-[oklch(0.50_0.05_250_/_0.60)] dark:bg-[oklch(0.74_0.05_250_/_0.65)] border border-[var(--accent)]"
            role="img"
            title={`Level 3: High (≤ ${formatINR(thresholds.q3, { showDecimals: false })})`}
            aria-label={`Level 3: High`}
          />

          {/* Level 4 */}
          <div
            className="w-5 h-5 rounded-md bg-[var(--accent)] border border-[var(--accent)] shadow-xs"
            role="img"
            title={`Level 4: Most (> ${formatINR(thresholds.q3, { showDecimals: false })})`}
            aria-label={`Level 4: Most`}
          />

          <span className="type-caption text-[var(--text-tertiary)]">More</span>
        </div>
      </div>

      {/* 4. Accessible Summary Region for Screen Readers */}
      <div className="sr-only" aria-live="polite" role="status">
        {summary.summaryText}
      </div>

      {/* 5. Summary Card */}
      {showSummaryCard && (
        <div className="pt-1">
          <div className="grid grid-cols-3 gap-2">
            {/* Biggest day */}
            <div className="p-2.5 min-w-0 rounded-[20px] glass-flat">
              <div className="flex items-center gap-1 type-caption text-[var(--text-secondary)] mb-1 min-w-0">
                <Flame className="w-3.5 h-3.5 shrink-0 text-[var(--semantic-expense)]" />
                <span className="truncate">Top day</span>
              </div>
              <p className="type-subhead font-bold text-[var(--text-primary)] truncate">
                {summary.peakSpendDay ? `${summary.peakSpendDay.dayOfMonth} ${monthName.slice(0, 3)}` : 'None'}
              </p>
              <p className="type-caption text-[var(--text-secondary)] truncate font-tabular">
                {summary.peakSpendDay ? formatINR(summary.peakSpendDay.amount, { showDecimals: false }) : '₹0'}
              </p>
            </div>

            {/* Days spent */}
            <div className="p-2.5 min-w-0 rounded-[20px] glass-flat">
              <div className="flex items-center gap-1 type-caption text-[var(--text-secondary)] mb-1 min-w-0">
                <TrendUp className="w-3.5 h-3.5 shrink-0 text-[var(--accent)]" />
                <span className="truncate">Days</span>
              </div>
              <p className="type-subhead font-bold text-[var(--text-primary)] font-tabular">
                {summary.activeSpendingDaysCount}{' '}
                <span className="type-caption font-normal text-[var(--text-secondary)]">
                  / {summary.totalDaysInMonth}
                </span>
              </p>
              <p className="type-caption text-[var(--text-secondary)] truncate">
                {summary.totalDaysInMonth > 0
                  ? `${Math.round((summary.activeSpendingDaysCount / summary.totalDaysInMonth) * 100)}% of days`
                  : '0%'}
              </p>
            </div>

            {/* Daily Average */}
            <div className="p-2.5 min-w-0 rounded-[20px] glass-flat">
              <div className="flex items-center gap-1 type-caption text-[var(--text-secondary)] mb-1 min-w-0">
                <Info className="w-3.5 h-3.5 shrink-0 text-[var(--accent)]" />
                <span className="truncate">Per day</span>
              </div>
              <p className="type-subhead font-bold text-[var(--text-primary)] font-tabular">
                {formatINR(summary.dailyAverageSpend, { showDecimals: false })}
              </p>
              <p className="type-caption text-[var(--text-secondary)] font-tabular truncate">
                Active {formatINR(summary.dailyActiveAverageSpend, { showDecimals: false })}
              </p>
            </div>
          </div>

          {/* Expandable Weekly Breakdown */}
          <div className="mt-2.5">
            <button
              type="button"
              onClick={() => setShowA11yDetails((prev) => !prev)}
              className="w-full min-h-[44px] min-w-[44px] px-3 py-2 type-caption font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-between rounded-[16px] hover:bg-[var(--bg-glass)] transition-colors"
              aria-expanded={showA11yDetails}
              aria-controls="weekly-spend-breakdown"
            >
              <span>Weekly breakdown</span>
              <span className="text-[var(--accent)] font-semibold">{showA11yDetails ? 'Hide' : 'View'}</span>
            </button>

            {showA11yDetails && (
              <div
                id="weekly-spend-breakdown"
                className="mt-2 p-3 rounded-[24px] glass-flat type-caption space-y-2"
              >
                {weeklyLines.length > 0 && (
                  <ul className="space-y-1 text-[var(--text-secondary)] leading-relaxed">
                    {weeklyLines.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                )}

                <div className="divide-y divide-[var(--border-hairline)] pt-1">
                  {summary.weeklySummaries.map((w) => (
                    <div
                      key={w.weekLabel}
                      className="py-1.5 flex items-center justify-between type-caption"
                    >
                      <span className="min-w-0">
                        <span className="block font-medium text-[var(--text-primary)]">{w.weekLabel}</span>
                        <span className="block text-[var(--text-tertiary)]">{weekRange(w.startDate, w.endDate)}</span>
                      </span>
                      <span className="text-[var(--text-secondary)]">
                        {w.activeSpendingDays} {w.activeSpendingDays === 1 ? 'day' : 'days'}
                      </span>
                      <span className="font-bold text-[var(--text-primary)] font-tabular">
                        {formatINR(w.totalSpend, { showDecimals: false })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 6. Day Transactions BottomSheet */}
      <DayTransactionsSheet
        isOpen={isSheetOpen}
        onClose={closeSheet}
        day={selectedDay}
        onSelectExpense={onSelectExpense}
      />
    </div>
  );
};
