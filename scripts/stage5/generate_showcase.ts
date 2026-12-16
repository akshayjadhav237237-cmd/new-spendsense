import fs from 'fs';
import path from 'path';
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { preview, PreviewServer } from 'vite';
import { chromium, Browser, Page } from 'playwright';
import { resolveChromeExecutablePath } from '../stage1/browserHarness';

const PKG_VERSION: string = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')).version;
const PORT = 4178;
const BASE_URL = `http://localhost:${PORT}/`;
const OUT_DIR = path.resolve('docs/showcase');
const TEMP_DIR = path.resolve('docs/showcase/.tmp_stage5');

function delay(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function seedShowcaseData(page: Page) {
  await page.evaluate(async () => {
    const ss = (window as any).__SpendSense__;
    const db = await ss.getDb();
    const now = Date.now();
    const ONE_DAY = 86400000;

    const tables = [
      'split_shares', 'split_groups', 'receipts', 'expenses',
      'reminder_log', 'reminder_rules', 'payments', 'lendings', 'borrowers',
      'goals', 'recurring', 'subscriptions', 'chat', 'sms_inbox',
      'category_budgets', 'streak_state',
    ];
    for (const t of tables) {
      await db.run(`DELETE FROM ${t};`);
    }

    const settingsPairs: Array<[string, string]> = [
      ['user_name', 'Aarav'],
      ['currency_symbol', '₹'],
      ['monthly_budget', '45000'],
      ['hide_amounts', '0'],
      ['has_completed_onboarding', 'true'],
      ['compress_receipts', 'true'],
    ];
    for (const [k, v] of settingsPairs) {
      await db.run('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?);', [k, v, now]);
    }
    localStorage.setItem('spendsense_onboarding_dismissed', 'true');
    localStorage.setItem('spendsense_has_onboarded', 'true');

    await db.run('DELETE FROM accounts;');
    const accounts = [
      { id: 'acc_hdfc_bank', name: 'HDFC Savings', type: 'bank', balance: 84250, is_default: 1 },
      { id: 'acc_cash_default', name: 'Cash Wallet', type: 'cash', balance: 6450, is_default: 0 },
      { id: 'acc_icici_card', name: 'ICICI Sapphiro', type: 'card', balance: 18900, is_default: 0 },
    ];
    for (const a of accounts) {
      await db.run(
        "INSERT OR REPLACE INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at) VALUES (?, ?, ?, ?, '₹', ?, ?, ?);",
        [a.id, a.name, a.type, a.balance, a.is_default, now - 90 * ONE_DAY, now]
      );
    }

    const borrowers = [
      { id: 'bor_rahul', name: 'Rahul Sharma', phone: '+91 98765 43210', email: 'rahul.s@example.com', notes: 'Goa trip & weekend dinners' },
      { id: 'bor_priya', name: 'Priya Mehta', phone: '+91 98234 56781', email: 'priya.m@example.com', notes: 'Design studio colleague' },
      { id: 'bor_neha', name: 'Neha Kulkarni', phone: '+91 99102 33445', email: 'neha.k@example.com', notes: 'Photography gear share' },
      { id: 'bor_arjun', name: 'Arjun Kapoor', phone: '+91 97123 45678', email: 'arjun.k@example.com', notes: 'Concert & cycling group' },
    ];
    for (const b of borrowers) {
      await db.run(
        'INSERT OR REPLACE INTO borrowers (id, name, phone, email, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?);',
        [b.id, b.name, b.phone, b.email, b.notes, now - 45 * ONE_DAY, now]
      );
    }

    const lendings = [
      { id: 'len_rahul_goa', bor: 'bor_rahul', amt: 5000, type: 'lent', due: now + 5 * ONE_DAY, status: 'pending', note: 'Goa weekend villa split', created: now - 1 * ONE_DAY },
      { id: 'len_priya_conf', bor: 'bor_priya', amt: 3500, type: 'lent', due: now + 9 * ONE_DAY, status: 'pending', note: 'Design conference pass', created: now - 8 * ONE_DAY },
      { id: 'len_neha_lens', bor: 'bor_neha', amt: 4200, type: 'lent', due: now - 4 * ONE_DAY, status: 'overdue', note: '35mm lens rental deposit', created: now - 20 * ONE_DAY },
      { id: 'len_arjun_show', bor: 'bor_arjun', amt: 1800, type: 'borrowed', due: now + 6 * ONE_DAY, status: 'pending', note: 'Concert pass reimbursement', created: now - 12 * ONE_DAY },
      { id: 'len_rahul_dinner', bor: 'bor_rahul', amt: 2400, type: 'lent', due: now - 10 * ONE_DAY, status: 'settled', note: 'Team dinner split', created: now - 18 * ONE_DAY },
    ];
    for (const l of lendings) {
      await db.run(
        'INSERT OR REPLACE INTO lendings (id, borrower_id, amount, type, due_date, status, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);',
        [l.id, l.bor, l.amt, l.type, l.due, l.status, l.note, l.created, now]
      );
    }

    const payments = [
      { id: 'pay_1', lid: 'len_rahul_goa', amt: 2000, date: now - 3 * ONE_DAY, note: 'First UPI transfer' },
      { id: 'pay_2', lid: 'len_neha_lens', amt: 1200, date: now - 6 * ONE_DAY, note: 'Partial cash return' },
      { id: 'pay_3', lid: 'len_rahul_dinner', amt: 2400, date: now - 7 * ONE_DAY, note: 'Settled via GPay' },
    ];
    for (const p of payments) {
      await db.run(
        'INSERT OR REPLACE INTO payments (id, lending_id, amount, payment_date, note, created_at) VALUES (?, ?, ?, ?, ?, ?);',
        [p.id, p.lid, p.amt, p.date, p.note, p.date]
      );
    }

    const currentMonthStart = new Date(new Date(now).getFullYear(), new Date(now).getMonth(), 1).getTime();
    const maxOffsetDays = Math.max(1, Math.floor((now - currentMonthStart) / ONE_DAY));
    const curExpenses = [
      { id: 'exp_01', cat: 'cat_food', amt: 2400, note: 'Toast Bistro Dinner', daysAgo: 0, mode: 'upi', acc: 'acc_hdfc_bank', receipt: true },
      { id: 'exp_02', cat: 'cat_coffee', amt: 280, note: 'Blue Tokai Coffee', daysAgo: 0, mode: 'upi', acc: 'acc_hdfc_bank', receipt: true },
      { id: 'exp_03', cat: 'cat_transport', amt: 690, note: 'Uber Premier Airport', daysAgo: Math.min(1, maxOffsetDays), mode: 'card', acc: 'acc_icici_card', receipt: true },
      { id: 'exp_04', cat: 'cat_shopping', amt: 1800, note: 'Uniqlo Cotton Pullover', daysAgo: Math.min(1, maxOffsetDays), mode: 'card', acc: 'acc_icici_card', receipt: false },
      { id: 'exp_05', cat: 'cat_utilities', amt: 1180, note: 'Airtel Fiber Gigabit', daysAgo: Math.min(2, maxOffsetDays), mode: 'upi', acc: 'acc_hdfc_bank', receipt: false },
      { id: 'exp_06', cat: 'cat_food', amt: 920, note: 'FreshMenu Weekly Bowl', daysAgo: Math.min(2, maxOffsetDays), mode: 'upi', acc: 'acc_hdfc_bank', receipt: false },
      { id: 'exp_07', cat: 'cat_health', amt: 650, note: 'Apollo Pharmacy', daysAgo: Math.min(3, maxOffsetDays), mode: 'cash', acc: 'acc_cash_default', receipt: false },
      { id: 'exp_08', cat: 'cat_entertainment', amt: 649, note: 'Netflix Ultra HD', daysAgo: Math.min(3, maxOffsetDays), mode: 'card', acc: 'acc_icici_card', receipt: false },
      { id: 'exp_09', cat: 'cat_study', amt: 1450, note: 'O Reilly Systems Book', daysAgo: Math.min(4, maxOffsetDays), mode: 'card', acc: 'acc_icici_card', receipt: false },
      { id: 'exp_10', cat: 'cat_gym', amt: 2200, note: 'Cult.fit Monthly Pass', daysAgo: Math.min(5, maxOffsetDays), mode: 'upi', acc: 'acc_hdfc_bank', receipt: false },
      { id: 'exp_11', cat: 'cat_shopping', amt: 2499, note: 'Zara Linen Shirt', daysAgo: Math.min(6, maxOffsetDays), mode: 'card', acc: 'acc_icici_card', receipt: false },
      { id: 'exp_12', cat: 'cat_food', amt: 1880, note: 'Natures Basket Groceries', daysAgo: Math.min(6, maxOffsetDays), mode: 'upi', acc: 'acc_hdfc_bank', receipt: false },
    ];
    for (let i = 0; i < curExpenses.length; i++) {
      const e = curExpenses[i];
      const dt = Math.max(currentMonthStart + 3600000, now - e.daysAgo * ONE_DAY - i * 600000);
      await db.run(
        'INSERT INTO expenses (id, account_id, category_id, amount, note, date, payment_mode, is_recurring, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?);',
        [e.id, e.acc, e.cat, e.amt, e.note, dt, e.mode, dt, dt]
      );
      if (e.receipt) {
        const c = document.createElement('canvas');
        c.width = 400;
        c.height = 560;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.fillStyle = '#18181B';
        ctx.font = 'bold 22px sans-serif';
        ctx.fillText(e.note, 30, 80);
        ctx.fillText(`INR ${e.amt}`, 30, 140);
        const blob: Blob = await new Promise((res) => c.toBlob((b) => res(b!), 'image/jpeg', 0.8));
        c.width = 0;
        c.height = 0;
        const fileName = `${e.id}.jpg`;
        await ss.saveFileToWebStore({
          id: fileName,
          name: fileName,
          blob,
          mimeType: 'image/jpeg',
          size: blob.size,
          createdAt: dt,
        });
        await db.run(
          "INSERT INTO receipts (id, expense_id, file_path, mime_type, file_size, created_at) VALUES (?, ?, ?, 'image/jpeg', ?, ?);",
          [`rcpt_${e.id}`, e.id, `receipts/${fileName}`, blob.size, dt]
        );
      }
    }

    const pastCats = ['cat_food', 'cat_shopping', 'cat_transport', 'cat_utilities', 'cat_coffee'];
    for (let i = 1; i <= 16; i++) {
      const dt = currentMonthStart - i * 2 * ONE_DAY;
      await db.run(
        "INSERT INTO expenses (id, account_id, category_id, amount, note, date, payment_mode, is_recurring, created_at, updated_at) VALUES (?, 'acc_hdfc_bank', ?, ?, ?, ?, 'upi', 0, ?, ?);",
        [`exp_prev_${i}`, pastCats[i % pastCats.length], 400 + i * 95, `Prior Month Tx #${i}`, dt, dt, dt]
      );
    }

    await db.run("INSERT INTO split_groups (id, expense_id, total, mode, created_at) VALUES ('sg_1', 'exp_01', 2400, 'equal', ?);", [now]);
    await db.run("INSERT INTO split_shares (id, group_id, borrower_id, share, lending_id, created_at) VALUES ('ss_1', 'sg_1', 'user', 800, NULL, ?);", [now]);
    await db.run("INSERT INTO split_shares (id, group_id, borrower_id, share, lending_id, created_at) VALUES ('ss_2', 'sg_1', 'bor_rahul', 800, 'len_rahul_dinner', ?);", [now]);
    await db.run("INSERT INTO split_shares (id, group_id, borrower_id, share, lending_id, created_at) VALUES ('ss_3', 'sg_1', 'bor_priya', 800, NULL, ?);", [now]);

    await db.run(
      "INSERT INTO goals (id, name, target_amount, current_amount, deadline, color, icon, status, created_at) VALUES ('goal_1', 'Emergency Reserve', 100000, 68000, ?, '#10B981', 'Shield', 'active', ?);",
      [now + 60 * ONE_DAY, now - 30 * ONE_DAY]
    );
    await db.run(
      "INSERT INTO goals (id, name, target_amount, current_amount, deadline, color, icon, status, created_at) VALUES ('goal_2', 'Japan Cherry Blossom Trip', 150000, 52000, ?, '#3B82F6', 'Airplane', 'active', ?);",
      [now + 90 * ONE_DAY, now - 20 * ONE_DAY]
    );
    await db.run(
      'INSERT INTO category_budgets (id, category_id, period, "limit", created_at, updated_at) VALUES (\'bgt_food\', \'cat_food\', \'monthly\', 8000, ?, ?);',
      [now - 10 * ONE_DAY, now]
    );
    await db.run(
      'INSERT INTO category_budgets (id, category_id, period, "limit", created_at, updated_at) VALUES (\'bgt_shop\', \'cat_shopping\', \'monthly\', 10000, ?, ?);',
      [now - 10 * ONE_DAY, now]
    );
    await db.run(
      "INSERT INTO subscriptions (id, merchant, amount, interval_days, next_due, status, category_id, created_at, updated_at) VALUES ('sub_1', 'Netflix Ultra HD', 649, 30, ?, 'active', 'cat_entertainment', ?, ?);",
      [now + 3 * ONE_DAY, now - 30 * ONE_DAY, now]
    );

    const smsRows = [
      { id: 'sms_1', sender: 'VM-HDFCBK', amt: 485, merchant: 'Swiggy Instamart', dir: 'debit', status: 'pending', body: 'Rs. 485.00 debited from HDFC A/c **4521 to SWIGGY INSTAMART via UPI.', last4: '4521' },
      { id: 'sms_2', sender: 'VK-ICICIB', amt: 1899, merchant: 'Amazon India', dir: 'debit', status: 'pending', body: 'INR 1,899.00 spent on ICICI Card XX8910 at AMAZON INDIA.', last4: '8910' },
      { id: 'sms_3', sender: 'SBI-MSG', amt: 2000, merchant: 'Rahul Sharma', dir: 'credit', status: 'pending', body: 'INR 2,000.00 credited to SBI A/c XX2210 from RAHUL SHARMA.', last4: '2210' },
    ];
    for (let i = 0; i < smsRows.length; i++) {
      const s = smsRows[i];
      await db.run(
        'INSERT INTO sms_inbox (id, sms_id, sender, body_hash, amount, merchant, direction, parsed_at, status, raw_body, account_last4) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
        [s.id, s.id, s.sender, `showcase_hash_${i}`, s.amt, s.merchant, s.dir, now - (i + 1) * 1800000, s.status, s.body, s.last4]
      );
    }

    await db.run("INSERT INTO chat (id, role, content, metadata, created_at) VALUES ('c1', 'user', 'Summarize my spending this month vs budget', NULL, ?);", [now - 600000]);
    await db.run("INSERT INTO chat (id, role, content, metadata, created_at) VALUES ('c2', 'assistant', 'You spent ₹16,598 across 12 transactions this month (37% of your ₹45,000 budget). Top category is Shopping (₹4,299), and you have ₹9,500 net receivable across 3 friends.', NULL, ?);", [now - 500000]);

    const todayStr = new Date(now).toISOString().slice(0, 10);
    await db.run(
      "INSERT OR REPLACE INTO streak_state (id, xp, level, badges_json, last_log_date, updated_at) VALUES ('primary', 1280, 4, ?, ?, ?);",
      [JSON.stringify([{ id: 'first_expense', unlockedAt: now - 10 * ONE_DAY }]), todayStr, now]
    );

    const events = ['expenses:changed', 'lendings:changed', 'payments:changed', 'accounts:changed', 'settings:changed', 'goals:changed', 'chat:changed'];
    for (const ev of events) ss.dataEvents.emit(ev);
    window.dispatchEvent(new CustomEvent('spendsense:budgets:changed'));
    window.dispatchEvent(new CustomEvent('spendsense:rewards:changed'));
  });
  await delay(600);
}

function statusBarSvg(mode: 'light' | 'dark') {
  const bg = mode === 'light' ? '#F8F9FA' : '#0B0C0F';
  const fg = mode === 'light' ? '#18181B' : '#F4F4F5';
  return `
    <div class="status-bar" style="background:${bg};color:${fg};height:32px;width:430px;padding:0 20px;box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;font-family:'Geist',sans-serif;font-size:13px;font-weight:600;letter-spacing:-0.01em;">
      <span>12:00</span>
      <div style="display:flex;align-items:center;gap:7px;">
        <!-- Full 4-bar Signal -->
        <svg width="16" height="12" viewBox="0 0 16 12" fill="${fg}">
          <rect x="0" y="9" width="2.8" height="3" rx="0.7"/>
          <rect x="4.2" y="6.5" width="2.8" height="5.5" rx="0.7"/>
          <rect x="8.4" y="3.5" width="2.8" height="8.5" rx="0.7"/>
          <rect x="12.6" y="0.5" width="2.8" height="11.5" rx="0.7"/>
        </svg>
        <!-- Full Wi-Fi -->
        <svg width="15" height="12" viewBox="0 0 16 12" fill="none" stroke="${fg}" stroke-width="1.7" stroke-linecap="round">
          <path d="M1.5 4.2C5.1 1.2 10.9 1.2 14.5 4.2"/>
          <path d="M4 7C6.3 5 9.7 5 12 7"/>
          <circle cx="8" cy="10.2" r="1.2" fill="${fg}" stroke="none"/>
        </svg>
        <!-- Full 100% Battery -->
        <div style="display:flex;align-items:center;gap:4px;">
          <span style="font-size:12px;">100%</span>
          <svg width="24" height="12" viewBox="0 0 24 12" fill="none">
            <rect x="0.75" y="1" width="19.5" height="10" rx="2.5" stroke="${fg}" stroke-width="1.3"/>
            <rect x="2.5" y="2.8" width="16" height="6.4" rx="1.2" fill="${fg}"/>
            <rect x="21.2" y="4" width="2" height="4" rx="0.8" fill="${fg}"/>
          </svg>
        </div>
      </div>
    </div>
  `;
}

async function frameWithStatusBar(browser: Browser, rawPng: string, outPng: string, mode: 'light' | 'dark') {
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    body { margin: 0; padding: 0; width: 430px; height: 964px; overflow: hidden; background: ${mode === 'light' ? '#F8F9FA' : '#0B0C0F'}; }
    .wrap { display: flex; flex-direction: column; width: 430px; height: 964px; }
    img.screen { width: 430px; height: 932px; display: block; }
  </style></head><body><div class="wrap">${statusBarSvg(mode)}<img class="screen" src="file://${rawPng.replace(/\\/g, '/')}" /></div></body></html>`;

  const tmpHtml = path.join(TEMP_DIR, `frame-${path.basename(outPng)}.html`);
  fs.writeFileSync(tmpHtml, html, 'utf8');
  const p = await browser.newPage({ viewport: { width: 430, height: 964 }, deviceScaleFactor: 1 });
  await p.goto(`file://${tmpHtml.replace(/\\/g, '/')}`, { waitUntil: 'load' });
  await delay(100);
  await p.screenshot({ path: outPng });
  await p.close();
  fs.unlinkSync(tmpHtml);
}

async function renderMockupRow(browser: Browser, mode: 'light' | 'dark', screens: Array<{ file: string; caption: string }>, outPng: string) {
  const bg = mode === 'light' ? '#ECEEF2' : '#090A0D';
  const cardText = mode === 'light' ? '#18181B' : '#F4F4F5';
  const subText = mode === 'light' ? '#52525B' : '#A1A1AA';
  const bezel = mode === 'light' ? '#1F2937' : '#27272A';

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    body { margin: 0; padding: 48px 56px; background: ${bg}; font-family: 'Geist', sans-serif; color: ${cardText}; width: 2240px; box-sizing: border-box; }
    .hdr { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 36px; }
    .title { font-size: 36px; font-weight: 700; letter-spacing: -0.02em; margin: 0; }
    .sub { font-size: 18px; color: ${subText}; font-weight: 500; margin: 0; }
    .row { display: grid; grid-template-columns: repeat(5, 1fr); gap: 36px; }
    .col { display: flex; flex-direction: column; align-items: center; gap: 18px; }
    .phone { padding: 12px; background: ${bezel}; border-radius: 42px; box-shadow: 0 24px 50px rgba(0,0,0,0.28); }
    .phone img { width: 380px; height: auto; border-radius: 32px; display: block; }
    .cap { font-size: 18px; font-weight: 600; letter-spacing: 0.01em; color: ${cardText}; }
  </style></head><body>
    <div class="hdr">
      <h1 class="title">SpendSense v${PKG_VERSION} — ${mode === 'light' ? 'Light' : 'Dark'} Experience</h1>
      <p class="sub">100% Offline • On-Device AI &amp; OCR • Peer Lending &amp; Split Bills</p>
    </div>
    <div class="row">
      ${screens.map((s) => `<div class="col"><div class="phone"><img src="file://${path.join(OUT_DIR, s.file).replace(/\\/g, '/')}" /></div><div class="cap">${s.caption}</div></div>`).join('')}
    </div>
  </body></html>`;

  const tmpHtml = path.join(TEMP_DIR, `mockup-${mode}.html`);
  fs.writeFileSync(tmpHtml, html, 'utf8');
  const p = await browser.newPage({ viewport: { width: 2240, height: 1180 }, deviceScaleFactor: 1 });
  await p.goto(`file://${tmpHtml.replace(/\\/g, '/')}`, { waitUntil: 'load' });
  await delay(300);
  await p.screenshot({ path: outPng, fullPage: true });
  await p.close();
  fs.unlinkSync(tmpHtml);
}

async function captureShowcaseScreens(browser: Browser) {
  for (const mode of ['light', 'dark'] as const) {
    const context = await browser.newContext({
      viewport: { width: 430, height: 932 },
      deviceScaleFactor: 1,
      hasTouch: true,
      isMobile: true,
    });
    await context.addInitScript((m) => {
      (window as any).__name = (window as any).__name || function (fn: any) { return fn; };
      localStorage.setItem('spendsense_onboarding_dismissed', 'true');
      localStorage.setItem('spendsense_has_onboarded', 'true');
      localStorage.setItem('spendsense_appearance', m);
      localStorage.setItem('spendsense_theme', m);
    }, mode);

    const page = await context.newPage();
    await page.goto(BASE_URL, { waitUntil: 'load' });
    await page.waitForSelector('#root', { timeout: 15000 });
    await delay(1100);
    await page.evaluate(() => (window as any).__SpendSense__?.closeIntegrityAlert?.());
    await seedShowcaseData(page);

    const snap = async (baseName: string) => {
      await delay(450);
      const rawPath = path.join(TEMP_DIR, `${baseName}-${mode}-raw.png`);
      await page.screenshot({ path: rawPath });
      const finalPath = path.join(OUT_DIR, `${baseName}-${mode}.png`);
      await frameWithStatusBar(browser, rawPath, finalPath, mode);
      fs.unlinkSync(rawPath);
      console.log(`  [showcase] ${path.basename(finalPath)}`);
    };

    // 5 primary tabs
    for (const tab of ['home', 'expenses', 'lend', 'summary', 'chat']) {
      await page.locator(`#nav-tab-${tab}`).click();
      await delay(350);
      await snap(tab);
    }

    // Settings + SMS Inbox
    await page.locator('#nav-tab-home').click();
    await delay(250);
    await page.locator('button[aria-label="Settings"]').first().click();
    await delay(450);
    await snap('settings');

    const closeModals = async () => {
      for (let i = 0; i < 3; i++) {
        await page.keyboard.press('Escape');
        await page.evaluate(() => {
          const btns = Array.from(document.querySelectorAll('[role="dialog"] button[aria-label*="Close"], [role="dialog"] button[aria-label*="close"]'));
          btns.forEach((b) => (b as HTMLElement).click());
        });
        await delay(250);
        const remaining = await page.locator('[role="dialog"]').count();
        if (remaining === 0) break;
      }
      await delay(250);
    };

    const smsRow = page.locator('text="Detected SMS Inbox"').first();
    assert(await smsRow.isVisible(), 'SMS Inbox row should be visible inside Settings');
    await smsRow.click();
    await delay(450);
    await snap('sms-inbox');
    await closeModals();

    // Add Expense + Split Bill
    await page.locator('#nav-tab-expenses').click();
    await delay(350);
    await page.locator('button[aria-label="Add"]').first().click();
    await delay(450);
    await snap('add-sheet');
    await closeModals();

    const splitBtn = page.locator('button:has-text("Split")').first();
    assert(await splitBtn.isVisible(), 'Split badge should be visible on Toast Bistro Dinner');
    await splitBtn.click();
    await delay(450);
    await snap('split-bill');
    await closeModals();

    // Borrower Profile
    await page.locator('#nav-tab-lend').click();
    await delay(500);
    const profileBtn = page.locator('[data-testid="borrower-profile-btn"]').first();
    await profileBtn.waitFor({ state: 'visible', timeout: 5000 });
    await profileBtn.click();
    await delay(450);
    await snap('borrower-profile');
    await closeModals();

    await context.close();
  }

  // Row mockups
  await renderMockupRow(
    browser,
    'light',
    [
      { file: 'home-light.png', caption: '1. Offline Dashboard' },
      { file: 'expenses-light.png', caption: '2. Expense Feed & Splits' },
      { file: 'lend-light.png', caption: '3. Peer Loan Tracker' },
      { file: 'summary-light.png', caption: '4. Analytics & Budgets' },
      { file: 'chat-light.png', caption: '5. On-Device AI Advisor' },
    ],
    path.join(OUT_DIR, 'mockup-light-row.png')
  );
  await renderMockupRow(
    browser,
    'dark',
    [
      { file: 'home-dark.png', caption: '1. Offline Dashboard' },
      { file: 'expenses-dark.png', caption: '2. Expense Feed & Splits' },
      { file: 'lend-dark.png', caption: '3. Peer Loan Tracker' },
      { file: 'summary-dark.png', caption: '4. Analytics & Budgets' },
      { file: 'chat-dark.png', caption: '5. On-Device AI Advisor' },
    ],
    path.join(OUT_DIR, 'mockup-dark-row.png')
  );
  console.log('  [showcase] mockup-light-row.png & mockup-dark-row.png generated');
}

async function recordDemoWalkthrough(browser: Browser) {
  console.log('\n=== Recording Chrome CDP Walkthrough (DEMO_SCRIPT.md) ===');
  const framesDir = path.join(TEMP_DIR, 'frames');
  fs.mkdirSync(framesDir, { recursive: true });

  // 432x932 divisible by 2 for libx264 yuv420p
  const context = await browser.newContext({
    viewport: { width: 432, height: 932 },
    deviceScaleFactor: 1,
    hasTouch: true,
    isMobile: true,
  });
  await context.addInitScript(() => {
    (window as any).__name = (window as any).__name || function (fn: any) { return fn; };
    localStorage.setItem('spendsense_onboarding_dismissed', 'true');
    localStorage.setItem('spendsense_has_onboarded', 'true');
    localStorage.setItem('spendsense_appearance', 'light');
    localStorage.setItem('spendsense_theme', 'light');
  });

  const page = await context.newPage();
  await page.goto(BASE_URL, { waitUntil: 'load' });
  await page.waitForSelector('#root', { timeout: 15000 });
  await delay(900);
  await page.evaluate(() => (window as any).__SpendSense__?.closeIntegrityAlert?.());
  await seedShowcaseData(page);

  const cdp = await context.newCDPSession(page);
  const rawFrames: Array<{ ts: number; buf: Buffer }> = [];
  const startMs = Date.now();
  rawFrames.push({ ts: 0, buf: await page.screenshot() });

  cdp.on('Page.screencastFrame', async (ev: { data: string; sessionId: number }) => {
    rawFrames.push({ ts: Date.now() - startMs, buf: Buffer.from(ev.data, 'base64') });
    await cdp.send('Page.screencastFrameAck', { sessionId: ev.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });

  // Scene 1: Home overview
  await delay(1500);

  // Scene 2: Expenses tab -> Add Expense -> Voice fallback + Sample Receipt OCR
  await page.locator('#nav-tab-expenses').click();
  await delay(900);
  await page.locator('button[aria-label="Add"]').first().click();
  await delay(800);
  await page.locator('button:has-text("Voice Entry")').first().click();
  await delay(700);
  const voiceInput = page.locator('#voice-manual-input');
  if (await voiceInput.isVisible().catch(() => false)) {
    await voiceInput.fill('200 chai via UPI');
    await delay(500);
    await page.locator('button[aria-label="Parse expense phrase"]').first().click();
    await delay(1000);
  }
  // Close VoiceEntryModal safely (Escape closes stacked sheets, so re-open Add if needed)
  await page.locator('[role="dialog"] button[aria-label*="Close"]').last().click().catch(async () => {
    await page.keyboard.press('Escape');
  });
  await delay(500);
  if (!(await page.locator('button:has-text("Scan Receipt")').first().isVisible().catch(() => false))) {
    await page.locator('button[aria-label="Add"]').first().click();
    await delay(600);
  }

  // Scan Receipt -> Sample Receipt
  await page.locator('button:has-text("Scan Receipt")').first().click();
  await delay(700);
  const sampleBtn = page.locator('button:has-text("Sample")').first();
  if (await sampleBtn.isVisible().catch(() => false)) {
    await sampleBtn.click();
    await delay(1600);
    const applyBtn = page.locator('button:has-text("Apply to Expense")').first();
    if (await applyBtn.isVisible().catch(() => false)) {
      await applyBtn.click();
      await delay(700);
    }
  }
  const recordExpBtn = page.locator('button:has-text("Record Expense")').first();
  if (await recordExpBtn.isVisible().catch(() => false)) {
    await recordExpBtn.click();
    await delay(800);
  } else {
    await page.keyboard.press('Escape');
    await delay(400);
  }

  // Scene 3: Expenses feed
  await page.locator('#nav-tab-expenses').click();
  await delay(1300);

  // Scene 4: Lend -> Record Partial Payment on Rahul Sharma
  await page.locator('#nav-tab-lend').click();
  await delay(1100);
  const payRahul = page.locator('button[aria-label="Record payment for Rahul Sharma"]').first();
  if (await payRahul.isVisible().catch(() => false)) {
    await payRahul.click();
    await delay(800);
    const chip1k = page.locator('button:has-text("₹1,000")').first();
    if (await chip1k.isVisible().catch(() => false)) {
      await chip1k.click();
      await delay(500);
    }
    const confirmPay = page.locator('button:has-text("Confirm Settlement")').first();
    if (await confirmPay.isVisible().catch(() => false)) {
      await confirmPay.click();
      await delay(1200);
    } else {
      await page.keyboard.press('Escape');
    }
  }

  // Scene 5: Summary & AI Chat
  await page.locator('#nav-tab-summary').click();
  await delay(1200);
  await page.locator('#nav-tab-chat').click();
  await delay(1200);

  // Scene 6: Theme toggle Light -> Dark via Settings
  await page.locator('#nav-tab-home').click();
  await delay(500);
  await page.locator('button[aria-label="Settings"]').first().click();
  await delay(800);
  const darkBtn = page.locator('button:has-text("Dark")').first();
  if (await darkBtn.isVisible().catch(() => false)) {
    await darkBtn.click();
    await delay(900);
  }
  await page.keyboard.press('Escape');
  await delay(1500);

  await cdp.send('Page.stopScreencast').catch(() => {});
  const totalMs = Math.max(2000, Date.now() - startMs);
  rawFrames.push({ ts: totalMs, buf: await page.screenshot() });
  await context.close();

  // Resample variable screencast frames onto a steady 15 fps timeline
  const FPS = 15;
  const frameIntervalMs = 1000 / FPS;
  const totalSlots = Math.ceil(totalMs / frameIntervalMs);
  let rawIdx = 0;
  for (let slot = 0; slot < totalSlots; slot++) {
    const t = slot * frameIntervalMs;
    while (rawIdx + 1 < rawFrames.length && rawFrames[rawIdx + 1].ts <= t) {
      rawIdx++;
    }
    const framePath = path.join(framesDir, `f_${String(slot).padStart(5, '0')}.png`);
    fs.writeFileSync(framePath, rawFrames[rawIdx].buf);
  }
  console.log(`  [video] Captured ${rawFrames.length} CDP frames -> ${totalSlots} steady ${FPS}fps frames (${(totalMs / 1000).toFixed(1)}s)`);

  const mp4Out = path.join(OUT_DIR, 'spendsense-demo.mp4');
  const gifOut = path.join(OUT_DIR, 'spendsense-demo.gif');

  execFileSync('ffmpeg', [
    '-y', '-framerate', String(FPS), '-i', path.join(framesDir, 'f_%05d.png'),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '22', '-movflags', '+faststart',
    mp4Out,
  ], { stdio: 'inherit' });

  // 2-pass palette GIF strictly < 8 MB
  const palettePath = path.join(TEMP_DIR, 'palette.png');
  execFileSync('ffmpeg', [
    '-y', '-i', mp4Out,
    '-vf', 'fps=10,scale=300:-1:flags=lanczos,palettegen=stats_mode=diff',
    palettePath,
  ], { stdio: 'inherit' });
  execFileSync('ffmpeg', [
    '-y', '-i', mp4Out, '-i', palettePath,
    '-lavfi', 'fps=10,scale=300:-1:flags=lanczos[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=3',
    gifOut,
  ], { stdio: 'inherit' });

  const mp4Size = fs.statSync(mp4Out).size;
  const gifSize = fs.statSync(gifOut).size;
  console.log(`  [video] MP4: ${(mp4Size / 1048576).toFixed(2)} MB | GIF: ${(gifSize / 1048576).toFixed(2)} MB`);
  assert(gifSize < 8 * 1024 * 1024, `GIF exceeds 8 MB limit (${gifSize} bytes)`);
}

async function main() {
  const videoOnly = process.argv.includes('--video-only');
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(TEMP_DIR, { recursive: true });

  let server: PreviewServer | null = null;
  let browser: Browser | null = null;
  try {
    server = await preview({ preview: { port: PORT, host: 'localhost', strictPort: true } });
    const chromePath = resolveChromeExecutablePath();
    browser = await chromium.launch({
      ...(chromePath ? { executablePath: chromePath } : {}),
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });

    console.log('\n=== Stage 5: Regenerating Showcase Screenshots & Mockups ===');
    if (!videoOnly) {
      await captureShowcaseScreens(browser);
    }
    await recordDemoWalkthrough(browser);

    console.log('\n✅ Stage 5 Showcase Assets & Video/GIF Complete!');
  } finally {
    await browser?.close().catch(() => {});
    server?.httpServer?.close();
    fs.rmSync(TEMP_DIR, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('❌ Stage 5 showcase script failed:', err);
  process.exit(1);
});
