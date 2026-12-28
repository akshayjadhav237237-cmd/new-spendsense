/**
 * SpendSense v2 - useExpenses Reactive Hook
 * Listens to 'expenses:changed' events, auto-refreshes, and wraps all writes in atomic transactions.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  expensesRepo,
  runInTransaction,
  type Expense,
  type ExpenseWithDetails,
  type CreateExpenseInput,
  type UpdateExpenseInput,
  type ExpenseFilters,
  type MonthlyStats,
} from '../../db';
import { emitDataChange, subscribeDataChange } from './dataEvents';
import { getCachedData, coalesceQuery, isCacheFresh } from './queryCache';
import { logError } from '@/core/logging';

export interface UseExpensesResult {
  expenses: ExpenseWithDetails[];
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
  addExpense: (input: CreateExpenseInput) => Promise<Expense>;
  updateExpense: (input: UpdateExpenseInput) => Promise<Expense>;
  deleteExpense: (id: string) => Promise<void>;
  bulkDeleteExpenses: (ids: string[]) => Promise<void>;
  getMonthlyStats: (year: number, month: number) => Promise<MonthlyStats>;
}

export function useExpenses(filters?: ExpenseFilters): UseExpensesResult {
  const filterKey = filters ? JSON.stringify(filters) : 'all';
  const cacheKey = `expenses:${filterKey}`;
  const initialCached = getCachedData<ExpenseWithDetails[]>(cacheKey);

  const [expenses, setExpenses] = useState<ExpenseWithDetails[]>(() => initialCached ?? []);
  const [loading, setLoading] = useState<boolean>(() => initialCached === undefined);
  const [error, setError] = useState<Error | null>(null);

  // Keep a stable ref to filters & key to avoid unnecessary triggers
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const cacheKeyRef = useRef(cacheKey);
  cacheKeyRef.current = cacheKey;

  const refresh = useCallback(async () => {
    const activeKey = cacheKeyRef.current;
    try {
      if (getCachedData<ExpenseWithDetails[]>(activeKey) === undefined) {
        setLoading(true);
      }
      setError(null);
      const data = await coalesceQuery(activeKey, () => expensesRepo.getAll(filtersRef.current));
      if (cacheKeyRef.current === activeKey) {
        setExpenses(data);
      }
    } catch (err) {
      void logError('APP', err, { where: 'useExpenses.useExpenses' });
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setLoading(false);
    }
  }, []);

  // Subscribe to changes & initial fetch (instant cached paint + background revalidate)
  useEffect(() => {
    let active = true;
    const cached = getCachedData<ExpenseWithDetails[]>(cacheKey);
    let bgTimer: ReturnType<typeof setTimeout> | null = null;

    if (cached !== undefined) {
      setExpenses(cached);
      setLoading(false);
      if (!isCacheFresh(cacheKey)) {
        bgTimer = setTimeout(() => {
          if (active) void refresh();
        }, 90);
      }
    } else {
      void refresh();
    }

    let queued = false;
    const scheduleRefresh = () => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (active) void refresh();
      });
    };

    const unsubscribe = subscribeDataChange('expenses:changed', scheduleRefresh);

    return () => {
      active = false;
      if (bgTimer) clearTimeout(bgTimer);
      unsubscribe();
    };
  }, [refresh, cacheKey]);

  const addExpense = useCallback(async (input: CreateExpenseInput): Promise<Expense> => {
    const created = await runInTransaction(async (txDb) => {
      return await expensesRepo.create(input, txDb);
    });
    emitDataChange('expenses:changed', created);
    emitDataChange('accounts:changed');
    return created;
  }, []);

  const updateExpense = useCallback(async (input: UpdateExpenseInput): Promise<Expense> => {
    const updated = await runInTransaction(async (txDb) => {
      return await expensesRepo.update(input, txDb);
    });
    emitDataChange('expenses:changed', updated);
    emitDataChange('accounts:changed');
    // The amount may have changed what friends owe on a split.
    emitDataChange('lendings:changed', { expenseId: input.id });
    return updated;
  }, []);

  const deleteExpense = useCallback(async (id: string): Promise<void> => {
    await runInTransaction(async (txDb) => {
      await expensesRepo.delete(id, txDb);
    });
    emitDataChange('expenses:changed', { id });
    emitDataChange('accounts:changed');
    emitDataChange('lendings:changed', { expenseId: id });
  }, []);

  const bulkDeleteExpenses = useCallback(async (ids: string[]): Promise<void> => {
    if (!ids || ids.length === 0) return;
    await runInTransaction(async (txDb) => {
      for (const id of ids) {
        await expensesRepo.delete(id, txDb);
      }
    });
    emitDataChange('expenses:changed', { ids });
    emitDataChange('accounts:changed');
    emitDataChange('lendings:changed');
  }, []);

  const getMonthlyStats = useCallback(async (year: number, month: number): Promise<MonthlyStats> => {
    return await expensesRepo.getMonthlyStats(year, month);
  }, []);

  return {
    expenses,
    loading,
    error,
    refresh,
    addExpense,
    updateExpense,
    deleteExpense,
    bulkDeleteExpenses,
    getMonthlyStats,
  };
}
