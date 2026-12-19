/**
 * SpendSense v2 - useHeatmap Hook
 * 
 * Manages calendar month navigation, future month clamping,
 * reactive computation of heatmap grid cells, and selected day sheet state.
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
  type HeatmapDay,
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
  selectedDay: HeatmapDay | null;
  isSheetOpen: boolean;
  isNextDisabled: boolean;
  goToPreviousMonth: () => void;
  goToNextMonth: () => void;
  selectDay: (day: HeatmapDay) => void;
  closeSheet: () => void;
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
  const [selectedDay, setSelectedDay] = useState<HeatmapDay | null>(null);
  const [isSheetOpen, setIsSheetOpen] = useState(false);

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

  const selectDay = useCallback((day: HeatmapDay) => {
    // Only allow selecting current month days (ignore padding days or future days without expenses)
    if (!day.isCurrentMonth) return;
    setSelectedDay(day);
    setIsSheetOpen(true);
  }, []);

  const closeSheet = useCallback(() => {
    setIsSheetOpen(false);
  }, []);

  const gridResult = useMemo(() => {
    return generateMonthGrid({
      year,
      month,
      expenses: effectiveExpenses,
      referenceDate: maxDate,
    });
  }, [year, month, effectiveExpenses, maxDate]);

  // Keep selectedDay up to date if expenses changed while sheet is open
  const currentSelectedDay = useMemo(() => {
    if (!selectedDay) return null;
    return (
      gridResult.allDays.find(
        (d) => d.dateString === selectedDay.dateString && d.isCurrentMonth
      ) ?? selectedDay
    );
  }, [selectedDay, gridResult]);

  return {
    year,
    month,
    monthName: gridResult.monthName,
    gridResult,
    selectedDay: currentSelectedDay,
    isSheetOpen,
    isNextDisabled,
    goToPreviousMonth,
    goToNextMonth,
    selectDay,
    closeSheet,
    setMonth,
  };
}
