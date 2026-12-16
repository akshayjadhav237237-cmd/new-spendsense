/**
 * SpendSense v2 - Quick-Add Drainer Unit Tests
 * 
 * Verifies:
 * 1. Queue drain and import into SQLite in a single transaction
 * 2. Idempotency & deduplication against quick_add_queue_meta and expenses
 * 3. Crash safety: transaction rollback leaves DB intact and preserves queue
 * 4. Automatic smart categorization fallback
 * 5. updateWidgetSpend helper functionality
 * 6. Web fallback storage queue operations
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { SQLiteDBConnection } from '@capacitor-community/sqlite';

import { drainQuickAddQueue } from '../quickAddDrainer';
import {
  QuickAddPluginWeb,
  updateWidgetSpend,
  enqueueQuickAddWeb,
  clearWebQueue,
  getWebQueue,
} from '../quickAddPlugin';
import { categorizeNote } from '../categorizer';
import type { QuickAddItem, QuickAddPluginInterface } from '../types';

/**
 * In-memory test mock for SQLiteDBConnection.
 * Provides real transaction snapshot & rollback semantics for crash safety testing.
 */
class MockSQLiteConnection implements Partial<SQLiteDBConnection> {
  public accounts: Map<string, { id: string; name: string; balance: number }> = new Map();
  public expenses: Map<string, any> = new Map();
  public quickAddMeta: Map<string, { id: string; imported_at: number; item_count: number }> = new Map();

  private inTx = false;
  private snapshot: {
    accounts: Map<string, any>;
    expenses: Map<string, any>;
    quickAddMeta: Map<string, any>;
  } | null = null;

  public shouldFailQuery = false;
  public failQueryMessage = 'Simulated SQLite failure';

  constructor() {
    this.reset();
  }

  reset() {
    this.accounts.clear();
    this.expenses.clear();
    this.quickAddMeta.clear();
    this.inTx = false;
    this.snapshot = null;
    this.shouldFailQuery = false;

    // Seed default Cash account
    this.accounts.set('acc_default_cash', {
      id: 'acc_default_cash',
      name: 'Cash',
      balance: 1000.0,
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
      throw new Error(this.failQueryMessage);
    }

    const trimmed = statement.trim();

    // Check quick_add_queue_meta lookup
    if (trimmed.includes('FROM quick_add_queue_meta WHERE id = ?')) {
      const id = values?.[0];
      const found = this.quickAddMeta.get(id);
      return { values: found ? [found] : [] };
    }

    // Check expenses lookup
    if (trimmed.includes('FROM expenses WHERE id = ?')) {
      const id = values?.[0];
      const found = this.expenses.get(id);
      return { values: found ? [found] : [] };
    }

    // Check accounts lookup
    if (trimmed.includes('FROM accounts WHERE id = ?')) {
      const id = values?.[0];
      const found = this.accounts.get(id);
      return { values: found ? [found] : [] };
    }

    return { values: [] };
  }

  async run(statement: string, values?: any[]): Promise<any> {
    if (this.shouldFailQuery) {
      throw new Error(this.failQueryMessage);
    }

    const trimmed = statement.trim();

    // Accounts INSERT OR IGNORE
    if (trimmed.startsWith('INSERT OR IGNORE INTO accounts')) {
      const id = values?.[0] || 'acc_default_cash';
      if (!this.accounts.has(id)) {
        this.accounts.set(id, { id, name: 'Cash', balance: 0 });
      }
      return { changes: { changes: 1 } };
    }

    // Expenses INSERT
    if (trimmed.startsWith('INSERT INTO expenses')) {
      // values: [id, category_id, amount, note, date, payment_mode, createdAt, updatedAt]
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

    // Accounts balance deduction
    if (trimmed.includes('UPDATE accounts SET balance = balance - ?')) {
      const amount = values?.[0] ?? 0;
      const accountId = values?.[2] || 'acc_default_cash';
      const acc = this.accounts.get(accountId);
      if (acc) {
        acc.balance -= amount;
      }
      return { changes: { changes: 1 } };
    }

    // quick_add_queue_meta INSERT
    if (trimmed.startsWith('INSERT INTO quick_add_queue_meta') || trimmed.startsWith('INSERT OR IGNORE INTO quick_add_queue_meta')) {
      const [id, importedAt, itemCount] = values || [];
      if (!this.quickAddMeta.has(id)) {
        this.quickAddMeta.set(id, { id, imported_at: importedAt, item_count: itemCount });
      }
      return { changes: { changes: 1 } };
    }

    return { changes: { changes: 1 } };
  }
}

/**
 * Mock implementation of QuickAddPluginInterface.
 */
class MockQuickAddPlugin implements QuickAddPluginInterface {
  public queue: QuickAddItem[] = [];
  public clearQueueCalls: { drainedIds?: string[] }[] = [];
  public widgetSpentTodayValue: number | null = null;
  public notificationEnabled = false;

  async drainQueue(): Promise<{ items: QuickAddItem[] }> {
    return { items: [...this.queue] };
  }

  async clearQueue(options?: { drainedIds?: string[] }): Promise<{ success: boolean }> {
    this.clearQueueCalls.push(options || {});
    if (!options?.drainedIds || options.drainedIds.length === 0) {
      this.queue = [];
    } else {
      const toRemove = new Set(options.drainedIds);
      this.queue = this.queue.filter((item) => !toRemove.has(item.id));
    }
    return { success: true };
  }

  async openSettings(): Promise<{ success: boolean }> {
    return { success: true };
  }

  async updateWidgetSpentToday(options: { spentToday: number }): Promise<{ success: boolean }> {
    this.widgetSpentTodayValue = options.spentToday;
    return { success: true };
  }

  async togglePersistentNotification(options: { enabled: boolean }): Promise<{ enabled: boolean }> {
    this.notificationEnabled = options.enabled;
    return { enabled: options.enabled };
  }
}

describe('QuickAdd Queue Drainer & Subsystem', () => {
  let mockDb: MockSQLiteConnection;
  let mockPlugin: MockQuickAddPlugin;
  let toastedMessages: string[];
  let emittedEvents: { event: string; data: any }[];

  beforeEach(() => {
    mockDb = new MockSQLiteConnection();
    mockPlugin = new MockQuickAddPlugin();
    toastedMessages = [];
    emittedEvents = [];
    clearWebQueue();
  });

  const customToastFn = (msg: string) => {
    toastedMessages.push(msg);
  };

  const customEmitFn = (event: any, data: any) => {
    emittedEvents.push({ event, data });
  };

  it('1. Successfully drains queue and imports items into SQLite transaction', async () => {
    mockPlugin.queue = [
      {
        id: 'qa_1001',
        amount: 250.0,
        note: 'Team lunch burger',
        category_id: 'cat_food',
        payment_mode: 'cash',
        timestamp: 1700000000000,
        source: 'notification',
      },
      {
        id: 'qa_1002',
        amount: 80.0,
        note: 'Metro recharge',
        category_id: 'cat_transport',
        payment_mode: 'cash',
        timestamp: 1700000010000,
        source: 'widget',
      },
    ];

    const result = await drainQuickAddQueue({
      db: mockDb as unknown as SQLiteDBConnection,
      plugin: mockPlugin,
      showToastFn: customToastFn,
      emitEventFn: customEmitFn,
    });

    assert.equal(result.drainedCount, 2);
    assert.equal(result.importedCount, 2);
    assert.equal(result.skippedCount, 0);
    assert.deepEqual(result.importedIds, ['qa_1001', 'qa_1002']);

    // Check SQLite expenses table
    assert.equal(mockDb.expenses.size, 2);
    const exp1 = mockDb.expenses.get('qa_1001');
    assert.equal(exp1.amount, 250.0);
    assert.equal(exp1.category_id, 'cat_food');
    assert.equal(exp1.account_id, 'acc_default_cash');

    // Check account balance deduction (1000 - 250 - 80 = 670)
    const cashAcc = mockDb.accounts.get('acc_default_cash');
    assert.equal(cashAcc?.balance, 670.0);

    // Check quick_add_queue_meta
    assert.ok(mockDb.quickAddMeta.has('qa_1001'));
    assert.ok(mockDb.quickAddMeta.has('qa_1002'));

    // Check plugin queue was cleared after commit
    assert.equal(mockPlugin.queue.length, 0);
    assert.equal(mockPlugin.clearQueueCalls.length, 1);

    // Check toast and event bus
    assert.equal(toastedMessages.length, 1);
    assert.equal(toastedMessages[0], '2 quick adds imported');
    assert.equal(emittedEvents.length, 1);
    assert.equal(emittedEvents[0].event, 'expenses:changed');
    assert.equal(emittedEvents[0].data.count, 2);
  });

  it('2. Idempotency: draining identical items twice skips duplicates and does not double-deduct', async () => {
    const item: QuickAddItem = {
      id: 'qa_idempotent_1',
      amount: 150.0,
      note: 'Coffee latte',
      timestamp: 1700000020000,
    };

    mockPlugin.queue = [item];

    // First drain
    const res1 = await drainQuickAddQueue({
      db: mockDb as unknown as SQLiteDBConnection,
      plugin: mockPlugin,
      showToastFn: customToastFn,
      emitEventFn: customEmitFn,
    });
    assert.equal(res1.importedCount, 1);
    assert.equal(mockDb.accounts.get('acc_default_cash')?.balance, 850.0);

    // Re-populate queue with same item (simulating failed clearQueue before crash)
    mockPlugin.queue = [item];
    toastedMessages = [];
    emittedEvents = [];

    // Second drain
    const res2 = await drainQuickAddQueue({
      db: mockDb as unknown as SQLiteDBConnection,
      plugin: mockPlugin,
      showToastFn: customToastFn,
      emitEventFn: customEmitFn,
    });

    assert.equal(res2.drainedCount, 1);
    assert.equal(res2.importedCount, 0);
    assert.equal(res2.skippedCount, 1);

    // Balance remains 850, not 700!
    assert.equal(mockDb.accounts.get('acc_default_cash')?.balance, 850.0);
    assert.equal(mockDb.expenses.size, 1);

    // No toast shown for 0 items
    assert.equal(toastedMessages.length, 0);
  });

  it('3. Deduplication against pre-existing expense in database', async () => {
    // Pre-insert an expense into expenses table
    mockDb.expenses.set('qa_existing_exp', {
      id: 'qa_existing_exp',
      amount: 500,
      note: 'Existing item',
    });

    mockPlugin.queue = [
      { id: 'qa_existing_exp', amount: 500, note: 'Existing item' },
      { id: 'qa_fresh_exp', amount: 300, note: 'Fresh item' },
    ];

    const res = await drainQuickAddQueue({
      db: mockDb as unknown as SQLiteDBConnection,
      plugin: mockPlugin,
      showToastFn: customToastFn,
      emitEventFn: customEmitFn,
    });

    assert.equal(res.importedCount, 1);
    assert.equal(res.skippedCount, 1);
    assert.deepEqual(res.importedIds, ['qa_fresh_exp']);
    assert.equal(toastedMessages[0], '1 quick adds imported');
  });

  it('4. Deduplication against pre-existing log in quick_add_queue_meta', async () => {
    // Pre-insert an ID in quick_add_queue_meta (e.g. from an earlier deleted expense)
    mockDb.quickAddMeta.set('qa_meta_only', {
      id: 'qa_meta_only',
      imported_at: Date.now() - 5000,
      item_count: 1,
    });

    mockPlugin.queue = [{ id: 'qa_meta_only', amount: 200, note: 'Old note' }];

    const res = await drainQuickAddQueue({
      db: mockDb as unknown as SQLiteDBConnection,
      plugin: mockPlugin,
      showToastFn: customToastFn,
      emitEventFn: customEmitFn,
    });

    assert.equal(res.importedCount, 0);
    assert.equal(res.skippedCount, 1);
    assert.equal(mockDb.expenses.size, 0);
  });

  it('5. Crash safety & rollback: on SQLite error, transaction rolls back and queue is not cleared', async () => {
    mockPlugin.queue = [
      { id: 'qa_fail_1', amount: 100, note: 'Failing transaction' },
    ];

    // Force DB failure
    mockDb.shouldFailQuery = true;
    mockDb.failQueryMessage = 'Disk I/O error or constraint failure';

    const res = await drainQuickAddQueue({
      db: mockDb as unknown as SQLiteDBConnection,
      plugin: mockPlugin,
      showToastFn: customToastFn,
      emitEventFn: customEmitFn,
    });

    // Verification:
    assert.ok(res.error);
    assert.equal(res.importedCount, 0);

    // Queue must NOT have been cleared so native Android can re-attempt on next launch
    assert.equal(mockPlugin.queue.length, 1);
    assert.equal(mockPlugin.clearQueueCalls.length, 0);

    // No toast and no event emitted
    assert.equal(toastedMessages.length, 0);
    assert.equal(emittedEvents.length, 0);
  });

  it('6. Smart categorizer fallback resolves correct category IDs', () => {
    assert.equal(categorizeNote('Starbucks iced latte'), 'cat_coffee');
    assert.equal(categorizeNote('Chai and samosa snack'), 'cat_food');
    assert.equal(categorizeNote('Uber ride to office'), 'cat_transport');
    assert.equal(categorizeNote('Dmart grocery monthly shopping'), 'cat_shopping');
    assert.equal(categorizeNote('College tuition fee books'), 'cat_study');
    assert.equal(categorizeNote('Apollo pharmacy medicine'), 'cat_health');
    assert.equal(categorizeNote('Movie tickets at PVR cinema'), 'cat_entertainment');
    assert.equal(categorizeNote('Electricity bill payment'), 'cat_utilities');
    assert.equal(categorizeNote('Flat rent advance'), 'cat_rent');
    assert.equal(categorizeNote('Gym membership and protein'), 'cat_gym');
    assert.equal(categorizeNote('Jio prepaid recharge'), 'cat_recharge');
    assert.equal(categorizeNote('Miscellaneous unknown spend'), 'cat_other');
    assert.equal(categorizeNote(''), 'cat_other');
    assert.equal(categorizeNote(null), 'cat_other');
  });

  it('7. Draining item with missing category auto-categorizes via note', async () => {
    mockPlugin.queue = [
      {
        id: 'qa_auto_cat_1',
        amount: 220,
        note: 'Dinner biryani and coke',
        // category_id omitted
      },
    ];

    await drainQuickAddQueue({
      db: mockDb as unknown as SQLiteDBConnection,
      plugin: mockPlugin,
      showToastFn: customToastFn,
      emitEventFn: customEmitFn,
    });

    const exp = mockDb.expenses.get('qa_auto_cat_1');
    assert.ok(exp);
    assert.equal(exp.category_id, 'cat_food');
  });

  it('8. updateWidgetSpend helper dispatches spentToday to native plugin', async () => {
    const success = await updateWidgetSpend(480.75);
    assert.equal(success, true);
  });

  it('9. Web plugin fallback queue storage handles enqueue, drain, and clear', async () => {
    const webPlugin = new QuickAddPluginWeb();

    enqueueQuickAddWeb({
      id: 'qa_web_1',
      amount: 120,
      note: 'Coffee break',
    });
    enqueueQuickAddWeb({
      id: 'qa_web_2',
      amount: 45,
      note: 'Auto fare',
    });

    assert.equal(getWebQueue().length, 2);

    const drainRes = await webPlugin.drainQueue();
    assert.equal(drainRes.items.length, 2);

    // Clear item 1
    await webPlugin.clearQueue({ drainedIds: ['qa_web_1'] });
    assert.equal(getWebQueue().length, 1);
    assert.equal(getWebQueue()[0].id, 'qa_web_2');

    // Clear all
    await webPlugin.clearQueue();
    assert.equal(getWebQueue().length, 0);
  });

  it('10. Empty queue returns zero counts and triggers no side effects', async () => {
    mockPlugin.queue = [];

    const res = await drainQuickAddQueue({
      db: mockDb as unknown as SQLiteDBConnection,
      plugin: mockPlugin,
      showToastFn: customToastFn,
      emitEventFn: customEmitFn,
    });

    assert.equal(res.drainedCount, 0);
    assert.equal(res.importedCount, 0);
    assert.equal(res.skippedCount, 0);
    assert.equal(toastedMessages.length, 0);
    assert.equal(emittedEvents.length, 0);
    assert.equal(mockPlugin.clearQueueCalls.length, 0);
  });

  it('11. Notification toggle plugin call sets persistent notification status', async () => {
    const webPlugin = new QuickAddPluginWeb();

    const res1 = await webPlugin.togglePersistentNotification({ enabled: true });
    assert.equal(res1.enabled, true);

    const res2 = await webPlugin.togglePersistentNotification({ enabled: false });
    assert.equal(res2.enabled, false);
  });

  it('12. Concurrency lock prevents duplicate parallel drains', async () => {
    mockPlugin.queue = [
      { id: 'qa_concur_1', amount: 50, note: 'Quick snack' },
    ];

    // Trigger two drains concurrently
    const [p1, p2] = await Promise.all([
      drainQuickAddQueue({
        db: mockDb as unknown as SQLiteDBConnection,
        plugin: mockPlugin,
        showToastFn: customToastFn,
        emitEventFn: customEmitFn,
      }),
      drainQuickAddQueue({
        db: mockDb as unknown as SQLiteDBConnection,
        plugin: mockPlugin,
        showToastFn: customToastFn,
        emitEventFn: customEmitFn,
      }),
    ]);

    // One must have imported the item, and the other returned 0 due to concurrency guard
    const totalImported = p1.importedCount + p2.importedCount;
    assert.equal(totalImported, 1);
    assert.equal(mockDb.expenses.size, 1);
  });

  it('13. Negative amounts are clamped to zero', async () => {
    mockPlugin.queue = [
      { id: 'qa_negative_1', amount: -75, note: 'Invalid negative' },
    ];

    const res = await drainQuickAddQueue({
      db: mockDb as unknown as SQLiteDBConnection,
      plugin: mockPlugin,
      showToastFn: customToastFn,
      emitEventFn: customEmitFn,
    });

    assert.equal(res.importedCount, 1);
    const exp = mockDb.expenses.get('qa_negative_1');
    assert.ok(exp);
    assert.equal(exp.amount, 0);
  });
});
