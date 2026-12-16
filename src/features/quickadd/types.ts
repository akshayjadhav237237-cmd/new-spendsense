/**
 * SpendSense v2 - Quick-Add Queue Types & Contracts
 * Compliant with docs/QUICKADD_CONTRACT.md
 */

import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import type { DataChangeEvent } from '../../core/data/dataEvents';

/**
 * Single item staged in the native Android SharedPreferences queue or web fallback storage.
 */
export interface QuickAddItem {
  id: string; // e.g., "qa_1700000000000_abc123"
  amount: number; // e.g., 250.0
  category_id?: string; // optional, e.g., "cat_food"
  note?: string; // e.g., "Lunch with team"
  payment_mode?: string; // e.g., "cash", "upi"
  timestamp?: number; // millisecond timestamp
  source?: 'widget' | 'notification' | string;
}

/**
 * Result returned after draining the quick-add queue.
 */
export interface DrainResult {
  drainedCount: number;
  importedCount: number;
  skippedCount: number;
  importedIds: string[];
  error?: Error;
}

/**
 * Options for customizing quick-add queue drain behavior (useful for hooks and tests).
 */
export interface DrainOptions {
  db?: SQLiteDBConnection;
  plugin?: QuickAddPluginInterface;
  showToastFn?: (message: string) => void;
  emitEventFn?: (event: DataChangeEvent, data?: any) => void;
}

/**
 * Capacitor bridge interface for the native Android QuickAddPlugin.
 */
export interface QuickAddPluginInterface {
  drainQueue(): Promise<{ items: QuickAddItem[] }>;
  clearQueue(options?: { drainedIds?: string[] }): Promise<{ success: boolean }>;
  openSettings(): Promise<{ success: boolean }>;
  updateWidgetSpentToday(options: { spentToday: number }): Promise<{ success: boolean }>;
  togglePersistentNotification(options: { enabled: boolean }): Promise<{ enabled: boolean }>;
}
