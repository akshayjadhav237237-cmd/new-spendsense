/**
 * SpendSense - 90-day daily spending bar chart using the shared SpendBarChart.
 * Tap or drag across the chart (or press Left/Right arrow keys) to inspect any day.
 */

import { spentAmount } from '@/core/format/spent';
import React, { useState, useMemo } from 'react';
import { ChartLine } from '@/ui/icons';
import { useExpenses } from '../../core/data';
import { formatIndianDate, SHORT_MONTH_NAMES } from '../../core/format/date';
import { SpendBarChart } from './SpendBarChart';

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
  height = 220,
  onPointSelect,
}) => {
  const { expenses, loading } = useExpenses();
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  const now = useMemo(() => new Date(), []);

  const { dailyPoints, hasTransactions, totalSpend } = useMemo(() => {
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    const ninetyDaysAgo = new Date(today.getTime() - 89 * 24 * 60 * 60 * 1000);
    ninetyDaysAgo.setHours(0, 0, 0, 0);

    const periodExpenses = expenses.filter(
      (e) => e.date >= ninetyDaysAgo.getTime() && e.date <= today.getTime()
    );

    const dailyMap = new Map<string, DailyPoint>();
    for (let i = 0; i < 90; i++) {
      const d = new Date(ninetyDaysAgo.getTime() + i * 24 * 60 * 60 * 1000);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      dailyMap.set(key, {
        timestamp: d.getTime(),
        dateStr: formatIndianDate(d, 'short'),
        total: 0,
      });
    }

    let sum = 0;
    periodExpenses.forEach((e) => {
      const d = new Date(e.date);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      const existing = dailyMap.get(key);
      if (existing) {
        const amt = spentAmount(e);
        existing.total += amt;
        sum += amt;
      }
    });

    return {
      dailyPoints: Array.from(dailyMap.values()),
      hasTransactions: periodExpenses.length > 0,
      totalSpend: sum,
    };
  }, [expenses, now]);

  const handleSelectIndex = (idx: number | null) => {
    setSelectedIndex(idx);
    if (!onPointSelect) return;
    if (idx === null || !dailyPoints[idx]) {
      onPointSelect(null);
      return;
    }
    const pt = dailyPoints[idx];
    onPointSelect({
      timestamp: pt.timestamp,
      dateStr: pt.dateStr,
      total: pt.total,
      svgX: 0,
      svgY: 0,
    });
  };

  if (loading) {
    return (
      <div className="w-full h-56 rounded-[16px] glass-flat animate-pulse flex items-center justify-center text-[var(--text-secondary)] type-caption">
        Loading...
      </div>
    );
  }

  if (!hasTransactions) {
    return (
      <div className="p-6 rounded-[24px] glass-flat text-center space-y-2">
        <div className="w-10 h-10 mx-auto rounded-[12px] bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] text-[var(--text-secondary)] border border-[var(--border-subtle)] flex items-center justify-center">
          <ChartLine size={20} weight="regular" />
        </div>
        <h4 className="type-headline text-[var(--text-primary)]">No expenses in 90 days</h4>
        <p className="type-caption text-[var(--text-secondary)] max-w-xs mx-auto">
          Nothing in the last 90 days yet.
        </p>
      </div>
    );
  }

  const barItems = dailyPoints.map((pt, idx) => ({
    key: `day-${idx}-${pt.timestamp}`,
    amount: pt.total,
    dateStr: formatIndianDate(pt.timestamp, 'medium'),
    tick: (() => {
      const day = new Date(pt.timestamp);
      return `${day.getDate()} ${SHORT_MONTH_NAMES[day.getMonth()]}`;
    })(),
  }));

  return (
    <div className="relative w-full">
      <SpendBarChart
        items={barItems}
        headerLabel="Last 90 days"
        totalAmount={totalSpend}
        ariaLabel="Daily spending, last 90 days"
        height={height}
        selectedIndex={selectedIndex}
        onSelectIndex={handleSelectIndex}
      />
    </div>
  );
};
