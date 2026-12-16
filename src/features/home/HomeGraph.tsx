import React, { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { TrendDown, HandCoins, X, Calendar, Receipt } from '@/ui/icons';
import { InteractiveLineChart, type ChartSeries, type PointSelectEvent } from '../../ui/charts';
import { useExpenses } from '../../core/data/useExpenses';
import { useLendings } from '../../core/data/useLendings';
import { formatIndianDate } from '../../core/format/date';
import { PrivacyAmount } from './PrivacyAmount';
import {
  GLASS_CARD_BASE_CLASS,
  GLASS_INNER_HIGHLIGHT_STYLE,
} from './homeStyles';
import { cn } from '../../ui/utils';
import type { ExpenseWithDetails, LendingWithDetails } from '../../db';

export interface HomeGraphProps {
  className?: string;
}

export function generate30DayTimeline(
  expenses: ExpenseWithDetails[],
  lendings: LendingWithDetails[],
  today: Date = new Date()
) {
  const days: Date[] = [];

  for (let i = 29; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    days.push(d);
  }

  const thirtyDaysAgoStart = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() - 29,
    0,
    0,
    0,
    0
  ).getTime();

  // Check count of transactions in the last 30 days
  const relevantExpenses = expenses.filter((e) => e.date >= thirtyDaysAgoStart);
  const relevantLendings = lendings.filter(
    (l) => l.type === 'lent' && l.created_at >= thirtyDaysAgoStart
  );

  const dataCount = relevantExpenses.length + relevantLendings.length;

  let totalExpSum = 0;
  let totalLendSum = 0;

  // O(N) daily bucketing instead of O(30 * N) repeated filter passes
  const expenseDayBuckets = new Map<string, { total: number; items: ExpenseWithDetails[] }>();
  for (let i = 0; i < expenses.length; i++) {
    const e = expenses[i];
    if (e.date >= thirtyDaysAgoStart) {
      const ed = new Date(e.date);
      const k = `${ed.getFullYear()}-${ed.getMonth()}-${ed.getDate()}`;
      let bucket = expenseDayBuckets.get(k);
      if (!bucket) {
        bucket = { total: 0, items: [] };
        expenseDayBuckets.set(k, bucket);
      }
      bucket.total += e.amount;
      bucket.items.push(e);
    }
  }

  const lendingDayBuckets = new Map<string, { total: number; items: LendingWithDetails[] }>();
  for (let i = 0; i < lendings.length; i++) {
    const l = lendings[i];
    if (l.type === 'lent' && l.created_at >= thirtyDaysAgoStart) {
      const ld = new Date(l.created_at);
      const k = `${ld.getFullYear()}-${ld.getMonth()}-${ld.getDate()}`;
      let bucket = lendingDayBuckets.get(k);
      if (!bucket) {
        bucket = { total: 0, items: [] };
        lendingDayBuckets.set(k, bucket);
      }
      bucket.total += l.amount;
      bucket.items.push(l);
    }
  }

  const expensePoints = days.map((day) => {
    const k = `${day.getFullYear()}-${day.getMonth()}-${day.getDate()}`;
    const bucket = expenseDayBuckets.get(k);
    const dayTotal = bucket ? bucket.total : 0;
    const dayExps = bucket ? bucket.items : [];
    totalExpSum += dayTotal;

    return {
      x: day,
      y: dayTotal,
      label: formatIndianDate(day, 'short'),
      meta: {
        date: day,
        total: dayTotal,
        items: dayExps,
        type: 'expense' as const,
      },
    };
  });

  const lendingPoints = days.map((day) => {
    const k = `${day.getFullYear()}-${day.getMonth()}-${day.getDate()}`;
    const bucket = lendingDayBuckets.get(k);
    const dayTotal = bucket ? bucket.total : 0;
    const dayLends = bucket ? bucket.items : [];
    totalLendSum += dayTotal;

    return {
      x: day,
      y: dayTotal,
      label: formatIndianDate(day, 'short'),
      meta: {
        date: day,
        total: dayTotal,
        items: dayLends,
        type: 'lending' as const,
      },
    };
  });

  // If 0 data points across the 30-day window, pass empty series to trigger EmptyState
  if (dataCount === 0) {
    return {
      days,
      series: [] as ChartSeries[],
      totalDataPoints: 0,
      totalExpenses30d: 0,
      totalLendings30d: 0,
    };
  }

  // Token-based series colors (strictly zero hardcoded hex)
  const chartSeries: ChartSeries[] = [
    {
      id: 'expenses',
      label: 'Expenses',
      color: 'var(--semantic-expense)',
      data: expensePoints,
      strokeWidth: 2,
    },
    {
      id: 'lendings',
      label: 'Lendings',
      color: 'var(--accent)',
      data: lendingPoints,
      strokeWidth: 2,
    },
  ];

  return {
    days,
    series: chartSeries,
    totalDataPoints: dataCount,
    totalExpenses30d: totalExpSum,
    totalLendings30d: totalLendSum,
  };
}

export const HomeGraph: React.FC<HomeGraphProps> = ({ className }) => {
  const { expenses } = useExpenses();
  const { lendings } = useLendings();
  const [selectedEvent, setSelectedEvent] = useState<PointSelectEvent | null>(null);

  // Reduced motion detection
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

  // Generate 30-day timeline data
  const { series, totalDataPoints, totalExpenses30d, totalLendings30d } = useMemo(
    () => generate30DayTimeline(expenses, lendings),
    [expenses, lendings]
  );

  // Selected day popup details
  const selectedDate = selectedEvent?.point?.meta?.date as Date | undefined;
  const selectedItems = (selectedEvent?.point?.meta?.items || []) as Array<
    ExpenseWithDetails | LendingWithDetails
  >;
  const isLendingSeries = selectedEvent?.seriesId === 'lendings';

  return (
    <section
      className={cn(GLASS_CARD_BASE_CLASS, 'p-4 space-y-3 relative z-10', className)}
      style={GLASS_INNER_HIGHLIGHT_STYLE}
    >
      {/* Header and Stroke-Icon Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="type-headline font-semibold text-[var(--text-primary)] shrink-0">
          Activity
        </h2>

        {/* Legend with Stroke Icons */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 select-none min-w-0">
          <div className="flex items-center gap-1.5 text-[var(--text-secondary)]">
            <span className="p-1 rounded-[12px] bg-[var(--semantic-expense-bg)] border border-[var(--semantic-expense-border)] text-[var(--semantic-expense)] shrink-0">
              <TrendDown size={12} weight="regular" />
            </span>
            <span className="type-caption font-medium">Expenses</span>
          </div>

          <div className="flex items-center gap-1.5 text-[var(--text-secondary)]">
            <span className="p-1 rounded-[12px] bg-[var(--accent-subtle)] border border-[var(--border-hairline)] text-[var(--accent)] shrink-0">
              <HandCoins size={12} weight="regular" />
            </span>
            <span className="type-caption font-medium">Lendings</span>
          </div>
        </div>
      </div>

      {/* 30-Day Summary Counters if data points exist */}
      {totalDataPoints > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 type-caption pt-1 border-t border-[var(--border-hairline)] min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full">
            <span className="text-[var(--text-tertiary)] shrink-0">Total spent:</span>
            <span className="font-medium text-[var(--semantic-expense)] font-tabular break-all">
              <PrivacyAmount amount={totalExpenses30d} />
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full">
            <span className="text-[var(--text-tertiary)] shrink-0">Total lent:</span>
            <span className="font-medium text-[var(--accent)] font-tabular break-all">
              <PrivacyAmount amount={totalLendings30d} />
            </span>
          </div>
        </div>
      )}

      {/* Interactive Line Chart */}
      <div className="pt-1">
        <InteractiveLineChart
          series={series}
          height={210}
          curve="bezier"
          showGrid={true}
          showLegend={false}
          showPoints={true}
          onPointSelect={(event) => setSelectedEvent(event)}
          emptyStateTitle="No recent activity"
          emptyStateDescription="Log daily expenses or peer loans to view your 30-day activity trend chart."
          ariaLabel="30-day expenses and lendings trend chart"
        />
      </div>

      {/* Day Summary Popup Card upon tap with Layered Glass styling */}
      <AnimatePresence>
        {selectedEvent && selectedDate && (
          <motion.div
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 10, scale: 0.98 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 10, scale: 0.98 }
            }
            transition={{ duration: 0.15 }}
            className={cn(
              GLASS_CARD_BASE_CLASS,
              'rounded-[16px] p-3.5 space-y-2.5 relative z-20 shadow-lg border border-[var(--border-hairline)]'
            )}
            style={GLASS_INNER_HIGHLIGHT_STYLE as any}
          >
            {/* Popup Title Bar */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Calendar size={14} weight="regular" className="text-[var(--accent)]" />
                <span className="type-footnote font-semibold text-[var(--text-primary)]">
                  {formatIndianDate(selectedDate, 'long')}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    'type-caption font-medium px-2 py-0.5 rounded-[12px] border inline-flex items-center gap-1 font-tabular',
                    isLendingSeries
                      ? 'bg-[var(--accent-subtle)] text-[var(--accent)] border-[var(--border-hairline)]'
                      : 'bg-[var(--semantic-expense-bg)] text-[var(--semantic-expense)] border-[var(--semantic-expense-border)]'
                  )}
                >
                  <span>{selectedEvent.seriesLabel}:</span>
                  <PrivacyAmount amount={selectedEvent.point.y} />
                </span>

                <button
                  type="button"
                  onClick={() => setSelectedEvent(null)}
                  aria-label="Close day summary popup"
                  className="w-8 h-8 rounded-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-glass)] transition-colors flex items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:scale-95"
                >
                  <X size={16} weight="regular" />
                </button>
              </div>
            </div>

            {/* That Day's Items Breakdown */}
            <div className="space-y-1.5 max-h-36 overflow-y-auto pr-0.5">
              {selectedItems.length === 0 ? (
                <p className="type-caption text-[var(--text-tertiary)] italic py-1">
                  No {isLendingSeries ? 'loans' : 'expenses'} recorded on this date.
                </p>
              ) : (
                selectedItems.map((item) => {
                  const isExp = 'category_name' in item || 'category_id' in item;
                  const itemTitle = isExp
                    ? (item as ExpenseWithDetails).note ||
                      (item as ExpenseWithDetails).category_name ||
                      'Expense'
                    : `Lent to ${(item as LendingWithDetails).borrower_name || 'Borrower'}`;
                  const icon = isExp ? (
                    <Receipt size={14} weight="regular" className="text-[var(--semantic-expense)]" />
                  ) : (
                    <HandCoins size={14} weight="regular" className="text-[var(--accent)]" />
                  );

                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between type-footnote p-2 rounded-[12px] bg-[var(--bg-glass)] border border-[var(--border-hairline)] min-h-[44px]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-6 h-6 rounded-[12px] bg-[var(--bg-glass)] flex items-center justify-center shrink-0">
                          {icon}
                        </div>
                        <span className="font-medium text-[var(--text-primary)] truncate">
                          {itemTitle}
                        </span>
                      </div>
                      <span className="font-semibold text-right font-tabular text-[var(--text-primary)] shrink-0 ml-2">
                        <PrivacyAmount amount={item.amount} />
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
};
