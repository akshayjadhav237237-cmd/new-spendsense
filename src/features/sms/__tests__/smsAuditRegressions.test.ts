/**
 * Regression tests for the SMS money and privacy audit. Runs the real parser, repositories
 * and sync code against the in-memory database.
 */

import fs from 'fs';
import path from 'path';
import assert from 'node:assert/strict';
import * as patterns from '../parser/patterns';
import * as parser from '../parser/smsParser';
import {
  getDb,
  runInTransaction,
  expensesRepo,
  lendingsRepo,
  paymentsRepo,
  borrowersRepo,
  settingsRepo,
  accountsRepo,
  categoriesRepo,
} from '../../../db';
import { smsInboxRepo, SCANNED_MARKER } from '../smsInboxRepo';
import {
  importPastedSms,
  normalizeQueuedMetadataItem,
  sanitizeQueuedMetadataForStorage,
  syncNativeSms,
  type SmsSyncDependencies,
} from '../smsQueueSync';
import { currencyCodeForSymbol, foreignCurrencyOf } from '../foreignCurrency';
import { autoRepaymentTarget } from '../repaymentMatch';
import { PERMISSION_RATIONALES } from '../../../core/permissions/permissionHelper';
import type { RawSmsMessage } from '../parser/types';

const { parseSms } = parser;
const root = process.cwd();
let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    passed++;
    console.log(`PASS ${name}`);
  } catch (err) {
    failed++;
    console.log(`FAIL ${name}\n     ${err instanceof Error ? err.message : String(err)}`);
  }
}

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
const MIN = 60_000;

// ---------------------------------------------------------------- phone simulator
let queue: Array<Record<string, unknown>> = [];
let inbox: RawSmsMessage[] = [];
let pageCalls = 0;
let nextId = 0;

const deps: SmsSyncDependencies = {
  bridge: {
    isNativeAvailable: () => true,
    checkReadPermission: async () => true,
    getPendingQueue: async () => queue,
    ackPendingQueue: async (ids) => {
      const before = queue.length;
      queue = queue.filter((q) => !ids.includes(String(q.queue_id)));
      return { removed: before - queue.length, remaining: queue.length };
    },
    getInboxMessages: async (since, limit = 200, before = Infinity) => {
      pageCalls++;
      return inbox
        .filter((m) => Number(m.date) >= since && Number(m.date) <= before)
        .sort((a, b) => Number(b.date) - Number(a.date))
        .slice(0, limit);
    },
  },
  smsInboxRepo,
  expensesRepo: expensesRepo as unknown as SmsSyncDependencies['expensesRepo'],
  accountsRepo,
  categoriesRepo,
  settingsRepo,
  lendingsRepo,
  paymentsRepo,
  runInTransaction,
  emitDataChange: () => {},
};

/** One SMS as the phone sees it: through the receiver (which knows the sent time) and in the inbox. */
function receive(
  sender: string,
  body: string,
  sentAt: number,
  opts: { arrivedAt?: number; viaQueue?: boolean; dateSent?: boolean } = {}
): void {
  const arrivedAt = opts.arrivedAt ?? sentAt;
  if (opts.viaQueue !== false) {
    const p = parseSms({ sender, body, date: sentAt });
    if (!p.isIgnored) {
      queue.push(
        sanitizeQueuedMetadataForStorage({
          queue_id: `q${nextId++}`,
          hash: p.hash,
          sender: p.sender,
          amount: p.amount,
          direction: p.direction,
          merchant: p.merchant,
          last4: p.accountLast4 || '',
          timestamp: p.date,
          category: p.categoryHint,
          referenceNumber: p.referenceNumber || undefined,
          received_at: arrivedAt,
          currency: p.currency || undefined,
          needs_review: p.needsReview,
        })
      );
    }
  }
  inbox.push({
    id: `m${nextId++}`,
    sender,
    body,
    date: arrivedAt,
    ...(opts.dateSent === false ? {} : { dateSent: sentAt }),
  });
}

async function reset(autoAddSince: number, lastScan: number): Promise<void> {
  queue = [];
  inbox = [];
  pageCalls = 0;
  const db = await getDb();
  for (const table of ['expenses', 'sms_inbox', 'payments', 'lendings', 'borrowers']) {
    await db.run(`DELETE FROM ${table};`);
  }
  await settingsRepo.set('sms_auto_add', '1');
  await settingsRepo.set('sms_auto_add_since', String(autoAddSince));
  await settingsRepo.set('sms_last_scan_ts', String(lastScan));
  await settingsRepo.set('currency_symbol', '₹');
}

const sync = (now: number, forceFullWindow = false) =>
  syncNativeSms(deps, { serializeGlobal: false, nowMs: now, forceFullWindow });
async function rows(): Promise<Array<Record<string, any>>> {
  return ((await (await getDb()).query('SELECT * FROM sms_inbox ORDER BY parsed_at;')).values || []) as any[];
}
async function expenseAmounts(): Promise<number[]> {
  const res = await (await getDb()).query('SELECT amount FROM expenses ORDER BY date;');
  return (res.values || []).map((e: any) => e.amount);
}
async function addExpense(amount: number, date: number, note: string): Promise<void> {
  const account = (await accountsRepo.getAll())[0];
  const category = (await categoriesRepo.getAll())[0];
  await expensesRepo.create({
    account_id: account.id,
    category_id: category.id,
    amount,
    note,
    date,
    payment_mode: 'upi',
  });
}

const SWIGGY_VPA = 'Rs.300.00 debited from A/c XX1234 to VPA swiggy@icici on 22-12-26 Ref 635512345690';
const CARD = 'Spent Rs.500 On HDFC Bank Card 1234 At SWIGGY On 2026-12-22:16:30:15 Not You? Call 18002586161';

async function main(): Promise<void> {
  // -------------------------------------------------------------- parser
  await test('Realistic bank, UPI, card and wallet messages (shared with the Kotlin test)', () => {
    const file = path.join(root, 'android/app/src/test/resources/sms_cases.tsv');
    const cases = fs.readFileSync(file, 'utf8').split(/\r?\n/).slice(1).filter(Boolean);
    assert.ok(cases.length >= 60, `only ${cases.length} cases`);
    const problems: string[] = [];
    for (const line of cases) {
      const [name, sender, expected, amount, merchant, certainty, body] = line.split('\t');
      const r = parseSms({ sender, body: body.replace(/\\n/g, '\n'), date: at(22, 17) });
      const direction = r.isIgnored ? 'ignored' : r.direction;
      const got = r.needsReview
        ? 'review'
        : r.currency && r.currency !== 'INR'
          ? 'foreign'
          : r.direction === 'debit'
            ? 'auto'
            : 'clear';
      const ok =
        direction === expected &&
        (expected === 'ignored' ||
          (r.amount === Number(amount) && (merchant === '*' || r.merchant === merchant) && got === certainty));
      if (!ok) problems.push(`${name}: got ${direction} ${r.amount} ${r.merchant} ${got}`);
    }
    assert.deepEqual(problems, []);
    console.log(`     ${cases.length} messages`);
  });

  await test('The Kotlin parser has the same patterns', () => {
    const kotlin = fs.readFileSync(
      path.join(root, 'android/app/src/main/java/com/spendsense/app/logic/SmsParsingLogic.kt'),
      'utf8'
    );
    const missing: string[] = [];
    let count = 0;
    for (const [name, value] of Object.entries({ ...patterns, ...parser })) {
      if (!/_(?:REGEX|PATTERNS)$/.test(name)) continue;
      for (const re of (Array.isArray(value) ? value : [value]) as RegExp[]) {
        if (!(re instanceof RegExp)) continue;
        count++;
        if (!kotlin.includes(`"""${re.source.replace(/\\\//g, '/')}"""`)) missing.push(`${name}: ${re.source.slice(0, 80)}`);
      }
    }
    assert.ok(count > 40, `only ${count} patterns compared`);
    assert.deepEqual(missing, []);
  });

  await test('Messages from phone numbers are never read as bank messages', () => {
    const body = 'Rs 500 debited from A/c XX1234 to SWIGGY. Ref 635512345698';
    for (const sender of ['+919876543210', '9876543210', '919876543210', '+91 98765 43210']) {
      assert.equal(parseSms({ sender, body, date: at(22, 9) }).isIgnored, true, sender);
    }
    assert.equal(parseSms({ sender: 'VM-HDFCBK', body, date: at(22, 9) }).isIgnored, false);
  });

  // -------------------------------------------------------------- sync
  await test('A message delivered 40 minutes late is counted once', async () => {
    await reset(at(20, 9), at(22, 9));
    receive('VM-HDFCBK', CARD, at(22, 16, 30), { arrivedAt: at(22, 17, 10) });
    await sync(at(22, 18));
    assert.deepEqual(await expenseAmounts(), [500]);
    assert.equal((await rows()).length, 1);
  });

  await test('Late, dated without a time, and the inbox has no sent time: never added twice', async () => {
    await reset(at(20, 9), at(22, 9));
    const body = 'Rs.20 debited from A/c XX1234 on 22-12-26 to METRO';
    receive('VM-HDFCBK', body, at(22, 10), { arrivedAt: at(22, 13), dateSent: false });
    await sync(at(22, 18));
    assert.deepEqual(await expenseAmounts(), [20]);
  });

  await test('Auto-add respects the moment it was switched on', async () => {
    await reset(at(22, 15), at(22, 7));
    receive('VM-HDFCBK', SWIGGY_VPA, at(22, 17));
    await sync(at(22, 18));
    assert.deepEqual(await expenseAmounts(), [300], 'received after');

    for (const viaQueue of [true, false]) {
      await reset(at(22, 9), at(22, 7));
      receive('VM-HDFCBK', SWIGGY_VPA, at(22, 8), { viaQueue });
      await sync(at(22, 18));
      assert.deepEqual(await expenseAmounts(), [], 'received before');
      assert.equal((await rows())[0].status, 'pending');
    }
  });

  await test('Queue items from an older version wait for review', async () => {
    await reset(at(1, 9), at(22, 7));
    queue.push({ queue_id: 'old', hash: 'sms_old', sender: 'VM-HDFCBK', amount: 75, direction: 'debit', timestamp: at(22, 8) });
    await sync(at(22, 18));
    assert.deepEqual(await expenseAmounts(), []);
    assert.equal((await rows())[0].status, 'pending');
  });

  await test('Three purchases with "Reference:" are three expenses', async () => {
    await reset(at(1, 9), at(9, 9));
    for (const d of [10, 15, 20]) {
      receive('VM-HDFCBK', `Rs.120 debited from A/c XX1234 on ${d}-12-26 to SWIGGY. Reference: 635512${d}5680`, at(d, 13));
      receive('VM-HDFCBK', `Rs.80 debited from A/c XX1234 on ${d}-12-26 to CHAI. Reference number not available`, at(d, 14));
    }
    await sync(at(22, 18));
    assert.deepEqual((await expenseAmounts()).sort(), [120, 120, 120, 80, 80, 80]);
    assert.equal(parseSms({ sender: 'VM-HDFCBK', body: 'Rs.80 debited from A/c XX1234 to CHAI. Ref number unavailable' }).referenceNumber, null);
  });

  await test('The same reference months apart is not the same payment', async () => {
    await reset(at(1, 9), at(1, 9));
    const p = parseSms({ sender: 'VM-HDFCBK', body: 'Rs.99 debited from A/c XX1234 to GYM. Ref 635512345600', date: at(2, 9) });
    await smsInboxRepo.insert(p, 'approved');
    const find = (date: number) =>
      smsInboxRepo.findDuplicate({ ...p, id: 'x', hash: 'x', legacyHash: undefined, sender: 'JD-HDFCBK', date, hasRawBody: true });
    assert.ok(await find(at(4, 9)));
    assert.equal(await find(at(12, 9)), null);
  });

  await test('Two identical payments on one day are both kept', async () => {
    await reset(at(1, 9), at(9, 9));
    const body = 'Rs.20 debited from A/c XX1234 on 22-12-26 to METRO';
    receive('VM-HDFCBK', body, at(22, 9));
    receive('VM-HDFCBK', body, at(22, 19));
    await sync(at(22, 20));
    assert.deepEqual(await expenseAmounts(), [20, 20]);
  });

  await test('A mandate notice adds nothing; the charge adds one expense', async () => {
    await reset(at(1, 9), at(9, 9));
    receive('VM-HDFCBK', 'E-Mandate! Rs.649.00 will be deducted on 25/12/26 For Netflix mandate UMN 1234567890@hdfc. Maintain Balance -HDFC Bank', at(22, 9));
    receive('VM-HDFCBK', 'Rs.649.00 spent on HDFC Bank Card 1234 at NETFLIX on 25-12-26.', at(25, 9));
    await sync(at(25, 20));
    assert.deepEqual(await expenseAmounts(), [649]);
  });

  await test('Money coming in and foreign currency are never auto-added as expenses', async () => {
    await reset(at(1, 9), at(9, 9));
    receive('VM-HDFCBK', 'Payment of Rs 5000 received on your HDFC Bank Credit Card ending 1234 on 21-12-26. Thank you.', at(21, 14));
    receive('VM-HDFCBK', 'Refund of Rs.499 for your purchase at AMAZON credited to HDFC Bank Card 1234 on 21-12-26', at(21, 15));
    receive('VM-ICICIB', 'USD 45.00 spent on ICICI Bank Card XX1234 on 21-Dec-26 at OPENAI. Avl Lmt: INR 85,000', at(21, 16));
    await sync(at(22, 20));
    assert.deepEqual(await expenseAmounts(), []);
    const foreign = (await rows()).find((r) => r.amount === 45)!;
    assert.equal(foreign.status, 'pending');
    assert.deepEqual(foreignCurrencyOf(foreign as any), { code: 'USD', payee: 'OPENAI' });
  });

  await test('With dollars as the app currency, a rupee message is the foreign one', async () => {
    assert.equal(currencyCodeForSymbol('$'), 'USD');
    assert.equal(currencyCodeForSymbol(null), 'INR');
    await reset(at(1, 9), at(9, 9));
    await settingsRepo.set('currency_symbol', '$');
    receive('VM-HDFCBK', SWIGGY_VPA, at(22, 17));
    await sync(at(22, 18));
    await settingsRepo.set('currency_symbol', '₹');
    assert.deepEqual(await expenseAmounts(), []);
  });

  await test('Rescan after restoring a backup does not add expenses again', async () => {
    await reset(at(1, 9), at(9, 9));
    receive('VM-HDFCBK', SWIGGY_VPA.replace('22-12', '20-12'), at(20, 17));
    await sync(at(21, 8));
    assert.deepEqual(await expenseAmounts(), [300]);
    await (await getDb()).run('DELETE FROM sms_inbox;'); // backups have no SMS list
    await sync(at(22, 9), true);
    assert.deepEqual(await expenseAmounts(), [300]);
    assert.equal((await smsInboxRepo.getPending()).length, 0, 'and it is not offered again');
  });

  await test('An expense typed by hand is not added again', async () => {
    await reset(at(1, 9), at(9, 9));
    await addExpense(300, at(22, 16, 30), 'dinner');
    receive('VM-HDFCBK', SWIGGY_VPA, at(22, 17));
    await sync(at(22, 18));
    assert.deepEqual(await expenseAmounts(), [300]);
    const [row] = await rows();
    assert.equal(row.status, 'pending');
    assert.deepEqual(await smsInboxRepo.getPossibleDuplicateIds(), [row.id]);
  });

  await test('The bank and the payment app both text: one expense, one to review', async () => {
    await reset(at(1, 9), at(9, 9));
    receive('VM-HDFCBK', 'Rs.450.00 debited from A/c XX1234 to VPA q123@ybl on 22-12-26', at(22, 17));
    receive('VK-PHONEPE', 'Paid Rs. 450 to SHARMA STORES via PhonePe from HDFC Bank A/c XX1234. UTR: 635512345695.', at(22, 17, 1));
    await sync(at(22, 18));
    assert.deepEqual(await expenseAmounts(), [450]);
    assert.equal((await smsInboxRepo.getPossibleDuplicateIds()).length, 1);
  });

  await test('More than 200 new messages are all read, in bounded pages', async () => {
    await reset(at(22, 1), at(9, 9));
    for (let i = 0; i < 450; i++) {
      receive('VM-HDFCBK', `Rs.${100 + i} debited from A/c XX1234 on 15-12-26 to SHOP${i}. UPI Ref 6355${10000000 + i}`, at(15, 0) + Math.floor(i / 3) * MIN, { viaQueue: false });
    }
    const res = await sync(at(22, 20));
    assert.equal(res.inserted, 450);
    assert.ok(pageCalls <= 4, `${pageCalls} pages`);
    assert.equal((await sync(at(22, 21))).inserted, 0);
  });

  await test('Rows saved by an older version are recognised', async () => {
    await reset(at(1, 9), at(9, 9));
    const p = parseSms({ sender: 'VM-HDFCBK', body: CARD, date: at(22, 16, 31) });
    await smsInboxRepo.insert({ ...p, id: p.legacyHash!, hash: p.legacyHash! }, 'approved');
    receive('VM-HDFCBK', CARD, at(22, 16, 31), { viaQueue: false });
    await sync(at(22, 18));
    assert.equal((await rows()).length, 1);
  });

  // -------------------------------------------------------------- repayments
  await test('Repayments need the whole name', async () => {
    const cases: Array<[string, string, boolean]> = [
      ['Ravi', 'RAVINDRA TRADERS', false],
      ['Raj', 'RAJESH KUMAR', false],
      ['Ram', 'SHREE RAMESH', false],
      ['Ravi Kumar', 'RAVI SHARMA', false],
      ['Ravi', 'RAVI TRADERS', false],
      ['Ravi', 'RAVI KUMAR', true],
      ['Ravi Kumar', 'RAVI', true],
      ['Ravi Kumar', 'Mr RAVI K', true],
      ['Ravi Kumar', 'ravi.kumar12@okaxis', true],
      ['Ravi Kumar', 'KUMAR RAVI', true],
    ];
    for (const [person, payer, expected] of cases) {
      const loan: any = { id: 'l', borrower_id: 'b', borrower_name: person, amount: 2000, type: 'lent', created_at: 1 };
      assert.equal(Boolean(autoRepaymentTarget({ amount: 500, merchant: payer }, [loan])), expected, `${person} / ${payer}`);
    }
  });

  await test('A repayment is recorded once, also after a restore', async () => {
    await reset(at(1, 9), at(9, 9));
    const b = await borrowersRepo.create({ name: 'Ravi Kumar' } as any);
    await lendingsRepo.create({ borrower_id: b.id, amount: 2000, type: 'lent' } as any);
    receive('VM-ICICIB', 'Rs 500.00 credited to your A/c XX1234 on 21-Dec-26 from RAVI KUMAR. UPI Ref 635512345678', at(21, 14));
    const count = async () => (await (await getDb()).query('SELECT amount FROM payments;')).values!.length;
    assert.equal((await sync(at(22, 9))).autoRepaid, 1);
    await (await getDb()).run('DELETE FROM sms_inbox;');
    await sync(at(22, 10), true);
    assert.equal(await count(), 1);
  });

  // -------------------------------------------------------------- privacy
  await test('The text of a message is never stored', async () => {
    await reset(at(1, 9), at(9, 9));
    receive('VM-HDFCBK', SWIGGY_VPA, at(22, 17));
    receive('VM-HDFCBK', 'Rs.75.00 debited from A/c XX1234 to VPA tea@ybl on 22-12-26', at(22, 12), { viaQueue: false });
    await importPastedSms(deps, 'Rs 81 debited from A/c XX1234 on 22-12-26 to CHAI POINT', at(22, 18));
    await sync(at(22, 18));
    const all = await rows();
    assert.equal(all.length, 3);
    for (const r of all) assert.ok(r.raw_body === null || r.raw_body === SCANNED_MARKER, String(r.raw_body));
    assert.ok(!JSON.stringify(all).includes('debited from'));
    const kept = sanitizeQueuedMetadataForStorage({ body: 'x', text: 'y', received_at: 5, currency: 'USD', needs_review: false });
    assert.deepEqual(Object.keys(kept).filter((k) => ['body', 'text'].includes(k)), []);
    assert.equal(normalizeQueuedMetadataItem({ ...kept, sender: 'A', amount: 1, direction: 'debit', timestamp: 9 })!.received_at, 5);
  });

  // -------------------------------------------------------------- paste
  await test('A pasted message goes to the review list, once', async () => {
    await reset(at(1, 9), at(9, 9));
    const text = 'Rs.300.00 debited from A/c XX1234 to VPA swiggy@icici on 22-12-26 Ref 635512345690';
    assert.deepEqual(await importPastedSms(deps, 'see you at 5', at(22, 18)), { status: 'not_found' });
    assert.deepEqual(await importPastedSms(deps, '   ', at(22, 18)), { status: 'not_found' });
    assert.deepEqual(await importPastedSms(deps, text, at(22, 18)), { status: 'added' });
    assert.deepEqual(await expenseAmounts(), [], 'never added on its own');
    assert.deepEqual(await importPastedSms(deps, text, at(23, 18)), { status: 'duplicate', reviewed: false });
    const [row] = await rows();
    await smsInboxRepo.updateStatus(row.id, 'approved');
    assert.deepEqual(await importPastedSms(deps, text, at(23, 19)), { status: 'duplicate', reviewed: true });
    await smsInboxRepo.updateStatus(row.id, 'rejected');
    assert.deepEqual(await importPastedSms(deps, text, at(23, 19)), { status: 'added' });
    // The real message arrives through SMS import later
    receive('VM-HDFCBK', text, at(22, 17), { viaQueue: false });
    await sync(at(23, 20));
    assert.equal((await rows()).length, 1);
  });

  await test('The disclosure says what is checked, when, and that auto-add is off', () => {
    const sms = PERMISSION_RATIONALES.sms;
    const text = [sms.description, ...sms.benefits, sms.privacy].join(' ');
    for (const needle of ['on this phone', 'as they arrive', 'app is closed', 'Auto-add is off']) {
      assert.ok(text.includes(needle), needle);
    }
    assert.match(PERMISSION_RATIONALES.microphone.privacy, /Google.*online.*offline/s);
  });

  console.log(`\nTotal ${passed + failed}, passed ${passed}, failed ${failed}`);
  process.exit(failed ? 1 : 0);
}

void main();
