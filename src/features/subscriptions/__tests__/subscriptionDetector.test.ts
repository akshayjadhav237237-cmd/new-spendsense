/**
 * SpendSense v2 - Subscription Detector Engine Unit Tests
 * 
 * Tests:
 * 1. Fuzzy merchant clustering & token normalization
 * 2. Amount proximity matching (within ±5% or exact)
 * 3. Interval matching (weekly: 7±2d, monthly: 30±3d, quarterly: 90±5d, yearly: 365±5d)
 * 4. End-to-end candidate detection from expenses and SMS transactions
 * 5. Dismiss and Convert-to-Recurring state transitions
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizeMerchant,
  getMerchantTokens,
  isSimilarMerchant,
  levenshteinDistance,
  stringSimilarity,
} from '../merchantNormalizer';

import {
  isNearEqualAmount,
  classifySingleInterval,
  matchIntervalSequence,
  calculateNextDue,
  formatDueCountdown,
} from '../intervalMatcher';

import {
  subscriptionEngine,
  clusterTransactions,
  detectSubscriptionCandidatesFromTransactions,
} from '../subscriptionEngine';

import type { RawTransactionInput, Subscription } from '../types';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

describe('Subscription Feature - Merchant Normalization & Fuzzy Clustering', () => {
  it('normalizes merchant names by removing legal noise, domain extensions, and uppercase', () => {
    assert.equal(normalizeMerchant('NETFLIX INDIA PVT LTD'), 'netflix');
    assert.equal(normalizeMerchant('Netflix.com'), 'netflix');
    assert.equal(normalizeMerchant('SPOTIFY INDIA PRIVATE LIMITED'), 'spotify');
    assert.equal(normalizeMerchant('Spotify AB'), 'spotify');
    assert.equal(normalizeMerchant('Cult.Fit Bangalore'), 'cult fit bangalore');
  });

  it('extracts unique tokens from merchant names', () => {
    const tokens = getMerchantTokens('Disney+ Hotstar India Pvt Ltd');
    assert.ok(tokens.includes('disney'));
    assert.ok(tokens.includes('hotstar'));
    assert.ok(!tokens.includes('pvt'));
    assert.ok(!tokens.includes('ltd'));
    assert.ok(!tokens.includes('india'));
  });

  it('computes Levenshtein distance and string similarity accurately', () => {
    assert.equal(levenshteinDistance('netflix', 'netflix'), 0);
    assert.equal(levenshteinDistance('netflix', 'netfix'), 1);
    assert.equal(stringSimilarity('netflix', 'netflix'), 1.0);
    assert.ok(stringSimilarity('netflix', 'netfix') >= 0.85);
  });

  it('clusters similar merchant variations together', () => {
    // Exact or near-identical
    assert.ok(isSimilarMerchant('Netflix', 'netflix'));
    assert.ok(isSimilarMerchant('NETFLIX INDIA', 'Netflix.com'));
    assert.ok(isSimilarMerchant('Spotify AB', 'Spotify India Pvt Ltd'));
    assert.ok(isSimilarMerchant('Disney+ Hotstar', 'Hotstar Premium'));
    assert.ok(isSimilarMerchant('Amazon Prime Video', 'Amazon Prime'));
    assert.ok(isSimilarMerchant('Cult.fit', 'Cultfit'));
    assert.ok(isSimilarMerchant('Airtel Broadband', 'Airtel Fiber'));
  });

  it('does NOT cluster distinct merchants', () => {
    assert.ok(!isSimilarMerchant('Netflix', 'Spotify'));
    assert.ok(!isSimilarMerchant('Swiggy', 'Zomato'));
    assert.ok(!isSimilarMerchant('Uber', 'Ola'));
    assert.ok(!isSimilarMerchant('Gym Membership', 'Starbucks Coffee'));
    assert.ok(!isSimilarMerchant('Amazon Prime', 'Netflix India'));
  });
});

describe('Subscription Feature - Amount Proximity Matching', () => {
  it('matches exact amounts', () => {
    assert.ok(isNearEqualAmount(499, 499));
    assert.ok(isNearEqualAmount(1299.5, 1299.5));
    assert.ok(isNearEqualAmount(0, 0));
  });

  it('matches amounts within ±5% tolerance', () => {
    // 1000 vs 1040: diff = 40 / 1040 = 3.84% <= 5%
    assert.ok(isNearEqualAmount(1000, 1040, 0.05));
    assert.ok(isNearEqualAmount(1040, 1000, 0.05));

    // 649 vs 679: diff = 30 / 679 = 4.41% <= 5%
    assert.ok(isNearEqualAmount(649, 679, 0.05));

    // 100 vs 105: diff = 5 / 105 = 4.76% <= 5%
    assert.ok(isNearEqualAmount(100, 105, 0.05));
  });

  it('rejects amounts deviating more than ±5%', () => {
    // 1000 vs 1100: diff = 100 / 1100 = 9.09% > 5%
    assert.ok(!isNearEqualAmount(1000, 1100, 0.05));

    // 499 vs 599: diff = 100 / 599 = 16.6% > 5%
    assert.ok(!isNearEqualAmount(499, 599, 0.05));

    // 200 vs 300: diff = 33% > 5%
    assert.ok(!isNearEqualAmount(200, 300, 0.05));
  });
});

describe('Subscription Feature - Interval Matching', () => {
  const baseTime = 1700000000000;

  it('matches Weekly intervals (7 ±2 days, 5 to 9 days)', () => {
    // Exactly 7 days apart
    const weeklyTxs = [
      baseTime,
      baseTime + 7 * MS_PER_DAY,
      baseTime + 14 * MS_PER_DAY,
      baseTime + 21 * MS_PER_DAY,
    ];
    const match = matchIntervalSequence(weeklyTxs);
    assert.ok(match.matched);
    assert.equal(match.interval, 'weekly');
    assert.equal(match.intervalDays, 7);
    assert.ok(match.confidence >= 0.8);

    // 6 days and 8 days (within 7 ±2)
    const jitteredWeekly = [
      baseTime,
      baseTime + 6 * MS_PER_DAY,
      baseTime + 14 * MS_PER_DAY,
      baseTime + 21 * MS_PER_DAY,
    ];
    const jitteredMatch = matchIntervalSequence(jitteredWeekly);
    assert.ok(jitteredMatch.matched);
    assert.equal(jitteredMatch.interval, 'weekly');
  });

  it('matches Monthly intervals (30 ±3 days, 27 to 33 days)', () => {
    // Typical month cycle: 31 days, 28 days, 31 days
    const monthlyTxs = [
      baseTime,
      baseTime + 31 * MS_PER_DAY,
      baseTime + (31 + 28) * MS_PER_DAY,
      baseTime + (31 + 28 + 31) * MS_PER_DAY,
    ];
    const match = matchIntervalSequence(monthlyTxs);
    assert.ok(match.matched);
    assert.equal(match.interval, 'monthly');
    assert.equal(match.intervalDays, 30);
    assert.ok(match.confidence >= 0.85);

    // Boundary test: exactly 27 days and 33 days
    assert.equal(classifySingleInterval(27), 'monthly');
    assert.equal(classifySingleInterval(30), 'monthly');
    assert.equal(classifySingleInterval(33), 'monthly');
  });

  it('matches Quarterly intervals (90 ±5 days, 85 to 95 days)', () => {
    const quarterlyTxs = [
      baseTime,
      baseTime + 89 * MS_PER_DAY,
      baseTime + (89 + 91) * MS_PER_DAY,
    ];
    const match = matchIntervalSequence(quarterlyTxs);
    assert.ok(match.matched);
    assert.equal(match.interval, 'quarterly');
    assert.equal(match.intervalDays, 90);

    // Single intervals
    assert.equal(classifySingleInterval(85), 'quarterly');
    assert.equal(classifySingleInterval(90), 'quarterly');
    assert.equal(classifySingleInterval(95), 'quarterly');
  });

  it('matches Yearly/Annual intervals (365 ±5 days, 360 to 370 days)', () => {
    const yearlyTxs = [
      baseTime,
      baseTime + 365 * MS_PER_DAY,
      baseTime + (365 + 366) * MS_PER_DAY, // leap year variation
    ];
    const match = matchIntervalSequence(yearlyTxs);
    assert.ok(match.matched);
    assert.equal(match.interval, 'yearly');
    assert.equal(match.intervalDays, 365);

    // Single intervals
    assert.equal(classifySingleInterval(360), 'yearly');
    assert.equal(classifySingleInterval(365), 'yearly');
    assert.equal(classifySingleInterval(370), 'yearly');
  });

  it('rejects irregular and unsupported intervals', () => {
    // 2 days apart (daily/random)
    const randomFast = [baseTime, baseTime + 2 * MS_PER_DAY, baseTime + 4 * MS_PER_DAY];
    assert.ok(!matchIntervalSequence(randomFast).matched);

    // 15 days apart (biweekly - not in 7/30/90/365)
    const biweekly = [baseTime, baseTime + 15 * MS_PER_DAY, baseTime + 30 * MS_PER_DAY];
    assert.ok(!matchIntervalSequence(biweekly).matched);

    // Wildly irregular gaps: 3d, 45d, 120d
    const chaotic = [
      baseTime,
      baseTime + 3 * MS_PER_DAY,
      baseTime + 48 * MS_PER_DAY,
      baseTime + 168 * MS_PER_DAY,
    ];
    assert.ok(!matchIntervalSequence(chaotic).matched);
  });

  it('calculates next due countdown format correctly', () => {
    const now = 1700000000000;
    assert.equal(formatDueCountdown(now, now), 'Due today');
    assert.equal(formatDueCountdown(now + 1 * MS_PER_DAY, now), 'Due tomorrow');
    assert.equal(formatDueCountdown(now + 4 * MS_PER_DAY, now), 'Due in 4 days');
    assert.equal(formatDueCountdown(now - 1 * MS_PER_DAY, now), 'Overdue by 1 day');
    assert.equal(formatDueCountdown(now - 3 * MS_PER_DAY, now), 'Overdue by 3 days');
  });

  it('advances next due date when past transaction is ancient', () => {
    const now = baseTime + 100 * MS_PER_DAY;
    const lastDate = baseTime; // 100 days ago
    const nextDue = calculateNextDue(lastDate, 30, now);
    assert.ok(nextDue >= now - 7 * MS_PER_DAY);
  });
});

describe('Subscription Feature - Candidate Detection Pipeline & Actions', () => {
  const t0 = Date.now() - 95 * MS_PER_DAY;

  it('clusters transactions into groups using clusterTransactions', () => {
    const raw: RawTransactionInput[] = [
      { id: '1', merchant: 'Netflix', amount: 649, date: t0 },
      { id: '2', merchant: 'NETFLIX INDIA', amount: 649, date: t0 + 30 * MS_PER_DAY },
      { id: '3', merchant: 'Spotify', amount: 119, date: t0 },
    ];
    const clusters = clusterTransactions(raw);
    assert.equal(clusters.length, 2);
  });

  it('detects monthly Netflix subscription candidate from repeating transactions', () => {
    const txs: RawTransactionInput[] = [
      {
        id: 'tx_1',
        merchant: 'Netflix India',
        amount: 649,
        date: t0,
        source: 'expense',
      },
      {
        id: 'tx_2',
        merchant: 'NETFLIX.COM',
        amount: 649,
        date: t0 + 30 * MS_PER_DAY,
        source: 'expense',
      },
      {
        id: 'tx_3',
        merchant: 'Netflix Entertainment',
        amount: 649,
        date: t0 + 60 * MS_PER_DAY,
        source: 'sms',
      },
    ];

    const candidates = detectSubscriptionCandidatesFromTransactions(txs, []);

    assert.equal(candidates.length, 1);
    const netflix = candidates[0];
    assert.equal(netflix.amount, 649);
    assert.equal(netflix.interval, 'monthly');
    assert.equal(netflix.intervalDays, 30);
    assert.equal(netflix.occurrences, 3);
    assert.ok(netflix.isNewCandidate);
    assert.ok(netflix.confidence >= 0.85);
  });

  it('clusters transactions with slight amount fluctuations (within ±5%)', () => {
    const txs: RawTransactionInput[] = [
      { id: '1', merchant: 'Spotify', amount: 119, date: t0 },
      { id: '2', merchant: 'Spotify India', amount: 122, date: t0 + 30 * MS_PER_DAY }, // ~2.5% diff
      { id: '3', merchant: 'Spotify Music', amount: 118, date: t0 + 60 * MS_PER_DAY },
    ];

    const candidates = detectSubscriptionCandidatesFromTransactions(txs, []);
    assert.equal(candidates.length, 1);
    assert.equal(candidates[0].interval, 'monthly');
    assert.equal(candidates[0].occurrences, 3);
  });

  it('detects multiple distinct subscription candidates simultaneously', () => {
    const txs: RawTransactionInput[] = [
      // Monthly Netflix
      { id: 'n1', merchant: 'Netflix', amount: 649, date: t0 },
      { id: 'n2', merchant: 'Netflix', amount: 649, date: t0 + 30 * MS_PER_DAY },
      { id: 'n3', merchant: 'Netflix', amount: 649, date: t0 + 60 * MS_PER_DAY },

      // Weekly Milk delivery
      { id: 'm1', merchant: 'Country Delight', amount: 350, date: t0 },
      { id: 'm2', merchant: 'Country Delight', amount: 350, date: t0 + 7 * MS_PER_DAY },
      { id: 'm3', merchant: 'Country Delight', amount: 350, date: t0 + 14 * MS_PER_DAY },
      { id: 'm4', merchant: 'Country Delight', amount: 350, date: t0 + 21 * MS_PER_DAY },

      // Random non-recurring expense
      { id: 'r1', merchant: 'Zara Shopping', amount: 3999, date: t0 + 10 * MS_PER_DAY },
    ];

    const candidates = detectSubscriptionCandidatesFromTransactions(txs, []);

    assert.equal(candidates.length, 2);
    const intervals = candidates.map((c) => c.interval);
    assert.ok(intervals.includes('monthly'));
    assert.ok(intervals.includes('weekly'));
  });

  it('ignores previously dismissed subscriptions during scanning', () => {
    const txs: RawTransactionInput[] = [
      { id: 'd1', merchant: 'Gym Membership', amount: 1500, date: t0 },
      { id: 'd2', merchant: 'Gym Membership', amount: 1500, date: t0 + 30 * MS_PER_DAY },
      { id: 'd3', merchant: 'Gym Membership', amount: 1500, date: t0 + 60 * MS_PER_DAY },
    ];

    const dismissedSub: Subscription = {
      id: 'sub_gym',
      merchant: 'Gym Membership',
      amount: 1500,
      interval_days: 30,
      next_due: Date.now() + 5 * MS_PER_DAY,
      status: 'dismissed',
      category_id: 'cat_gym',
      created_at: Date.now() - 30 * MS_PER_DAY,
      updated_at: Date.now() - 10 * MS_PER_DAY,
    };

    const candidates = detectSubscriptionCandidatesFromTransactions(txs, [dismissedSub]);
    assert.equal(candidates.length, 0);
  });

  it('marks candidate as not new if already tracked in active subscriptions', () => {
    const txs: RawTransactionInput[] = [
      { id: '1', merchant: 'Cult.fit', amount: 1200, date: t0 },
      { id: '2', merchant: 'Cult.fit', amount: 1200, date: t0 + 30 * MS_PER_DAY },
    ];

    const activeSub: Subscription = {
      id: 'sub_cult',
      merchant: 'Cult.fit',
      amount: 1200,
      interval_days: 30,
      next_due: Date.now() + 10 * MS_PER_DAY,
      status: 'active',
      category_id: 'cat_gym',
      created_at: t0,
      updated_at: t0,
    };

    const candidates = detectSubscriptionCandidatesFromTransactions(txs, [activeSub]);
    assert.equal(candidates.length, 1);
    assert.equal(candidates[0].isNewCandidate, false);
    assert.equal(candidates[0].id, 'sub_cult');
  });
});

describe('Subscription Feature - Actions & Database State Transitions', () => {
  // Simple in-memory mock SQLite connection
  function createMockDb() {
    const subscriptions = new Map<string, any>();
    const recurring = new Map<string, any>();
    const accounts = new Map<string, any>([
      ['acc_default_cash', { id: 'acc_default_cash', is_default: 1 }],
    ]);

    const mockConn: any = {
      execute: async () => ({ changes: { changes: 0 } }),
      query: async (sql: string, params: any[] = []) => {
        if (sql.includes('FROM accounts')) {
          return { values: Array.from(accounts.values()) };
        }
        if (sql.includes('FROM subscriptions WHERE id = ?')) {
          const item = subscriptions.get(params[0]);
          return { values: item ? [item] : [] };
        }
        if (sql.includes('FROM subscriptions WHERE status =')) {
          return {
            values: Array.from(subscriptions.values()).filter(
              (s) => s.status === 'active'
            ),
          };
        }
        if (sql.includes('FROM subscriptions')) {
          return { values: Array.from(subscriptions.values()) };
        }
        return { values: [] };
      },
      run: async (sql: string, params: any[] = []) => {
        if (sql.includes('INSERT INTO recurring')) {
          // [id, account_id, category_id, amount, frequency, next_due_date, is_active, note, created_at]
          recurring.set(params[0], {
            id: params[0],
            account_id: params[1],
            category_id: params[2],
            amount: params[3],
            frequency: params[4],
            next_due_date: params[5],
            is_active: params[6],
            note: params[7],
            created_at: params[8],
          });
        } else if (sql.includes('INSERT INTO subscriptions')) {
          // [id, merchant, amount, interval_days, next_due, status, category_id, created_at, updated_at]
          subscriptions.set(params[0], {
            id: params[0],
            merchant: params[1],
            amount: params[2],
            interval_days: params[3],
            next_due: params[4],
            status: params[5],
            category_id: params[6],
            created_at: params[7],
            updated_at: params[8],
          });
        } else if (sql.includes('UPDATE subscriptions')) {
          if (sql.includes('SET status = ?, amount = ?') || sql.includes("SET status = 'active', amount = ?")) {
            // [amount, interval_days, next_due, category_id, updated_at, id]
            const id = params[5];
            const existing = subscriptions.get(id);
            if (existing) {
              subscriptions.set(id, {
                ...existing,
                status: 'active',
                amount: params[0],
                interval_days: params[1],
                next_due: params[2],
                category_id: params[3],
                updated_at: params[4],
              });
            }
          } else if (sql.includes("SET status = 'dismissed'")) {
            const id = params[1];
            const existing = subscriptions.get(id);
            if (existing) {
              subscriptions.set(id, { ...existing, status: 'dismissed', updated_at: params[0] });
            }
          } else if (sql.includes("SET status = 'paused'")) {
            const id = params[1];
            const existing = subscriptions.get(id);
            if (existing) {
              subscriptions.set(id, { ...existing, status: 'paused', updated_at: params[0] });
            }
          } else if (sql.includes("SET status = 'active'")) {
            const id = params[1];
            const existing = subscriptions.get(id);
            if (existing) {
              subscriptions.set(id, { ...existing, status: 'active', updated_at: params[0] });
            }
          }
        }
        return { changes: { changes: 1 } };
      },
    };

    return { mockConn, subscriptions, recurring };
  }

  it('converts candidate to recurring transaction seamlessly and marks active', async () => {
    const { mockConn, subscriptions, recurring } = createMockDb();

    const candidate = {
      id: 'sub_cand_netflix',
      merchant: 'Netflix',
      amount: 649,
      intervalDays: 30,
      interval: 'monthly' as const,
      nextDue: Date.now() + 15 * MS_PER_DAY,
      confidence: 0.95,
      occurrences: 3,
      lastDate: Date.now() - 15 * MS_PER_DAY,
      firstDate: Date.now() - 75 * MS_PER_DAY,
      categoryId: 'cat_entertainment',
      sampleTransactionIds: ['t1', 't2', 't3'],
      isNewCandidate: true,
      normalizedMerchant: 'netflix',
    };

    const result = await subscriptionEngine.convertToRecurring(
      candidate,
      { accountId: 'acc_default_cash' },
      mockConn
    );

    // Verify recurring entry created
    assert.ok(result.recurringId.startsWith('rec_'));
    const recEntry = recurring.get(result.recurringId);
    assert.ok(recEntry);
    assert.equal(recEntry.amount, 649);
    assert.equal(recEntry.frequency, 'monthly');
    assert.equal(recEntry.account_id, 'acc_default_cash');
    assert.equal(recEntry.category_id, 'cat_entertainment');
    assert.equal(recEntry.note, 'Netflix');

    // Verify subscription entry created and active
    assert.equal(result.subscription.status, 'active');
    assert.equal(result.subscription.amount, 649);
    assert.equal(result.subscription.merchant, 'Netflix');
    assert.ok(subscriptions.has(result.subscription.id));
  });

  it('dismisses candidate setting status to dismissed', async () => {
    const { mockConn, subscriptions } = createMockDb();

    const candidate = {
      id: 'sub_cand_spam',
      merchant: 'Irrelevant Service',
      amount: 99,
      intervalDays: 7,
      interval: 'weekly' as const,
      nextDue: Date.now() + 2 * MS_PER_DAY,
      confidence: 0.8,
      occurrences: 2,
      lastDate: Date.now() - 5 * MS_PER_DAY,
      firstDate: Date.now() - 12 * MS_PER_DAY,
      sampleTransactionIds: ['t1', 't2'],
      isNewCandidate: true,
      normalizedMerchant: 'irrelevant service',
    };

    await subscriptionEngine.dismissSubscription(candidate, mockConn);

    const values = Array.from(subscriptions.values());
    assert.equal(values.length, 1);
    assert.equal(values[0].status, 'dismissed');
    assert.equal(values[0].merchant, 'Irrelevant Service');
  });

  it('pauses and resumes an active subscription', async () => {
    const { mockConn, subscriptions } = createMockDb();

    // Pre-populate active subscription
    subscriptions.set('sub_spotify', {
      id: 'sub_spotify',
      merchant: 'Spotify',
      amount: 119,
      interval_days: 30,
      next_due: Date.now() + 10 * MS_PER_DAY,
      status: 'active',
      category_id: 'cat_entertainment',
      created_at: Date.now(),
      updated_at: Date.now(),
    });

    // Pause
    await subscriptionEngine.pauseSubscription('sub_spotify', mockConn);
    assert.equal(subscriptions.get('sub_spotify').status, 'paused');

    // Resume
    await subscriptionEngine.resumeSubscription('sub_spotify', mockConn);
    assert.equal(subscriptions.get('sub_spotify').status, 'active');
  });
});

