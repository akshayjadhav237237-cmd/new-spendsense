/**
 * SpendSense v2 - Quick-Add Capacitor Plugin & Web Fallback Bridge
 * Bridges React to native Android QuickAddPlugin via Capacitor with full web fallback.
 */

import { registerPlugin, WebPlugin } from '@capacitor/core';
import type { QuickAddItem, QuickAddPluginInterface } from './types';
import { logWarn } from '@/core/logging';

export const QUEUE_STORAGE_KEY = 'ss_quick_queue';
export const NOTIFICATION_PREF_KEY = 'spendsense_quick_add_notification';
export const WIDGET_SPEND_PREF_KEY = 'widget_spent_today';

export type NotificationPermissionState =
  | 'granted'
  | 'denied'
  | 'prompt'
  | 'prompt-with-rationale';

export interface NotificationPermissionResult {
  notifications: NotificationPermissionState;
  permanentlyDenied: boolean;
  areNotificationsEnabled: boolean;
  apiLevel?: number;
}

export interface ToggleNotificationResult {
  enabled: boolean;
  notifications?: NotificationPermissionState;
  permanentlyDenied?: boolean;
  areNotificationsEnabled?: boolean;
}

type QueuedWithOptionalQueueId = QuickAddItem & { queueId?: string };

// In-memory fallback queue for SSR / Node / headless testing contexts
let inMemoryQueue: QuickAddItem[] = [];

/**
 * Reads queued items from web storage or memory.
 */
export function getWebQueue(): QuickAddItem[] {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(QUEUE_STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }
  return [...inMemoryQueue];
}

/**
 * Writes queued items to web storage or memory.
 */
export function setWebQueue(items: QuickAddItem[]): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(items));
      return;
    } catch {
      // fallback to memory
    }
  }
  inMemoryQueue = [...items];
}

/**
 * Appends an item to the web quick-add queue (useful for web testing or simulating native events).
 */
export function enqueueQuickAddWeb(item: QuickAddItem): void {
  const current = getWebQueue();
  current.push(item);
  setWebQueue(current);
}

/**
 * Clears the web quick-add queue.
 */
export function clearWebQueue(): void {
  setWebQueue([]);
}

/**
 * Normalizes permission payloads returned across native Android, Capacitor, and web plugins.
 */
export function normalizeNotificationPermissionResult(raw: any): NotificationPermissionResult {
  const state = raw?.notifications;
  const normalizedState: NotificationPermissionState =
    state === 'granted' ||
    state === 'denied' ||
    state === 'prompt' ||
    state === 'prompt-with-rationale'
      ? state
      : 'granted';

  return {
    notifications: normalizedState,
    permanentlyDenied: Boolean(raw?.permanentlyDenied),
    areNotificationsEnabled:
      typeof raw?.areNotificationsEnabled === 'boolean'
        ? raw.areNotificationsEnabled
        : normalizedState !== 'denied',
    ...(typeof raw?.apiLevel === 'number' ? { apiLevel: raw.apiLevel } : {}),
  };
}

/**
 * Web implementation of the QuickAddPlugin for browser and test environments.
 */
export class QuickAddPluginWeb extends WebPlugin implements QuickAddPluginInterface {
  async drainQueue(): Promise<{ items: QuickAddItem[] }> {
    const items = getWebQueue();
    return { items };
  }

  async clearQueue(options?: { drainedIds?: string[] }): Promise<{ success: boolean }> {
    if (!options || options.drainedIds === undefined) {
      setWebQueue([]);
    } else if (options.drainedIds.length > 0) {
      const toRemove = new Set(options.drainedIds);
      const remaining = getWebQueue().filter((item) => {
        const queueItem = item as QueuedWithOptionalQueueId;
        const matchId = typeof queueItem.id === 'string' && toRemove.has(queueItem.id);
        const matchQueueId =
          typeof queueItem.queueId === 'string' && toRemove.has(queueItem.queueId);
        return !matchId && !matchQueueId;
      });
      setWebQueue(remaining);
    }
    return { success: true };
  }

  async openSettings(): Promise<{ success: boolean }> {
    return { success: true };
  }

  async checkNotificationPermission(): Promise<NotificationPermissionResult> {
    return {
      notifications: 'granted',
      permanentlyDenied: false,
      areNotificationsEnabled: true,
    };
  }

  async requestNotificationPermission(): Promise<NotificationPermissionResult> {
    return {
      notifications: 'granted',
      permanentlyDenied: false,
      areNotificationsEnabled: true,
    };
  }

  async updateWidgetSpentToday(options: { spentToday: number }): Promise<{ success: boolean }> {
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem(WIDGET_SPEND_PREF_KEY, String(options.spentToday));
      } catch {
        // ignore
      }
    }
    return { success: true };
  }

  async togglePersistentNotification(options: { enabled: boolean }): Promise<{ enabled: boolean }> {
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem(NOTIFICATION_PREF_KEY, options.enabled ? '1' : '0');
      } catch {
        // ignore
      }
    }
    return { enabled: options.enabled };
  }
}

/**
 * Capacitor QuickAdd plugin instance.
 * On Android, delegates to com.spendsense.app.plugins.quickadd.QuickAddPlugin.
 * On Web/Desktop, uses QuickAddPluginWeb with SharedPreferences-equivalent storage.
 */
export const QuickAddPlugin = registerPlugin<QuickAddPluginInterface>('QuickAdd', {
  web: () => new QuickAddPluginWeb(),
});

/**
 * Checks notification permission status on the native QuickAdd plugin (or web fallback).
 */
export async function checkQuickAddNotificationPermission(
  plugin: QuickAddPluginInterface = QuickAddPlugin
): Promise<NotificationPermissionResult> {
  const anyPlugin = plugin as any;
  try {
    if (typeof anyPlugin?.checkNotificationPermission === 'function') {
      const res = await anyPlugin.checkNotificationPermission();
      return normalizeNotificationPermissionResult(res);
    }
    if (typeof anyPlugin?.checkPermissions === 'function') {
      const res = await anyPlugin.checkPermissions();
      return normalizeNotificationPermissionResult(res);
    }
  } catch (err) {
    void logWarn('PLUGIN_QUICKADD', '[QuickAdd] checkNotificationPermission warning:', { where: 'quickAddPlugin.checkQuickAddNotificationPermission' });
  }
  return {
    notifications: 'granted',
    permanentlyDenied: false,
    areNotificationsEnabled: true,
  };
}

/**
 * Requests Android 13+ POST_NOTIFICATIONS permission on the native QuickAdd plugin.
 */
export async function requestQuickAddNotificationPermission(
  plugin: QuickAddPluginInterface = QuickAddPlugin
): Promise<NotificationPermissionResult> {
  const anyPlugin = plugin as any;
  try {
    if (typeof anyPlugin?.requestNotificationPermission === 'function') {
      const res = await anyPlugin.requestNotificationPermission();
      return normalizeNotificationPermissionResult(res);
    }
    if (typeof anyPlugin?.requestPermissions === 'function') {
      const res = await anyPlugin.requestPermissions();
      return normalizeNotificationPermissionResult(res);
    }
  } catch (err) {
    void logWarn('PLUGIN_QUICKADD', '[QuickAdd] requestNotificationPermission warning:', { where: 'quickAddPlugin.requestQuickAddNotificationPermission' });
    return {
      notifications: 'denied',
      permanentlyDenied: false,
      areNotificationsEnabled: false,
    };
  }
  return {
    notifications: 'granted',
    permanentlyDenied: false,
    areNotificationsEnabled: true,
  };
}

/**
 * Helper function to keep widget spend count fresh by dispatching to native QuickAdd plugin.
 * Safe against errors and platform limitations.
 * 
 * @param todaySpent Total spent today in base currency
 * @returns boolean indicating success
 */
export async function updateWidgetSpend(todaySpent: number): Promise<boolean> {
  try {
    const safeAmount = typeof todaySpent === 'number' && !isNaN(todaySpent) ? todaySpent : 0.0;
    const res = await QuickAddPlugin.updateWidgetSpentToday({ spentToday: safeAmount });
    return res?.success ?? true;
  } catch (err) {
    void logWarn('PLUGIN_QUICKADD', '[QuickAdd] updateWidgetSpend warning:', { where: 'quickAddPlugin.updateWidgetSpend' });
    return false;
  }
}
