/**
 * SpendSense v2 - Subscription Detector Engine & Repository
 * 
 * Scans `expenses` and `sms_inbox` for repeating transactions:
 *  - Same or similar merchant name (normalized tokens)
 *  - Near-equal amount (within ±5% or exact)
 *  - Regular interval: weekly (7 ±2 days), monthly (30 ±3 days), quarterly (90 ±5 days), yearly (365 ±5 days)
 * 
 * Manages `subscriptions` table and recurring conversion actions.
 */

import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { getDb, saveStoreIfWeb } from '../../db/connection';
import { emitDataChange } from '../../core/data/dataEvents';
import { generateId } from '../../db/utils';
import { normalizeMerchant, isSimilarMerchant } from './merchantNormalizer';
import {
  isNearEqualAmount,
  matchIntervalSequence,
  calculateNextDue,
} from './intervalMatcher';
import { foreignCurrencyOf } from '../sms/foreignCurrency';
import type {
  Subscription,
  RawTransactionInput,
  DetectedCandidate,
  DetectionOptions,
  ConvertToRecurringOptions,
  SubscriptionItem,
} from './types';
import { logWarn } from '@/core/logging';

export const SUBSCRIPTION_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  merchant TEXT NOT NULL,
  amount REAL NOT NULL,
  interval_days INTEGER NOT NULL DEFAULT 30,
  next_due INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  category_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_subscriptions_status ON subscriptions(status);
`;

interface TransactionCluster {
  merchant: string;
  normalizedMerchant: string;
  transactions: RawTransactionInput[];
  amounts: number[];
  latestCategoryId?: string | null;
  latestAccountId?: string | null;
}

/**
 * Pure clustering function: Groups raw transactions by merchant similarity and amount proximity.
 */
export function clusterTransactions(
  transactions: RawTransactionInput[],
  amountTolerance: number = 0.05
): TransactionCluster[] {
  const clusters: TransactionCluster[] = [];
  // Comparing two names is slow and the same few shops repeat, so each pair is compared once.
  const similar = new Map<string, Map<string, boolean>>();
  const isSimilar = (clusterName: string, name: string): boolean => {
    let row = similar.get(clusterName);
    if (!row) similar.set(clusterName, (row = new Map()));
    let result = row.get(name);
    if (result === undefined) row.set(name, (result = isSimilarMerchant(clusterName, name, 0.7)));
    return result;
  };

  // Filter invalid transactions
  const valid = transactions.filter(
    (t) => t && t.merchant && t.merchant.trim().length > 0 && t.amount > 0 && t.date > 0
  );

  for (const tx of valid) {
    const rawName = tx.merchant.trim();
    const normName = normalizeMerchant(rawName);

    // Look for matching cluster
    let matchedCluster: TransactionCluster | null = null;

    for (const cluster of clusters) {
      // 1. Merchant similarity
      const nameMatches = isSimilar(cluster.merchant, rawName);
      if (!nameMatches) continue;

      // 2. Amount proximity (check against current cluster average)
      const avgAmount =
        cluster.amounts.reduce((sum, a) => sum + a, 0) / cluster.amounts.length;

      if (isNearEqualAmount(tx.amount, avgAmount, amountTolerance)) {
        matchedCluster = cluster;
        break;
      }
    }

    if (matchedCluster) {
      matchedCluster.transactions.push(tx);
      matchedCluster.amounts.push(tx.amount);
      if (tx.categoryId) matchedCluster.latestCategoryId = tx.categoryId;
      if (tx.accountId) matchedCluster.latestAccountId = tx.accountId;
    } else {
      clusters.push({
        merchant: rawName,
        normalizedMerchant: normName,
        transactions: [tx],
        amounts: [tx.amount],
        latestCategoryId: tx.categoryId,
        latestAccountId: tx.accountId,
      });
    }
  }

  return clusters;
}

/**
 * Pure candidate detection function from in-memory transactions and existing subscriptions.
 */
export function detectSubscriptionCandidatesFromTransactions(
  transactions: RawTransactionInput[],
  existingSubscriptions: Subscription[] = [],
  options: DetectionOptions = {}
): DetectedCandidate[] {
  const {
    amountTolerancePercent = 0.05,
    minOccurrences = 2,
    lookbackDays = 365,
  } = options;

  const now = Date.now();
  const lookbackCutoff = now - lookbackDays * 24 * 60 * 60 * 1000;

  // Filter within lookback window
  const filteredTxs = transactions.filter((t) => t.date >= lookbackCutoff);

  // Group into clusters
  const clusters = clusterTransactions(filteredTxs, amountTolerancePercent);
  const candidates: DetectedCandidate[] = [];

  for (const cluster of clusters) {
    if (cluster.transactions.length < minOccurrences) {
      continue;
    }

    // Sort transactions by date ascending
    cluster.transactions.sort((a, b) => a.date - b.date);
    const timestamps = cluster.transactions.map((t) => t.date);

    // Evaluate interval regularity
    const match = matchIntervalSequence(timestamps);
    if (!match.matched) {
      continue;
    }

    const firstDate = timestamps[0];
    const lastDate = timestamps[timestamps.length - 1];
    const latestTx = cluster.transactions[cluster.transactions.length - 1];

    // Compute next due date
    const nextDue = calculateNextDue(lastDate, match.intervalDays, now);

    // Check against existing subscriptions
    let matchingSub: Subscription | undefined;
    for (const sub of existingSubscriptions) {
      if (
        isSimilarMerchant(sub.merchant, cluster.merchant, 0.7) &&
        isNearEqualAmount(sub.amount, latestTx.amount, amountTolerancePercent)
      ) {
        matchingSub = sub;
        break;
      }
    }

    // If dismissed, skip it
    if (matchingSub && matchingSub.status === 'dismissed') {
      continue;
    }

    const isNewCandidate = !matchingSub;
    const candidateId = matchingSub
      ? matchingSub.id
      : generateId('sub_cand');

    candidates.push({
      id: candidateId,
      merchant: cluster.merchant,
      normalizedMerchant: cluster.normalizedMerchant,
      amount: latestTx.amount,
      intervalDays: match.intervalDays,
      interval: match.interval,
      nextDue,
      confidence: match.confidence,
      occurrences: cluster.transactions.length,
      lastDate,
      firstDate,
      categoryId: cluster.latestCategoryId || null,
      accountId: cluster.latestAccountId || null,
      sampleTransactionIds: cluster.transactions.map((t) => t.id),
      isNewCandidate,
    });
  }

  // Sort by highest confidence and recent activity
  return candidates.sort((a, b) => b.confidence - a.confidence || b.lastDate - a.lastDate);
}

/**
 * The Subscription Engine and Repository
 */
export const subscriptionEngine = {
  /**
   * Ensures the subscriptions table exists.
   */
  async ensureTable(db?: SQLiteDBConnection): Promise<void> {
    try {
      const conn = db || (await getDb());
      await conn.execute(SUBSCRIPTION_TABLE_SQL);
    } catch (e) {
      void logWarn('APP', '[SubscriptionEngine] ensureTable error:', { where: 'subscriptionEngine.ensureTable' });
    }
  },

  /**
   * Retrieves all subscription records from the database.
   */
  async getAllSubscriptions(db?: SQLiteDBConnection): Promise<Subscription[]> {
    await this.ensureTable(db);
    const conn = db || (await getDb());
    const res = await conn.query('SELECT * FROM subscriptions ORDER BY next_due ASC;');
    return (res.values || []) as Subscription[];
  },

  /**
   * Retrieves all active subscriptions from the database.
   */
  async getActiveSubscriptions(db?: SQLiteDBConnection): Promise<Subscription[]> {
    await this.ensureTable(db);
    const conn = db || (await getDb());
    const res = await conn.query(
      "SELECT * FROM subscriptions WHERE status = 'active' ORDER BY next_due ASC;"
    );
    return (res.values || []) as Subscription[];
  },

  /**
   * Retrieves a single subscription by id.
   */
  async getById(id: string, db?: SQLiteDBConnection): Promise<Subscription | null> {
    await this.ensureTable(db);
    const conn = db || (await getDb());
    const res = await conn.query('SELECT * FROM subscriptions WHERE id = ?;', [id]);
    if (res.values && res.values.length > 0) {
      return res.values[0] as Subscription;
    }
    return null;
  },

  /**
   * Fetches raw transactions from both `expenses` and `sms_inbox` tables.
   */
  async fetchRawTransactions(db?: SQLiteDBConnection): Promise<RawTransactionInput[]> {
    const conn = db || (await getDb());
    const txs: RawTransactionInput[] = [];

    // 1. Fetch expenses
    try {
      const expRes = await conn.query(
        'SELECT id, note, amount, date, category_id, account_id FROM expenses WHERE amount > 0 ORDER BY date ASC;'
      );
      if (expRes.values) {
        for (const row of expRes.values) {
          if (row.note && typeof row.note === 'string' && row.note.trim()) {
            txs.push({
              id: row.id,
              merchant: row.note.trim(),
              amount: Number(row.amount),
              date: Number(row.date),
              categoryId: row.category_id || null,
              accountId: row.account_id || null,
              source: 'expense',
            });
          }
        }
      }
    } catch (e) {
      void logWarn('APP', '[SubscriptionEngine] Error reading expenses:', { where: 'subscriptionEngine.fetchRawTransactions' });
    }

    // 2. Fetch SMS inbox
    try {
      const smsRes = await conn.query(
        "SELECT id, merchant, amount, parsed_at FROM sms_inbox WHERE direction = 'debit' AND amount > 0 ORDER BY parsed_at ASC;"
      );
      if (smsRes.values) {
        for (const row of smsRes.values) {
          const merchantName = (row.merchant || '').trim();
          // A foreign amount can't be compared with the amounts here
          if (merchantName && !foreignCurrencyOf({ merchant: merchantName })) {
            txs.push({
              id: row.id,
              merchant: merchantName,
              amount: Number(row.amount),
              date: Number(row.parsed_at),
              source: 'sms',
            });
          }
        }
      }
    } catch {
      // sms_inbox table may not exist yet or be empty
    }

    return txs;
  },

  /**
   * Scans database expenses and sms_inbox for repeating subscription patterns.
   */
  async detectCandidates(
    options: DetectionOptions = {},
    db?: SQLiteDBConnection
  ): Promise<DetectedCandidate[]> {
    const rawTransactions = await this.fetchRawTransactions(db);
    const existingSubs = await this.getAllSubscriptions(db);
    return detectSubscriptionCandidatesFromTransactions(
      rawTransactions,
      existingSubs,
      options
    );
  },

  /**
   * Converts a detected candidate or unlinked subscription seamlessly into the `recurring` table
   * and marks the subscription as active in `subscriptions`.
   */
  async convertToRecurring(
    item: DetectedCandidate | SubscriptionItem | Subscription,
    options: ConvertToRecurringOptions = {},
    db?: SQLiteDBConnection
  ): Promise<{ recurringId: string; subscription: Subscription }> {
    await this.ensureTable(db);
    const conn = db || (await getDb());
    const now = Date.now();

    // 1. Resolve Account ID
    let accountId = options.accountId || ('accountId' in item ? item.accountId : null);
    if (!accountId) {
      try {
        const accRes = await conn.query(
          'SELECT id FROM accounts WHERE is_default = 1 LIMIT 1;'
        );
        if (accRes.values && accRes.values.length > 0) {
          accountId = accRes.values[0].id;
        } else {
          const firstAcc = await conn.query('SELECT id FROM accounts LIMIT 1;');
          accountId = firstAcc.values?.[0]?.id || 'acc_default_cash';
        }
      } catch {
        accountId = 'acc_default_cash';
      }
    }

    // 2. Resolve Category ID
    let categoryId =
      options.categoryId ||
      ('categoryId' in item ? item.categoryId : null) ||
      ('category_id' in item ? item.category_id : null);

    if (!categoryId) {
      try {
        // Try to match category from merchant_map
        const norm = normalizeMerchant(item.merchant);
        const mapRes = await conn.query(
          'SELECT category_id FROM merchant_map WHERE token = ? LIMIT 1;',
          [norm]
        );
        if (mapRes.values && mapRes.values.length > 0) {
          categoryId = mapRes.values[0].category_id;
        } else {
          categoryId = 'cat_utilities';
        }
      } catch {
        categoryId = 'cat_utilities';
      }
    }

    // 3. Map interval_days to recurring frequency
    const intervalDays =
      'intervalDays' in item ? item.intervalDays : item.interval_days || 30;
    const isQuarterly =
      ('interval' in item && item.interval === 'quarterly') ||
      (intervalDays >= 80 && intervalDays <= 105);
    if (isQuarterly) {
      throw new Error("Quarterly subscriptions can't be converted to recurring rules yet.");
    }
    let frequency: 'daily' | 'weekly' | 'monthly' | 'yearly' = 'monthly';
    if (intervalDays <= 9) frequency = 'weekly';
    else if (intervalDays >= 350) frequency = 'yearly';
    else frequency = 'monthly';

    const nextDueDate =
      'nextDue' in item ? item.nextDue : item.next_due || now + intervalDays * 86400000;
    const recurringId = generateId('rec');

    // 4. Insert into `recurring` table
    await conn.run(
      `INSERT INTO recurring (id, account_id, category_id, amount, frequency, next_due_date, is_active, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        recurringId,
        accountId,
        categoryId,
        item.amount,
        frequency,
        nextDueDate,
        1,
        options.note || item.merchant,
        now,
      ]
    );

    // 5. Insert or update `subscriptions` table
    const subId = item.id.startsWith('sub_cand') ? generateId('sub') : item.id;
    const existing = await this.getById(subId, conn);

    let updatedSubscription: Subscription;

    if (existing) {
      await conn.run(
        `UPDATE subscriptions 
         SET status = 'active', amount = ?, interval_days = ?, next_due = ?, category_id = ?, updated_at = ?
         WHERE id = ?;`,
        [item.amount, intervalDays, nextDueDate, categoryId, now, subId]
      );
      updatedSubscription = {
        ...existing,
        amount: item.amount,
        interval_days: intervalDays,
        next_due: nextDueDate,
        status: 'active',
        category_id: categoryId || null,
        updated_at: now,
      };
    } else {
      await conn.run(
        `INSERT INTO subscriptions (id, merchant, amount, interval_days, next_due, status, category_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [
          subId,
          item.merchant,
          item.amount,
          intervalDays,
          nextDueDate,
          'active',
          categoryId || null,
          now,
          now,
        ]
      );
      updatedSubscription = {
        id: subId,
        merchant: item.merchant,
        amount: item.amount,
        interval_days: intervalDays,
        next_due: nextDueDate,
        status: 'active',
        category_id: categoryId || null,
        created_at: now,
        updated_at: now,
      };
    }

    // Persist and emit
    if (!db) await saveStoreIfWeb();
    emitDataChange('recurring:changed', { recurringId, subscriptionId: subId });

    return {
      recurringId,
      subscription: updatedSubscription,
    };
  },

  /**
   * Dismisses a subscription or candidate so it is ignored in future scans.
   */
  async dismissSubscription(
    item: DetectedCandidate | SubscriptionItem | Subscription | string,
    db?: SQLiteDBConnection
  ): Promise<void> {
    await this.ensureTable(db);
    const conn = db || (await getDb());
    const now = Date.now();

    if (typeof item === 'string') {
      await conn.run(
        `UPDATE subscriptions SET status = 'dismissed', updated_at = ? WHERE id = ?;`,
        [now, item]
      );
    } else {
      const subId = item.id.startsWith('sub_cand') ? generateId('sub') : item.id;
      const intervalDays =
        'intervalDays' in item ? item.intervalDays : item.interval_days || 30;
      const nextDue =
        'nextDue' in item ? item.nextDue : item.next_due || now;
      const categoryId =
        ('categoryId' in item ? item.categoryId : null) ||
        ('category_id' in item ? item.category_id : null);

      const existing = await this.getById(subId, conn);
      if (existing) {
        await conn.run(
          `UPDATE subscriptions SET status = 'dismissed', updated_at = ? WHERE id = ?;`,
          [now, subId]
        );
      } else {
        await conn.run(
          `INSERT INTO subscriptions (id, merchant, amount, interval_days, next_due, status, category_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
          [subId, item.merchant, item.amount, intervalDays, nextDue, 'dismissed', categoryId, now, now]
        );
      }
    }

    if (!db) await saveStoreIfWeb();
    emitDataChange('recurring:changed', { action: 'dismissed' });
  },

  /**
   * Pauses an active subscription.
   */
  async pauseSubscription(id: string, db?: SQLiteDBConnection): Promise<void> {
    await this.ensureTable(db);
    const conn = db || (await getDb());
    const now = Date.now();

    await conn.run(
      `UPDATE subscriptions SET status = 'paused', updated_at = ? WHERE id = ?;`,
      [now, id]
    );

    if (!db) await saveStoreIfWeb();
    emitDataChange('recurring:changed', { id, status: 'paused' });
  },

  /**
   * Resumes a paused subscription.
   */
  async resumeSubscription(id: string, db?: SQLiteDBConnection): Promise<void> {
    await this.ensureTable(db);
    const conn = db || (await getDb());
    const now = Date.now();

    await conn.run(
      `UPDATE subscriptions SET status = 'active', updated_at = ? WHERE id = ?;`,
      [now, id]
    );

    if (!db) await saveStoreIfWeb();
    emitDataChange('recurring:changed', { id, status: 'active' });
  },

  /**
   * Deletes a subscription record from the database.
   */
  async deleteSubscription(id: string, db?: SQLiteDBConnection): Promise<void> {
    await this.ensureTable(db);
    const conn = db || (await getDb());
    await conn.run('DELETE FROM subscriptions WHERE id = ?;', [id]);

    if (!db) await saveStoreIfWeb();
    emitDataChange('recurring:changed', { id, action: 'deleted' });
  },
};
