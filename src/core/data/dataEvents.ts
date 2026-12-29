/**
 * SpendSense v2 - Data Layer Event Bus
 *
 * Lightweight typed pub/sub event emitter for SQLite changes across tabs and hooks.
 * Also coordinates automatic Android Home Widget spend synchronization on 'expenses:changed'
 * and canonical widget deep-link route resolution.
 */

import { invalidateAllCaches, invalidateCachePrefix } from './queryCache';
import { formatINR, getActiveCurrencySymbol } from '../format/currency';
import { spentAmount } from '../format/spent';
import { logError, logWarn } from '@/core/logging';

export type DataChangeEvent =
  | 'expenses:changed'
  | 'lendings:changed'
  | 'payments:changed'
  | 'goals:changed'
  | 'settings:changed'
  | 'recurring:changed'
  | 'accounts:changed'
  | 'chat:changed'
  | 'sms:changed';

export interface DataChangePayload<T = any> {
  event: DataChangeEvent;
  timestamp: number;
  data?: T;
}

export type DataChangeListener<T = any> = (payload: DataChangePayload<T>) => void;

export type WidgetDeepLinkAction =
  | 'action_quick_add'
  | 'action_voice'
  | 'action_scan'
  | 'open_app';

export interface WidgetDeepLinkTarget {
  action: WidgetDeepLinkAction;
  tab: 'home' | 'expenses';
  modal: 'add_expense' | 'voice' | 'scan' | null;
  uri: string;
  categoryId?: string;
}

export const WIDGET_DEEP_LINKS: Record<WidgetDeepLinkAction, Omit<WidgetDeepLinkTarget, 'categoryId'>> = {
  open_app: {
    action: 'open_app',
    tab: 'home',
    modal: null,
    uri: 'spendsense://widget/home',
  },
  action_quick_add: {
    action: 'action_quick_add',
    tab: 'expenses',
    modal: 'add_expense',
    uri: 'spendsense://widget/quick-add',
  },
  action_voice: {
    action: 'action_voice',
    tab: 'expenses',
    modal: 'voice',
    uri: 'spendsense://widget/voice',
  },
  action_scan: {
    action: 'action_scan',
    tab: 'expenses',
    modal: 'scan',
    uri: 'spendsense://widget/scan',
  },
};

/**
 * Resolves a widget Intent action string or deep-link URI into a deterministic app route/modal target.
 */
export function resolveWidgetDeepLinkRoute(input: {
  action?: string | null;
  url?: string | null;
  uri?: string | null;
  categoryId?: string | null;
  category_id?: string | null;
}): WidgetDeepLinkTarget {
  const rawAction = (input.action || '').trim().toLowerCase();
  const rawUrl = (input.url || input.uri || '').trim();

  let categoryId = input.categoryId || input.category_id || undefined;
  let pathHint = '';

  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      pathHint = `${parsed.hostname || ''}${parsed.pathname || ''}`.toLowerCase();
      if (!categoryId) {
        categoryId = parsed.searchParams.get('category_id') || parsed.searchParams.get('categoryId') || undefined;
      }
    } catch {
      pathHint = rawUrl.toLowerCase();
    }
  }

  let resolvedAction: WidgetDeepLinkAction = 'open_app';
  if (rawAction === 'action_voice' || rawAction === 'voice' || pathHint.includes('voice')) {
    resolvedAction = 'action_voice';
  } else if (rawAction === 'action_scan' || rawAction === 'scan' || pathHint.includes('scan')) {
    resolvedAction = 'action_scan';
  } else if (
    rawAction === 'action_quick_add' ||
    rawAction === 'add_expense' ||
    rawAction === 'quick_add' ||
    pathHint.includes('quick-add') ||
    pathHint.includes('add_expense')
  ) {
    resolvedAction = 'action_quick_add';
  } else if (rawAction === 'open_app' || pathHint.includes('home')) {
    resolvedAction = 'open_app';
  }

  const base = WIDGET_DEEP_LINKS[resolvedAction];
  return categoryId ? { ...base, categoryId } : { ...base };
}

export interface WidgetSpendSummary {
  spentToday: number;
  spentMonth: number;
  updatedAt: number;
}

export interface WidgetSyncExpenseRecord {
  amount: number;
  /** The user's own part of a split bill, when it was split. */
  my_share?: number | null;
  date: number;
}

export interface WidgetSyncAdapter {
  queryMonthExpenses?: (startDate: number, endDate: number) => Promise<WidgetSyncExpenseRecord[]>;
  pushToWidget?: (summary: WidgetSpendSummary) => Promise<boolean>;
  debounceMs?: number;
}

const DEFAULT_WIDGET_SYNC_DEBOUNCE_MS = 50;
let configuredWidgetSyncAdapter: WidgetSyncAdapter | null = null;
let widgetSyncTimer: ReturnType<typeof setTimeout> | null = null;
let widgetSyncInFlight: Promise<WidgetSpendSummary | null> | null = null;

/**
 * Formats an INR value for widget display consistently with SpendSenseWidgetProvider.kt:
 * - Zero / non-finite / negative -> "₹0"
 * - Whole rupee amounts -> "₹1,23,456"
 * - Fractional amounts -> "₹480.75"
 */
export function formatWidgetInr(amount: number): string {
  const safe = typeof amount === 'number' && Number.isFinite(amount) && amount > 0 ? amount : 0;
  const roundedWhole = Math.round(safe);
  const isWhole = Math.abs(safe - roundedWhole) < 0.005;

  return formatINR(safe, { showDecimals: !isWhole });
}

/**
 * Computes today's and current month's local-time spend totals from expense records.
 */
export function computeWidgetSpendSummary(
  expenses: WidgetSyncExpenseRecord[],
  now: Date = new Date()
): WidgetSpendSummary {
  const year = now.getFullYear();
  const month = now.getMonth();
  const day = now.getDate();

  const todayStart = new Date(year, month, day, 0, 0, 0, 0).getTime();
  const todayEnd = new Date(year, month, day, 23, 59, 59, 999).getTime();
  const monthStart = new Date(year, month, 1, 0, 0, 0, 0).getTime();
  const monthEnd = new Date(year, month + 1, 0, 23, 59, 59, 999).getTime();

  let spentToday = 0;
  let spentMonth = 0;

  for (const exp of expenses) {
    if (!exp || typeof exp.amount !== 'number' || !Number.isFinite(exp.amount) || exp.amount <= 0) {
      continue;
    }
    if (typeof exp.date !== 'number' || !Number.isFinite(exp.date)) {
      continue;
    }
    if (exp.date >= monthStart && exp.date <= monthEnd) {
      spentMonth += spentAmount(exp);
    }
    if (exp.date >= todayStart && exp.date <= todayEnd) {
      spentToday += spentAmount(exp);
    }
  }

  return {
    spentToday: Math.round(spentToday * 100) / 100,
    spentMonth: Math.round(spentMonth * 100) / 100,
    updatedAt: now.getTime(),
  };
}

async function defaultQueryMonthExpenses(
  startDate: number,
  endDate: number
): Promise<WidgetSyncExpenseRecord[]> {
  const { expensesRepo } = await import('../../db/repositories/expenses');
  return await expensesRepo.getAll({ startDate, endDate });
}

async function defaultPushToWidget(summary: WidgetSpendSummary): Promise<boolean> {
  const { QuickAddPlugin } = await import('../../features/quickadd/quickAddPlugin');
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem('widget_spent_month', String(summary.spentMonth));
    } catch {
      // ignore storage failure
    }
  }
  const { settingsRepo } = await import('../../db/repositories/settings');
  const { areAmountsHidden } = await import('../privacy/moneyText');
  const payload = {
    spentToday: summary.spentToday,
    spentMonth: summary.spentMonth,
    currencySymbol: (await settingsRepo.get('currency_symbol')) || getActiveCurrencySymbol(),
    hideAmounts: areAmountsHidden(),
  } as { spentToday: number };
  const res = await QuickAddPlugin.updateWidgetSpentToday(payload);
  return res?.success ?? true;
}

/**
 * Configures or resets the widget auto-sync adapter (primarily for unit tests or custom bindings).
 */
export function configureWidgetAutoSync(adapter: WidgetSyncAdapter | null): void {
  if (widgetSyncTimer !== null) {
    clearTimeout(widgetSyncTimer);
    widgetSyncTimer = null;
  }
  configuredWidgetSyncAdapter = adapter;
}

/**
 * Queries current month expenses and pushes updated Today & Month spend to the Android widget.
 */
export async function syncWidgetTotals(
  adapter?: WidgetSyncAdapter,
  now: Date = new Date()
): Promise<WidgetSpendSummary | null> {
  const activeAdapter = adapter || configuredWidgetSyncAdapter;
  const queryFn = activeAdapter?.queryMonthExpenses || defaultQueryMonthExpenses;
  const pushFn = activeAdapter?.pushToWidget || defaultPushToWidget;

  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0).getTime();
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999).getTime();

  try {
    const expenses = await queryFn(monthStart, monthEnd);
    const summary = computeWidgetSpendSummary(expenses, now);
    await pushFn(summary);
    return summary;
  } catch (err) {
    void logWarn('APP', '[DataEvents] Widget spend auto-sync warning:', { where: 'dataEvents.syncWidgetTotals' });
    return null;
  }
}

function scheduleWidgetSync(): void {
  const activeAdapter = configuredWidgetSyncAdapter;
  // In headless Node unit tests without a custom adapter, skip implicit SQLite bootstrap.
  if (!activeAdapter && typeof window === 'undefined') {
    return;
  }

  const debounceMs = activeAdapter?.debounceMs ?? DEFAULT_WIDGET_SYNC_DEBOUNCE_MS;

  if (widgetSyncTimer !== null) {
    clearTimeout(widgetSyncTimer);
    widgetSyncTimer = null;
  }

  const runSync = () => {
    widgetSyncTimer = null;
    widgetSyncInFlight = syncWidgetTotals(activeAdapter ?? undefined).finally(() => {
      widgetSyncInFlight = null;
    });
  };

  if (debounceMs <= 0) {
    widgetSyncInFlight = Promise.resolve().then(async () => {
      try {
        return await syncWidgetTotals(activeAdapter ?? undefined);
      } finally {
        widgetSyncInFlight = null;
      }
    });
    return;
  }

  widgetSyncTimer = setTimeout(runSync, debounceMs);
}

/**
 * Flushes any pending debounced widget sync immediately and awaits completion.
 */
export async function flushWidgetSync(now?: Date): Promise<WidgetSpendSummary | null> {
  if (widgetSyncTimer !== null) {
    clearTimeout(widgetSyncTimer);
    widgetSyncTimer = null;
    return await syncWidgetTotals(configuredWidgetSyncAdapter ?? undefined, now);
  }
  if (widgetSyncInFlight) {
    return await widgetSyncInFlight;
  }
  return await syncWidgetTotals(configuredWidgetSyncAdapter ?? undefined, now);
}

class DataEventBus {
  private listeners: Map<DataChangeEvent, Set<DataChangeListener>> = new Map();

  /**
   * Subscribe to a data change event.
   * Returns an unsubscribe function.
   */
  subscribe<T = any>(
    event: DataChangeEvent,
    listener: DataChangeListener<T>
  ): () => void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }

    const set = this.listeners.get(event)!;
    set.add(listener as DataChangeListener);

    return () => {
      set.delete(listener as DataChangeListener);
      if (set.size === 0) {
        this.listeners.delete(event);
      }
    };
  }

  /**
   * Emit a data change event to all registered listeners.
   * Automatically schedules widget spend synchronization when 'expenses:changed' fires.
   */
  emit<T = any>(event: DataChangeEvent, data?: T): void {
    switch (event) {
      case 'expenses:changed':
        invalidateCachePrefix('expenses:');
        invalidateCachePrefix('subscriptions:');
        invalidateCachePrefix('budgets:');
        invalidateCachePrefix('balances:');
        break;
      case 'lendings:changed':
      case 'payments:changed':
        invalidateCachePrefix('lendings:');
        invalidateCachePrefix('payments:');
        break;
      case 'accounts:changed':
        invalidateCachePrefix('accounts:');
        invalidateCachePrefix('balances:');
        break;
      case 'goals:changed':
        invalidateCachePrefix('goals:');
        break;
      case 'recurring:changed':
        invalidateCachePrefix('recurring:');
        invalidateCachePrefix('subscriptions:');
        break;
      case 'chat:changed':
        invalidateCachePrefix('chat:');
        break;
      case 'settings:changed':
        invalidateAllCaches();
        break;
    }

    const payload: DataChangePayload<T> = {
      event,
      timestamp: Date.now(),
      data,
    };

    const set = this.listeners.get(event);
    if (set) {
      set.forEach((listener) => {
        try {
          listener(payload);
        } catch (err) {
          void logError('APP', err, { where: 'dataEvents.emit' });
        }
      });
    }

    // Settings too: the widget shows the currency and respects "Hide amounts".
    if (event === 'expenses:changed' || event === 'settings:changed') {
      scheduleWidgetSync();
    }
  }

  /**
   * Clear all listeners (useful for testing or teardown).
   */
  clear(): void {
    this.listeners.clear();
  }

  /**
   * Returns total active listener count across all event channels (used in leak detection).
   */
  getListenerCount(): number {
    let total = 0;
    this.listeners.forEach((set) => {
      total += set.size;
    });
    return total;
  }
}

export const dataEvents = new DataEventBus();

/**
 * Helper to emit a data change event.
 */
export function emitDataChange<T = any>(event: DataChangeEvent, data?: T): void {
  dataEvents.emit(event, data);
}

/**
 * Helper to subscribe to a data change event.
 */
export function subscribeDataChange<T = any>(
  event: DataChangeEvent,
  callback: (payload: DataChangePayload<T>) => void
): () => void {
  return dataEvents.subscribe(event, callback);
}
