/**
 * SpendSense - Debug Dev Seeder
 * ONLY runs in DEV mode (import.meta.env.DEV guard).
 * Inserts realistic seed data for manual testing & UI verification.
 *
 * ⚠️  EXCLUDED from release builds — never import outside DEV guards.
 */

import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { getDb } from '../db/connection';
import { generateId } from '../db/utils';
import { dataEvents } from '../core/data/dataEvents';
import { saveFileToWebStore } from '../core/files/webStore';

// Valid minimal 1x1 JPEG fallback for headless Node environments without canvas
const FALLBACK_JPEG_BASE64 =
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function blobToBase64Local(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      resolve(res.includes(',') ? res.split(',')[1] : res);
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to encode receipt blob'));
    reader.readAsDataURL(blob);
  });
}

async function buildSeededReceiptJpeg(merchant: string, amount: number, receiptNum: string): Promise<{ blob: Blob; base64: string }> {
  if (typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 480;
      canvas.height = 640;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.strokeStyle = '#D4D4D8';
        ctx.lineWidth = 2;
        ctx.strokeRect(18, 18, canvas.width - 36, canvas.height - 36);
        ctx.fillStyle = '#18181B';
        ctx.font = 'bold 26px sans-serif';
        ctx.fillText(merchant.slice(0, 26), 40, 82);
        ctx.fillStyle = '#52525B';
        ctx.font = '18px sans-serif';
        ctx.fillText(`Receipt #SS-${receiptNum}`, 40, 120);
        ctx.beginPath();
        ctx.moveTo(40, 150);
        ctx.lineTo(canvas.width - 40, 150);
        ctx.stroke();
        ctx.fillStyle = '#27272A';
        ctx.font = '20px sans-serif';
        ctx.fillText('Subtotal', 40, 210);
        ctx.fillText(`INR ${Math.round(amount * 0.95)}`, 320, 210);
        ctx.fillText('GST (5%)', 40, 250);
        ctx.fillText(`INR ${amount - Math.round(amount * 0.95)}`, 320, 250);
        ctx.fillStyle = '#18181B';
        ctx.font = 'bold 24px sans-serif';
        ctx.fillText('Total Paid', 40, 320);
        ctx.fillText(`INR ${amount}`, 320, 320);
        ctx.fillStyle = '#71717A';
        ctx.font = '15px sans-serif';
        ctx.fillText('SpendSense Receipt Copy', 40, 560);
        const blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob null'))), 'image/jpeg', 0.8);
        });
        canvas.width = 0;
        canvas.height = 0;
        const base64 = await blobToBase64Local(blob);
        return { blob, base64 };
      }
    } catch {
      // Fallback to valid static JPEG bytes below
    }
  }
  const bytes = base64ToUint8Array(FALLBACK_JPEG_BASE64);
  return { blob: new Blob([bytes.buffer as ArrayBuffer], { type: 'image/jpeg' }), base64: FALLBACK_JPEG_BASE64 };
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function rand(min: number, max: number) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pickOne<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

/** Returns a Unix timestamp (ms) for a given date string */
function ts(dateStr: string): number {
  return new Date(dateStr).getTime();
}

/** Random timestamp within a calendar month (1-indexed) for year 2026 */
function randMonthTs(year: number, month: number): number {
  const daysInMonth = new Date(year, month, 0).getDate();
  // For November (current month), bound up to day 23
  const maxDay = month === 11 ? Math.min(23, daysInMonth) : daysInMonth;
  const day = rand(1, maxDay);
  const h = rand(7, 22);
  const m = rand(0, 59);
  return new Date(year, month - 1, day, h, m, 0).getTime();
}

export interface SeedResult {
  expenses: number;
  receipts: number;
  borrowers: number;
  lendings: number;
  payments: number;
  goals: number;
  recurring: number;
  subscriptions: number;
  chat: number;
  sms: number;
  budgets: number;
}

// ─── Main Seeder ─────────────────────────────────────────────────────────────

export async function runDevSeed(): Promise<SeedResult | null> {
  if (!import.meta.env.DEV) {
    console.warn('[DevSeeder] Blocked — not in DEV mode.');
    return null;
  }

  const db = await getDb();
  const now = Date.now();

  console.log('[DevSeeder] Starting dev seed...');

  // ── 0. Ensure default account & categories exist ───────────────────────────
  const accRes = await db.query("SELECT id FROM accounts WHERE id = 'acc_cash_default'");
  if (!accRes.values || accRes.values.length === 0) {
    await db.run(
      `INSERT OR IGNORE INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ['acc_cash_default', 'Cash', 'cash', 0, '₹', 1, now, now]
    );
  }

  // Clear prior dev seed records to ensure idempotent exact counts
  await db.run('DELETE FROM receipts');
  await db.run('DELETE FROM expenses');
  await db.run('DELETE FROM payments');
  await db.run('DELETE FROM lendings');
  await db.run('DELETE FROM borrowers');
  await db.run('DELETE FROM goals');
  await db.run('DELETE FROM recurring');
  await db.run('DELETE FROM subscriptions');
  await db.run('DELETE FROM chat');
  await db.run('DELETE FROM sms_inbox');
  await db.run('DELETE FROM category_budgets');

  // Category ID → name map matching seeds.ts defaults
  const CAT_IDS = {
    Food:          'cat_food',
    Transport:     'cat_transport',
    Study:         'cat_study',
    Health:        'cat_health',
    Shopping:      'cat_shopping',
    Entertainment: 'cat_entertainment',
    Utilities:     'cat_utilities', // Bills
    Rent:          'cat_rent',
    Gym:           'cat_gym',
    Coffee:        'cat_coffee',
    Recharge:      'cat_recharge',
    Other:         'cat_other',
  };

  const PAYMENT_MODES = ['upi', 'cash', 'card', 'netbanking'];

  // ── 1. 120 Expenses — Oct / Nov / Dec 2026 (₹50–₹5000) ────────────────────
  const EXPENSE_TEMPLATES: { cat: keyof typeof CAT_IDS; min: number; max: number; notes: string[] }[] = [
    { cat: 'Food',          min: 50,   max: 800,  notes: ['Zomato order', 'Swiggy lunch', 'Restaurant dinner', 'Groceries', 'Snacks', 'Pizza night'] },
    { cat: 'Transport',     min: 50,   max: 600,  notes: ['Uber cab', 'Ola ride', 'Metro card recharge', 'Auto rickshaw', 'Bus ticket', 'Rapido bike'] },
    { cat: 'Shopping',      min: 200,  max: 5000, notes: ['Amazon order', 'Flipkart deal', 'Meesho clothes', 'Myntra shoes', 'Electronics', 'Home decor'] },
    { cat: 'Health',        min: 100,  max: 2000, notes: ['Pharmacy', 'Doctor visit', 'Lab test', 'Vitamins', 'Dental checkup', 'Eye drops'] },
    { cat: 'Entertainment', min: 100,  max: 1500, notes: ['Movie tickets', 'PVR popcorn', 'Concert tickets', 'BookMyShow', 'Game top-up', 'Steam purchase'] },
    { cat: 'Utilities',     min: 200,  max: 2500, notes: ['Electricity bill', 'Water bill', 'Internet bill', 'DTH recharge', 'Gas cylinder bill'] },
    { cat: 'Coffee',        min: 50,   max: 400,  notes: ['Starbucks', 'Café Coffee Day', 'Blue Tokai', 'Chai at tapri', 'Third Wave Coffee'] },
    { cat: 'Recharge',      min: 50,   max: 1000, notes: ['Jio prepaid', 'Airtel 84 day', 'Vi recharge', 'Google Play balance'] },
    { cat: 'Gym',           min: 500,  max: 3000, notes: ['Monthly gym fee', 'Protein powder', 'Yoga class', 'Cult.fit session', 'Fitpass'] },
    { cat: 'Other',         min: 100,  max: 1200, notes: ['Miscellaneous', 'Pet supplies', 'Stationery', 'Gift for friend', 'Donation'] },
  ];

  const months = [10, 11, 12]; // Oct, Nov, Dec 2026
  const seededExpenses: { id: string; note: string; amount: number }[] = [];

  for (let i = 0; i < 120; i++) {
    const tmpl = pickOne(EXPENSE_TEMPLATES);
    const month = months[Math.floor(i / 40)]; // 40 per month
    const amount = rand(tmpl.min, tmpl.max);
    const date = randMonthTs(2026, month);
    const id = generateId('exp');
    const hasNote = i < 40; // Notes on 40 of them
    const noteText = pickOne(tmpl.notes);
    const note = hasNote ? noteText : null;

    await db.run(
      `INSERT INTO expenses
         (id, account_id, category_id, amount, note, date, payment_mode, is_recurring, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      [id, 'acc_cash_default', CAT_IDS[tmpl.cat], amount, note, date, pickOne(PAYMENT_MODES), date, date]
    );
    seededExpenses.push({ id, note: note ?? noteText, amount });
  }

  // ── 2. 20 Receipts on first 20 expenses (real JPEG binary persisted) ──────
  const isNativePlatform = Capacitor.isNativePlatform();
  for (let i = 0; i < 20 && i < seededExpenses.length; i++) {
    const rId = generateId('rec');
    const num = String(i + 1).padStart(3, '0');
    const fileName = `sample_${num}.jpg`;
    const relativePath = `receipts/${fileName}`;
    const exp = seededExpenses[i];
    const { blob, base64 } = await buildSeededReceiptJpeg(exp.note, exp.amount, num);

    await saveFileToWebStore({
      id: fileName,
      name: fileName,
      blob,
      mimeType: 'image/jpeg',
      size: blob.size,
      createdAt: now,
    });

    if (isNativePlatform) {
      try {
        await Filesystem.writeFile({
          path: relativePath,
          data: base64,
          directory: Directory.Data,
          recursive: true,
        });
      } catch (fsErr) {
        console.warn('[DevSeeder] Native receipt file write warning:', fsErr);
      }
    }

    await db.run(
      `INSERT INTO receipts (id, expense_id, file_path, mime_type, file_size, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [rId, exp.id, relativePath, 'image/jpeg', blob.size, now]
    );
  }

  // ── 3. Borrower Profiles (3 profiles) ─────────────────────────────────────
  const borrowerData = [
    { id: generateId('bor'), name: 'Rahul Sharma',   phone: '+91-9876543210' },
    { id: generateId('bor'), name: 'Priya Mehta',    phone: '+91-9823456781' },
    { id: generateId('bor'), name: 'Arjun Kapoor',   phone: '+91-9712345678' },
  ];

  for (const b of borrowerData) {
    await db.run(
      `INSERT INTO borrowers (id, name, phone, email, notes, created_at, updated_at)
       VALUES (?, ?, ?, NULL, NULL, ?, ?)`,
      [b.id, b.name, b.phone, now, now]
    );
  }

  // ── 4. 15 Lendings (5 returned/settled, 5 partial, 5 overdue; mix of lent/borrowed) ──
  const lendingDefs = [
    // ── 5 Fully Returned (status=settled in DB, maps to 'returned' in UI) ──
    { bIdx: 0, amount: 2000,  type: 'lent',     status: 'settled', due: ts('2026-10-15'), note: 'Borrowed for event tickets' },
    { bIdx: 1, amount: 5000,  type: 'lent',     status: 'settled', due: ts('2026-10-20'), note: 'Emergency medical expense' },
    { bIdx: 2, amount: 1500,  type: 'borrowed',  status: 'settled', due: ts('2026-11-01'), note: 'Short-term loan' },
    { bIdx: 0, amount: 800,   type: 'borrowed',  status: 'settled', due: ts('2026-11-05'), note: 'Dinner split' },
    { bIdx: 1, amount: 3200,  type: 'lent',     status: 'settled', due: ts('2026-11-10'), note: 'Birthday gift advance' },
    // ── 5 Partial (status=pending, some payments made) ──
    { bIdx: 2, amount: 4000,  type: 'lent',     status: 'pending', due: ts('2026-12-30'), note: 'Trip contribution' },
    { bIdx: 0, amount: 7500,  type: 'lent',     status: 'pending', due: ts('2026-12-25'), note: 'Laptop purchase help' },
    { bIdx: 1, amount: 2500,  type: 'borrowed',  status: 'pending', due: ts('2026-12-20'), note: 'Shared rent payment' },
    { bIdx: 2, amount: 1200,  type: 'lent',     status: 'pending', due: ts('2026-12-18'), note: 'Books purchase' },
    { bIdx: 0, amount: 3000,  type: 'borrowed',  status: 'pending', due: ts('2026-12-28'), note: 'Concert tickets split' },
    // ── 5 Overdue (status=overdue, past due date, 0 payments made) ──
    { bIdx: 1, amount: 5000,  type: 'lent',     status: 'overdue', due: ts('2026-10-01'), note: 'Old pending return' },
    { bIdx: 2, amount: 1800,  type: 'lent',     status: 'overdue', due: ts('2026-09-15'), note: 'Grocery advance' },
    { bIdx: 0, amount: 9000,  type: 'borrowed',  status: 'overdue', due: ts('2026-09-01'), note: 'Gadget purchase advance' },
    { bIdx: 1, amount: 600,   type: 'lent',     status: 'overdue', due: ts('2026-08-30'), note: 'Transport money' },
    { bIdx: 2, amount: 2200,  type: 'lent',     status: 'overdue', due: ts('2026-10-10'), note: 'Course fees advance' },
  ];

  const lendingIds: string[] = [];
  for (const ld of lendingDefs) {
    const lid = generateId('len');
    lendingIds.push(lid);
    await db.run(
      `INSERT INTO lendings
         (id, borrower_id, amount, type, due_date, status, note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [lid, borrowerData[ld.bIdx].id, ld.amount, ld.type, ld.due, ld.status, ld.note, now, now]
    );
  }

  // Full payments for settled (indices 0-4)
  const settledAmounts = [2000, 5000, 1500, 800, 3200];
  for (let i = 0; i < 5; i++) {
    const pid = generateId('pay');
    await db.run(
      `INSERT INTO payments (id, lending_id, amount, payment_date, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [pid, lendingIds[i], settledAmounts[i], now - 3 * 24 * 60 * 60 * 1000, 'Full repayment', now]
    );
  }

  // Partial payments for indices 5-9 (partial group)
  const partialAmounts = [1000, 2500, 800, 500, 1500];
  for (let i = 0; i < 5; i++) {
    const pid = generateId('pay');
    await db.run(
      `INSERT INTO payments (id, lending_id, amount, payment_date, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [pid, lendingIds[5 + i], partialAmounts[i], now - 7 * 24 * 60 * 60 * 1000, 'Partial repayment', now]
    );
  }

  // ── 5. Savings Goals (5 goals: 0%, 25%, 60%, 90%, 110%) ──────────────────
  const goals = [
    { name: 'Emergency Fund',   target: 50000,  current: 0,     color: '#ef4444', icon: 'Shield',    deadline: ts('2027-06-01') }, // 0%
    { name: 'MacBook Pro',      target: 120000, current: 30000, color: '#3b82f6', icon: 'Laptop',    deadline: ts('2027-03-01') }, // 25%
    { name: 'Goa Trip',         target: 25000,  current: 15000, color: '#10b981', icon: 'Airplane',  deadline: ts('2027-01-15') }, // 60%
    { name: 'Wedding Fund',     target: 200000, current: 180000,color: '#f59e0b', icon: 'Heart',     deadline: ts('2027-12-01') }, // 90%
    { name: 'New Bike',         target: 80000,  current: 88000, color: '#8b5cf6', icon: 'Motorcycle',deadline: ts('2026-12-31') }, // 110%
  ];

  for (const g of goals) {
    const gid = generateId('goal');
    const status: 'active' | 'achieved' = g.current >= g.target ? 'achieved' : 'active';
    await db.run(
      `INSERT INTO goals
         (id, name, target_amount, current_amount, deadline, color, icon, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [gid, g.name, g.target, g.current, g.deadline, g.color, g.icon, status, now]
    );
  }

  // ── 6. Recurring Expenses (6 monthly items) ───────────────────────────────
  const recurringDefs = [
    { note: 'Netflix Premium',  cat: 'cat_entertainment', amount: 649,  freq: 'monthly' },
    { note: 'Spotify Family',   cat: 'cat_entertainment', amount: 179,  freq: 'monthly' },
    { note: 'Amazon Prime',     cat: 'cat_shopping',      amount: 299,  freq: 'monthly' },
    { note: 'YouTube Premium',  cat: 'cat_entertainment', amount: 189,  freq: 'monthly' },
    { note: 'Jio Fiber',        cat: 'cat_utilities',     amount: 999,  freq: 'monthly' },
    { note: 'Gym Membership',   cat: 'cat_gym',           amount: 1500, freq: 'monthly' },
  ];

  const nextMonth = new Date(2026, 11, 1).getTime(); // Dec 1, 2026
  for (const r of recurringDefs) {
    const rid = generateId('rec');
    await db.run(
      `INSERT INTO recurring
         (id, account_id, category_id, amount, frequency, next_due_date, is_active, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      [rid, 'acc_cash_default', r.cat, r.amount, r.freq, nextMonth, r.note, now]
    );
  }

  // ── 7. Subscriptions (4 items) ────────────────────────────────────────────
  const subscriptionDefs = [
    { merchant: 'Netflix',      amount: 649,  interval_days: 30, next_due: ts('2026-12-05'), status: 'active',   cat: 'cat_entertainment' },
    { merchant: 'Spotify',      amount: 179,  interval_days: 30, next_due: ts('2026-12-08'), status: 'active',   cat: 'cat_entertainment' },
    { merchant: 'Amazon Prime', amount: 299,  interval_days: 30, next_due: ts('2026-12-12'), status: 'active',   cat: 'cat_shopping' },
    { merchant: 'Hotstar',      amount: 299,  interval_days: 30, next_due: ts('2026-11-20'), status: 'paused',   cat: 'cat_entertainment' },
  ];

  for (const s of subscriptionDefs) {
    const sid = generateId('sub');
    await db.run(
      `INSERT INTO subscriptions
         (id, merchant, amount, interval_days, next_due, status, category_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [sid, s.merchant, s.amount, s.interval_days, s.next_due, s.status, s.cat, now, now]
    );
  }

  // ── 8. Chat History (5 messages) ──────────────────────────────────────────
  const chatMessages = [
    { role: 'user',      content: 'How much did I spend on food last month?' },
    { role: 'assistant', content: 'You spent ₹4,320 on Food in November 2026, spread across 14 transactions. That is 18% above your monthly budget.' },
    { role: 'user',      content: 'Show me my top 3 spending categories this month.' },
    { role: 'assistant', content: 'Your top categories this December so far:\n1. Shopping — ₹8,750\n2. Food — ₹2,980\n3. Entertainment — ₹1,640' },
    { role: 'user',      content: 'Set a budget of ₹3000 for food.' },
  ];

  for (const msg of chatMessages) {
    const cid = generateId('chat');
    await db.run(
      `INSERT INTO chat (id, role, content, metadata, created_at)
       VALUES (?, ?, ?, NULL, ?)`,
      [cid, msg.role, msg.content, now - rand(0, 86400000)]
    );
  }

  // ── 9. SMS Inbox Items (12 items) ─────────────────────────────────────────
  const smsDefs = [
    { sender: 'HDFC-BK',   amount: 1200, merchant: 'Swiggy',      direction: 'debit',  status: 'approved',   raw_body: 'Rs.1,200 debited from A/C XX4521 to SWIGGY on 15-Nov-26.' },
    { sender: 'ICICI-BK',  amount: 500,  merchant: 'Uber',         direction: 'debit',  status: 'approved',   raw_body: 'INR 500.00 debited for UBER on 16-Nov-26 from A/C XX9834.' },
    { sender: 'SBI-MSG',   amount: 2500, merchant: 'Amazon',       direction: 'debit',  status: 'pending',    raw_body: 'Your A/C XX2210 debited INR 2,500 on 17-Nov-26 at AMAZON.' },
    { sender: 'AXIS-BNK',  amount: 349,  merchant: 'Netflix',      direction: 'debit',  status: 'auto_added', raw_body: 'Rs 349 debited from AXIS Bank A/C XX6710 for NETFLIX on 1-Dec-26.' },
    { sender: 'HDFC-BK',   amount: 15000,merchant: null,           direction: 'credit', status: 'pending',    raw_body: 'Rs.15,000 credited to A/C XX4521 on 25-Nov-26. Ref: SALARY.' },
    { sender: 'PAYTM-MSG', amount: 199,  merchant: 'Spotify',      direction: 'debit',  status: 'approved',   raw_body: 'You paid Rs.199 to Spotify via Paytm UPI on 2-Dec-26.' },
    { sender: 'SBI-MSG',   amount: 850,  merchant: 'BigBasket',    direction: 'debit',  status: 'pending',    raw_body: 'INR 850 debited on 18-Nov-26 for BIGBASKET from SBI XX2210.' },
    { sender: 'GPAY-MSG',  amount: 300,  merchant: 'Rapido',       direction: 'debit',  status: 'approved',   raw_body: 'Paid Rs.300 to Rapido via Google Pay on 19-Nov-26.' },
    { sender: 'ICICI-BK',  amount: 999,  merchant: 'JioFiber',     direction: 'debit',  status: 'auto_added', raw_body: 'INR 999 debited from A/C XX9834 for JIOFIBER recharge on 1-Dec-26.' },
    { sender: 'HDFC-BK',   amount: 650,  merchant: 'Zomato',       direction: 'debit',  status: 'pending',    raw_body: 'Rs.650 debited from A/C XX4521 to ZOMATO on 20-Nov-26.' },
    { sender: 'SBI-MSG',   amount: 2000, merchant: null,           direction: 'credit', status: 'pending',    raw_body: 'INR 2,000 credited to A/C XX2210 from RAHUL SHARMA on 21-Nov-26.' },
    { sender: 'AXIS-BNK',  amount: 1500, merchant: 'Cult.fit',     direction: 'debit',  status: 'approved',   raw_body: 'Rs 1,500 debited from AXIS A/C XX6710 for CULTFIT on 22-Nov-26.' },
  ];

  for (let i = 0; i < smsDefs.length; i++) {
    const s = smsDefs[i];
    const sid = generateId('sms');
    const bodyHash = `hash_${i}_${Date.now()}`;
    await db.run(
      `INSERT INTO sms_inbox
         (id, sms_id, sender, body_hash, amount, merchant, direction, parsed_at, status, raw_body, account_last4)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [sid, `sms_${i}`, s.sender, bodyHash, s.amount, s.merchant, s.direction,
       now - rand(0, 7 * 24 * 60 * 60 * 1000), s.status, s.raw_body, '4521']
    );
  }

  // ── 10. Category Budgets (5 categories) ───────────────────────────────────
  const budgets = [
    { cat: 'cat_food',          limit: 5000  },
    { cat: 'cat_transport',     limit: 2000  },
    { cat: 'cat_shopping',      limit: 8000  },
    { cat: 'cat_entertainment', limit: 3000  },
    { cat: 'cat_health',        limit: 4000  },
  ];

  for (const b of budgets) {
    const bid = generateId('bgt');
    await db.run(
      `INSERT INTO category_budgets
         (id, category_id, period, "limit", created_at, updated_at)
       VALUES (?, ?, 'monthly', ?, ?, ?)`,
      [bid, b.cat, b.limit, now, now]
    );
  }

  // ── 11. Emit Reactive Data Change Events ──────────────────────────────────
  dataEvents.emit('expenses:changed');
  dataEvents.emit('lendings:changed');
  dataEvents.emit('payments:changed');
  dataEvents.emit('goals:changed');
  dataEvents.emit('settings:changed');
  dataEvents.emit('recurring:changed');
  dataEvents.emit('accounts:changed');
  dataEvents.emit('chat:changed');

  console.log('[DevSeeder] Seed complete — 120 expenses, 20 receipts, 15 lendings, 10 payments, 5 goals, 6 recurring, 4 subscriptions, 5 chat msgs, 12 SMS, 5 budgets.');

  const result: SeedResult = {
    expenses: 120,
    receipts: 20,
    borrowers: 3,
    lendings: 15,
    payments: 10,
    goals: 5,
    recurring: 6,
    subscriptions: 4,
    chat: 5,
    sms: 12,
    budgets: 5,
  };

  return result;
}

// Expose on window in dev mode
if (typeof window !== 'undefined' && import.meta.env.DEV) {
  (window as any).__seedDevData = runDevSeed;
}
