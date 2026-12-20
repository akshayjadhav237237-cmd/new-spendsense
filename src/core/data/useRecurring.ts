/**
 * SpendSense v2 - useRecurring Reactive Hook
 * Listens to 'recurring:changed' events, auto-refreshes, and processes due scheduled transactions.
 */

import { useState, useEffect, useCallback } from 'react';
import {
  recurringRepo,
  expensesRepo,
  runInTransaction,
  type RecurringTransaction,
  type CreateRecurringInput,
  type UpdateRecurringInput,
  type Expense,
  type RecurringFrequency,
} from '../../db';
import { emitDataChange, subscribeDataChange } from './dataEvents';
import { getCachedData, coalesceQuery, isCacheFresh } from './queryCache';
import { logError } from '@/core/logging';

export interface ProcessRecurringResult {
  processedCount: number;
  createdExpenses: Expense[];
}

export interface UseRecurringResult {
  recurring: RecurringTransaction[];
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
  addRecurring: (input: CreateRecurringInput) => Promise<RecurringTransaction>;
  updateRecurring: (input: UpdateRecurringInput) => Promise<RecurringTransaction>;
  deleteRecurring: (id: string) => Promise<void>;
  toggleActive: (id: string, isActive?: boolean) => Promise<RecurringTransaction>;
  processDueRecurring: () => Promise<ProcessRecurringResult>;
}

/**
 * Calculates the next due timestamp based on current due date and frequency.
 */
function calculateNextDueDate(currentDueDate: number, frequency: RecurringFrequency): number {
  const date = new Date(currentDueDate);
  const now = Date.now();

  do {
    switch (frequency) {
      case 'daily':
        date.setDate(date.getDate() + 1);
        break;
      case 'weekly':
        date.setDate(date.getDate() + 7);
        break;
      case 'monthly':
        date.setMonth(date.getMonth() + 1);
        break;
      case 'yearly':
        date.setFullYear(date.getFullYear() + 1);
        break;
      default:
        date.setMonth(date.getMonth() + 1);
    }
  } while (date.getTime() <= now);

  return date.getTime();
}

export function useRecurring(): UseRecurringResult {
  const cacheKey = 'recurring:all';
  const initialCached = getCachedData<RecurringTransaction[]>(cacheKey);

  const [recurring, setRecurring] = useState<RecurringTransaction[]>(() => initialCached ?? []);
  const [loading, setLoading] = useState<boolean>(() => initialCached === undefined);
  const [error, setError] = useState<Error | null>(null);

  const refresh = useCallback(async () => {
    try {
      if (getCachedData(cacheKey) === undefined) {
        setLoading(true);
      }
      setError(null);
      const list = await coalesceQuery(cacheKey, async () => {
        const { getDb } = await import('../../db');
        const conn = await getDb();
        const res = await conn.query('SELECT * FROM recurring ORDER BY next_due_date ASC;');
        return (res.values || []) as RecurringTransaction[];
      });
      setRecurring(list);
    } catch (err) {
      void logError('APP', err, { where: 'useRecurring.useRecurring' });
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const cached = getCachedData<RecurringTransaction[]>(cacheKey);
    let bgTimer: ReturnType<typeof setTimeout> | null = null;

    if (cached !== undefined) {
      setRecurring(cached);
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
    const unsubscribe = subscribeDataChange('recurring:changed', () => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (active) void refresh();
      });
    });

    return () => {
      active = false;
      if (bgTimer) clearTimeout(bgTimer);
      unsubscribe();
    };
  }, [refresh]);

  const addRecurring = useCallback(
    async (input: CreateRecurringInput): Promise<RecurringTransaction> => {
      const created = await runInTransaction(async (txDb) => {
        return await recurringRepo.create(input, txDb);
      });
      emitDataChange('recurring:changed', created);
      return created;
    },
    []
  );

  const updateRecurring = useCallback(
    async (input: UpdateRecurringInput): Promise<RecurringTransaction> => {
      const updated = await runInTransaction(async (txDb) => {
        return await recurringRepo.update(input, txDb);
      });
      emitDataChange('recurring:changed', updated);
      return updated;
    },
    []
  );

  const deleteRecurring = useCallback(async (id: string): Promise<void> => {
    await runInTransaction(async (txDb) => {
      await recurringRepo.delete(id, txDb);
    });
    emitDataChange('recurring:changed', { id });
  }, []);

  const toggleActive = useCallback(
    async (id: string, isActive?: boolean): Promise<RecurringTransaction> => {
      const updated = await runInTransaction(async (txDb) => {
        const existing = await recurringRepo.getById(id, txDb);
        if (!existing) {
          throw new Error(`Recurring transaction with id ${id} not found.`);
        }

        const newActiveState =
          isActive !== undefined ? (isActive ? 1 : 0) : existing.is_active === 1 ? 0 : 1;

        return await recurringRepo.update(
          {
            id,
            is_active: newActiveState === 1,
          },
          txDb
        );
      });
      emitDataChange('recurring:changed', updated);
      return updated;
    },
    []
  );

  const processDueRecurring = useCallback(async (): Promise<ProcessRecurringResult> => {
    const result = await runInTransaction(async (txDb) => {
      const dueItems = await recurringRepo.getDue(Date.now(), txDb);
      const createdExpenses: Expense[] = [];

      for (const item of dueItems) {
        // Create corresponding expense
        const expense = await expensesRepo.create(
          {
            account_id: item.account_id,
            category_id: item.category_id,
            amount: item.amount,
            note: item.note ? `[Recurring] ${item.note}` : '[Recurring] Scheduled transaction',
            date: Date.now(),
            is_recurring: true,
          },
          txDb
        );
        createdExpenses.push(expense);

        // Advance next_due_date
        const nextDueDate = calculateNextDueDate(item.next_due_date, item.frequency);
        await recurringRepo.update(
          {
            id: item.id,
            next_due_date: nextDueDate,
          },
          txDb
        );
      }

      return {
        processedCount: createdExpenses.length,
        createdExpenses,
      };
    });

    if (result.createdExpenses.length > 0) {
      emitDataChange('recurring:changed');
      emitDataChange('expenses:changed', result.createdExpenses);
      emitDataChange('accounts:changed');
    }

    return result;
  }, []);

  return {
    recurring,
    loading,
    error,
    refresh,
    addRecurring,
    updateRecurring,
    deleteRecurring,
    toggleActive,
    processDueRecurring,
  };
}
