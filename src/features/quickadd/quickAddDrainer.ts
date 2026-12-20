/**
 * SpendSense v2 - Quick-Add Queue Drainer
 * 
 * Implements the consumer contract specified in docs/QUICKADD_CONTRACT.md.
 * Reads queued items from native Android SharedPreferences (via QuickAddPlugin)
 * or web fallback storage, deduplicates, inserts into SQLite in a single transaction,
 * clears the queue, and notifies the user and event bus.
 */

import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { runInTransaction, saveStoreIfWeb } from '../../db';
import { emitDataChange } from '../../core/data/dataEvents';
import { toast } from '../../ui/useToast';
import { QuickAddPlugin } from './quickAddPlugin';
import { categorizeNote } from './categorizer';
import { logPluginError, logError, logWarn } from '../../core/logging';
import type { QuickAddItem, DrainResult, DrainOptions } from './types';

export const RAPID_FIRE_DEDUP_WINDOW_MS = 5000;

type QuickAddItemWithQueueId = QuickAddItem & { queueId?: string };

// Mutex lock to prevent concurrent drain operations
let isDrainInProgress = false;

// Tracks committed item fingerprints per DB connection to prevent rapid-fire duplicate retries
const committedFingerprintCache = new WeakMap<object, Map<string, number>>();

function getCommittedFingerprints(db: object): Map<string, number> {
  let map = committedFingerprintCache.get(db);
  if (!map) {
    map = new Map<string, number>();
    committedFingerprintCache.set(db, map);
  }
  return map;
}

function mergeCommittedFingerprints(
  db: object | null,
  pending: Map<string, number>
): void {
  if (!db || pending.size === 0) return;
  const cache = getCommittedFingerprints(db);
  const cutoff = Date.now() - RAPID_FIRE_DEDUP_WINDOW_MS * 12;
  if (cache.size > 100) {
    for (const [k, ts] of cache.entries()) {
      if (ts < cutoff) {
        cache.delete(k);
      }
    }
  }
  for (const [k, ts] of pending.entries()) {
    cache.set(k, ts);
  }
}

function resolveItemKeys(
  item: QuickAddItemWithQueueId,
  fallbackId: string
): { primaryId: string; allKeys: string[] } {
  const rawId = typeof item.id === 'string' ? item.id.trim() : '';
  const rawQueueId = typeof item.queueId === 'string' ? item.queueId.trim() : '';
  const primaryId = rawId || rawQueueId || fallbackId;
  const allKeys = Array.from(new Set([rawId, rawQueueId, primaryId].filter(Boolean)));
  return { primaryId, allKeys };
}

function buildRapidFireFingerprint(
  item: QuickAddItem,
  itemAmount: number,
  itemNote: string | null
): string {
  const normNote = (itemNote || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const normSource = typeof item.source === 'string' ? item.source.trim().toLowerCase() : '';
  return `${itemAmount.toFixed(2)}|${normNote}|${normSource}`;
}

/**
 * Triggers a toast notification for imported quick adds.
 * Compatible with SpendSense UI toast manager.
 */
export function showToast(message: string): string {
  try {
    return toast.success(message);
  } catch (err) {
    return '';
  }
}

/**
 * Executes the core drain and import operation inside an active SQLite transaction.
 */
async function processItemsInTransaction(
  db: SQLiteDBConnection,
  items: QuickAddItem[]
): Promise<{
  importedIds: string[];
  skippedCount: number;
  allProcessedIds: string[];
  pendingFingerprints: Map<string, number>;
}> {
  const now = Date.now();
  const importedIds: string[] = [];
  const allProcessedIds: string[] = [];
  const seenBatchKeys = new Set<string>();
  const batchFingerprints = new Map<string, number>(getCommittedFingerprints(db));
  const pendingFingerprints = new Map<string, number>();
  let skippedCount = 0;

  // Ensure default Cash account exists to satisfy foreign key constraints
  try {
    await db.run(
      `INSERT OR IGNORE INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at)
       VALUES ('acc_default_cash', 'Cash', 'cash', 0, '₹', 1, ?, ?);`,
      [now, now]
    );
  } catch (e) {
    // Table or account may already exist
  }

  for (const rawItem of items) {
    const item = rawItem as QuickAddItemWithQueueId;
    const itemAmount =
      typeof item.amount === 'number' && Number.isFinite(item.amount)
        ? Math.max(0, item.amount)
        : 0;
    const itemDate =
      typeof item.timestamp === 'number' && Number.isFinite(item.timestamp) && item.timestamp > 0
        ? item.timestamp
        : now;
    const itemNote = typeof item.note === 'string' ? item.note : item.note ?? null;
    const fallbackId = `qa_${itemDate}_${Math.random().toString(36).substring(2, 8)}`;
    const { primaryId, allKeys } = resolveItemKeys(item, fallbackId);

    for (const k of allKeys) {
      allProcessedIds.push(k);
    }

    // 0. Check in-batch duplicate ID / queueId
    if (allKeys.some((k) => seenBatchKeys.has(k))) {
      skippedCount++;
      continue;
    }
    for (const k of allKeys) {
      seenBatchKeys.add(k);
    }

    // 1. Check deduplication against quick_add_queue_meta for any key (id or queueId)
    let foundInMeta = false;
    for (const key of allKeys) {
      const metaRes = await db.query(
        'SELECT id FROM quick_add_queue_meta WHERE id = ? LIMIT 1;',
        [key]
      );
      if (metaRes.values && metaRes.values.length > 0) {
        foundInMeta = true;
        break;
      }
    }
    if (foundInMeta) {
      skippedCount++;
      continue;
    }

    // 2. Check deduplication against expenses for any key (id or queueId)
    let foundInExpenses = false;
    for (const key of allKeys) {
      const expRes = await db.query(
        'SELECT id FROM expenses WHERE id = ? LIMIT 1;',
        [key]
      );
      if (expRes.values && expRes.values.length > 0) {
        foundInExpenses = true;
        break;
      }
    }
    if (foundInExpenses) {
      for (const key of allKeys) {
        await db.run(
          'INSERT OR IGNORE INTO quick_add_queue_meta (id, imported_at, item_count) VALUES (?, ?, 1);',
          [key, now]
        );
      }
      skippedCount++;
      continue;
    }

    // 3. Rapid-fire identical retry deduplication (same normalized payload within window)
    const fingerprint = buildRapidFireFingerprint(item, itemAmount, itemNote);
    const prevFingerprintTs = batchFingerprints.get(fingerprint);
    if (
      prevFingerprintTs !== undefined &&
      Math.abs(itemDate - prevFingerprintTs) <= RAPID_FIRE_DEDUP_WINDOW_MS
    ) {
      for (const key of allKeys) {
        await db.run(
          'INSERT OR IGNORE INTO quick_add_queue_meta (id, imported_at, item_count) VALUES (?, ?, 1);',
          [key, now]
        );
      }
      skippedCount++;
      continue;
    }

    const normNoteSql = (itemNote || '').trim().toLowerCase();
    const recentExpRes = await db.query(
      `SELECT id FROM expenses
       WHERE amount = ?
         AND COALESCE(LOWER(TRIM(note)), '') = ?
         AND ABS(date - ?) <= ?
       LIMIT 1;`,
      [itemAmount, normNoteSql, itemDate, RAPID_FIRE_DEDUP_WINDOW_MS]
    );
    if (recentExpRes.values && recentExpRes.values.length > 0) {
      for (const key of allKeys) {
        await db.run(
          'INSERT OR IGNORE INTO quick_add_queue_meta (id, imported_at, item_count) VALUES (?, ?, 1);',
          [key, now]
        );
      }
      skippedCount++;
      continue;
    }

    // 4. Resolve category ID
    let categoryId = item.category_id;
    if (!categoryId || categoryId === 'cat_other' || categoryId === 'default') {
      const inferred = categorizeNote(itemNote);
      categoryId = inferred || 'cat_other';
    }

    const itemPaymentMode = item.payment_mode || 'cash';
    const createdAt = itemDate;
    const updatedAt = now;

    // 5. Insert into expenses table
    await db.run(
      `INSERT INTO expenses (
        id, account_id, category_id, amount, note, date, payment_mode, is_recurring, created_at, updated_at
      ) VALUES (?, 'acc_default_cash', ?, ?, ?, ?, ?, 0, ?, ?);`,
      [
        primaryId,
        categoryId,
        itemAmount,
        itemNote,
        itemDate,
        itemPaymentMode,
        createdAt,
        updatedAt,
      ]
    );

    // 6. Update cash account balance
    await db.run(
      'UPDATE accounts SET balance = balance - ?, updated_at = ? WHERE id = ?;',
      [itemAmount, now, 'acc_default_cash']
    );

    // 7. Log import record into quick_add_queue_meta for crash-safe idempotency
    for (const key of allKeys) {
      await db.run(
        'INSERT INTO quick_add_queue_meta (id, imported_at, item_count) VALUES (?, ?, 1);',
        [key, now]
      );
    }

    batchFingerprints.set(fingerprint, itemDate);
    pendingFingerprints.set(fingerprint, itemDate);
    importedIds.push(primaryId);
  }

  // 8. Log batch summary record if any items were imported
  if (importedIds.length > 0) {
    const batchId = `qa_batch_${now}_${Math.random().toString(36).substring(2, 7)}`;
    try {
      await db.run(
        'INSERT OR IGNORE INTO quick_add_queue_meta (id, imported_at, item_count) VALUES (?, ?, ?);',
        [batchId, now, importedIds.length]
      );
    } catch {
      // non-critical batch record
    }
  }

  return {
    importedIds,
    skippedCount,
    allProcessedIds: Array.from(new Set(allProcessedIds)),
    pendingFingerprints,
  };
}

/**
 * Drains items from the Quick-Add Queue and imports them into SpendSense SQLite.
 * 
 * Guarantee:
 * - Single SQLite transaction.
 * - Deduplication against `quick_add_queue_meta`, `expenses`, and rapid-fire retries.
 * - Native SharedPreferences queue removes only drained IDs ONLY after successful transaction commit.
 * - If crash or DB error occurs, transaction rolls back and items remain in queue.
 * - Emits 'expenses:changed' and triggers toast on successful non-empty import.
 */
export async function drainQuickAddQueue(options?: DrainOptions): Promise<DrainResult> {
  if (isDrainInProgress) {
    return {
      drainedCount: 0,
      importedCount: 0,
      skippedCount: 0,
      importedIds: [],
    };
  }

  isDrainInProgress = true;
  const plugin = options?.plugin || QuickAddPlugin;
  const toastFn = options?.showToastFn || showToast;
  const emitFn = options?.emitEventFn || emitDataChange;

  try {
    // 1. Drain queued items from native Android or web fallback storage
    const queueResponse = await plugin.drainQueue();
    const items = queueResponse?.items || [];

    if (!Array.isArray(items) || items.length === 0) {
      return {
        drainedCount: 0,
        importedCount: 0,
        skippedCount: 0,
        importedIds: [],
      };
    }

    // 2. Execute deduplication and insertion in a single transaction
    let importedIds: string[] = [];
    let skippedCount = 0;
    let allProcessedIds: string[] = [];
    let pendingFingerprints = new Map<string, number>();
    let committedDb: object | null = null;

    if (options?.db) {
      // Use provided DB connection (e.g., custom instance or test harness)
      const db = options.db;
      let didBegin = false;
      try {
        const activeRes = await db.isTransactionActive();
        if (!activeRes.result && typeof db.beginTransaction === 'function') {
          await db.beginTransaction();
          didBegin = true;
        }

        const res = await processItemsInTransaction(db, items);
        importedIds = res.importedIds;
        skippedCount = res.skippedCount;
        allProcessedIds = res.allProcessedIds;
        pendingFingerprints = res.pendingFingerprints;

        if (didBegin) {
          await db.commitTransaction();
          await saveStoreIfWeb();
        }
        committedDb = db;
      } catch (err) {
        if (didBegin) {
          try {
            await db.rollbackTransaction();
          } catch {
            // ignore rollback error
          }
        }
        throw err;
      }
    } else {
      // Standard app path using connection manager's atomic transaction runner
      let txDb: SQLiteDBConnection | null = null;
      const res = await runInTransaction(async (db) => {
        txDb = db;
        return await processItemsInTransaction(db, items);
      });
      importedIds = res.importedIds;
      skippedCount = res.skippedCount;
      allProcessedIds = res.allProcessedIds;
      pendingFingerprints = res.pendingFingerprints;
      committedDb = txDb;
    }

    // Record rapid-fire fingerprints only AFTER transaction commit
    mergeCommittedFingerprints(committedDb, pendingFingerprints);

    // 3. Clear only processed IDs from native SharedPreferences AFTER commit
    // (preserving any items added concurrently during the async SQLite transaction)
    if (allProcessedIds.length > 0) {
      try {
        await plugin.clearQueue({ drainedIds: allProcessedIds });
      } catch (clearErr) {
        void logWarn('PLUGIN_QUICKADD', '[QuickAdd] Failed to clear native queue after commit:', { where: 'quickAddDrainer.drainQuickAddQueue' });
      }
    }

    // 4. Notify UI if items were imported
    const importedCount = importedIds.length;
    if (importedCount > 0) {
      const toastMsg = `${importedCount} quick adds imported`;
      try {
        toastFn(toastMsg);
      } catch (e) {
        void logWarn('PLUGIN_QUICKADD', '[QuickAdd] Toast error:', { where: 'quickAddDrainer.drainQuickAddQueue' });
      }

      try {
        emitFn('expenses:changed', { count: importedCount, ids: importedIds });
      } catch (e) {
        void logWarn('PLUGIN_QUICKADD', '[QuickAdd] Event emission warning:', { where: 'quickAddDrainer.drainQuickAddQueue' });
      }
    }

    return {
      drainedCount: items.length,
      importedCount,
      skippedCount,
      importedIds,
    };
  } catch (error: any) {
    logPluginError('QUICKADD', error, { context: 'drainQuickAddQueue' });
    void logError('PLUGIN_QUICKADD', error, { where: 'quickAddDrainer.drainQuickAddQueue' });
    return {
      drainedCount: 0,
      importedCount: 0,
      skippedCount: 0,
      importedIds: [],
      error: error instanceof Error ? error : new Error(String(error)),
    };
  } finally {
    isDrainInProgress = false;
  }
}
