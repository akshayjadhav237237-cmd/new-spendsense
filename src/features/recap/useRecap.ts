/**
 * SpendSense v2 - useRecap Reactive Hook
 * Connects reactive data layers (expenses, settings, recurring) to recapEngine.
 */

import { spentAmount } from '@/core/format/spent';
import { useState, useMemo, useCallback } from 'react';
import { useSettings } from '../../core/data/useSettings';
import { useExpenses } from '../../core/data/useExpenses';
import { useRecurring } from '../../core/data/useRecurring';
import { calculateSafeToSpend, calculateWeeklyRecap } from './recapEngine';
import type { SafeToSpendResult, WeeklyRecapResult } from './types';

export interface UseRecapResult {
  safeToSpend: SafeToSpendResult;
  weeklyRecap: WeeklyRecapResult;
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
  isRecapModalOpen: boolean;
  openRecapModal: () => void;
  closeRecapModal: () => void;
}

export function useRecap(): UseRecapResult {
  const { getSetting, loading: settingsLoading } = useSettings();
  const { expenses, loading: expensesLoading, refresh: refreshExpenses } = useExpenses();
  const { recurring, loading: recurringLoading, refresh: refreshRecurring } = useRecurring();

  const [isRecapModalOpen, setIsRecapModalOpen] = useState(false);

  const openRecapModal = useCallback(() => setIsRecapModalOpen(true), []);
  const closeRecapModal = useCallback(() => setIsRecapModalOpen(false), []);

  const loading = settingsLoading || expensesLoading || recurringLoading;

  const refresh = useCallback(async () => {
    await Promise.all([refreshExpenses(), refreshRecurring()]);
  }, [refreshExpenses, refreshRecurring]);

  // Compute Safe-to-Spend
  const safeToSpend = useMemo<SafeToSpendResult>(() => {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();
    const nowMs = now.getTime();
    const endOfMonthMs = new Date(currentYear, currentMonth + 1, 0, 23, 59, 59, 999).getTime();

    // 1. Budget setting
    const budgetRaw = getSetting('monthly_budget') || getSetting('budget');
    const monthlyBudget =
      budgetRaw !== undefined && budgetRaw !== '' && !isNaN(Number(budgetRaw))
        ? Number(budgetRaw)
        : null;

    // 2. Spent so far in current month
    let spentSoFar = 0;
    expenses.forEach((e) => {
      if (e.category_type === 'income') return;
      const d = new Date(e.date);
      if (d.getFullYear() === currentYear && d.getMonth() === currentMonth) {
        spentSoFar += Math.max(0, spentAmount(e));
      }
    });

    // 3. Pending recurring due between now and end of current month
    let pendingRecurring = 0;
    recurring.forEach((r) => {
      if (!r.is_active) return;
      const dueDate = r.next_due_date;
      if (dueDate >= nowMs && dueDate <= endOfMonthMs) {
        pendingRecurring += Math.max(0, r.amount || 0);
      }
    });

    // 4. Past 30 days total spend for no-budget fallback
    const thirtyDaysAgoMs = nowMs - 30 * 24 * 60 * 60 * 1000;
    let past30DaysSpend = 0;
    expenses.forEach((e) => {
      if (e.category_type === 'income') return;
      const d = new Date(e.date).getTime();
      if (d >= thirtyDaysAgoMs && d <= nowMs) {
        past30DaysSpend += Math.max(0, spentAmount(e));
      }
    });

    return calculateSafeToSpend({
      monthlyBudget,
      spentSoFar,
      pendingRecurringDueThisMonth: pendingRecurring,
      currentDate: now,
      past30DaysSpend,
    });
  }, [getSetting, expenses, recurring]);

  // Compute Weekly Recap
  const weeklyRecap = useMemo<WeeklyRecapResult>(() => {
    return calculateWeeklyRecap({
      expenses,
      referenceDate: new Date(),
      windowType: 'rolling7Days',
    });
  }, [expenses]);

  return {
    safeToSpend,
    weeklyRecap,
    loading,
    error: null,
    refresh,
    isRecapModalOpen,
    openRecapModal,
    closeRecapModal,
  };
}
