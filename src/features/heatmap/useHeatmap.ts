/**
 * SpendSense v2 - useHeatmap Hook
 * 
 * Manages calendar month navigation, future month clamping,
 * and reactive computation of heatmap grid cells.
 */

import { useState, useMemo, useCallback } from 'react';
import { useExpenses } from '@/core/data';
import type { ExpenseWithDetails } from '@/db/types';
import {
  generateMonthGrid,
  getPreviousMonth,
  getNextMonth,
  isNextMonthDisabled,
  clampToMaxMonth,
  type MonthGridResult,
} from './heatmapEngine';

export interface UseHeatmapOptions {
  initialYear?: number;
  initialMonth?: number; // 0-indexed (0 = Jan, 11 = Dec)
  expenses?: ExpenseWithDetails[];
  maxDate?: Date;
}

export interface UseHeatmapResult {
  year: number;
  month: number;
  monthName: string;
  gridResult: MonthGridResult;
  isNextDisabled: boolean;
  goToPreviousMonth: () => void;
  goToNextMonth: () => void;
  setMonth: (year: number, month: number) => void;
}

export function useHeatmap(options: UseHeatmapOptions = {}): UseHeatmapResult {
  // A fresh Date on every render would break all the memos below
  const maxDateOption = options.maxDate;
  const maxDate = useMemo(() => maxDateOption ?? new Date(), [maxDateOption]);

  // If expenses are passed in via options, use them; otherwise pull from reactive useExpenses
  const { expenses: storeExpenses } = useExpenses();
  const effectiveExpenses = options.expenses ?? storeExpenses;

  // Initialize clamped year and month
  const initialClamped = useMemo(() => {
    const y = options.initialYear ?? maxDate.getFullYear();
    const m = options.initialMonth ?? maxDate.getMonth();
    return clampToMaxMonth(y, m, maxDate);
  }, [options.initialYear, options.initialMonth, maxDate]);

  const [{ year, month }, setMonthState] = useState(initialClamped);

  const isNextDisabled = useMemo(() => {
    return isNextMonthDisabled(year, month, maxDate);
  }, [year, month, maxDate]);

  const goToPreviousMonth = useCallback(() => {
    setMonthState((prev) => getPreviousMonth(prev.year, prev.month));
  }, []);

  const goToNextMonth = useCallback(() => {
    setMonthState((prev) => getNextMonth(prev.year, prev.month, maxDate));
  }, [maxDate]);

  const setMonth = useCallback(
    (newYear: number, newMonth: number) => {
      setMonthState(clampToMaxMonth(newYear, newMonth, maxDate));
    },
    [maxDate]
  );

  const gridResult = useMemo(() => {
    return generateMonthGrid({
      year,
      month,
      expenses: effectiveExpenses,
      referenceDate: maxDate,
    });
  }, [year, month, effectiveExpenses, maxDate]);

  return {
    year,
    month,
    monthName: gridResult.monthName,
    gridResult,
    isNextDisabled,
    goToPreviousMonth,
    goToNextMonth,
    setMonth,
  };
}
