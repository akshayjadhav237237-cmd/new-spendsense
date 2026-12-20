/**
 * SpendSense v2 - useSettings Reactive Hook
 * Listens to 'settings:changed', auto-refreshes, and provides safe database wipe & reset.
 */

import { useState, useEffect, useCallback } from 'react';
import {
  settingsRepo,
  runInTransaction,
  seedDatabase,
  DEFAULT_SETTINGS,
  EXTRA_USER_DATA_TABLES,
} from '../../db';
import { emitDataChange, subscribeDataChange } from './dataEvents';
import { getCachedData, coalesceQuery, isCacheFresh } from './queryCache';
import { logError } from '@/core/logging';

export interface UseSettingsResult {
  settings: Record<string, string>;
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
  getSetting: (key: string, defaultValue?: string) => string | undefined;
  setSetting: (key: string, value: string) => Promise<void>;
  clearAllData: () => Promise<void>;
}

export function useSettings(): UseSettingsResult {
  const cacheKey = 'settings:all';
  const initialCached = getCachedData<Record<string, string>>(cacheKey);

  const [settings, setSettings] = useState<Record<string, string>>(() => initialCached ?? {});
  const [loading, setLoading] = useState<boolean>(() => initialCached === undefined);
  const [error, setError] = useState<Error | null>(null);

  const refresh = useCallback(async () => {
    try {
      if (getCachedData(cacheKey) === undefined) {
        setLoading(true);
      }
      setError(null);
      const data = await coalesceQuery(cacheKey, () => settingsRepo.getAll());
      setSettings(data);
    } catch (err) {
      void logError('APP', err, { where: 'useSettings.useSettings' });
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const cached = getCachedData<Record<string, string>>(cacheKey);
    let bgTimer: ReturnType<typeof setTimeout> | null = null;

    if (cached !== undefined) {
      setSettings(cached);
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
    const unsubscribe = subscribeDataChange('settings:changed', () => {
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

  const getSetting = useCallback(
    (key: string, defaultValue?: string): string | undefined => {
      if (key in settings) {
        return settings[key];
      }
      return defaultValue ?? DEFAULT_SETTINGS[key];
    },
    [settings]
  );

  const setSetting = useCallback(async (key: string, value: string): Promise<void> => {
    await runInTransaction(async (txDb) => {
      await settingsRepo.set(key, value, txDb);
    });
    emitDataChange('settings:changed', { [key]: value });
  }, []);

  const clearAllData = useCallback(async (): Promise<void> => {
    await runInTransaction(async (txDb) => {
      // Clear user data tables in transaction
      for (const table of EXTRA_USER_DATA_TABLES) {
        await txDb.run(`DELETE FROM ${table};`);
      }
      await txDb.run('DELETE FROM receipts;');
      await txDb.run('DELETE FROM expenses;');
      await txDb.run('DELETE FROM payments;');
      await txDb.run('DELETE FROM lendings;');
      await txDb.run('DELETE FROM borrowers;');
      await txDb.run('DELETE FROM goals;');
      await txDb.run('DELETE FROM recurring;');
      await txDb.run('DELETE FROM chat;');
      await txDb.run('DELETE FROM backups;');

      // Reset accounts to default
      await txDb.run('DELETE FROM accounts;');

      // Re-seed default accounts, categories, and settings
      await seedDatabase(txDb);
    });

    // Notify all data listeners strictly post-commit
    emitDataChange('expenses:changed');
    emitDataChange('lendings:changed');
    emitDataChange('payments:changed');
    emitDataChange('goals:changed');
    emitDataChange('settings:changed');
    emitDataChange('recurring:changed');
    emitDataChange('accounts:changed');
    emitDataChange('chat:changed');
  }, []);

  return {
    settings,
    loading,
    error,
    refresh,
    getSetting,
    setSetting,
    clearAllData,
  };
}
