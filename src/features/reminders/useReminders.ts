/**
 * SpendSense v2 - useReminders Reactive Hook
 * 
 * Provides reactive access to reminder rules, logs, global kill switch,
 * and aggregate stats, auto-updating on SQLite events.
 */

import { useState, useEffect, useCallback } from 'react';
import {
  reminderRulesRepo,
  reminderLogRepo,
  getReminderStats,
  isGlobalRemindersEnabled,
  setGlobalRemindersEnabled,
  evaluateDueReminders,
  type ReminderRule,
  type ReminderLog,
  type ReminderStats,
  type ReminderEvaluationResult,
} from './reminderEngine';
import { subscribeDataChange } from '../../core/data/dataEvents';
import { logWarn } from '@/core/logging';

export interface UseRemindersResult {
  rules: ReminderRule[];
  logs: ReminderLog[];
  stats: ReminderStats | null;
  globalEnabled: boolean;
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
  getRuleForLending: (lendingId: string) => ReminderRule | undefined;
  saveRule: (rule: Partial<ReminderRule> & { lending_id: string }) => Promise<ReminderRule>;
  deleteRule: (id: string) => Promise<void>;
  setGlobalKillSwitch: (enabled: boolean) => Promise<void>;
  evaluateDue: () => Promise<ReminderEvaluationResult[]>;
  clearLogs: (lendingId?: string) => Promise<void>;
}

export function useReminders(): UseRemindersResult {
  const [rules, setRules] = useState<ReminderRule[]>([]);
  const [logs, setLogs] = useState<ReminderLog[]>([]);
  const [stats, setStats] = useState<ReminderStats | null>(null);
  const [globalEnabled, setGlobalEnabled] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<Error | null>(null);

  const refresh = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const [allRules, allLogs, allStats, isGloballyOn] = await Promise.all([
        reminderRulesRepo.getAll(),
        reminderLogRepo.getAll({ limit: 100 }),
        getReminderStats(),
        isGlobalRemindersEnabled(),
      ]);

      setRules(allRules);
      setLogs(allLogs);
      setStats(allStats);
      setGlobalEnabled(isGloballyOn);
    } catch (err: any) {
      void logWarn('APP', '[useReminders] refresh error:', { where: 'useReminders.useReminders' });
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();

    const unsubLendings = subscribeDataChange('lendings:changed', () => {
      refresh();
    });

    const unsubSettings = subscribeDataChange('settings:changed', () => {
      refresh();
    });

    return () => {
      unsubLendings();
      unsubSettings();
    };
  }, [refresh]);

  const getRuleForLending = useCallback(
    (lendingId: string) => {
      return rules.find((r) => r.lending_id === lendingId);
    },
    [rules]
  );

  const saveRule = useCallback(
    async (ruleInput: Partial<ReminderRule> & { lending_id: string }) => {
      const saved = await reminderRulesRepo.save(ruleInput);
      await refresh();
      return saved;
    },
    [refresh]
  );

  const deleteRule = useCallback(
    async (id: string) => {
      await reminderRulesRepo.delete(id);
      await refresh();
    },
    [refresh]
  );

  const setGlobalKillSwitch = useCallback(
    async (enabled: boolean) => {
      await setGlobalRemindersEnabled(enabled);
      setGlobalEnabled(enabled);
      await refresh();
    },
    [refresh]
  );

  const evaluateDue = useCallback(async () => {
    const results = await evaluateDueReminders();
    await refresh();
    return results;
  }, [refresh]);

  const clearLogs = useCallback(
    async (lendingId?: string) => {
      await reminderLogRepo.clear(lendingId);
      await refresh();
    },
    [refresh]
  );

  return {
    rules,
    logs,
    stats,
    globalEnabled,
    loading,
    error,
    refresh,
    getRuleForLending,
    saveRule,
    deleteRule,
    setGlobalKillSwitch,
    evaluateDue,
    clearLogs,
  };
}
