/**
 * SpendSense v2 - useSubscriptions React Hook
 * 
 * Provides reactive subscriptions state, candidate detection, monthly recurring cost total,
 * and next due alerts.
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import { subscriptionEngine } from './subscriptionEngine';
import { subscribeDataChange } from '../../core/data/dataEvents';
import { getCachedData, coalesceQuery, isCacheFresh } from '../../core/data/queryCache';
import type {
  Subscription,
  DetectedCandidate,
  SubscriptionItem,
  ConvertToRecurringOptions,
} from './types';
import { logError } from '@/core/logging';

export interface UseSubscriptionsResult {
  subscriptions: Subscription[];
  activeSubscriptions: Subscription[];
  pausedSubscriptions: Subscription[];
  dismissedSubscriptions: Subscription[];
  candidates: DetectedCandidate[];
  monthlyCost: number;
  upcomingSubscriptions: Subscription[];
  dueSoonCount: number;
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
  convertToRecurring: (
    item: DetectedCandidate | SubscriptionItem | Subscription,
    options?: ConvertToRecurringOptions
  ) => Promise<void>;
  dismissCandidate: (
    item: DetectedCandidate | SubscriptionItem | Subscription | string
  ) => Promise<void>;
  pauseSubscription: (id: string) => Promise<void>;
  resumeSubscription: (id: string) => Promise<void>;
  deleteSubscription: (id: string) => Promise<void>;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function useSubscriptions(): UseSubscriptionsResult {
  const cacheKey = 'subscriptions:all';
  const initialCached = getCachedData<{ subs: Subscription[]; detected: DetectedCandidate[] }>(cacheKey);

  const [subscriptions, setSubscriptions] = useState<Subscription[]>(() => initialCached?.subs ?? []);
  const [candidates, setCandidates] = useState<DetectedCandidate[]>(() => initialCached?.detected ?? []);
  const [loading, setLoading] = useState<boolean>(() => initialCached === undefined);
  const [error, setError] = useState<Error | null>(null);

  const refresh = useCallback(async () => {
    try {
      if (getCachedData(cacheKey) === undefined) {
        setLoading(true);
      }
      setError(null);

      const res = await coalesceQuery(cacheKey, async () => {
        const allSubs = await subscriptionEngine.getAllSubscriptions();
        const detected = await subscriptionEngine.detectCandidates();
        return { subs: allSubs, detected };
      });
      setSubscriptions(res.subs);
      setCandidates(res.detected);
    } catch (err: any) {
      void logError('APP', err, { where: 'useSubscriptions.useSubscriptions' });
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setLoading(false);
    }
  }, []);

  // Subscribe to changes (coalesced microtask reload + deferred background check on warm cache)
  useEffect(() => {
    let active = true;
    const cached = getCachedData<{ subs: Subscription[]; detected: DetectedCandidate[] }>(cacheKey);
    let bgTimer: ReturnType<typeof setTimeout> | null = null;

    if (cached !== undefined) {
      setSubscriptions(cached.subs);
      setCandidates(cached.detected);
      setLoading(false);
      if (!isCacheFresh(cacheKey)) {
        bgTimer = setTimeout(() => {
          if (active) void refresh();
        }, 120);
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

    const unsubRecurring = subscribeDataChange('recurring:changed', scheduleRefresh);
    const unsubExpenses = subscribeDataChange('expenses:changed', scheduleRefresh);

    return () => {
      active = false;
      if (bgTimer) clearTimeout(bgTimer);
      unsubRecurring();
      unsubExpenses();
    };
  }, [refresh]);

  // Filtered views
  const activeSubscriptions = useMemo(
    () => subscriptions.filter((s) => s.status === 'active'),
    [subscriptions]
  );

  const pausedSubscriptions = useMemo(
    () => subscriptions.filter((s) => s.status === 'paused'),
    [subscriptions]
  );

  const dismissedSubscriptions = useMemo(
    () => subscriptions.filter((s) => s.status === 'dismissed'),
    [subscriptions]
  );

  // Calculate monthly normalized recurring cost
  const monthlyCost = useMemo(() => {
    return activeSubscriptions.reduce((acc, sub) => {
      const days = sub.interval_days || 30;
      if (days <= 9) {
        // weekly -> approx 4.33 times per month
        return acc + (sub.amount * 30) / 7;
      } else if (days >= 85 && days <= 95) {
        // quarterly -> 1/3 per month
        return acc + sub.amount / 3;
      } else if (days >= 350) {
        // yearly -> 1/12 per month
        return acc + sub.amount / 12;
      }
      // default monthly (27 to 33 days)
      return acc + sub.amount;
    }, 0);
  }, [activeSubscriptions]);

  // Subscriptions due in the next 3 days
  const upcomingSubscriptions = useMemo(() => {
    const now = Date.now();
    const threeDaysMs = 3 * MS_PER_DAY;
    return activeSubscriptions.filter((sub) => {
      const diff = sub.next_due - now;
      // Due within next 3 days or overdue within 2 days
      return diff <= threeDaysMs && diff >= -2 * MS_PER_DAY;
    });
  }, [activeSubscriptions]);

  const dueSoonCount = upcomingSubscriptions.length;

  const handleConvertToRecurring = useCallback(
    async (
      item: DetectedCandidate | SubscriptionItem | Subscription,
      options?: ConvertToRecurringOptions
    ) => {
      await subscriptionEngine.convertToRecurring(item, options);
      await refresh();
    },
    [refresh]
  );

  const handleDismissCandidate = useCallback(
    async (item: DetectedCandidate | SubscriptionItem | Subscription | string) => {
      await subscriptionEngine.dismissSubscription(item);
      await refresh();
    },
    [refresh]
  );

  const handlePause = useCallback(
    async (id: string) => {
      await subscriptionEngine.pauseSubscription(id);
      await refresh();
    },
    [refresh]
  );

  const handleResume = useCallback(
    async (id: string) => {
      await subscriptionEngine.resumeSubscription(id);
      await refresh();
    },
    [refresh]
  );

  const handleDelete = useCallback(
    async (id: string) => {
      await subscriptionEngine.deleteSubscription(id);
      await refresh();
    },
    [refresh]
  );

  return {
    subscriptions,
    activeSubscriptions,
    pausedSubscriptions,
    dismissedSubscriptions,
    candidates,
    monthlyCost: Math.round(monthlyCost),
    upcomingSubscriptions,
    dueSoonCount,
    loading,
    error,
    refresh,
    convertToRecurring: handleConvertToRecurring,
    dismissCandidate: handleDismissCandidate,
    pauseSubscription: handlePause,
    resumeSubscription: handleResume,
    deleteSubscription: handleDelete,
  };
}
