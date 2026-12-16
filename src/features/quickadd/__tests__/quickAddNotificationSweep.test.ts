/**
 * SpendSense v2 - Stage 1 Suspect 9 Sweep Tests
 *
 * Covers:
 * 1. Android 13+ POST_NOTIFICATIONS permission check/request & permanently-denied UX
 * 2. RemoteInput PendingIntent explicit component + FLAG_MUTABLE + notification re-post
 * 3. Synchronous commit(), UUID + monotonic queueId, clean field parsing
 * 4. Queue drain deduplication (duplicate queueId, rapid-fire identical retries, rollback safety)
 * 5. Concurrency safety (clearQueue only removes drainedIds after SQLite commit, preserving concurrent items)
 * 6. Resume listener lifecycle & async Capacitor listener teardown
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { SQLiteDBConnection } from '@capacitor-community/sqlite';

import { drainQuickAddQueue, RAPID_FIRE_DEDUP_WINDOW_MS } from '../quickAddDrainer';
import {
  QuickAddPluginWeb,
  enqueueQuickAddWeb,
  clearWebQueue,
  getWebQueue,
  checkQuickAddNotificationPermission,
  requestQuickAddNotificationPermission,
} from '../quickAddPlugin';
import { attachQuickAddResumeListeners } from '../useQuickAddDrainer';
import {
  deriveQuickAddPermissionFeedback,
  executeQuickAddNotificationToggle,
} from '../QuickAddNotificationToggle';
import type { QuickAddItem, QuickAddPluginInterface } from '../types';

type QueueItemLike = QuickAddItem & { queueId?: string };

class SweepMockSQLiteConnection implements Partial<SQLiteDBConnection> {
  public accounts: Map<string, { id: string; name: string; balance: number }> = new Map();
  public expenses: Map<string, any> = new Map();
  public quickAddMeta: Map<string, { id: string; imported_at: number; item_count: number }> = new Map();

  private inTx = false;
  private snapshot: {
    accounts: Map<string, any>;
    expenses: Map<string, any>;
    quickAddMeta: Map<string, any>;
  } | null = null;

  public shouldFailOnCommit = false;
  public shouldFailQuery = false;
  public onCommitStart?: () => Promise<void> | void;
  public commitCalls = 0;

  constructor() {
    this.reset();
  }

  reset() {
    this.accounts.clear();
    this.expenses.clear();
    this.quickAddMeta.clear();
    this.inTx = false;
    this.snapshot = null;
    this.shouldFailOnCommit = false;
    this.shouldFailQuery = false;
    this.onCommitStart = undefined;
    this.commitCalls = 0;
    this.accounts.set('acc_default_cash', {
      id: 'acc_default_cash',
      name: 'Cash',
      balance: 2000,
    });
  }

  async isTransactionActive(): Promise<{ result: boolean }> {
    return { result: this.inTx };
  }

  async beginTransaction(): Promise<any> {
    this.inTx = true;
    this.snapshot = {
      accounts: new Map(Array.from(this.accounts.entries()).map(([k, v]) => [k, { ...v }])),
      expenses: new Map(Array.from(this.expenses.entries()).map(([k, v]) => [k, { ...v }])),
      quickAddMeta: new Map(Array.from(this.quickAddMeta.entries()).map(([k, v]) => [k, { ...v }])),
    };
    return { changes: 0 };
  }

  async commitTransaction(): Promise<any> {
    if (this.onCommitStart) {
      await this.onCommitStart();
    }
    if (this.shouldFailOnCommit) {
      throw new Error('Simulated commit failure');
    }
    this.commitCalls++;
    this.inTx = false;
    this.snapshot = null;
    return { changes: 0 };
  }

  async rollbackTransaction(): Promise<any> {
    if (this.snapshot) {
      this.accounts = this.snapshot.accounts;
      this.expenses = this.snapshot.expenses;
      this.quickAddMeta = this.snapshot.quickAddMeta;
    }
    this.inTx = false;
    this.snapshot = null;
    return { changes: 0 };
  }

  async query(statement: string, values?: any[]): Promise<{ values?: any[] }> {
    if (this.shouldFailQuery) {
      throw new Error('Simulated query failure');
    }
    const trimmed = statement.trim();
    if (trimmed.includes('FROM quick_add_queue_meta WHERE id = ?')) {
      const found = this.quickAddMeta.get(values?.[0]);
      return { values: found ? [found] : [] };
    }
    if (trimmed.includes('FROM expenses WHERE id = ?')) {
      const found = this.expenses.get(values?.[0]);
      return { values: found ? [found] : [] };
    }
    if (trimmed.includes('FROM expenses') && trimmed.includes('ABS(date - ?)')) {
      const [amount, normNote, targetDate, windowMs] = values || [];
      for (const exp of this.expenses.values()) {
        const expNote = String(exp.note ?? '').trim().toLowerCase();
        if (
          exp.amount === amount &&
          expNote === normNote &&
          Math.abs(Number(exp.date) - Number(targetDate)) <= Number(windowMs)
        ) {
          return { values: [exp] };
        }
      }
      return { values: [] };
    }
    return { values: [] };
  }

  async run(statement: string, values?: any[]): Promise<any> {
    if (this.shouldFailQuery) {
      throw new Error('Simulated write failure');
    }
    const trimmed = statement.trim();
    if (trimmed.startsWith('INSERT OR IGNORE INTO accounts')) {
      const id = values?.[0] || 'acc_default_cash';
      if (!this.accounts.has(id)) {
        this.accounts.set(id, { id, name: 'Cash', balance: 0 });
      }
      return { changes: { changes: 1 } };
    }
    if (trimmed.startsWith('INSERT INTO expenses')) {
      const [id, categoryId, amount, note, date, paymentMode, createdAt, updatedAt] = values || [];
      this.expenses.set(id, {
        id,
        account_id: 'acc_default_cash',
        category_id: categoryId,
        amount,
        note,
        date,
        payment_mode: paymentMode,
        is_recurring: 0,
        created_at: createdAt,
        updated_at: updatedAt,
      });
      return { changes: { changes: 1 } };
    }
    if (trimmed.includes('UPDATE accounts SET balance = balance - ?')) {
      const amount = values?.[0] ?? 0;
      const accountId = values?.[2] || 'acc_default_cash';
      const acc = this.accounts.get(accountId);
      if (acc) acc.balance -= amount;
      return { changes: { changes: 1 } };
    }
    if (
      trimmed.startsWith('INSERT INTO quick_add_queue_meta') ||
      trimmed.startsWith('INSERT OR IGNORE INTO quick_add_queue_meta')
    ) {
      const [id, importedAt, itemCount] = values || [];
      if (!this.quickAddMeta.has(id)) {
        this.quickAddMeta.set(id, { id, imported_at: importedAt, item_count: itemCount });
      }
      return { changes: { changes: 1 } };
    }
    return { changes: { changes: 1 } };
  }
}

class SweepMockPlugin implements QuickAddPluginInterface {
  public queue: QueueItemLike[] = [];
  public timeline: string[] = [];
  public clearCalls: { drainedIds?: string[] }[] = [];
  public permissionCheckResult: any = {
    notifications: 'granted',
    permanentlyDenied: false,
    areNotificationsEnabled: true,
  };
  public permissionRequestResult: any = {
    notifications: 'granted',
    permanentlyDenied: false,
    areNotificationsEnabled: true,
  };
  public toggleCalls: boolean[] = [];
  public toggleResultOverride?: (enabled: boolean) => any;
  public openSettingsCalled = 0;

  async drainQueue(): Promise<{ items: QuickAddItem[] }> {
    this.timeline.push('drainQueue');
    return { items: [...this.queue] };
  }

  async clearQueue(options?: { drainedIds?: string[] }): Promise<{ success: boolean }> {
    this.timeline.push('clearQueue');
    this.clearCalls.push(options || {});
    if (!options || options.drainedIds === undefined) {
      this.queue = [];
    } else if (options.drainedIds.length > 0) {
      const toRemove = new Set(options.drainedIds);
      this.queue = this.queue.filter((item) => {
        const matchId = typeof item.id === 'string' && toRemove.has(item.id);
        const matchQueueId = typeof item.queueId === 'string' && toRemove.has(item.queueId);
        return !matchId && !matchQueueId;
      });
    }
    return { success: true };
  }

  async checkNotificationPermission() {
    return this.permissionCheckResult;
  }

  async requestNotificationPermission() {
    return this.permissionRequestResult;
  }

  async openSettings(): Promise<{ success: boolean }> {
    this.openSettingsCalled++;
    return { success: true };
  }

  async updateWidgetSpentToday(): Promise<{ success: boolean }> {
    return { success: true };
  }

  async togglePersistentNotification(options: { enabled: boolean }): Promise<{ enabled: boolean }> {
    this.toggleCalls.push(options.enabled);
    if (this.toggleResultOverride) {
      return this.toggleResultOverride(options.enabled);
    }
    return { enabled: options.enabled };
  }
}

describe('QuickAdd Notification Sweep (Android 13-15, RemoteInput, Queue & UX)', () => {
  let db: SweepMockSQLiteConnection;
  let plugin: SweepMockPlugin;

  beforeEach(() => {
    db = new SweepMockSQLiteConnection();
    plugin = new SweepMockPlugin();
    clearWebQueue();
  });

  it('1. Android Kotlin source satisfies POST_NOTIFICATIONS, explicit mutable PendingIntent, commit(), queueId, and RemoteInput reply update', () => {
    const pluginKtPath = path.resolve(
      process.cwd(),
      'android/app/src/main/java/com/spendsense/app/plugins/quickadd/QuickAddPlugin.kt'
    );
    const receiverKtPath = path.resolve(
      process.cwd(),
      'android/app/src/main/java/com/spendsense/app/plugins/quickadd/QuickAddNotificationReceiver.kt'
    );

    const pluginKt = fs.readFileSync(pluginKtPath, 'utf8');
    const receiverKt = fs.readFileSync(receiverKtPath, 'utf8');

    // POST_NOTIFICATIONS on Android 13+ (API 33+)
    assert.match(pluginKt, /Manifest\.permission\.POST_NOTIFICATIONS/);
    assert.match(pluginKt, /Build\.VERSION_CODES\.TIRAMISU/);
    assert.match(pluginKt, /@PermissionCallback/);
    assert.match(pluginKt, /shouldShowRequestPermissionRationale/);
    assert.match(pluginKt, /override fun checkPermissions/);
    assert.match(pluginKt, /override fun requestPermissions/);

    // Explicit component + setPackage + FLAG_UPDATE_CURRENT or FLAG_MUTABLE on RemoteInput PendingIntent
    assert.match(pluginKt, /Intent\(context,\s*QuickAddNotificationReceiver::class\.java\)/);
    assert.match(pluginKt, /setPackage\(context\.packageName\)/);
    assert.match(pluginKt, /PendingIntent\.FLAG_UPDATE_CURRENT\s+or\s+PendingIntent\.FLAG_MUTABLE/);

    // Synchronous commit(), UUID + monotonic queueId, and notification update after RemoteInput
    assert.match(receiverKt, /UUID\.randomUUID\(\)/);
    assert.match(receiverKt, /QUEUE_SEQ_KEY/);
    assert.match(receiverKt, /put\("queueId",\s*queueId\)/);
    assert.match(receiverKt, /\.commit\(\)/);
    assert.doesNotMatch(receiverKt, /\.apply\(\)/);
    assert.match(receiverKt, /QuickAddPlugin\.showQuickAddNotification\(/);

    // clearQueue distinguishes null vs empty drainedIds and commits synchronously
    assert.match(pluginKt, /prefs\.edit\(\)\.putString\(QUEUE_KEY,\s*remainingArr\.toString\(\)\)\.commit\(\)/);
    assert.match(pluginKt, /drainedIds\.length\(\) > 0/);
  });

  it('2. Deduplicates duplicate queueId within same batch and handles queueId-only items', async () => {
    const ts = 1700001000000;
    plugin.queue = [
      {
        id: 'qa_seq_1_abc',
        queueId: 'qa_seq_1_abc',
        amount: 120,
        note: 'Morning chai',
        timestamp: ts,
        source: 'notification',
      } as QueueItemLike,
      {
        queueId: 'qa_seq_1_abc',
        amount: 120,
        note: 'Morning chai',
        timestamp: ts,
        source: 'notification',
      } as unknown as QuickAddItem,
      {
        queueId: 'qa_seq_2_def',
        amount: 65,
        note: 'Metro ticket',
        timestamp: ts + 10000,
        source: 'notification',
      } as unknown as QuickAddItem,
    ];

    const res = await drainQuickAddQueue({
      db: db as unknown as SQLiteDBConnection,
      plugin,
      showToastFn: () => {},
      emitEventFn: () => {},
    });

    assert.equal(res.drainedCount, 3);
    assert.equal(res.importedCount, 2);
    assert.equal(res.skippedCount, 1);
    assert.deepEqual(res.importedIds, ['qa_seq_1_abc', 'qa_seq_2_def']);
    assert.equal(db.expenses.size, 2);
    assert.equal(db.accounts.get('acc_default_cash')?.balance, 2000 - 120 - 65);
    assert.equal(plugin.queue.length, 0);
  });

  it('3. Skips rapid-fire identical retries with distinct queueIds (same batch & consecutive drains) but imports outside window', async () => {
    const baseTs = 1700002000000;

    // Same-batch rapid-fire duplicate (different queueId, identical amount/note/source within window)
    plugin.queue = [
      {
        id: 'qa_rf_1',
        queueId: 'qa_rf_1',
        amount: 200,
        note: 'Chai  Samosa',
        timestamp: baseTs,
        source: 'notification',
      } as QueueItemLike,
      {
        id: 'qa_rf_2',
        queueId: 'qa_rf_2',
        amount: 200,
        note: 'chai samosa',
        timestamp: baseTs + 800,
        source: 'notification',
      } as QueueItemLike,
    ];

    const res1 = await drainQuickAddQueue({
      db: db as unknown as SQLiteDBConnection,
      plugin,
      showToastFn: () => {},
      emitEventFn: () => {},
    });

    assert.equal(res1.importedCount, 1);
    assert.equal(res1.skippedCount, 1);
    assert.equal(db.expenses.size, 1);
    assert.equal(db.accounts.get('acc_default_cash')?.balance, 1800);
    assert.equal(plugin.queue.length, 0);

    // Consecutive drain within RAPID_FIRE_DEDUP_WINDOW_MS -> skipped
    plugin.queue = [
      {
        id: 'qa_rf_3',
        queueId: 'qa_rf_3',
        amount: 200,
        note: 'chai samosa',
        timestamp: baseTs + RAPID_FIRE_DEDUP_WINDOW_MS - 500,
        source: 'notification',
      } as QueueItemLike,
    ];

    const res2 = await drainQuickAddQueue({
      db: db as unknown as SQLiteDBConnection,
      plugin,
      showToastFn: () => {},
      emitEventFn: () => {},
    });

    assert.equal(res2.importedCount, 0);
    assert.equal(res2.skippedCount, 1);
    assert.equal(db.expenses.size, 1);
    assert.equal(plugin.queue.length, 0);

    // Consecutive drain outside RAPID_FIRE_DEDUP_WINDOW_MS -> legitimate second purchase, imported!
    plugin.queue = [
      {
        id: 'qa_rf_4',
        queueId: 'qa_rf_4',
        amount: 200,
        note: 'chai samosa',
        timestamp: baseTs + RAPID_FIRE_DEDUP_WINDOW_MS + 1000,
        source: 'notification',
      } as QueueItemLike,
    ];

    const res3 = await drainQuickAddQueue({
      db: db as unknown as SQLiteDBConnection,
      plugin,
      showToastFn: () => {},
      emitEventFn: () => {},
    });

    assert.equal(res3.importedCount, 1);
    assert.equal(db.expenses.size, 2);
    assert.equal(db.accounts.get('acc_default_cash')?.balance, 1600);
  });

  it('4. Only removes drained IDs AFTER SQLite transaction commits and preserves items added concurrently during async drain', async () => {
    const ts = 1700003000000;
    const item1: QueueItemLike = {
      id: 'qa_before_commit',
      queueId: 'qa_before_commit',
      amount: 150,
      note: 'Lunch thali',
      timestamp: ts,
      source: 'notification',
    };
    const item2: QueueItemLike = {
      id: 'qa_added_concurrently',
      queueId: 'qa_added_concurrently',
      amount: 40,
      note: 'Auto rickshaw',
      timestamp: ts + 100,
      source: 'notification',
    };

    plugin.queue = [item1];

    // Simulate user submitting a new RemoteInput reply while SQLite transaction is committing
    db.onCommitStart = async () => {
      plugin.queue.push(item2);
    };

    const res1 = await drainQuickAddQueue({
      db: db as unknown as SQLiteDBConnection,
      plugin,
      showToastFn: () => {},
      emitEventFn: () => {},
    });

    assert.equal(res1.importedCount, 1);
    assert.deepEqual(res1.importedIds, ['qa_before_commit']);
    assert.equal(db.commitCalls, 1);

    // Verify clearQueue was called ONLY after commit, with ONLY item1's ID
    assert.deepEqual(plugin.timeline, ['drainQueue', 'clearQueue']);
    assert.equal(plugin.clearCalls.length, 1);
    assert.deepEqual(plugin.clearCalls[0].drainedIds, ['qa_before_commit']);

    // Concurrent item2 MUST STILL be present in the queue!
    assert.equal(plugin.queue.length, 1);
    assert.equal(plugin.queue[0].id, 'qa_added_concurrently');

    // Second drain imports item2 cleanly
    db.onCommitStart = undefined;
    const res2 = await drainQuickAddQueue({
      db: db as unknown as SQLiteDBConnection,
      plugin,
      showToastFn: () => {},
      emitEventFn: () => {},
    });

    assert.equal(res2.importedCount, 1);
    assert.deepEqual(res2.importedIds, ['qa_added_concurrently']);
    assert.equal(plugin.queue.length, 0);
    assert.equal(db.expenses.size, 2);
  });

  it('5. Failed commit rolls back DB, leaves rapid-fire cache unpolluted, and keeps queue intact', async () => {
    const ts = 1700004000000;
    plugin.queue = [
      {
        id: 'qa_rollback_1',
        queueId: 'qa_rollback_1',
        amount: 350,
        note: 'Groceries',
        timestamp: ts,
        source: 'notification',
      } as QueueItemLike,
    ];

    db.shouldFailOnCommit = true;
    const failedRes = await drainQuickAddQueue({
      db: db as unknown as SQLiteDBConnection,
      plugin,
      showToastFn: () => {},
      emitEventFn: () => {},
    });

    assert.ok(failedRes.error);
    assert.equal(failedRes.importedCount, 0);
    assert.equal(db.expenses.size, 0);
    assert.equal(db.accounts.get('acc_default_cash')?.balance, 2000);
    assert.equal(plugin.clearCalls.length, 0);
    assert.equal(plugin.queue.length, 1);

    // Retry succeeds after transient failure clears
    db.shouldFailOnCommit = false;
    const retryRes = await drainQuickAddQueue({
      db: db as unknown as SQLiteDBConnection,
      plugin,
      showToastFn: () => {},
      emitEventFn: () => {},
    });

    assert.equal(retryRes.error, undefined);
    assert.equal(retryRes.importedCount, 1);
    assert.equal(db.expenses.size, 1);
    assert.equal(db.accounts.get('acc_default_cash')?.balance, 1650);
    assert.equal(plugin.queue.length, 0);
  });

  it('6. QuickAddPluginWeb.clearQueue preserves concurrent items on empty drainedIds and removes by queueId', async () => {
    const webPlugin = new QuickAddPluginWeb();
    enqueueQuickAddWeb({
      id: 'exp_a',
      queueId: 'q_uuid_a',
      amount: 99,
      note: 'Coffee',
    } as QueueItemLike);

    // Empty drainedIds must NOT wipe queued items
    await webPlugin.clearQueue({ drainedIds: [] });
    assert.equal(getWebQueue().length, 1);

    // Clearing by queueId removes matching item
    await webPlugin.clearQueue({ drainedIds: ['q_uuid_a'] });
    assert.equal(getWebQueue().length, 0);
  });

  it('7. POST_NOTIFICATIONS permission flow handles prompt->allow, denied, and permanently-denied states cleanly', async () => {
    const toasts: { type: string; msg: string }[] = [];
    const persisted: boolean[] = [];
    const notifyToast = {
      success: (msg: string) => toasts.push({ type: 'success', msg }),
      info: (msg: string) => toasts.push({ type: 'info', msg }),
      error: (msg: string) => toasts.push({ type: 'error', msg }),
    };

    // Case A: Prompt -> user allows
    plugin.permissionCheckResult = {
      notifications: 'prompt',
      permanentlyDenied: false,
      areNotificationsEnabled: true,
    };
    plugin.permissionRequestResult = {
      notifications: 'granted',
      permanentlyDenied: false,
      areNotificationsEnabled: true,
    };

    const allowedOutcome = await executeQuickAddNotificationToggle({
      currentEnabled: false,
      plugin,
      persistPreference: (val) => persisted.push(val),
      notifyToast,
    });
    assert.equal(allowedOutcome.enabled, true);
    assert.equal(allowedOutcome.action, 'enabled');
    assert.deepEqual(plugin.toggleCalls, [true]);
    assert.equal(toasts.at(-1)?.type, 'success');

    // Case B: Prompt -> user denies once (rationale available)
    plugin.toggleCalls = [];
    plugin.permissionCheckResult = {
      notifications: 'prompt',
      permanentlyDenied: false,
      areNotificationsEnabled: true,
    };
    plugin.permissionRequestResult = {
      notifications: 'prompt-with-rationale',
      permanentlyDenied: false,
      areNotificationsEnabled: true,
    };

    const deniedOnceOutcome = await executeQuickAddNotificationToggle({
      currentEnabled: false,
      plugin,
      persistPreference: (val) => persisted.push(val),
      notifyToast,
    });
    assert.equal(deniedOnceOutcome.enabled, false);
    assert.equal(deniedOnceOutcome.permanentlyDenied, false);
    assert.equal(deniedOnceOutcome.action, 'permission_denied');
    assert.deepEqual(plugin.toggleCalls, []);

    // Case C: Permanently denied -> skips prompt, advises Open Settings
    plugin.permissionCheckResult = {
      notifications: 'denied',
      permanentlyDenied: true,
      areNotificationsEnabled: false,
    };
    const permCheck = await checkQuickAddNotificationPermission(plugin);
    const feedback = deriveQuickAddPermissionFeedback(permCheck);
    assert.equal(feedback.showOpenSettings, true);
    assert.equal(feedback.permanentlyDenied, true);

    const permDeniedOutcome = await executeQuickAddNotificationToggle({
      currentEnabled: false,
      plugin,
      persistPreference: (val) => persisted.push(val),
      notifyToast,
    });
    assert.equal(permDeniedOutcome.enabled, false);
    assert.equal(permDeniedOutcome.permanentlyDenied, true);
    assert.equal(permDeniedOutcome.action, 'permanently_denied');
    assert.deepEqual(plugin.toggleCalls, []);
    assert.equal(toasts.at(-1)?.type, 'error');

    // Case D: Native togglePersistentNotification directly refuses without permission
    plugin.permissionCheckResult = {
      notifications: 'granted',
      permanentlyDenied: false,
      areNotificationsEnabled: true,
    };
    plugin.toggleResultOverride = () => ({
      enabled: false,
      notifications: 'denied',
      permanentlyDenied: true,
      areNotificationsEnabled: false,
    });
    const nativeRefusal = await executeQuickAddNotificationToggle({
      currentEnabled: false,
      plugin,
      persistPreference: (val) => persisted.push(val),
      notifyToast,
    });
    assert.equal(nativeRefusal.enabled, false);
    assert.equal(nativeRefusal.action, 'permanently_denied');
    assert.equal(persisted.at(-1), false);

    // Case E: Request helper normalizes Capacitor permission response
    const reqCheck = await requestQuickAddNotificationPermission({
      ...plugin,
      checkNotificationPermission: undefined,
      requestNotificationPermission: undefined,
      requestPermissions: async () => ({ notifications: 'granted' }),
    } as any);
    assert.equal(reqCheck.notifications, 'granted');
    assert.equal(reqCheck.permanentlyDenied, false);
  });

  it('8. Resume listener helper fires on active resume events and cleans up delayed Capacitor handles', async () => {
    let resumeCount = 0;
    let removedDelayedHandle = false;
    let resolveDelayedListener!: (handle: { remove: () => void }) => void;

    const appListeners: Record<string, (state: { isActive: boolean }) => void> = {};
    const docListeners: Record<string, () => void> = {};
    const winListeners: Record<string, () => void> = {};

    const mockDoc: any = {
      visibilityState: 'visible',
      addEventListener: (ev: string, fn: () => void) => {
        docListeners[ev] = fn;
      },
      removeEventListener: (ev: string) => {
        delete docListeners[ev];
      },
    };
    const mockWin: any = {
      addEventListener: (ev: string, fn: () => void) => {
        winListeners[ev] = fn;
      },
      removeEventListener: (ev: string) => {
        delete winListeners[ev];
      },
    };
    const mockApp: any = {
      addListener: (ev: string, cb: (state: { isActive: boolean }) => void) => {
        appListeners[ev] = cb;
        return new Promise<{ remove: () => void }>((resolve) => {
          resolveDelayedListener = resolve;
        });
      },
    };

    const cleanup = attachQuickAddResumeListeners(() => {
      resumeCount++;
    }, {
      capacitorApp: mockApp,
      doc: mockDoc,
      win: mockWin,
    });

    appListeners['appStateChange']?.({ isActive: false });
    assert.equal(resumeCount, 0);

    appListeners['appStateChange']?.({ isActive: true });
    docListeners['visibilitychange']?.();
    winListeners['focus']?.();
    assert.equal(resumeCount, 3);

    // Unmount BEFORE Capacitor addListener promise resolves
    cleanup();
    assert.equal(docListeners['visibilitychange'], undefined);
    assert.equal(winListeners['focus'], undefined);

    resolveDelayedListener({
      remove: () => {
        removedDelayedHandle = true;
      },
    });
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(removedDelayedHandle, true);
  });
});
