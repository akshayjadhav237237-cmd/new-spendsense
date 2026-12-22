/**
 * SpendSense v2 - useGoals Reactive Hook
 * Listens to 'goals:changed' events, auto-refreshes, and manages savings goals and funds.
 */

import { useState, useEffect, useCallback } from 'react';
import {
  goalsRepo,
  runInTransaction,
  type Goal,
  type CreateGoalInput,
  type UpdateGoalInput,
} from '../../db';
import { emitDataChange, subscribeDataChange } from './dataEvents';
import { getCachedData, coalesceQuery, isCacheFresh } from './queryCache';
import { roundMoney } from '../format/currency';
import { logError } from '@/core/logging';

export interface UseGoalsResult {
  goals: Goal[];
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
  addGoal: (input: CreateGoalInput) => Promise<Goal>;
  updateGoal: (input: UpdateGoalInput) => Promise<Goal>;
  deleteGoal: (id: string) => Promise<void>;
  addFunds: (id: string, amount: number) => Promise<Goal>;
}

export function useGoals(): UseGoalsResult {
  const cacheKey = 'goals:all';
  const initialCached = getCachedData<Goal[]>(cacheKey);

  const [goals, setGoals] = useState<Goal[]>(() => initialCached ?? []);
  const [loading, setLoading] = useState<boolean>(() => initialCached === undefined);
  const [error, setError] = useState<Error | null>(null);

  const refresh = useCallback(async () => {
    try {
      if (getCachedData(cacheKey) === undefined) {
        setLoading(true);
      }
      setError(null);
      const data = await coalesceQuery(cacheKey, () => goalsRepo.getAll());
      setGoals(data);
    } catch (err) {
      void logError('APP', err, { where: 'useGoals.useGoals' });
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const cached = getCachedData<Goal[]>(cacheKey);
    let bgTimer: ReturnType<typeof setTimeout> | null = null;

    if (cached !== undefined) {
      setGoals(cached);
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
    const unsubscribe = subscribeDataChange('goals:changed', () => {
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

  const addGoal = useCallback(async (input: CreateGoalInput): Promise<Goal> => {
    const created = await runInTransaction(async (txDb) => {
      return await goalsRepo.create(input, txDb);
    });
    emitDataChange('goals:changed', created);
    return created;
  }, []);

  const updateGoal = useCallback(async (input: UpdateGoalInput): Promise<Goal> => {
    const updated = await runInTransaction(async (txDb) => {
      return await goalsRepo.update(input, txDb);
    });
    emitDataChange('goals:changed', updated);
    return updated;
  }, []);

  const deleteGoal = useCallback(async (id: string): Promise<void> => {
    await runInTransaction(async (txDb) => {
      await goalsRepo.delete(id, txDb);
    });
    emitDataChange('goals:changed', { id });
  }, []);

  const addFunds = useCallback(async (id: string, amount: number): Promise<Goal> => {
    if (amount <= 0) {
      throw new Error('Funds to add must be greater than zero.');
    }

    const updated = await runInTransaction(async (txDb) => {
      const existing = await goalsRepo.getById(id, txDb);
      if (!existing) {
        throw new Error(`Goal with id ${id} not found.`);
      }

      const newCurrentAmount = roundMoney(existing.current_amount + amount);
      const shouldMarkAchieved =
        newCurrentAmount >= existing.target_amount && existing.status === 'active';

      return await goalsRepo.update(
        {
          id,
          current_amount: newCurrentAmount,
          status: shouldMarkAchieved ? 'achieved' : existing.status,
        },
        txDb
      );
    });
    emitDataChange('goals:changed', updated);
    return updated;
  }, []);

  return {
    goals,
    loading,
    error,
    refresh,
    addGoal,
    updateGoal,
    deleteGoal,
    addFunds,
  };
}
