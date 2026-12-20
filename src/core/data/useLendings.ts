/**
 * SpendSense v2 - useLendings Reactive Hook
 * Listens to 'lendings:changed' and 'payments:changed', auto-refreshes, and manages loan lifecycle.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  lendingsRepo,
  paymentsRepo,
  runInTransaction,
  LENDING_DB_STATUS,
  mapUiStatusToDbStatus,
  type Lending,
  type LendingWithDetails,
  type CreateLendingInput,
  type UpdateLendingInput,
  type LendingSummary,
  type LendingDbStatus,
  type LendingUiStatus,
} from '../../db';
import { emitDataChange, subscribeDataChange } from './dataEvents';
import { getCachedData, coalesceQuery, isCacheFresh } from './queryCache';
import { logError } from '@/core/logging';

export interface UseLendingsResult {
  lendings: LendingWithDetails[];
  summary: LendingSummary | null;
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
  addLending: (input: CreateLendingInput) => Promise<Lending>;
  updateLending: (input: UpdateLendingInput) => Promise<Lending>;
  deleteLending: (id: string) => Promise<void>;
  markReturned: (id: string, note?: string) => Promise<void>;
  undoReturned: (id: string) => Promise<void>;
}

export function useLendings(status?: LendingDbStatus | LendingUiStatus): UseLendingsResult {
  // Normalize incoming status: map 'returned' to 'settled' if UI status passed
  const dbStatus: LendingDbStatus | undefined = status
    ? (status === 'returned'
        ? LENDING_DB_STATUS.SETTLED
        : status === 'settled' || status === 'pending' || status === 'overdue'
        ? status
        : mapUiStatusToDbStatus(status))
    : undefined;

  const cacheKey = `lendings:${dbStatus ?? 'all'}`;
  const initialCached = getCachedData<{ list: LendingWithDetails[]; sum: LendingSummary | null }>(cacheKey);

  const [lendings, setLendings] = useState<LendingWithDetails[]>(() => initialCached?.list ?? []);
  const [summary, setSummary] = useState<LendingSummary | null>(() => initialCached?.sum ?? null);
  const [loading, setLoading] = useState<boolean>(() => initialCached === undefined);
  const [error, setError] = useState<Error | null>(null);

  const statusRef = useRef(dbStatus);
  statusRef.current = dbStatus;
  const cacheKeyRef = useRef(cacheKey);
  cacheKeyRef.current = cacheKey;

  const refresh = useCallback(async () => {
    const activeKey = cacheKeyRef.current;
    try {
      if (getCachedData(activeKey) === undefined) {
        setLoading(true);
      }
      setError(null);
      const result = await coalesceQuery(activeKey, async () => {
        const [list, sum] = await Promise.all([
          lendingsRepo.getAll(statusRef.current),
          lendingsRepo.getSummary(),
        ]);
        return { list, sum };
      });
      if (cacheKeyRef.current === activeKey) {
        setLendings(result.list);
        setSummary(result.sum);
      }
    } catch (err) {
      void logError('APP', err, { where: 'useLendings.useLendings' });
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const cached = getCachedData<{ list: LendingWithDetails[]; sum: LendingSummary | null }>(cacheKey);
    let bgTimer: ReturnType<typeof setTimeout> | null = null;

    if (cached !== undefined) {
      setLendings(cached.list);
      setSummary(cached.sum);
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

    const unsubLendings = subscribeDataChange('lendings:changed', scheduleRefresh);
    const unsubPayments = subscribeDataChange('payments:changed', scheduleRefresh);

    return () => {
      active = false;
      if (bgTimer) clearTimeout(bgTimer);
      unsubLendings();
      unsubPayments();
    };
  }, [refresh, cacheKey]);

  const addLending = useCallback(async (input: CreateLendingInput): Promise<Lending> => {
    const created = await runInTransaction(async (txDb) => {
      return await lendingsRepo.create(input, txDb);
    });
    emitDataChange('lendings:changed', created);
    return created;
  }, []);

  const updateLending = useCallback(async (input: UpdateLendingInput): Promise<Lending> => {
    const updated = await runInTransaction(async (txDb) => {
      return await lendingsRepo.update(input, txDb);
    });
    emitDataChange('lendings:changed', updated);
    return updated;
  }, []);

  const deleteLending = useCallback(async (id: string): Promise<void> => {
    await runInTransaction(async (txDb) => {
      // Clean up linked payments first
      await txDb.run('DELETE FROM payments WHERE lending_id = ?;', [id]);
      await lendingsRepo.delete(id, txDb);
    });
    emitDataChange('lendings:changed', { id });
    emitDataChange('payments:changed', { lending_id: id });
  }, []);

  const markReturned = useCallback(async (id: string, note?: string): Promise<void> => {
    await runInTransaction(async (txDb) => {
      const lending = await lendingsRepo.getById(id, txDb);
      if (!lending) {
        throw new Error(`Lending with id ${id} not found`);
      }

      // Check current payments
      const payments = await paymentsRepo.getByLendingId(id, txDb);
      const totalPaid = payments.reduce((acc, p) => acc + p.amount, 0);
      const remaining = Math.max(0, lending.amount - totalPaid);

      if (remaining > 0) {
        // Record final settlement payment
        await paymentsRepo.create(
          {
            lending_id: id,
            amount: remaining,
            note: note || 'Settlement payment (marked as returned)',
            payment_date: Date.now(),
          },
          txDb
        );
      }

      await lendingsRepo.update({ id, status: LENDING_DB_STATUS.SETTLED }, txDb);
    });
    emitDataChange('lendings:changed', { id, status: LENDING_DB_STATUS.SETTLED });
    emitDataChange('payments:changed', { lending_id: id });
  }, []);

  const undoReturned = useCallback(async (id: string): Promise<void> => {
    await runInTransaction(async (txDb) => {
      await lendingsRepo.update({ id, status: LENDING_DB_STATUS.PENDING }, txDb);
    });
    emitDataChange('lendings:changed', { id, status: LENDING_DB_STATUS.PENDING });
    emitDataChange('payments:changed', { lending_id: id });
  }, []);

  return {
    lendings,
    summary,
    loading,
    error,
    refresh,
    addLending,
    updateLending,
    deleteLending,
    markReturned,
    undoReturned,
  };
}
