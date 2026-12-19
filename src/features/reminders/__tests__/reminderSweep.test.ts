/**
 * SpendSense v2 - Stage 1 Suspect 2 Reminder Sweep Tests
 *
 * Covers:
 * 1. API 34+ no-foreground WorkManager contract & BootReceiver actions / force-stop recovery hooks.
 * 2. Wrap-around & custom quiet hours (TS + Kotlin ReminderWorker parity, boundary timestamps).
 * 3. 7-day cooldown enforcement per lending and per borrower (across multiple loans).
 * 4. `ensureReminderTables()` idempotency, concurrency deduplication, `sqlite_master` inspection,
 *    and `transaction=false` execution inside an already-open SQLite transaction.
 */

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SQLiteDBConnection } from '@capacitor-community/sqlite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
import {
  DAY_MS,
  SEVEN_DAYS_MS,
  ensureReminderTables,
  resetReminderTablesCache,
  isQuietHours,
  isCooldownActive,
  getCooldownRemainingDays,
  checkBorrowerCooldown,
  checkLendingCooldown,
  canSendReminder,
  sendReminder,
  evaluateDueReminders,
  reminderRulesRepo,
  reminderLogRepo,
  type ReminderRule,
} from '../reminderEngine';
import type { LendingWithDetails } from '../../../db/types';

let passedTests = 0;
let totalTests = 0;
const pendingPromises: Promise<void>[] = [];

function test(name: string, fn: () => void | Promise<void>) {
  totalTests++;
  try {
    const res = fn();
    if (res instanceof Promise) {
      const p = res
        .then(() => {
          passedTests++;
          console.log(`  ✓ ${name}`);
        })
        .catch((err) => {
          console.error(`  ✗ ${name}`);
          console.error(err);
          process.exitCode = 1;
        });
      pendingPromises.push(p);
    } else {
      passedTests++;
      console.log(`  ✓ ${name}`);
    }
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

// ============================================================================
// MOCK SQLITE CONNECTION (SIMULATES CAPACITOR ANDROID TRANSACTION BEHAVIOR)
// ============================================================================

interface MockLendingRow {
  id: string;
  borrower_id: string;
  amount: number;
  type: string;
  due_date: number | null;
  status: string;
  note: string;
  created_at: number;
  updated_at: number;
}

interface MockBorrowerRow {
  id: string;
  name: string;
  phone: string;
  email?: string;
}

class MockReminderSQLiteConnection {
  public inTransaction = false;
  public tables = new Set<string>(['lendings', 'borrowers', 'payments', 'settings']);
  public indexes = new Set<string>();
  public reminderRuleColumns = [
    'id',
    'lending_id',
    'enabled',
    'weekday',
    'time_hhmm',
    'last_sent_at',
    'consent_confirmed',
    'template',
  ];

  public rules: ReminderRule[] = [];
  public logs: Array<{
    id: string;
    lending_id: string;
    sent_at: number;
    status: string;
    message: string;
  }> = [];
  public lendings: MockLendingRow[] = [];
  public borrowers: MockBorrowerRow[] = [];
  public payments: Array<{ id: string; lending_id: string; amount: number }> = [];
  public settings: Record<string, string> = {};

  public runCalls: Array<{ statement: string; values: any[]; transaction: boolean | undefined }> = [];
  public queryCalls: Array<{ statement: string; values: any[] }> = [];

  constructor(options?: {
    precreateReminderTables?: boolean;
    precreateIndexes?: boolean;
    omitTemplateColumn?: boolean;
    inTransaction?: boolean;
  }) {
    if (options?.precreateReminderTables) {
      this.tables.add('reminder_rules');
      this.tables.add('reminder_log');
    }
    if (options?.precreateIndexes) {
      this.indexes.add('idx_reminder_rules_lending');
      this.indexes.add('idx_reminder_log_lending');
      this.indexes.add('idx_reminder_log_sent_at');
    }
    if (options?.omitTemplateColumn) {
      this.reminderRuleColumns = this.reminderRuleColumns.filter((c) => c !== 'template');
    }
    this.inTransaction = !!options?.inTransaction;
  }

  async run(
    statement: string,
    values: any[] = [],
    transaction?: boolean
  ): Promise<{ changes: { changes: number } }> {
    const effectiveTx = transaction === undefined ? true : transaction;
    this.runCalls.push({ statement, values, transaction });

    // Simulate Capacitor Android SQLite error when beginning a transaction inside an active tx
    if (this.inTransaction && effectiveTx) {
      throw new Error('Failed in beginTransactionAlready in transaction');
    }

    const sql = statement.trim();

    if (/^CREATE TABLE IF NOT EXISTS reminder_rules/i.test(sql)) {
      this.tables.add('reminder_rules');
    } else if (/^CREATE TABLE IF NOT EXISTS reminder_log/i.test(sql)) {
      this.tables.add('reminder_log');
    } else if (/^ALTER TABLE reminder_rules ADD COLUMN template/i.test(sql)) {
      if (this.reminderRuleColumns.includes('template')) {
        throw new Error('duplicate column name: template');
      }
      this.reminderRuleColumns.push('template');
    } else if (/^CREATE INDEX IF NOT EXISTS (\w+)/i.test(sql)) {
      const m = /^CREATE INDEX IF NOT EXISTS (\w+)/i.exec(sql);
      if (m) this.indexes.add(m[1]);
    } else if (/^INSERT INTO reminder_rules/i.test(sql)) {
      const [id, lending_id, enabled, weekday, time_hhmm, last_sent_at, consent_confirmed, template] =
        values;
      const idx = this.rules.findIndex((r) => r.id === id);
      const record: ReminderRule = {
        id,
        lending_id,
        enabled,
        weekday,
        time_hhmm,
        last_sent_at,
        consent_confirmed,
        template,
      };
      if (idx >= 0) {
        this.rules[idx] = record;
      } else {
        this.rules.push(record);
      }
    } else if (/^UPDATE reminder_rules SET last_sent_at = \? WHERE id = \?/i.test(sql)) {
      const [ts, id] = values;
      for (const r of this.rules) {
        if (r.id === id) r.last_sent_at = ts;
      }
    } else if (/^UPDATE reminder_rules SET last_sent_at = \? WHERE lending_id = \?/i.test(sql)) {
      const [ts, lendingId] = values;
      for (const r of this.rules) {
        if (r.lending_id === lendingId) r.last_sent_at = ts;
      }
    } else if (/^DELETE FROM reminder_rules WHERE id = \?/i.test(sql)) {
      this.rules = this.rules.filter((r) => r.id !== values[0]);
    } else if (/^INSERT INTO reminder_log/i.test(sql)) {
      const [id, lending_id, sent_at, status, message] = values;
      this.logs.push({ id, lending_id, sent_at, status, message });
    } else if (/^DELETE FROM reminder_log WHERE lending_id = \?/i.test(sql)) {
      this.logs = this.logs.filter((l) => l.lending_id !== values[0]);
    } else if (/^DELETE FROM reminder_log/i.test(sql)) {
      this.logs = [];
    }

    return { changes: { changes: 1 } };
  }

  async query(statement: string, values: any[] = []): Promise<{ values: any[] }> {
    this.queryCalls.push({ statement, values });
    const sql = statement.trim();

    if (/FROM sqlite_master/i.test(sql)) {
      const rows: Array<{ type: string; name: string }> = [];
      for (const name of this.tables) {
        if (name === 'reminder_rules' || name === 'reminder_log') {
          rows.push({ type: 'table', name });
        }
      }
      for (const name of this.indexes) {
        rows.push({ type: 'index', name });
      }
      return { values: rows };
    }

    if (/PRAGMA table_info\('reminder_rules'\)/i.test(sql)) {
      return {
        values: this.reminderRuleColumns.map((name, cid) => ({ cid, name })),
      };
    }

    if (/FROM settings WHERE key = \?/i.test(sql)) {
      const key = values[0];
      return {
        values: key in this.settings ? [{ value: this.settings[key] }] : [],
      };
    }

    if (/SELECT MAX\(sent_at\) as last_sent_at\s+FROM reminder_log/i.test(sql)) {
      const lendingId = values[0];
      const matching = this.logs
        .filter((l) => l.lending_id === lendingId && (l.status === 'sent' || l.status === 'delivered'))
        .map((l) => l.sent_at);
      return {
        values: [{ last_sent_at: matching.length ? Math.max(...matching) : null }],
      };
    }

    if (/SELECT MAX\(last_sent_at\) as last_sent_at\s+FROM reminder_rules/i.test(sql)) {
      const lendingId = values[0];
      const matching = this.rules
        .filter((r) => r.lending_id === lendingId && r.last_sent_at != null)
        .map((r) => Number(r.last_sent_at));
      return {
        values: [{ last_sent_at: matching.length ? Math.max(...matching) : null }],
      };
    }

    if (/FROM reminder_log rl\s+JOIN lendings l ON rl\.lending_id = l\.id/i.test(sql)) {
      const borrowerId = values[0];
      const lendingIds = new Set(
        this.lendings.filter((l) => l.borrower_id === borrowerId).map((l) => l.id)
      );
      const matching = this.logs
        .filter((l) => lendingIds.has(l.lending_id) && (l.status === 'sent' || l.status === 'delivered'))
        .map((l) => l.sent_at);
      return {
        values: [{ last_sent_at: matching.length ? Math.max(...matching) : null }],
      };
    }

    if (/FROM reminder_rules rr\s+JOIN lendings l ON rr\.lending_id = l\.id/i.test(sql)) {
      const borrowerId = values[0];
      const lendingIds = new Set(
        this.lendings.filter((l) => l.borrower_id === borrowerId).map((l) => l.id)
      );
      const matching = this.rules
        .filter((r) => lendingIds.has(r.lending_id) && r.last_sent_at != null)
        .map((r) => Number(r.last_sent_at));
      return {
        values: [{ last_sent_at: matching.length ? Math.max(...matching) : null }],
      };
    }

    if (/SELECT \* FROM reminder_rules WHERE lending_id = \?/i.test(sql)) {
      const found = this.rules.find((r) => r.lending_id === values[0]);
      return { values: found ? [found] : [] };
    }

    if (/SELECT \* FROM reminder_rules/i.test(sql)) {
      return { values: [...this.rules] };
    }

    if (/JOIN reminder_rules rr ON l\.id = rr\.lending_id/i.test(sql)) {
      const rows = this.lendings
        .filter((l) => l.type === 'lent' && l.status !== 'settled')
        .flatMap((l) => {
          const rr = this.rules.find((r) => r.lending_id === l.id);
          if (!rr) return [];
          const b = this.borrowers.find((br) => br.id === l.borrower_id);
          const totalPaid = this.payments
            .filter((p) => p.lending_id === l.id)
            .reduce((acc, p) => acc + p.amount, 0);
          return [
            {
              ...l,
              borrower_name: b?.name || null,
              borrower_phone: b?.phone || null,
              borrower_email: b?.email || null,
              total_paid: totalPaid,
              remaining_amount: l.amount - totalPaid,
              rule_id: rr.id,
              enabled: rr.enabled,
              weekday: rr.weekday,
              time_hhmm: rr.time_hhmm,
              last_sent_at: rr.last_sent_at,
              consent_confirmed: rr.consent_confirmed,
              template: rr.template || null,
            },
          ];
        });
      return { values: rows };
    }

    return { values: [] };
  }

  asConn(): SQLiteDBConnection {
    return this as unknown as SQLiteDBConnection;
  }
}

async function runSuite() {
  console.log('====================================================');
  console.log('SPENDSENSE v2 - STAGE 1 SUSPECT 2 REMINDER SWEEP TESTS');
  console.log('====================================================\n');

  const rootDir = path.resolve(__dirname, '../../../..');
  const reminderWorkerPath = path.join(
    rootDir,
    'android/app/src/main/java/com/spendsense/app/plugins/reminders/ReminderWorker.kt'
  );
  const bootReceiverPath = path.join(
    rootDir,
    'android/app/src/main/java/com/spendsense/app/plugins/reminders/BootReceiver.kt'
  );

  // ==========================================================================
  // 1. API 34+ NO-FOREGROUND & BOOTRECEIVER CONTRACT
  // ==========================================================================
  console.log('[1/4] Auditing ReminderWorker.kt & BootReceiver.kt (API 34+ safety)...');

function stripKotlinComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
}

  test('ReminderWorker.kt & BootReceiver.kt contain NO foreground service / expedited calls', () => {
    const workerSrc = stripKotlinComments(fs.readFileSync(reminderWorkerPath, 'utf8'));
    const receiverSrc = stripKotlinComments(fs.readFileSync(bootReceiverPath, 'utf8'));

    const forbiddenTokens = [
      'setForeground',
      'setForegroundAsync',
      'getForegroundInfo',
      'getForegroundInfoAsync',
      'ForegroundInfo',
      'startForeground',
      'setExpedited',
    ];

    for (const token of forbiddenTokens) {
      assert.strictEqual(
        workerSrc.includes(token),
        false,
        `ReminderWorker.kt must NOT reference ${token} on API 34+ without FOREGROUND_SERVICE`
      );
      assert.strictEqual(
        receiverSrc.includes(token),
        false,
        `BootReceiver.kt must NOT reference ${token} on API 34+ without FOREGROUND_SERVICE`
      );
    }

    assert.match(workerSrc, /:\s*Worker\(context,\s*workerParams\)/);
    assert.match(workerSrc, /override fun doWork\(\):\s*Result/);
  });

  test('BootReceiver.kt handles BOOT_COMPLETED, QUICKBOOT_POWERON, and MY_PACKAGE_REPLACED', () => {
    const receiverSrc = fs.readFileSync(bootReceiverPath, 'utf8');

    assert.match(receiverSrc, /Intent\.ACTION_BOOT_COMPLETED/);
    assert.match(receiverSrc, /android\.intent\.action\.QUICKBOOT_POWERON/);
    assert.match(receiverSrc, /Intent\.ACTION_MY_PACKAGE_REPLACED/);
    assert.match(receiverSrc, /@JvmStatic\s+fun schedulePeriodicWork\(context:\s*Context\)/);
    assert.match(
      receiverSrc,
      /ExistingPeriodicWorkPolicy\.(KEEP|UPDATE)/,
      'Must use ExistingPeriodicWorkPolicy.KEEP or UPDATE'
    );
  });

  test('ReminderWorker.kt + ReminderPolicyLogic.kt implement parity quiet-hours & 7-day cooldown helpers', () => {
    const workerSrc = fs.readFileSync(reminderWorkerPath, 'utf8');
    const logicPath = path.resolve(
      __dirname,
      '../../../../android/app/src/main/java/com/spendsense/app/logic/ReminderPolicyLogic.kt'
    );
    const logicSrc = fs.readFileSync(logicPath, 'utf8');

    assert.match(workerSrc, /fun isQuietHours\(/);
    assert.match(workerSrc, /fun isCooldownActive\(/);
    assert.match(workerSrc, /fun canSendReminder\(/);
    assert.match(workerSrc, /ReminderPolicyLogic\.isQuietHours/);
    assert.match(logicSrc, /startMinutes\s*>\s*endMinutes/);
    assert.match(logicSrc, /currentMinutes\s*>=\s*startMinutes\s*\|\|\s*currentMinutes\s*<\s*endMinutes/);
    assert.match(logicSrc, /currentMinutes\s*>=\s*startMinutes\s*&&\s*currentMinutes\s*<\s*endMinutes/);
    assert.match(logicSrc, /SEVEN_DAYS_MS/);
  });

  // ==========================================================================
  // 2. WRAP-AROUND & CUSTOM QUIET HOURS
  // ==========================================================================
  console.log('\n[2/4] Testing Wrap-Around Quiet Hours & Boundary Timestamps...');

  test('Default quiet hours (21:00 to 09:00) enforce exact millisecond boundaries', () => {
    const beforeStart = new Date(2026, 10, 23, 20, 59, 59, 999);
    const atStart = new Date(2026, 10, 23, 21, 0, 0, 0);
    const midnight = new Date(2026, 10, 24, 0, 0, 0, 0);
    const beforeEnd = new Date(2026, 10, 24, 8, 59, 59, 999);
    const atEnd = new Date(2026, 10, 24, 9, 0, 0, 0);

    assert.strictEqual(isQuietHours(beforeStart), false);
    assert.strictEqual(isQuietHours(beforeStart.getTime()), false);
    assert.strictEqual(isQuietHours(atStart), true);
    assert.strictEqual(isQuietHours(atStart.getTime()), true);
    assert.strictEqual(isQuietHours(midnight), true);
    assert.strictEqual(isQuietHours(midnight.getTime()), true);
    assert.strictEqual(isQuietHours(beforeEnd), true);
    assert.strictEqual(isQuietHours(beforeEnd.getTime()), true);
    assert.strictEqual(isQuietHours(atEnd), false);
    assert.strictEqual(isQuietHours(atEnd.getTime()), false);
  });

  test('Custom wrap-around quiet hours (22:00 to 08:00) work with numbers, strings, and objects', () => {
    assert.strictEqual(isQuietHours('21:59', 22, 8), false);
    assert.strictEqual(isQuietHours('22:00', 22, 8), true);
    assert.strictEqual(isQuietHours('00:00', 22, 8), true);
    assert.strictEqual(isQuietHours('07:59', 22, 8), true);
    assert.strictEqual(isQuietHours('08:00', 22, 8), false);

    assert.strictEqual(isQuietHours('21:59', '22:00', '08:00'), false);
    assert.strictEqual(isQuietHours('22:00', '22:00', '08:00'), true);
    assert.strictEqual(isQuietHours('08:00', '22:00', '08:00'), false);

    const ts2200 = new Date(2026, 10, 23, 22, 0, 0, 0).getTime();
    const ts0759 = new Date(2026, 10, 24, 7, 59, 59, 999).getTime();
    const ts0800 = new Date(2026, 10, 24, 8, 0, 0, 0).getTime();
    assert.strictEqual(isQuietHours(ts2200, { startHour: 22, endHour: 8 }), true);
    assert.strictEqual(isQuietHours(ts0759, { startHour: 22, endHour: 8 }), true);
    assert.strictEqual(isQuietHours(ts0800, { startHour: 22, endHour: 8 }), false);
  });

  test('Custom minute-precision wrap-around (22:30 to 07:45) and same-day (01:00 to 06:00) ranges', () => {
    const wrapRange = { start: '22:30', end: '07:45' };
    assert.strictEqual(isQuietHours('22:29', wrapRange), false);
    assert.strictEqual(isQuietHours('22:30', wrapRange), true);
    assert.strictEqual(isQuietHours('07:44', wrapRange), true);
    assert.strictEqual(isQuietHours('07:45', wrapRange), false);

    const sameDayRange = { startHour: 1, endHour: 6 };
    assert.strictEqual(isQuietHours('00:59', sameDayRange), false);
    assert.strictEqual(isQuietHours('01:00', sameDayRange), true);
    assert.strictEqual(isQuietHours('03:30', sameDayRange), true);
    assert.strictEqual(isQuietHours('05:59', sameDayRange), true);
    assert.strictEqual(isQuietHours('06:00', sameDayRange), false);
    assert.strictEqual(isQuietHours('14:00', sameDayRange), false);

    // Zero-length range disables quiet hours
    assert.strictEqual(isQuietHours('22:00', { startHour: 9, endHour: 9 }), false);
    // Invalid inputs fail safe
    assert.strictEqual(isQuietHours(new Date(NaN)), false);
    assert.strictEqual(isQuietHours('invalid-time'), false);
  });

  // ==========================================================================
  // 3. 7-DAY COOLDOWN PER LENDING & PER BORROWER
  // ==========================================================================
  console.log('\n[3/4] Testing 7-Day Cooldown Per Lending & Per Borrower...');

  test('Cooldown boundary timestamps and clock-skew guard behave accurately', () => {
    const now = new Date(2026, 10, 23, 14, 0, 0).getTime();
    assert.strictEqual(isCooldownActive(now - (SEVEN_DAYS_MS - 1), now), true);
    assert.strictEqual(isCooldownActive(now - SEVEN_DAYS_MS, now), false);
    assert.strictEqual(isCooldownActive(now - (SEVEN_DAYS_MS + 1), now), false);

    assert.strictEqual(getCooldownRemainingDays(now - (SEVEN_DAYS_MS - 1), now), 1);
    assert.strictEqual(getCooldownRemainingDays(now - SEVEN_DAYS_MS, now), 0);
    // Future timestamp clock-skew must cap remaining days at 7
    assert.strictEqual(getCooldownRemainingDays(now + 60_000, now), 7);
  });

  test('sendReminder enforces borrower-wide 7-day cooldown across separate lendings', async () => {
    resetReminderTablesCache();
    const mock = new MockReminderSQLiteConnection({
      precreateReminderTables: true,
      precreateIndexes: true,
    });
    const now = new Date(2026, 10, 23, 14, 0, 0); // Monday 14:00 (daytime)
    const threeDaysAgo = now.getTime() - 3 * DAY_MS;

    mock.borrowers.push({ id: 'bor_1', name: 'Amit', phone: '9876543210' });
    mock.lendings.push(
      {
        id: 'lend_1',
        borrower_id: 'bor_1',
        amount: 5000,
        type: 'lent',
        due_date: null,
        status: 'pending',
        note: 'Dinner',
        created_at: threeDaysAgo - DAY_MS,
        updated_at: threeDaysAgo,
      },
      {
        id: 'lend_2',
        borrower_id: 'bor_1',
        amount: 3000,
        type: 'lent',
        due_date: null,
        status: 'pending',
        note: 'Cab',
        created_at: threeDaysAgo - DAY_MS,
        updated_at: threeDaysAgo,
      }
    );
    mock.logs.push({
      id: 'log_1',
      lending_id: 'lend_1',
      sent_at: threeDaysAgo,
      status: 'sent',
      message: 'First nudge',
    });

    const cooldown = await checkBorrowerCooldown('bor_1', mock.asConn(), now.getTime());
    assert.strictEqual(cooldown.inCooldown, true);
    assert.strictEqual(cooldown.daysRemaining, 4);

    // Attempt to send on lend_2 whose own rule.last_sent_at is null -> MUST be blocked!
    const rule2: ReminderRule = {
      id: 'rule_2',
      lending_id: 'lend_2',
      enabled: 1,
      weekday: 1,
      time_hhmm: '10:00',
      last_sent_at: null,
      consent_confirmed: 1,
    };
    const lending2: LendingWithDetails = {
      ...mock.lendings[1],
      type: 'lent',
      status: 'pending',
      borrower_name: 'Amit',
      borrower_phone: '9876543210',
      total_paid: 0,
      remaining_amount: 3000,
    };

    const resBlocked = await sendReminder({
      lending: lending2,
      rule: rule2,
      db: mock.asConn(),
      now,
    });
    assert.strictEqual(resBlocked.success, false);
    assert.match(resBlocked.error || '', /cooldown/i);

    // Failed logs should NOT trigger lending cooldown
    mock.logs = [
      {
        id: 'log_failed',
        lending_id: 'lend_2',
        sent_at: threeDaysAgo,
        status: 'failed',
        message: 'Failed attempt',
      },
    ];
    const lendCooldownAfterFail = await checkLendingCooldown('lend_2', mock.asConn(), now.getTime());
    assert.strictEqual(lendCooldownAfterFail.inCooldown, false);

    // After 7 full days, sending succeeds
    const afterSevenDays = new Date(threeDaysAgo + SEVEN_DAYS_MS);
    // Ensure daytime (14:00)
    const dayAfterSeven = new Date(
      afterSevenDays.getFullYear(),
      afterSevenDays.getMonth(),
      afterSevenDays.getDate(),
      14,
      0,
      0
    );
    const resAllowed = await sendReminder({
      lending: lending2,
      rule: rule2,
      db: mock.asConn(),
      now: dayAfterSeven,
    });
    assert.strictEqual(resAllowed.success, true);
  });

  test('evaluateDueReminders flags once per borrower in same sweep and parses 9:00 vs 10:00 numerically', async () => {
    resetReminderTablesCache();
    const mock = new MockReminderSQLiteConnection({
      precreateReminderTables: true,
      precreateIndexes: true,
    });
    const now = new Date(2026, 10, 23, 10, 0, 0); // Monday 10:00 (ISO weekday 1)

    mock.borrowers.push(
      { id: 'bor_a', name: 'Neha', phone: '9876500001' },
      { id: 'bor_b', name: 'Vikram', phone: '9876500002' }
    );
    mock.lendings.push(
      {
        id: 'lend_a1',
        borrower_id: 'bor_a',
        amount: 1000,
        type: 'lent',
        due_date: null,
        status: 'pending',
        note: 'Loan 1',
        created_at: now.getTime() - DAY_MS,
        updated_at: now.getTime() - DAY_MS,
      },
      {
        id: 'lend_a2',
        borrower_id: 'bor_a',
        amount: 2000,
        type: 'lent',
        due_date: null,
        status: 'pending',
        note: 'Loan 2',
        created_at: now.getTime() - DAY_MS,
        updated_at: now.getTime() - DAY_MS,
      },
      {
        id: 'lend_b1',
        borrower_id: 'bor_b',
        amount: 3000,
        type: 'lent',
        due_date: null,
        status: 'pending',
        note: 'Loan 3',
        created_at: now.getTime() - DAY_MS,
        updated_at: now.getTime() - DAY_MS,
      }
    );
    mock.rules.push(
      {
        id: 'r_a1',
        lending_id: 'lend_a1',
        enabled: 1,
        weekday: 1,
        time_hhmm: '9:00', // Unpadded single-digit hour must still be <= 10:00!
        last_sent_at: null,
        consent_confirmed: 1,
      },
      {
        id: 'r_a2',
        lending_id: 'lend_a2',
        enabled: 1,
        weekday: 1,
        time_hhmm: '09:30',
        last_sent_at: null,
        consent_confirmed: 1,
      },
      {
        id: 'r_b1',
        lending_id: 'lend_b1',
        enabled: 1,
        weekday: 1,
        time_hhmm: '10:00',
        last_sent_at: null,
        consent_confirmed: 1,
      }
    );

    const results = await evaluateDueReminders(now, mock.asConn());
    const byId = Object.fromEntries(results.map((r) => [r.lendingId, r]));

    assert.strictEqual(byId['lend_a1'].actionTaken, 'due');
    assert.strictEqual(byId['lend_a2'].actionTaken, 'skipped');
    assert.match(byId['lend_a2'].reason || '', /cooldown/i);
    assert.strictEqual(byId['lend_b1'].actionTaken, 'due');
    // The sweep never sends on its own, so nothing is logged as sent.
    assert.strictEqual(mock.logs.length, 0);
  });

  test('canSendReminder enforces custom quietHours and borrowerLastSentAt', () => {
    const rule: ReminderRule = {
      id: 'rule_custom',
      lending_id: 'lend_custom',
      enabled: 1,
      weekday: 1,
      time_hhmm: '10:00',
      last_sent_at: null,
      consent_confirmed: 1,
    };

    const at2215 = new Date(2026, 10, 23, 22, 15, 0);
    // Default quiet hours (21..09) blocks 22:15; custom 23:00..07:00 allows 22:15
    assert.strictEqual(canSendReminder(rule, at2215).allowed, false);
    assert.strictEqual(
      canSendReminder(rule, at2215, { quietHours: { startHour: 23, endHour: 7 } }).allowed,
      true
    );

    const daytime = new Date(2026, 10, 23, 14, 0, 0);
    const blockedBorrower = canSendReminder(rule, daytime, {
      borrowerLastSentAt: daytime.getTime() - 2 * DAY_MS,
    });
    assert.strictEqual(blockedBorrower.allowed, false);
    assert.match(blockedBorrower.reason || '', /cooldown/i);
  });

  // ==========================================================================
  // 4. ensureReminderTables IDEMPOTENCY & NO NESTED TRANSACTIONS
  // ==========================================================================
  console.log('\n[4/4] Testing ensureReminderTables() Idempotency & No Nested Transactions...');

  test('ensureReminderTables runs inside an open transaction using transaction=false', async () => {
    resetReminderTablesCache();
    const mock = new MockReminderSQLiteConnection({ inTransaction: true });

    await ensureReminderTables(mock.asConn());

    assert.strictEqual(mock.tables.has('reminder_rules'), true);
    assert.strictEqual(mock.tables.has('reminder_log'), true);
    assert.strictEqual(mock.indexes.has('idx_reminder_rules_lending'), true);
    assert.strictEqual(mock.indexes.has('idx_reminder_log_lending'), true);
    assert.strictEqual(mock.indexes.has('idx_reminder_log_sent_at'), true);

    assert.ok(mock.runCalls.length > 0, 'Should run DDL when tables are absent');
    for (const call of mock.runCalls) {
      assert.strictEqual(
        call.transaction,
        false,
        `Every DDL run must pass transaction=false, got ${String(call.transaction)} for ${call.statement}`
      );
    }
  });

  test('ensureReminderTables is idempotent on sequential and concurrent Promise.all calls', async () => {
    resetReminderTablesCache();
    const mock = new MockReminderSQLiteConnection({ inTransaction: true });

    // Concurrent calls (mimics useReminders + getReminderStats Promise.all)
    await Promise.all([
      ensureReminderTables(mock.asConn()),
      ensureReminderTables(mock.asConn()),
      ensureReminderTables(mock.asConn()),
      ensureReminderTables(mock.asConn()),
    ]);

    const firstRunCount = mock.runCalls.length;
    const firstQueryCount = mock.queryCalls.length;
    assert.strictEqual(firstRunCount, 5, 'Should create 2 tables + 3 indexes exactly once');
    assert.strictEqual(firstQueryCount, 1, 'Should inspect sqlite_master once');

    // Subsequent sequential calls hit in-memory ensuredConnections cache (0 DB ops)
    await ensureReminderTables(mock.asConn());
    await ensureReminderTables(mock.asConn());
    assert.strictEqual(mock.runCalls.length, firstRunCount);
    assert.strictEqual(mock.queryCalls.length, firstQueryCount);
  });

  test('ensureReminderTables skips DDL via sqlite_master when schema already exists, and migrates missing template safely', async () => {
    // Case A: tables + indexes + template column already exist
    resetReminderTablesCache();
    const existingMock = new MockReminderSQLiteConnection({
      precreateReminderTables: true,
      precreateIndexes: true,
      inTransaction: true,
    });
    await ensureReminderTables(existingMock.asConn());
    assert.strictEqual(
      existingMock.runCalls.length,
      0,
      'Must issue ZERO run() calls when sqlite_master + PRAGMA confirm schema is complete'
    );

    // Case B: legacy reminder_rules table missing template column inside active tx
    resetReminderTablesCache();
    const legacyMock = new MockReminderSQLiteConnection({
      precreateReminderTables: true,
      precreateIndexes: true,
      omitTemplateColumn: true,
      inTransaction: true,
    });
    await ensureReminderTables(legacyMock.asConn());
    assert.strictEqual(legacyMock.runCalls.length, 1);
    assert.match(legacyMock.runCalls[0].statement, /ALTER TABLE reminder_rules ADD COLUMN template/i);
    assert.strictEqual(legacyMock.runCalls[0].transaction, false);
    assert.strictEqual(legacyMock.reminderRuleColumns.includes('template'), true);
  });

  test('CRUD repositories and sendReminder succeed inside an open transaction', async () => {
    resetReminderTablesCache();
    const mock = new MockReminderSQLiteConnection({ inTransaction: true });
    mock.borrowers.push({ id: 'bor_tx', name: 'Kiran', phone: '9876543219' });
    const now = new Date(2026, 10, 23, 14, 0, 0);
    mock.lendings.push({
      id: 'lend_tx',
      borrower_id: 'bor_tx',
      amount: 1500,
      type: 'lent',
      due_date: null,
      status: 'pending',
      note: 'Books',
      created_at: now.getTime() - DAY_MS,
      updated_at: now.getTime() - DAY_MS,
    });

    const saved = await reminderRulesRepo.save(
      {
        lending_id: 'lend_tx',
        consent_confirmed: 1,
        enabled: 1,
        weekday: 1,
        time_hhmm: '10:00',
      },
      mock.asConn()
    );
    assert.strictEqual(saved.enabled, 1);

    const logEntry = await reminderLogRepo.create(
      {
        lending_id: 'lend_tx',
        sent_at: now.getTime() - 8 * DAY_MS,
        status: 'sent',
        message: 'Old reminder',
      },
      mock.asConn()
    );
    assert.strictEqual(logEntry.lending_id, 'lend_tx');

    const sent = await sendReminder({
      lending: {
        ...mock.lendings[0],
        type: 'lent',
        status: 'pending',
        borrower_name: 'Kiran',
        borrower_phone: '9876543219',
        total_paid: 0,
        remaining_amount: 1500,
      },
      rule: saved,
      db: mock.asConn(),
      now,
    });
    assert.strictEqual(sent.success, true);

    for (const call of mock.runCalls) {
      assert.strictEqual(call.transaction, false);
    }
  });

  await Promise.all(pendingPromises);

  console.log('\n====================================================');
  console.log(`REMINDER SWEEP TESTS COMPLETE: ${passedTests}/${totalTests} PASSED`);
  console.log('====================================================\n');
}

runSuite();
