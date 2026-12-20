/**
 * SpendSense v2 - useAccounts Reactive Hook
 * Listens to 'accounts:changed' events, auto-refreshes, and manages wallets & bank accounts.
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  accountsRepo,
  runInTransaction,
  type Account,
  type CreateAccountInput,
  type UpdateAccountInput,
} from '../../db';
import { emitDataChange, subscribeDataChange } from './dataEvents';
import { getCachedData, coalesceQuery, isCacheFresh } from './queryCache';
import { logError } from '@/core/logging';

export interface UseAccountsResult {
  accounts: Account[];
  defaultAccount: Account | null;
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
  addAccount: (input: CreateAccountInput) => Promise<Account>;
  updateAccount: (input: UpdateAccountInput) => Promise<Account>;
  deleteAccount: (id: string) => Promise<void>;
  setDefaultAccount: (id: string) => Promise<void>;
}

export function useAccounts(): UseAccountsResult {
  const cacheKey = 'accounts:all';
  const initialCached = getCachedData<Account[]>(cacheKey);

  const [accounts, setAccounts] = useState<Account[]>(() => initialCached ?? []);
  const [loading, setLoading] = useState<boolean>(() => initialCached === undefined);
  const [error, setError] = useState<Error | null>(null);

  const refresh = useCallback(async () => {
    try {
      if (getCachedData(cacheKey) === undefined) {
        setLoading(true);
      }
      setError(null);
      const data = await coalesceQuery(cacheKey, () => accountsRepo.getAll());
      setAccounts(data);
    } catch (err) {
      void logError('APP', err, { where: 'useAccounts.useAccounts' });
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const cached = getCachedData<Account[]>(cacheKey);
    let bgTimer: ReturnType<typeof setTimeout> | null = null;

    if (cached !== undefined) {
      setAccounts(cached);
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
    const unsubscribe = subscribeDataChange('accounts:changed', () => {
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

  const defaultAccount = useMemo(() => {
    return accounts.find((a) => a.is_default === 1) || accounts[0] || null;
  }, [accounts]);

  const addAccount = useCallback(async (input: CreateAccountInput): Promise<Account> => {
    const created = await runInTransaction(async (txDb) => {
      return await accountsRepo.create(input, txDb);
    });
    emitDataChange('accounts:changed', created);
    return created;
  }, []);

  const updateAccount = useCallback(async (input: UpdateAccountInput): Promise<Account> => {
    const updated = await runInTransaction(async (txDb) => {
      return await accountsRepo.update(input, txDb);
    });
    emitDataChange('accounts:changed', updated);
    return updated;
  }, []);

  const deleteAccount = useCallback(async (id: string): Promise<void> => {
    await runInTransaction(async (txDb) => {
      await accountsRepo.delete(id, txDb);
    });
    emitDataChange('accounts:changed', { id });
  }, []);

  const setDefaultAccount = useCallback(async (id: string): Promise<void> => {
    await runInTransaction(async (txDb) => {
      const now = Date.now();
      await txDb.run('UPDATE accounts SET is_default = 0 WHERE is_default = 1;');
      await txDb.run('UPDATE accounts SET is_default = 1, updated_at = ? WHERE id = ?;', [
        now,
        id,
      ]);
    });
    emitDataChange('accounts:changed', { id, is_default: 1 });
  }, []);

  return {
    accounts,
    defaultAccount,
    loading,
    error,
    refresh,
    addAccount,
    updateAccount,
    deleteAccount,
    setDefaultAccount,
  };
}
