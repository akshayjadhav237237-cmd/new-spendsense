/**
 * SpendSense v2 - useRecurring Reactive Hook
 * Listens to 'recurring:changed' events, auto-refreshes, and manages recurring rules.
 */

import { useState, useEffect, useCallback } from 'react';
import {
  recurringRepo,
  runInTransaction,
  type RecurringTransaction,
  type CreateRecurringInput,
  type UpdateRecurringInput,
} from '../../db';
import { emitDataChange, subscribeDataChange } from './dataEvents';
import { getCachedData, coalesceQuery, isCacheFresh } from './queryCache';
import { logError } from '@/core/logging';
import { anchorDayFor, forgetAnchorDay, loadAnchorDays, nextDueDateAfter } from '@/features/recurring';

export interface UseRecurringResult {
  recurring: RecurringTransaction[];
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
  addRecurring: (input: CreateRecurringInput) => Promise<RecurringTransaction>;
  updateRecurring: (input: UpdateRecurringInput) => Promise<RecurringTransaction>;
  deleteRecurring: (id: string) => Promise<void>;
  toggleActive: (id: string, isActive?: boolean) => Promise<RecurringTransaction>;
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
        const existing = await recurringRepo.getById(input.id, txDb);
        const dateChanged =
          input.next_due_date !== undefined &&
          existing !== null &&
          new Date(input.next_due_date).toDateString() !== new Date(existing.next_due_date).toDateString();
        if (dateChanged) await forgetAnchorDay(input.id, txDb);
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
      await forgetAnchorDay(id, txDb);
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

        // Periods that passed while it was paused are skipped, not added all at once.
        const now = Date.now();
        const resumesLate = newActiveState === 1 && existing.is_active === 0 && existing.next_due_date <= now;
        const nextDueDate = resumesLate
          ? nextDueDateAfter(
              existing.next_due_date,
              existing.frequency,
              now,
              anchorDayFor(existing.next_due_date, (await loadAnchorDays(txDb))[id])
            )
          : undefined;

        return await recurringRepo.update(
          {
            id,
            is_active: newActiveState === 1,
            next_due_date: nextDueDate,
          },
          txDb
        );
      });
      emitDataChange('recurring:changed', updated);
      return updated;
    },
    []
  );

  return {
    recurring,
    loading,
    error,
    refresh,
    addRecurring,
    updateRecurring,
    deleteRecurring,
    toggleActive,
  };
}
