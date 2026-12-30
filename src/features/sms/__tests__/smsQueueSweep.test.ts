/**
 * SpendSense v2 - SMS Queue Sweep & Resilience Test Suite
 *
 * Verifies:
 * 1. Multi-part PDU SMS concatenation & parsing (GSM-7 & UCS-2 splits, OTP/failed across parts)
 * 2. PII-free SharedPreferences queue storage & legacy compatibility
 * 3. Battery-saver / swiped-away / Direct Boot / reboot queue retention & atomic post-commit ack
 * 4. Crash rollback safety, post-commit crash idempotency, and concurrent SMS preservation
 * 5. Cross-source deduplication between SharedPreferences queue drain & Telephony inbox scan
 */

import {
  assembleSmsParts,
  parseSms,
  parseSmsParts,
  hashSms,
  inferCategory,
} from '../parser';
import { SmsInboxRepository } from '../smsInboxRepo';
import {
  drainPendingSmsQueue,
  scanNativeSmsInbox,
  syncNativeSms,
  normalizeQueuedMetadataItem,
  queuedMetadataToParsedResult,
  sanitizeQueuedMetadataForStorage,
  SMS_LAST_SCAN_SETTING_KEY,
  SMS_ENABLED_AT_SETTING_KEY,
  SMS_AUTO_ADD_SINCE_SETTING_KEY,
  INCREMENTAL_SCAN_OVERLAP_MS,
  type SmsNativeBridge,
  type SmsSyncDependencies,
} from '../smsQueueSync';
import type { Account, Category, SmsInboxItem } from '../../../db/types';
import type { SmsPduPart, RawSmsMessage } from '../parser/types';

// =========================================================================
// Lightweight Test Harness (matches smsParser.test.ts standalone tsx style)
// =========================================================================

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

const results: TestResult[] = [];

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

function assertEqual<T>(actual: T, expected: T, label: string): void {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

async function runTest(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    results.push({ name, passed: true });
  } catch (err) {
    results.push({
      name,
      passed: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

// =========================================================================
// In-Memory Simulator: Android SharedPreferences (CE + DE) & SQLite DB
// =========================================================================

class SimulatedDeviceStorage {
  // Persisted XML-like string snapshots that survive app kill and reboot
  cePrefsJson = '[]';
  dePrefsJson = '[]';
  userUnlocked = true;
  commitHistory: Array<{ store: 'ce' | 'de'; count: number; committed: boolean }> = [];
  failNextAck = false;
  onAckHook?: () => void;

  /**
   * Simulates SmsReceiver.onReceive() persisting parsed PII-free metadata via commit().
   * Never stores raw SMS body text.
   */
  simulateReceiverBroadcast(parts: SmsPduPart[]): Array<Record<string, unknown>> {
    const assembled = assembleSmsParts(parts);
    const parsedBatch = assembled.map((m) => parseSms(m));
    const added: Array<Record<string, unknown>> = [];

    const storeKey: 'ce' | 'de' = this.userUnlocked ? 'ce' : 'de';
    const currentJson = storeKey === 'ce' ? this.cePrefsJson : this.dePrefsJson;
    const arr: Array<Record<string, unknown>> = JSON.parse(currentJson);
    const existingHashes = new Set(arr.map((x) => String(x.hash || '')));

    for (const parsed of parsedBatch) {
      if (parsed.isIgnored || parsed.amount <= 0) continue;
      if (existingHashes.has(parsed.hash)) continue;
      existingHashes.add(parsed.hash);

      const meta = sanitizeQueuedMetadataForStorage({
        queue_id: `q_${parsed.hash}_${arr.length}`,
        hash: parsed.hash,
        sender: parsed.sender,
        amount: parsed.amount,
        direction: parsed.direction,
        merchant: parsed.merchant,
        last4: parsed.accountLast4 || '',
        account_last4: parsed.accountLast4 || '',
        timestamp: parsed.date,
        date: parsed.date,
        category: parsed.categoryHint || 'cat_other',
        referenceNumber: parsed.referenceNumber || undefined,
        received_at: parsed.receivedAt,
        currency: parsed.currency || undefined,
        needs_review: parsed.needsReview,
      });
      arr.push(meta);
      added.push(meta);
    }

    if (added.length > 0) {
      const serialized = JSON.stringify(arr);
      if (storeKey === 'ce') {
        this.cePrefsJson = serialized;
      } else {
        this.dePrefsJson = serialized;
      }
      this.commitHistory.push({ store: storeKey, count: arr.length, committed: true });
    }

    return added;
  }

  /**
   * Simulates device reboot (all in-memory JS/UI state gone, SharedPreferences XML persists,
   * and optionally starts in Direct Boot locked mode before user unlocks).
   */
  simulateReboot(unlockedAfterBoot = true): void {
    this.userUnlocked = unlockedAfterBoot;
  }

  createBridge(options: {
    native?: boolean;
    readPermission?: boolean;
    inboxMessages?: RawSmsMessage[];
  } = {}): SmsNativeBridge {
    const storage = this;
    const isNative = options.native ?? true;
    const hasReadPerm = options.readPermission ?? true;
    const inbox = options.inboxMessages ?? [];

    return {
      isNativeAvailable: () => isNative,
      checkReadPermission: async () => hasReadPerm,
      getPendingQueue: async () => {
        const items: Array<Record<string, unknown>> = [];
        const seen = new Set<string>();
        const stores = storage.userUnlocked
          ? [storage.cePrefsJson, storage.dePrefsJson]
          : [storage.dePrefsJson];

        for (const rawJson of stores) {
          const parsed = JSON.parse(rawJson) as Array<Record<string, unknown>>;
          for (const item of parsed) {
            const qId = String(item.queue_id || '');
            if (qId && seen.has(qId)) continue;
            if (qId) seen.add(qId);
            items.push(sanitizeQueuedMetadataForStorage(item));
          }
        }
        return items;
      },
      ackPendingQueue: async (ids: string[], hashes?: string[]) => {
        if (storage.failNextAck) {
          storage.failNextAck = false;
          throw new Error('Simulated crash / ack failure before SharedPreferences commit');
        }
        storage.onAckHook?.();

        const idSet = new Set(ids);
        const hashSet = new Set(hashes || []);
        let removed = 0;
        let remaining = 0;

        const filterStore = (rawJson: string): string => {
          const arr = JSON.parse(rawJson) as Array<Record<string, unknown>>;
          const kept: Array<Record<string, unknown>> = [];
          for (const item of arr) {
            const qId = String(item.queue_id || '');
            const h = String(item.hash || '');
            if ((qId && idSet.has(qId)) || (h && hashSet.has(h))) {
              removed++;
            } else {
              kept.push(item);
            }
          }
          remaining += kept.length;
          return JSON.stringify(kept);
        };

        if (storage.userUnlocked) {
          storage.cePrefsJson = filterStore(storage.cePrefsJson);
        }
        storage.dePrefsJson = filterStore(storage.dePrefsJson);

        return { removed, remaining };
      },
      getInboxMessages: async (since: number, limit = 200, before = Infinity) => {
        if (!hasReadPerm) throw new Error('READ_SMS permission not granted');
        return inbox
          .filter((m) => {
            const ts = typeof m.date === 'number' ? m.date : 0;
            return (since <= 0 || ts >= since) && ts <= before;
          })
          .sort((a, b) => Number(b.date || 0) - Number(a.date || 0))
          .slice(0, limit);
      },
    };
  }
}

class SimulatedSqliteDb {
  smsInbox: SmsInboxItem[] = [];
  expenses: Array<{
    id: string;
    account_id: string;
    category_id: string;
    amount: number;
    note: string;
    date: number;
    payment_mode: string;
  }> = [];
  settings: Record<string, string> = {};
  accounts: Account[] = [
    {
      id: 'acc_default',
      name: 'HDFC Savings **1234',
      type: 'bank',
      balance: 15000,
      is_default: 1,
      created_at: 1700000000000,
    } as Account,
    {
      id: 'acc_sbi',
      name: 'SBI Savings **4567',
      type: 'bank',
      balance: 10000,
      is_default: 0,
      created_at: 1700000000000,
    } as Account,
  ];
  categories: Category[] = [
    { id: 'cat_other', name: 'Other', icon: 'dots', color: '#888', is_default: 1 } as Category,
    { id: 'cat_food', name: 'Food', icon: 'fork', color: '#f50', is_default: 0 } as Category,
    { id: 'cat_shopping', name: 'Shopping', icon: 'bag', color: '#08f', is_default: 0 } as Category,
    { id: 'cat_transport', name: 'Transport', icon: 'car', color: '#0a5', is_default: 0 } as Category,
  ];
  throwOnExpenseCreateCount: number | null = null;
  private expenseCreateCalls = 0;

  private snapshot() {
    return {
      smsInbox: JSON.parse(JSON.stringify(this.smsInbox)),
      expenses: JSON.parse(JSON.stringify(this.expenses)),
      settings: JSON.parse(JSON.stringify(this.settings)),
    };
  }

  private restore(snap: ReturnType<SimulatedSqliteDb['snapshot']>) {
    this.smsInbox = snap.smsInbox;
    this.expenses = snap.expenses;
    this.settings = snap.settings;
  }

  /**
   * Minimal SQLiteConnection mock supporting SmsInboxRepository queries.
   */
  getConnectionMock() {
    const db = this;
    return {
      query: async (sql: string, params: any[] = []) => {
        const normalized = sql.replace(/\s+/g, ' ').trim();

        if (normalized.startsWith('SELECT * FROM sms_inbox WHERE body_hash = ? OR id = ?')) {
          const [hash, id] = params;
          const hit = db.smsInbox.find((r) => r.body_hash === hash || r.id === id || r.body_hash === params[2]);
          return { values: hit ? [hit] : [] };
        }

        if (normalized.startsWith('SELECT * FROM sms_inbox WHERE body_hash = ?')) {
          const [hash] = params;
          const hit = db.smsInbox.find((r) => r.body_hash === hash);
          return { values: hit ? [hit] : [] };
        }

        if (normalized.startsWith('SELECT * FROM sms_inbox WHERE sms_id = ?')) {
          const [smsId, amount, direction] = params;
          const hit = db.smsInbox.find(
            (r) =>
              r.sms_id === smsId &&
              Math.abs(r.amount - Number(amount)) < 0.01 &&
              r.direction === direction
          );
          return { values: hit ? [hit] : [] };
        }

        if (normalized.includes('WHERE raw_body IS NULL')) {
          const [normSender, amount, direction, normLast4, dateMs] = params;
          const hits = db.smsInbox.filter(
            (r) =>
              r.raw_body === null &&
              r.sender.trim().toLowerCase() === normSender &&
              Math.abs(r.amount - Number(amount)) < 0.01 &&
              r.direction === direction &&
              (r.account_last4 || '') === normLast4 &&
              Math.abs(r.parsed_at - Number(dateMs)) <= 120000
          );
          return { values: hits };
        }

        if (normalized.includes('WHERE raw_body IS NOT NULL')) {
          const [normSender, amount, direction, normLast4, dateMs] = params;
          const hits = db.smsInbox.filter(
            (r) =>
              r.raw_body !== null &&
              r.sender.trim().toLowerCase() === normSender &&
              Math.abs(r.amount - Number(amount)) < 0.01 &&
              r.direction === direction &&
              (r.account_last4 || '') === normLast4 &&
              Math.abs(r.parsed_at - Number(dateMs)) <= 120000
          );
          return { values: hits };
        }

        if (normalized.startsWith('SELECT * FROM sms_inbox WHERE ABS(amount - ?) < 0.01')) {
          const [amount, direction, from, to] = params;
          return {
            values: db.smsInbox.filter(
              (r) =>
                Math.abs(r.amount - Number(amount)) < 0.01 &&
                r.direction === direction &&
                r.parsed_at >= from &&
                r.parsed_at <= to
            ),
          };
        }

        if (normalized.startsWith('SELECT id, date, note, is_recurring FROM expenses')) {
          const [amount, from, to] = params;
          return {
            values: db.expenses.filter(
              (e) => Math.abs(e.amount - Number(amount)) < 0.01 && e.date >= from && e.date <= to
            ),
          };
        }

        if (normalized.startsWith('SELECT * FROM sms_inbox')) {
          return { values: [...db.smsInbox] };
        }

        return { values: [] };
      },

      run: async (sql: string, params: any[] = []) => {
        const normalized = sql.replace(/\s+/g, ' ').trim();
        if (normalized.startsWith('INSERT OR IGNORE INTO sms_inbox')) {
          const [
            id,
            sms_id,
            sender,
            body_hash,
            amount,
            merchant,
            direction,
            parsed_at,
            status,
            raw_body,
            account_last4,
          ] = params;
          const dup = db.smsInbox.some((r) => r.id === id || r.body_hash === body_hash);
          if (dup) {
            return { changes: { changes: 0 } };
          }
          db.smsInbox.push({
            id,
            sms_id,
            sender,
            body_hash,
            amount,
            merchant,
            direction,
            parsed_at,
            status,
            raw_body,
            account_last4,
            created_at: Date.now(),
          } as SmsInboxItem);
          return { changes: { changes: 1 } };
        }
        if (normalized.startsWith("UPDATE sms_inbox SET status = 'rejected' WHERE status = 'pending' AND id IN (")) {
          const ids = new Set(params.map(String));
          let updated = 0;
          for (const row of db.smsInbox) {
            if (row.status === 'pending' && ids.has(row.id)) {
              row.status = 'rejected';
              updated++;
            }
          }
          return { changes: { changes: updated } };
        }
        return { changes: { changes: 0 } };
      },
    } as any;
  }

  createDeps(bridge: SmsNativeBridge, onBeforeCommit?: () => void): {
    deps: SmsSyncDependencies;
    events: Array<{ event: string; payload?: unknown }>;
    repo: SmsInboxRepository;
  } {
    const db = this;
    const repo = new SmsInboxRepository();
    const events: Array<{ event: string; payload?: unknown }> = [];

    const deps: SmsSyncDependencies = {
      bridge,
      smsInboxRepo: repo,
      expensesRepo: {
        create: async (input) => {
          db.expenseCreateCalls++;
          if (
            db.throwOnExpenseCreateCount !== null &&
            db.expenseCreateCalls === db.throwOnExpenseCreateCount
          ) {
            throw new Error('Simulated SQLite write failure inside transaction');
          }
          const row = { id: `exp_${db.expenses.length + 1}`, ...input };
          db.expenses.push(row);
          return row;
        },
      },
      accountsRepo: {
        getAll: async () => db.accounts,
      },
      categoriesRepo: {
        getAll: async () => db.categories,
      },
      settingsRepo: {
        get: async (key) => (key in db.settings ? db.settings[key] : null),
        set: async (key, value) => {
          db.settings[key] = value;
        },
      },
      runInTransaction: async (fn) => {
        const snap = db.snapshot();
        try {
          const result = await fn(db.getConnectionMock());
          onBeforeCommit?.();
          return result;
        } catch (err) {
          db.restore(snap);
          throw err;
        }
      },
      emitDataChange: (event, payload) => {
        events.push({ event, payload });
      },
    };

    return { deps, events, repo };
  }
}

// =========================================================================
// Test Cases
// =========================================================================

async function main() {
  // 1. Multi-part UCS-2 SMS split across "A/c" & balance in part 2
  await runTest('Multi-part UCS-2 SMS concatenates across A/c split without parsing balance', () => {
    const parts: SmsPduPart[] = [
      {
        displayOriginatingAddress: 'VK-PHONEPE',
        displayMessageBody: 'Paid ₹ 1,499.50 to SWIGGY INSTAMART via PhonePe from HDFC Bank A/',
        timestampMillis: 1700000100000,
      },
      {
        displayOriginatingAddress: 'VK-PHONEPE',
        displayMessageBody: 'c **1234 on 21-Nov-26. UTR: 321456987112. Avl bal: Rs 15,240.00.',
        timestampMillis: 1700000100500,
      },
    ];

    const parsedList = parseSmsParts(parts);
    assertEqual(parsedList.length, 1, 'assembled message count');
    const p = parsedList[0];
    assertEqual(p.isIgnored, false, 'isIgnored');
    assertEqual(p.amount, 1499.5, 'amount');
    assertEqual(p.direction, 'debit', 'direction');
    assertEqual(p.accountLast4, '1234', 'accountLast4');
    assertEqual(p.merchant, 'SWIGGY INSTAMART', 'merchant');
    assertEqual(p.referenceNumber, '321456987112', 'referenceNumber');
  });

  // 2. 3-part PDU split mid-account-digits & mid-amount
  await runTest('3-part PDU split mid-number and mid-account restores exact digits', () => {
    const parts: SmsPduPart[] = [
      {
        originatingAddress: 'VK-SBIINB',
        messageBody: 'Dear SBI User, your A/c ending 45',
        timestampMillis: 1700000200000,
      },
      {
        originatingAddress: 'VK-SBIINB',
        messageBody: '67 debited by Rs 2,',
        timestampMillis: 1700000200000,
      },
      {
        originatingAddress: 'VK-SBIINB',
        messageBody: '350.75 on 21-Nov-26 by UPI to ZOMATO ref no 321987654321.',
        timestampMillis: 1700000200000,
      },
    ];

    const parsedList = parseSmsParts(parts);
    assertEqual(parsedList.length, 1, 'assembled message count');
    const p = parsedList[0];
    assertEqual(p.isIgnored, false, 'isIgnored');
    assertEqual(p.amount, 2350.75, 'amount');
    assertEqual(p.accountLast4, '4567', 'accountLast4');
    assertEqual(p.merchant, 'ZOMATO', 'merchant');
    assertEqual(p.direction, 'debit', 'direction');
    assertEqual(p.categoryHint, 'cat_food', 'categoryHint');
  });

  // 3. Multi-part OTP where "Do not share OTP" arrives only in Part 2
  await runTest('Multi-part OTP with keyword in Part 2 is ignored cleanly', () => {
    const parts: SmsPduPart[] = [
      {
        displayOriginatingAddress: 'VM-HDFCBK',
        displayMessageBody: 'HDFC Bank: 482910 is your secret code for transaction of Rs 1,200.00 ',
        timestampMillis: 1700000300000,
      },
      {
        displayOriginatingAddress: 'VM-HDFCBK',
        displayMessageBody: 'at Amazon. Valid for 10 mins. Do not share OTP with anyone.',
        timestampMillis: 1700000300000,
      },
    ];

    const parsedList = parseSmsParts(parts);
    assertEqual(parsedList.length, 1, 'assembled count');
    assertEqual(parsedList[0].isIgnored, true, 'OTP must be ignored');
    assertEqual(parsedList[0].ignoreReason, 'otp', 'ignoreReason');
  });

  // 4. Multi-part failed notice where "failed" arrives in Part 2
  await runTest('Multi-part failed transaction with failure reason in Part 2 is ignored', () => {
    const parts: SmsPduPart[] = [
      {
        sender: 'AX-AXISBK',
        body: 'Payment of Rs 850.00 to Uber via Axis Bank A/c XX6543 ',
        date: 1700000400000,
      },
      {
        sender: 'AX-AXISBK',
        body: 'has failed due to technical issue at bank.',
        date: 1700000400000,
      },
    ];

    const parsedList = parseSmsParts(parts);
    assertEqual(parsedList.length, 1, 'assembled count');
    assertEqual(parsedList[0].isIgnored, true, 'Failed txn must be ignored');
    assertEqual(parsedList[0].ignoreReason, 'failed', 'ignoreReason');
  });

  // 5. Missing sender on Part 2 still stitches into Part 1 & multiple senders stay separated
  await runTest('Multi-part assembler handles missing Part 2 sender and keeps distinct senders apart', () => {
    const parts: SmsPduPart[] = [
      { displayOriginatingAddress: 'VM-HDFCBK', displayMessageBody: 'Rs 250 debited from A/c **1234 ', timestampMillis: 1700000500000 },
      { displayMessageBody: 'to SWIGGY on 21-Nov-26.', timestampMillis: 1700000500000 },
      { displayOriginatingAddress: 'AX-AXISBK', displayMessageBody: 'INR 500 credited to A/c XX6543 ', timestampMillis: 1700000600000 },
      { displayOriginatingAddress: 'AX-AXISBK', displayMessageBody: 'from Ravi on 21-Nov-26.', timestampMillis: 1700000600000 },
    ];

    const assembled = assembleSmsParts(parts);
    assertEqual(assembled.length, 2, 'distinct senders assembled');
    assertEqual(assembled[0].sender, 'VM-HDFCBK', 'first sender');
    assert(assembled[0].body.includes('to SWIGGY'), 'part 2 stitched to part 1');
    assertEqual(assembled[1].sender, 'AX-AXISBK', 'second sender');
    assert(assembled[1].body.includes('from Ravi'), 'second message stitched');
  });

  // 6. PII-free SharedPreferences queue storage & raw text stripping
  await runTest('PII-free queue sanitizer strips all raw SMS body fields', () => {
    const dirty = {
      queue_id: 'q1',
      hash: 'abcd1234abcd1234',
      sender: 'VM-HDFCBK',
      amount: 450,
      direction: 'debit',
      merchant: 'SWIGGY',
      last4: '1234',
      timestamp: 1700000700000,
      category: 'cat_food',
      body: 'Rs. 450.00 debited from HDFC Bank A/c **1234. Avl bal: Rs 15,240.00.',
      raw_body: 'SENSITIVE RAW SMS TEXT',
      rawBody: 'SENSITIVE RAW SMS TEXT',
      displayMessageBody: 'SENSITIVE RAW SMS TEXT',
      messageBody: 'SENSITIVE RAW SMS TEXT',
      rawText: 'SENSITIVE RAW SMS TEXT',
      text: 'SENSITIVE RAW SMS TEXT',
      message: 'SENSITIVE RAW SMS TEXT',
    };

    const sanitized = sanitizeQueuedMetadataForStorage(dirty);
    const json = JSON.stringify(sanitized);
    assert(!('body' in sanitized), 'body stripped');
    assert(!('raw_body' in sanitized), 'raw_body stripped');
    assert(!('rawBody' in sanitized), 'rawBody stripped');
    assert(!('displayMessageBody' in sanitized), 'displayMessageBody stripped');
    assert(!('messageBody' in sanitized), 'messageBody stripped');
    assert(!('rawText' in sanitized), 'rawText stripped');
    assert(!('text' in sanitized), 'text stripped');
    assert(!('message' in sanitized), 'message stripped');
    assert(!json.includes('Avl bal'), 'no raw balance leak');
    assert(!json.includes('SENSITIVE'), 'no raw SMS leak');
    assertEqual(sanitized.amount, 450, 'amount retained');
    assertEqual(sanitized.merchant, 'SWIGGY', 'merchant retained');
    assertEqual(sanitized.last4, '1234', 'last4 retained');
  });

  // 7. Legacy SharedPreferences item normalization & category mapping without raw_body
  await runTest('Legacy queue item without hash/queue_id normalizes and maps category cleanly', () => {
    const legacy = {
      sender: 'VM-HDFCBK',
      amount: 320,
      direction: 'debit',
      category: 'Food',
      account_last4: '1234',
      date: 1700000800000,
      merchant: 'ZOMATO',
    };
    const norm = normalizeQueuedMetadataItem(legacy, 0);
    assert(norm !== null, 'legacy item normalized');
    assert(norm.queue_id.startsWith('legacy_'), 'generated fallback queue_id');
    assert(norm.hash.length === 16, 'generated deterministic 64-bit hash');
    assertEqual(
      norm.hash,
      hashSms('VM-HDFCBK', 'queued|320|debit|1234|ZOMATO|cat_food', 1700000800000),
      'fallback hash matches deterministic FNV-1a hashSms'
    );
    assertEqual(norm.category, 'cat_food', 'mapped legacy Food category to cat_food');
    assertEqual(norm.last4, '1234', 'account_last4 normalized to last4');

    const parsed = queuedMetadataToParsedResult(norm);
    assertEqual(parsed.body, '', 'PII-free parsed result has empty body');
    assertEqual(parsed.categoryHint, 'cat_food', 'categoryHint preserved');
    assertEqual(inferCategory('SWIGGY', ''), 'cat_food', 'category inference works without raw_body');
  });

  // 8. Battery saver / swiped-away / Direct Boot + Reboot persistence simulation
  await runTest('Queued metadata in CE & Direct Boot DE survives reboot and drains on next open', async () => {
    const storage = new SimulatedDeviceStorage();
    // SMS 1 arrives while app is swiped away / under battery saver (unlocked CE store)
    storage.simulateReceiverBroadcast([
      {
        displayOriginatingAddress: 'VM-HDFCBK',
        displayMessageBody: 'Rs. 450.00 debited from HDFC Bank A/c **1234 on 21-Nov-26 ',
        timestampMillis: 1700000900000,
      },
      {
        displayOriginatingAddress: 'VM-HDFCBK',
        displayMessageBody: 'to SWIGGY via UPI/321456987123. Avl bal: Rs 15,240.00.',
        timestampMillis: 1700000900000,
      },
    ]);

    // Verify SharedPreferences XML on disk has NO raw SMS text
    assert(!storage.cePrefsJson.includes('Avl bal'), 'CE SharedPreferences contains no raw SMS text');
    assert(!storage.cePrefsJson.includes('15,240'), 'CE SharedPreferences contains no balance leak');

    // Device reboots and sits locked (Direct Boot) -> SMS 2 arrives before unlock -> goes to DE store
    storage.simulateReboot(false);
    storage.simulateReceiverBroadcast([
      {
        displayOriginatingAddress: 'VK-SBIINB',
        displayMessageBody: 'Dear SBI User, your A/c ending 4567 debited by Rs 240.00 on 21-Nov-26 by UPI to UBER INDIA.',
        timestampMillis: 1700001000000,
      },
    ]);
    assert(!storage.dePrefsJson.includes('Dear SBI User'), 'DE SharedPreferences contains no raw SMS text');

    // User unlocks device and opens SpendSense
    storage.userUnlocked = true;
    const db = new SimulatedSqliteDb();
    const { deps } = db.createDeps(storage.createBridge({ readPermission: false }));

    const drainRes = await drainPendingSmsQueue(deps);
    assertEqual(drainRes.drained, 2, 'drained 2 items across CE and DE stores');
    assertEqual(drainRes.inserted, 2, 'inserted 2 rows');
    assertEqual(db.smsInbox.length, 2, 'sms_inbox row count');
    assertEqual(db.smsInbox[0].raw_body, null, 'imported row 1 stores raw_body = null');
    assertEqual(db.smsInbox[1].raw_body, null, 'imported row 2 stores raw_body = null');
    assertEqual(storage.cePrefsJson, '[]', 'CE queue cleared after commit');
    assertEqual(storage.dePrefsJson, '[]', 'DE queue cleared after commit');
  });

  // 9. Atomic post-commit queue retention on SQLite transaction failure
  await runTest('Queue retains all items when SQLite transaction fails and recovers cleanly on retry', async () => {
    const storage = new SimulatedDeviceStorage();
    storage.simulateReceiverBroadcast([
      {
        displayOriginatingAddress: 'VM-HDFCBK',
        displayMessageBody: 'Rs. 450.00 debited from HDFC Bank A/c **1234 on 14-Nov-23 to SWIGGY.',
        timestampMillis: 1700001100000,
      },
    ]);
    storage.simulateReceiverBroadcast([
      {
        displayOriginatingAddress: 'VK-SBIINB',
        displayMessageBody: 'Dear SBI User, your A/c ending 4567 debited by Rs 320.00 on 14-Nov-23 by UPI to ZOMATO.',
        timestampMillis: 1700001200000,
      },
    ]);

    const db = new SimulatedSqliteDb();
    db.settings['sms_auto_add'] = '1';
    db.settings[SMS_AUTO_ADD_SINCE_SETTING_KEY] = '1';
    db.throwOnExpenseCreateCount = 2; // Fail mid-transaction on 2nd item!

    const { deps } = db.createDeps(storage.createBridge());

    let threw = false;
    try {
      await drainPendingSmsQueue(deps);
    } catch {
      threw = true;
    }

    assert(threw, 'expected transaction failure to throw');
    assertEqual(db.smsInbox.length, 0, 'SQLite rolled back sms_inbox');
    assertEqual(db.expenses.length, 0, 'SQLite rolled back expenses');
    assertEqual(JSON.parse(storage.cePrefsJson).length, 2, 'queue NOT cleared on rollback');

    // Recover and retry on next open
    db.throwOnExpenseCreateCount = null;
    const retryRes = await drainPendingSmsQueue(deps);
    assertEqual(retryRes.inserted, 2, 'retry inserted both items');
    assertEqual(retryRes.autoAdded, 2, 'retry auto-added both debits');
    assertEqual(db.smsInbox.length, 2, 'sms_inbox has 2 rows');
    assertEqual(db.expenses.length, 2, 'expenses has 2 rows');
    assertEqual(db.expenses[0].account_id, 'acc_default', 'matched HDFC **1234 account');
    assertEqual(db.expenses[1].account_id, 'acc_sbi', 'matched SBI **4567 account');
    assertEqual(storage.cePrefsJson, '[]', 'queue cleared after successful commit');
  });

  // 10. Crash AFTER SQLite commit BEFORE ack -> Idempotent retry creates zero duplicates
  await runTest('Crash after SQLite commit before ack results in zero duplicate rows or expenses on retry', async () => {
    const storage = new SimulatedDeviceStorage();
    storage.simulateReceiverBroadcast([
      {
        displayOriginatingAddress: 'VM-HDFCBK',
        displayMessageBody: 'Rs. 450.00 debited from HDFC Bank A/c **1234 on 14-Nov-23 to SWIGGY.',
        timestampMillis: 1700001300000,
      },
    ]);
    storage.failNextAck = true;

    const db = new SimulatedSqliteDb();
    db.settings['sms_auto_add'] = '1';
    db.settings[SMS_AUTO_ADD_SINCE_SETTING_KEY] = '1';
    const { deps } = db.createDeps(storage.createBridge());

    let ackFailed = false;
    try {
      await drainPendingSmsQueue(deps);
    } catch {
      ackFailed = true;
    }
    assert(ackFailed, 'simulated ack failure threw');
    assertEqual(db.smsInbox.length, 1, 'row committed in SQLite');
    assertEqual(db.expenses.length, 1, 'expense committed in SQLite');
    assertEqual(JSON.parse(storage.cePrefsJson).length, 1, 'item still in queue after ack crash');

    // Next app open retries drain
    const retryRes = await drainPendingSmsQueue(deps);
    assertEqual(retryRes.inserted, 0, 'zero new inserts on idempotent retry');
    assertEqual(retryRes.duplicates, 1, 'duplicate detected');
    assertEqual(retryRes.autoAdded, 0, 'zero duplicate expenses created');
    assertEqual(db.smsInbox.length, 1, 'still 1 row in sms_inbox');
    assertEqual(db.expenses.length, 1, 'still 1 expense');
    assertEqual(storage.cePrefsJson, '[]', 'queue acked cleanly on retry');
  });

  // 11. Concurrent SMS arrives mid-drain -> ack removes only committed IDs, preserves new SMS
  await runTest('Concurrent SMS arriving during SQLite transaction is preserved across ackPendingQueue', async () => {
    const storage = new SimulatedDeviceStorage();
    storage.simulateReceiverBroadcast([
      {
        displayOriginatingAddress: 'VM-HDFCBK',
        displayMessageBody: 'Rs. 150.00 debited from HDFC Bank A/c **1234 on 21-Nov-26 to CHAI POINT.',
        timestampMillis: 1700001400000,
      },
    ]);

    const db = new SimulatedSqliteDb();
    let injectedConcurrent = false;
    const { deps } = db.createDeps(storage.createBridge(), () => {
      if (!injectedConcurrent) {
        injectedConcurrent = true;
        // New SMS arrives right as SQLite commits item 1
        storage.simulateReceiverBroadcast([
          {
            displayOriginatingAddress: 'AX-AXISBK',
            displayMessageBody: 'Rs. 289.00 debited from Axis Bank A/c no. XX6543 on 21-Nov-26 to ZEPTO.',
            timestampMillis: 1700001500000,
          },
        ]);
      }
    });

    const firstDrain = await drainPendingSmsQueue(deps);
    assertEqual(firstDrain.inserted, 1, 'first drain inserted initial SMS');
    assertEqual(JSON.parse(storage.cePrefsJson).length, 1, 'concurrent SMS preserved in SharedPreferences');

    const secondDrain = await drainPendingSmsQueue(deps);
    assertEqual(secondDrain.inserted, 1, 'second drain imported concurrent SMS');
    assertEqual(db.smsInbox.length, 2, 'both SMS in sms_inbox');
    assertEqual(storage.cePrefsJson, '[]', 'queue empty after second drain');
  });

  // 12. Hash + cross-source deduplication between Queue Drain and Telephony Inbox Scan
  await runTest('Telephony inbox scan deduplicates exact hash AND cross-source timestamp drift', async () => {
    const storage = new SimulatedDeviceStorage();
    const baseNow = Date.now();
    const ts1 = baseNow - 600_000;
    const ts2 = baseNow - 300_000;

    // SMS 1 has embedded date -> identical hash across receiver & inbox
    const sms1Body = 'Rs. 450.00 debited from HDFC Bank A/c **1234 on 21-Nov-26 to SWIGGY via UPI/321456987123.';
    // SMS 2 has NO embedded date -> SMSC timestampMillis differs by 4s from inbox date
    const sms2Body = 'Rs. 199.00 debited from SBI A/c XX4567 to BLINKIT.';
    // SMS 3 missed by receiver (e.g. Force Stopped) -> only in Telephony inbox
    const sms3Body = 'INR 649.00 spent on HDFC Bank Card ending 1234 at NETFLIX INDIA on 21-Nov-26.';

    storage.simulateReceiverBroadcast([
      { displayOriginatingAddress: 'VM-HDFCBK', displayMessageBody: sms1Body, timestampMillis: ts1 },
      { displayOriginatingAddress: 'VK-SBIINB', displayMessageBody: sms2Body, timestampMillis: ts2 },
    ]);

    const inboxMessages: RawSmsMessage[] = [
      { id: '1', sender: 'VM-HDFCBK', body: sms1Body, date: ts1 + 3000 },
      { id: '2', sender: 'VK-SBIINB', body: sms2Body, date: ts2 + 4000 },
      { id: '3', sender: 'AD-HDFCBK', body: sms3Body, date: ts2 + 10000 },
    ];

    const db = new SimulatedSqliteDb();
    db.settings[SMS_LAST_SCAN_SETTING_KEY] = String(ts1 - 60_000);
    const { deps } = db.createDeps(
      storage.createBridge({ readPermission: true, inboxMessages })
    );

    const syncRes = await syncNativeSms(deps, { serializeGlobal: false, nowMs: baseNow });
    assertEqual(syncRes.drained, 2, 'drained 2 queued items');
    assertEqual(syncRes.scanned, 3, 'scanned 3 inbox messages');
    assertEqual(syncRes.inserted, 3, 'total unique rows inserted (2 queue + 1 missed inbox)');
    assertEqual(syncRes.duplicates, 2, 'both queue-backed inbox items deduplicated');
    assertEqual(db.smsInbox.length, 3, 'exact 3 unique rows in sms_inbox');
  });

  // 13. Two genuine back-to-back identical-amount debits are NOT collapsed
  await runTest('Two distinct back-to-back debits with different timestamps are both preserved', async () => {
    const storage = new SimulatedDeviceStorage();
    const baseNow = Date.now();
    const t1 = baseNow - 120_000;
    const t2 = baseNow - 90_000; // 30s later

    const msg1: RawSmsMessage = {
      id: '10',
      sender: 'VM-HDFCBK',
      body: 'Paid Rs. 45.00 from HDFC Bank A/c ending 1234 to TEA CORNER via UPI.',
      date: t1,
    };
    const msg2: RawSmsMessage = {
      id: '11',
      sender: 'VM-HDFCBK',
      body: 'Paid Rs. 45.00 from HDFC Bank A/c ending 1234 to TEA CORNER via UPI.',
      date: t2,
    };

    const db = new SimulatedSqliteDb();
    db.settings[SMS_LAST_SCAN_SETTING_KEY] = String(t1 - 60_000);
    const { deps } = db.createDeps(
      storage.createBridge({ readPermission: true, inboxMessages: [msg1, msg2] })
    );

    const scanRes = await scanNativeSmsInbox(deps, { nowMs: baseNow });
    assertEqual(scanRes.inserted, 2, 'both distinct transactions inserted');
    assertEqual(db.smsInbox.length, 2, 'sms_inbox retains both back-to-back payments');
  });

  // 14. Auto-add never auto-adds credits (keeps credits pending for repayment matching)
  await runTest('Auto-add mode creates expenses only for debits and leaves credits pending', async () => {
    const storage = new SimulatedDeviceStorage();
    storage.simulateReceiverBroadcast([
      {
        displayOriginatingAddress: 'VM-HDFCBK',
        displayMessageBody: 'Rs 500.00 credited to HDFC Bank A/c **1234 on 21-Nov-26 by UPI/321456987123/Ravi Kumar/ravi@okaxis.',
        timestampMillis: 1700004000000,
      },
    ]);

    const db = new SimulatedSqliteDb();
    db.settings['sms_auto_add'] = '1';
    db.settings[SMS_AUTO_ADD_SINCE_SETTING_KEY] = '1';
    const { deps } = db.createDeps(storage.createBridge({ readPermission: false }));

    const res = await drainPendingSmsQueue(deps);
    assertEqual(res.inserted, 1, 'credit SMS inserted');
    assertEqual(res.autoAdded, 0, 'credit NOT auto-added to expenses');
    assertEqual(db.smsInbox[0].status, 'pending', 'credit stays pending for repayment match');
    assertEqual(db.expenses.length, 0, 'zero expenses created for credit');
  });

  // 15. Poison-pill invalid queue item + incremental scan overlap window
  await runTest('Poison-pill invalid queue entry is discarded and incremental scan uses 5-min overlap', async () => {
    const storage = new SimulatedDeviceStorage();
    storage.cePrefsJson = JSON.stringify([
      { queue_id: 'bad_zero', sender: 'VM-HDFCBK', amount: 0, direction: 'debit', timestamp: 1700005000000 },
    ]);

    const seenSinceArgs: number[] = [];
    const baseBridge = storage.createBridge({
      readPermission: true,
      inboxMessages: [
        {
          id: '50',
          sender: 'VM-HDFCBK',
          body: 'Rs. 180.00 debited from HDFC Bank A/c **1234 on 21-Nov-26 to SWIGGY.',
          date: 1700005000000,
        },
      ],
    });
    const spyBridge: SmsNativeBridge = {
      ...baseBridge,
      getInboxMessages: async (since, limit) => {
        seenSinceArgs.push(since);
        return baseBridge.getInboxMessages(since, limit);
      },
    };

    const db = new SimulatedSqliteDb();
    db.settings[SMS_LAST_SCAN_SETTING_KEY] = String(1700004900000);
    const { deps } = db.createDeps(spyBridge);

    const drainRes = await drainPendingSmsQueue(deps);
    assertEqual(drainRes.discarded, 1, 'invalid zero-amount item discarded');
    assertEqual(drainRes.inserted, 0, 'invalid item not inserted');
    assertEqual(storage.cePrefsJson, '[]', 'poison pill acked so queue stays clean');

    await scanNativeSmsInbox(deps, { nowMs: 1700005000000 });
    const savedTs = Number(db.settings[SMS_LAST_SCAN_SETTING_KEY]);
    assertEqual(savedTs, 1700005000000, 'sms_last_scan_ts persisted');

    await scanNativeSmsInbox(deps, { nowMs: 1700005600000 });
    assertEqual(
      seenSinceArgs[1],
      1700005000000 - INCREMENTAL_SCAN_OVERLAP_MS,
      'incremental scan applies 5-min overlap window'
    );
  });

  // 16. Auto-add records a credit as a repayment when it names exactly one person who owes you
  await runTest('Auto-add records a matching credit as a loan repayment, never as an expense', async () => {
    const makeLoan = (id: string, borrower: string, name: string, amount: number, paid: number, created: number) =>
      ({
        id, borrower_id: borrower, amount, type: 'lent' as const, due_date: null, status: 'pending' as const,
        note: null, created_at: created, updated_at: created, borrower_name: name,
        total_paid: paid, remaining_amount: amount - paid,
      });
    const loans = [
      makeLoan('l_old', 'b_ravi', 'Ravi Kumar', 300, 0, 1),
      makeLoan('l_new', 'b_ravi', 'Ravi Kumar', 2000, 0, 2),
      makeLoan('l_asha', 'b_asha', 'Asha', 500, 0, 3),
    ];
    const payments: Array<{ lending_id: string; amount: number; note?: string | null }> = [];

    const db = new SimulatedSqliteDb();
    db.settings['sms_auto_add'] = '1';
    db.settings[SMS_AUTO_ADD_SINCE_SETTING_KEY] = '1';
    db.settings[SMS_LAST_SCAN_SETTING_KEY] = '1700005900000';
    const storage = new SimulatedDeviceStorage();
    const { deps } = db.createDeps(
      storage.createBridge({
        readPermission: true,
        inboxMessages: [
          { id: '61', sender: 'VM-HDFCBK', body: 'Rs 500.00 credited to HDFC Bank A/c **1234 on 14-Nov-23 by UPI/321456987123/Ravi Kumar/ravi@okaxis.', date: 1700006000000 },
          { id: '62', sender: 'VM-HDFCBK', body: 'Rs 900.00 credited to HDFC Bank A/c **1234 on 14-Nov-23 by UPI/321456987999/Unknown Person/xyz@okaxis.', date: 1700006100000 },
        ],
      })
    );
    deps.lendingsRepo = { getAll: async () => loans };
    deps.paymentsRepo = { create: async (input) => { payments.push(input); return input; } };

    const res = await scanNativeSmsInbox(deps, { nowMs: 1700006200000 });
    assertEqual(res.autoRepaid, 1, 'one repayment recorded');
    assertEqual(res.autoAdded, 0, 'no expense for money received');
    assertEqual(db.expenses.length, 0, 'zero expenses');
    assertEqual(payments[0]?.lending_id, 'l_new', '₹500 skips the ₹300 loan it would overpay and goes to the next one');
    assertEqual(payments[0]?.note, '[sms]', 'payment carries the SMS marker, not a long note');
    const unknown = db.smsInbox.find((i) => i.amount === 900);
    assertEqual(unknown?.status, 'pending', 'credit from someone who owes nothing stays for review');
  });

  // 17. First sync on fresh install must NOT fetch or auto-add old SMS, even on manual rescan
  await runTest('First enable skips 10-day-old SMS completely (even on full rescan) and catches newer SMS', async () => {
    const TEN_DAYS_MS = 10 * 24 * 60 * 60 * 1000;
    const now = Date.UTC(2026, 11, 20, 12, 0, 0);
    const oldTs = now - TEN_DAYS_MS;
    const newTs = now + 60_000;

    const db = new SimulatedSqliteDb();
    db.settings['sms_auto_add'] = '1';
    const storage = new SimulatedDeviceStorage();
    const { deps } = db.createDeps(
      storage.createBridge({
        readPermission: true,
        inboxMessages: [
          { id: '71', sender: 'VM-HDFCBK', body: 'Rs. 450.00 debited from HDFC Bank A/c **1234 on 10-Dec-26 to SWIGGY.', date: oldTs },
        ],
      })
    );

    const firstRes = await scanNativeSmsInbox(deps, { nowMs: now });
    assertEqual(firstRes.scanned, 0, '(a) fresh install does not scan old inbox messages');
    assertEqual(firstRes.inserted, 0, '(a) 10-day-old debit SMS is NOT inserted on first sync');
    assertEqual(firstRes.autoAdded, 0, '(a) 10-day-old debit SMS is NOT auto-added on first sync');
    assertEqual(db.expenses.length, 0, 'no expense created for old SMS');
    assertEqual(db.settings[SMS_ENABLED_AT_SETTING_KEY], String(now), 'sms_enabled_at saved');
    assertEqual(db.settings[SMS_LAST_SCAN_SETTING_KEY], String(now), 'sms_last_scan_ts saved');
    assertEqual(db.smsInbox.length, 0, 'inbox remains empty on first enable');

    // Manual full-window rescan right after fresh install must still ignore pre-install SMS
    const rescanOld = await scanNativeSmsInbox(deps, { forceFullWindow: true, nowMs: now + 5_000 });
    assertEqual(rescanOld.inserted, 0, 'manual rescan still skips messages older than sms_enabled_at');
    assertEqual(db.smsInbox.length, 0, 'still zero pre-install messages after rescan');

    const { deps: deps2 } = db.createDeps(
      storage.createBridge({
        readPermission: true,
        inboxMessages: [
          { id: '71', sender: 'VM-HDFCBK', body: 'Rs. 450.00 debited from HDFC Bank A/c **1234 on 10-Dec-26 to SWIGGY.', date: oldTs },
          { id: '72', sender: 'VM-HDFCBK', body: 'Rs. 220.00 debited from HDFC Bank A/c **1234 on 20-Dec-26 to ZOMATO.', date: newTs },
        ],
      })
    );

    const secondRes = await scanNativeSmsInbox(deps2, { nowMs: newTs + 1000 });
    assertEqual(secondRes.inserted, 1, '(b) only the new message after enable is fetched');
    assertEqual(secondRes.autoAdded, 1, '(b) debit received after enable IS auto-added');
    assertEqual(db.expenses.length, 1, 'one expense created for new SMS');
    assertEqual(db.expenses[0].amount, 220, 'new SMS expense amount matches');
    assertEqual(db.smsInbox.length, 1, 'only new SMS stored in sms_inbox');
    assertEqual(db.smsInbox[0].status, 'auto_added', 'new SMS marked auto_added');
  });

  // 18. Dismiss all rejects only pending rows and leaves approved/auto-added entries untouched
  await runTest('rejectPending dismisses all pending review items without touching already-added rows', async () => {
    const db = new SimulatedSqliteDb();
    const storage = new SimulatedDeviceStorage();
    const { repo } = db.createDeps(storage.createBridge({ readPermission: false }));
    const conn = db.getConnectionMock();

    const p1 = parseSms({ sender: 'VM-HDFCBK', body: 'Rs. 120.00 debited from A/c **1234 to SWIGGY.', date: 1700007000000 });
    const p2 = parseSms({ sender: 'VM-HDFCBK', body: 'Rs. 500.00 credited to A/c **1234 from Ravi.', date: 1700007100000 });
    const p3 = parseSms({ sender: 'VM-HDFCBK', body: 'Rs. 250.00 debited from A/c **1234 to ZOMATO.', date: 1700007200000 });

    await repo.insert(p1, 'pending', conn);
    await repo.insert(p2, 'pending', conn);
    await repo.insert(p3, 'auto_added', conn);

    const dismissed = await repo.rejectPending([p1.id, p2.id, p3.id], conn);
    assertEqual(dismissed, 2, 'only pending rows rejected');
    assertEqual(db.smsInbox.find((r) => r.id === p1.id)?.status, 'rejected', 'debit pending rejected');
    assertEqual(db.smsInbox.find((r) => r.id === p2.id)?.status, 'rejected', 'credit pending rejected');
    assertEqual(db.smsInbox.find((r) => r.id === p3.id)?.status, 'auto_added', 'auto_added row untouched');
  });

  // Report summary
  const passed = results.filter((r) => r.passed).length;
  const failed = results.length - passed;

  console.log('Running Sovane v2 SMS Queue Sweep Test Suite...');
  console.log('----------------------------------------');
  for (const r of results) {
    if (r.passed) {
      console.log(`✅ [PASS] ${r.name}`);
    } else {
      console.error(`❌ [FAIL] ${r.name}: ${r.error}`);
    }
  }
  console.log('----------------------------------------');
  console.log(`Total Tests:    ${results.length}`);
  console.log(`Passed:         ${passed}`);
  console.log(`Failed:         ${failed}`);
  console.log('----------------------------------------');

  if (failed > 0) {
    process.exit(1);
  }
}

void main();
