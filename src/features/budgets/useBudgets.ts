/**
 * SpendSense v2 - useBudgets Hook
 * Reactive state management for category budgets and progress tracking.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { subscribeDataChange } from '../../core/data/dataEvents';
import { getCachedData, coalesceQuery, invalidateCachePrefix, isCacheFresh } from '../../core/data/queryCache';
import {
  budgetsEngine,
  getCategoryBudgetsWithProgress,
  getOverallBudgetSummary,
} from './budgetsEngine';
import type {
  BudgetPeriod,
  CategoryBudget,
  CategoryBudgetProgress,
  OverallBudgetSummary,
  OverBudgetCheckResult,
} from './types';
import { logError } from '@/core/logging';

export interface UseBudgetsOptions {
  initialPeriod?: BudgetPeriod;
  referenceDate?: Date;
  autoRefresh?: boolean;
}

export interface UseBudgetsReturn {
  period: BudgetPeriod;
  setPeriod: (period: BudgetPeriod) => void;
  progressList: CategoryBudgetProgress[];
  budgetedList: CategoryBudgetProgress[];
  unbudgetedList: CategoryBudgetProgress[];
  overallSummary: OverallBudgetSummary | null;
  budgets: CategoryBudget[];
  isLoading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
  saveBudget: (categoryId: string, limit: number, targetPeriod?: BudgetPeriod) => Promise<CategoryBudget>;
  deleteBudget: (categoryId: string, targetPeriod?: BudgetPeriod) => Promise<boolean>;
  checkExpense: (expense: { category_id: string; amount: number; date?: number }) => Promise<OverBudgetCheckResult | null>;
}

const BUDGET_CHANGE_EVENT = 'spendsense:budgets:changed';

function dispatchBudgetChange() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(BUDGET_CHANGE_EVENT));
  }
}

export function useBudgets(options?: UseBudgetsOptions): UseBudgetsReturn {
  const [period, setPeriodState] = useState<BudgetPeriod>(options?.initialPeriod || 'monthly');
  const cacheKey = `budgets:${period}`;
  const initialCached = getCachedData<{
    items: CategoryBudgetProgress[];
    summary: OverallBudgetSummary | null;
    allBudgets: CategoryBudget[];
  }>(cacheKey);

  const [progressList, setProgressList] = useState<CategoryBudgetProgress[]>(() => initialCached?.items ?? []);
  const [overallSummary, setOverallSummary] = useState<OverallBudgetSummary | null>(() => initialCached?.summary ?? null);
  const [budgets, setBudgets] = useState<CategoryBudget[]>(() => initialCached?.allBudgets ?? []);
  const [isLoading, setIsLoading] = useState<boolean>(() => initialCached === undefined);
  const [error, setError] = useState<Error | null>(null);

  const referenceDateRef = useRef<Date>(options?.referenceDate || new Date());
  if (options?.referenceDate) {
    referenceDateRef.current = options.referenceDate;
  }
  const cacheKeyRef = useRef(cacheKey);
  cacheKeyRef.current = cacheKey;

  const loadData = useCallback(async () => {
    const activeKey = cacheKeyRef.current;
    try {
      if (getCachedData(activeKey) === undefined) {
        setIsLoading(true);
      }
      setError(null);

      const res = await coalesceQuery(activeKey, async () => {
        const [items, summary, allBudgets] = await Promise.all([
          getCategoryBudgetsWithProgress(period, referenceDateRef.current),
          getOverallBudgetSummary(period, referenceDateRef.current),
          budgetsEngine.getAllBudgets(period),
        ]);
        return { items, summary, allBudgets };
      });

      if (cacheKeyRef.current === activeKey) {
        setProgressList(res.items);
        setOverallSummary(res.summary);
        setBudgets(res.allBudgets);
      }
    } catch (err) {
      void logError('APP', err, { where: 'useBudgets.useBudgets' });
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setIsLoading(false);
    }
  }, [period]);

  useEffect(() => {
    let active = true;
    const cached = getCachedData<{
      items: CategoryBudgetProgress[];
      summary: OverallBudgetSummary | null;
      allBudgets: CategoryBudget[];
    }>(cacheKey);
    let bgTimer: ReturnType<typeof setTimeout> | null = null;

    if (cached !== undefined) {
      setProgressList(cached.items);
      setOverallSummary(cached.summary);
      setBudgets(cached.allBudgets);
      setIsLoading(false);
      if (!isCacheFresh(cacheKey)) {
        bgTimer = setTimeout(() => {
          if (active) void loadData();
        }, 90);
      }
    } else {
      void loadData();
    }

    if (options?.autoRefresh === false) {
      return () => {
        active = false;
        if (bgTimer) clearTimeout(bgTimer);
      };
    }

    let queued = false;
    const scheduleReload = () => {
      invalidateCachePrefix('budgets:');
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (active) void loadData();
      });
    };

    const unsubExpenses = subscribeDataChange('expenses:changed', scheduleReload);
    if (typeof window !== 'undefined') {
      window.addEventListener(BUDGET_CHANGE_EVENT, scheduleReload);
    }

    return () => {
      active = false;
      if (bgTimer) clearTimeout(bgTimer);
      unsubExpenses();
      if (typeof window !== 'undefined') {
        window.removeEventListener(BUDGET_CHANGE_EVENT, scheduleReload);
      }
    };
  }, [loadData, cacheKey, options?.autoRefresh]);

  const setPeriod = useCallback((newPeriod: BudgetPeriod) => {
    setPeriodState(newPeriod);
  }, []);

  const saveBudget = useCallback(
    async (categoryId: string, limit: number, targetPeriod?: BudgetPeriod): Promise<CategoryBudget> => {
      const activePeriod = targetPeriod || period;
      const result = await budgetsEngine.setBudget(categoryId, limit, activePeriod);
      dispatchBudgetChange();
      await loadData();
      return result;
    },
    [period, loadData]
  );

  const deleteBudget = useCallback(
    async (categoryId: string, targetPeriod?: BudgetPeriod): Promise<boolean> => {
      const activePeriod = targetPeriod || period;
      const success = await budgetsEngine.deleteBudgetByCategory(categoryId, activePeriod);
      if (success) {
        dispatchBudgetChange();
        await loadData();
      }
      return success;
    },
    [period, loadData]
  );

  const checkExpense = useCallback(
    async (expense: { category_id: string; amount: number; date?: number }): Promise<OverBudgetCheckResult | null> => {
      return budgetsEngine.checkExpenseOverBudget(expense, {
        period,
        referenceDate: referenceDateRef.current,
        showToast: true,
        notify: true,
      });
    },
    [period]
  );

  const budgetedList = progressList.filter((item) => item.hasBudget);
  const unbudgetedList = progressList.filter((item) => !item.hasBudget);

  return {
    period,
    setPeriod,
    progressList,
    budgetedList,
    unbudgetedList,
    overallSummary,
    budgets,
    isLoading,
    error,
    refresh: loadData,
    saveBudget,
    deleteBudget,
    checkExpense,
  };
}
