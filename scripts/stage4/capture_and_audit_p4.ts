import fs from 'fs';
import path from 'path';
import assert from 'node:assert';
import { preview, PreviewServer } from 'vite';
import { chromium, Browser, Page } from 'playwright';
import { resolveChromeExecutablePath } from '../stage1/browserHarness';

const PORT = 4177;
const BASE_URL = `http://localhost:${PORT}/`;

function delay(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function seedRichShowcaseInPage(page: Page) {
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
      { id: 'exp_01', note: 'Toast Bistro Dinner', amt: 2400, cat: 'cat_food', mode: 'upi', acc: 'acc_hdfc_bank', daysAgo: 0, receipt: true },
      { id: 'exp_02', note: 'Blue Tokai Coffee', amt: 280, cat: 'cat_coffee', mode: 'upi', acc: 'acc_hdfc_bank', daysAgo: 0, receipt: true },
      { id: 'exp_03', note: 'Uber Premier Airport', amt: 640, cat: 'cat_transport', mode: 'card', acc: 'acc_icici_card', daysAgo: Math.min(1, maxOffsetDays), receipt: true },
      { id: 'exp_04', note: 'BigBasket Weekly Produce', amt: 1850, cat: 'cat_food', mode: 'upi', acc: 'acc_hdfc_bank', daysAgo: Math.min(1, maxOffsetDays), receipt: false },
      { id: 'exp_05', note: 'Third Wave Cold Brew', amt: 320, cat: 'cat_coffee', mode: 'upi', acc: 'acc_cash_default', daysAgo: Math.min(2, maxOffsetDays), receipt: false },
      { id: 'exp_06', note: 'Keychron Mechanical Keys', amt: 4299, cat: 'cat_shopping', mode: 'card', acc: 'acc_icici_card', daysAgo: Math.min(2, maxOffsetDays), receipt: true },
      { id: 'exp_07', note: 'PVR IMAX Tickets', amt: 980, cat: 'cat_entertainment', mode: 'upi', acc: 'acc_hdfc_bank', daysAgo: Math.min(3, maxOffsetDays), receipt: false },
      { id: 'exp_08', note: 'Apollo Pharmacy Wellness', amt: 740, cat: 'cat_health', mode: 'cash', acc: 'acc_cash_default', daysAgo: Math.min(4, maxOffsetDays), receipt: true },
      { id: 'exp_09', note: 'BESCOM Electricity Bill', amt: 1920, cat: 'cat_utilities', mode: 'upi', acc: 'acc_hdfc_bank', daysAgo: Math.min(4, maxOffsetDays), receipt: false },
      { id: 'exp_10', note: 'Zomato Thai Bowl', amt: 520, cat: 'cat_food', mode: 'upi', acc: 'acc_hdfc_bank', daysAgo: Math.min(5, maxOffsetDays), receipt: false },
      { id: 'exp_11', note: 'Cult.fit Monthly Plan', amt: 1650, cat: 'cat_gym', mode: 'card', acc: 'acc_icici_card', daysAgo: Math.min(5, maxOffsetDays), receipt: false },
      { id: 'exp_12', note: 'Airtel Fiber Broadband', amt: 999, cat: 'cat_utilities', mode: 'upi', acc: 'acc_hdfc_bank', daysAgo: Math.min(6, maxOffsetDays), receipt: false },
    ];
    for (let i = 0; i < curExpenses.length; i++) {
      const e = curExpenses[i];
      const dt = Math.max(currentMonthStart + 3600000, now - e.daysAgo * ONE_DAY - (i % 4) * 1800000);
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

    // Historical month expenses for MoM comparison
    const pastCats = ['cat_food', 'cat_shopping', 'cat_transport', 'cat_utilities', 'cat_coffee'];
    for (let i = 1; i <= 16; i++) {
      const dt = currentMonthStart - i * 2 * ONE_DAY;
      await db.run(
        "INSERT INTO expenses (id, account_id, category_id, amount, note, date, payment_mode, is_recurring, created_at, updated_at) VALUES (?, 'acc_hdfc_bank', ?, ?, ?, ?, 'upi', 0, ?, ?);",
        [`exp_prev_${i}`, pastCats[i % pastCats.length], 400 + i * 95, `Prior Month Tx #${i}`, dt, dt, dt]
      );
    }

    // Split bill group on exp_01
    await db.run("INSERT INTO split_groups (id, expense_id, total, mode, created_at) VALUES ('sg_1', 'exp_01', 2400, 'equal', ?);", [now]);
    await db.run("INSERT INTO split_shares (id, group_id, borrower_id, share, lending_id, created_at) VALUES ('ss_1', 'sg_1', 'user', 800, NULL, ?);", [now]);
    await db.run("INSERT INTO split_shares (id, group_id, borrower_id, share, lending_id, created_at) VALUES ('ss_2', 'sg_1', 'bor_rahul', 800, 'len_rahul_dinner', ?);", [now]);
    await db.run("INSERT INTO split_shares (id, group_id, borrower_id, share, lending_id, created_at) VALUES ('ss_3', 'sg_1', 'bor_priya', 800, NULL, ?);", [now]);

    // Goals & budgets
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

    // Subscriptions
    await db.run(
      "INSERT INTO subscriptions (id, merchant, amount, interval_days, next_due, status, category_id, created_at, updated_at) VALUES ('sub_1', 'Netflix Ultra HD', 649, 30, ?, 'active', 'cat_entertainment', ?, ?);",
      [now + 3 * ONE_DAY, now - 30 * ONE_DAY, now]
    );

    // SMS Inbox
    const smsRows = [
      { id: 'sms_1', sender: 'VM-HDFCBK', amt: 485, merchant: 'Swiggy Instamart', dir: 'debit', status: 'pending', body: 'Rs. 485.00 debited from HDFC A/c **4521 to SWIGGY INSTAMART via UPI.', last4: '4521' },
      { id: 'sms_2', sender: 'VK-ICICIB', amt: 1899, merchant: 'Amazon India', dir: 'debit', status: 'pending', body: 'INR 1,899.00 spent on ICICI Card XX8910 at AMAZON INDIA.', last4: '8910' },
      { id: 'sms_3', sender: 'SBI-MSG', amt: 2000, merchant: 'Rahul Sharma', dir: 'credit', status: 'pending', body: 'INR 2,000.00 credited to SBI A/c XX2210 from RAHUL SHARMA.', last4: '2210' },
    ];
    for (let i = 0; i < smsRows.length; i++) {
      const s = smsRows[i];
      await db.run(
        'INSERT INTO sms_inbox (id, sms_id, sender, body_hash, amount, merchant, direction, parsed_at, status, raw_body, account_last4) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
        [s.id, s.id, s.sender, `p4_hash_${i}`, s.amt, s.merchant, s.dir, now - (i + 1) * 1800000, s.status, s.body, s.last4]
      );
    }

    // Chat
    await db.run("INSERT INTO chat (id, role, content, metadata, created_at) VALUES ('c1', 'user', 'Summarize my spending this month vs budget', NULL, ?);", [now - 600000]);
    await db.run("INSERT INTO chat (id, role, content, metadata, created_at) VALUES ('c2', 'assistant', 'You spent ₹16,588 across 12 transactions this month (37% of your ₹45,000 budget). Top category is Shopping (₹4,299), and you have ₹9,700 net receivable across 3 friends.', NULL, ?);", [now - 500000]);

    // Streak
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

async function measureScreenshotMetrics(page: Page, pngBuffer: Buffer, mode: 'light' | 'dark') {
  const b64 = pngBuffer.toString('base64');
  return await page.evaluate(
    async ({ base64, m }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${base64}`;
      await new Promise((res, rej) => {
        img.onload = res;
        img.onerror = rej;
      });
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);

      let darkRegionAnomalies = 0;
      let lightRegionAnomalies = 0;
      let totalRegions = 0;
      const BLOCK = 32;
      for (let by = 0; by + BLOCK <= height; by += BLOCK) {
        for (let bx = 0; bx + BLOCK <= width; bx += BLOCK) {
          let lumSum = 0;
          let count = 0;
          for (let y = by; y < by + BLOCK; y += 2) {
            for (let x = bx; x < bx + BLOCK; x += 2) {
              const idx = (y * width + x) * 4;
              lumSum += (0.2126 * data[idx] + 0.7152 * data[idx + 1] + 0.0722 * data[idx + 2]) / 255;
              count++;
            }
          }
          const avgLum = lumSum / count;
          totalRegions++;
          if (m === 'light' && avgLum < 0.35) darkRegionAnomalies++;
          if (m === 'dark' && avgLum > 0.65) lightRegionAnomalies++;
        }
      }

      let saturatedCount = 0;
      let accentShareCount = 0;
      let total = 0;
      for (let y = 0; y < height; y += 2) {
        for (let x = 0; x < width; x += 2) {
          const i = (y * width + x) * 4;
          const r = data[i] / 255;
          const g = data[i + 1] / 255;
          const b = data[i + 2] / 255;
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const l = (max + min) / 2;
          const s = max === min ? 0 : l > 0.5 ? (max - min) / (2 - max - min) : (max - min) / (max + min);

          total++;
          if (s > 0.35) saturatedCount++;
          // Detect slate-blue accent pixels (blue channel clearly dominant with controlled chroma)
          if (s > 0.08 && b > r + 0.04 && b >= g) accentShareCount++;
        }
      }

      return {
        darkAnomalyPct: Number(((darkRegionAnomalies / Math.max(1, totalRegions)) * 100).toFixed(2)),
        lightAnomalyPct: Number(((lightRegionAnomalies / Math.max(1, totalRegions)) * 100).toFixed(2)),
        saturatedPct: Number(((saturatedCount / Math.max(1, total)) * 100).toFixed(2)),
        accentSharePct: Number(((accentShareCount / Math.max(1, total)) * 100).toFixed(2)),
      };
    },
    { base64: b64, m: mode }
  );
}

async function captureSuiteForMode(browser: Browser, mode: 'light' | 'dark', outDir: string) {
  const modeDir = path.join(outDir, mode);
  fs.mkdirSync(modeDir, { recursive: true });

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
  await delay(1200);
  await page.evaluate(() => (window as any).__SpendSense__?.closeIntegrityAlert?.());
  await seedRichShowcaseInPage(page);

  // Geist font check
  const fontInfo = await page.evaluate(async () => {
    await document.fonts.ready;
    return {
      geist400: document.fonts.check('400 16px Geist'),
      geist600: document.fonts.check('600 22px Geist'),
      loadedFamilies: Array.from(document.fonts).map((f) => `${f.family}:${f.weight}:${f.status}`).slice(0, 6),
    };
  });

  const auditRows: Array<any> = [];

  const captureScreen = async (name: string) => {
    await delay(450);
    const pngPath = path.join(modeDir, `${name}.png`);
    const buf = await page.screenshot({ path: pngPath });
    const metrics = await measureScreenshotMetrics(page, buf, mode);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    auditRows.push({ mode, name, overflow, ...metrics });
    console.log(`  [${mode}] ${name.padEnd(18)} | dark<0.35=${metrics.darkAnomalyPct}% | light>0.65=${metrics.lightAnomalyPct}% | sat>35%=${metrics.saturatedPct}% | accent=${metrics.accentSharePct}% | overflow=${overflow}px`);
  };

  // Primary tabs
  for (const tab of ['home', 'expenses', 'lend', 'summary', 'chat']) {
    await page.locator(`#nav-tab-${tab}`).click();
    await delay(400);
    await captureScreen(tab);
  }

  // Sheets & overlays
  await page.locator('#nav-tab-home').click();
  await delay(250);
  await page.locator('button[aria-label="Settings"]').first().click();
  await delay(500);
  await captureScreen('settings');

  // SMS Inbox sheet inside Settings
  const smsRow = page.locator('text="Detected SMS Inbox"').first();
  if (await smsRow.isVisible()) {
    await smsRow.click();
    await delay(450);
    await captureScreen('sms-inbox');
    await page.keyboard.press('Escape');
    await delay(300);
  }
  await page.keyboard.press('Escape');
  await delay(300);

  // Add Expense sheet
  await page.locator('#nav-tab-expenses').click();
  await delay(350);
  await page.locator('button[aria-label="Add"]').first().click();
  await delay(450);
  await captureScreen('add-expense');
  await page.keyboard.press('Escape');
  await delay(350);

  // Split Bill sheet (click visible SplitBadge button if present)
  const splitBadge = page.locator('button:has-text("Split")').first();
  if (await splitBadge.isVisible().catch(() => false)) {
    await splitBadge.click();
    await delay(450);
    await captureScreen('split-bill');
    await page.keyboard.press('Escape');
    await delay(300);
  }

  // Lend sheets: Add Loan, Record Payment, Borrower Profile
  await page.locator('#nav-tab-lend').click();
  await delay(350);
  await page.locator('button[aria-label="Add New Loan"]').first().click();
  await delay(450);
  await captureScreen('add-loan');
  await page.keyboard.press('Escape');
  await delay(300);

  const payBtn = page.locator('button[aria-label^="Record payment for "]').first();
  if (await payBtn.isVisible().catch(() => false)) {
    await payBtn.click();
    await delay(450);
    await captureScreen('record-payment');
    await page.keyboard.press('Escape');
    await delay(300);
  }

  const profileBtn = page.locator('[data-testid="borrower-profile-btn"]').first();
  if (await profileBtn.isVisible().catch(() => false)) {
    await profileBtn.click();
    await delay(450);
    await captureScreen('borrower-profile');
    await page.keyboard.press('Escape');
    await delay(300);
  }

  // Empty states
  await page.evaluate(async () => {
    const ss = (window as any).__SpendSense__;
    const db = await ss.getDb();
    for (const t of ['split_shares', 'split_groups', 'receipts', 'expenses', 'payments', 'lendings', 'borrowers', 'goals', 'subscriptions']) {
      await db.run(`DELETE FROM ${t};`);
    }
    ss.dataEvents.emit('expenses:changed');
    ss.dataEvents.emit('lendings:changed');
    ss.dataEvents.emit('goals:changed');
  });
  await delay(500);

  for (const emptyTab of ['home', 'expenses', 'lend']) {
    await page.locator(`#nav-tab-${emptyTab}`).click();
    await delay(400);
    await captureScreen(`empty-${emptyTab}`);
  }

  await context.close();
  return { fontInfo, auditRows };
}

async function generateLabeledContactSheet(browser: Browser, mode: 'light' | 'dark', srcDir: string, outPng: string) {
  const names = [
    'home', 'expenses', 'lend', 'summary', 'chat',
    'settings', 'add-expense', 'add-loan', 'record-payment', 'split-bill',
    'borrower-profile', 'sms-inbox', 'empty-home', 'empty-expenses', 'empty-lend',
  ].filter((n) => fs.existsSync(path.join(srcDir, mode, `${n}.png`)));

  const bgColor = mode === 'light' ? '#F2F3F6' : '#0B0C0F';
  const textColor = mode === 'light' ? '#18181B' : '#F4F4F5';
  const borderColor = mode === 'light' ? 'rgba(0,0,0,0.1)' : 'rgba(255,255,255,0.14)';

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    body { margin: 0; padding: 32px; background: ${bgColor}; color: ${textColor}; font-family: 'Geist', sans-serif; width: 1920px; box-sizing: border-box; }
    h1 { margin: 0 0 24px 0; font-size: 28px; font-weight: 700; text-align: center; }
    .grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 24px; }
    .card { display: flex; flex-direction: column; align-items: center; gap: 10px; }
    .label { font-size: 14px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em; opacity: 0.85; }
    img { width: 320px; height: auto; border-radius: 22px; border: 1px solid ${borderColor}; box-shadow: 0 10px 28px rgba(0,0,0,0.18); }
  </style></head><body>
    <h1>SpendSense Stage 4 Contact Sheet — ${mode.toUpperCase()} (${names.length} Views)</h1>
    <div class="grid">
      ${names.map((n) => `<div class="card"><span class="label">${n}</span><img src="file://${path.join(srcDir, mode, `${n}.png`).replace(/\\/g, '/')}" /></div>`).join('')}
    </div>
  </body></html>`;

  const htmlPath = path.join(srcDir, `temp-contact-${mode}.html`);
  fs.writeFileSync(htmlPath, html, 'utf8');
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  await page.goto(`file://${htmlPath.replace(/\\/g, '/')}`, { waitUntil: 'load' });
  await delay(400);
  fs.mkdirSync(path.dirname(outPng), { recursive: true });
  await page.screenshot({ path: outPng, fullPage: true });
  const dims = await page.evaluate(() => ({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight }));
  await page.close();
  fs.unlinkSync(htmlPath);
  assert(dims.w < 4000, `Contact sheet width ${dims.w}px exceeds 4000px limit`);
  console.log(`[Contact] Generated ${outPng} (${dims.w}x${dims.h} < 4000px wide)`);
}

async function main() {
  const roundArg = process.argv.find((a) => a.startsWith('--round='))?.split('=')[1] || 'r0';
  const outDir = path.resolve(`docs/screens/overnight/stage4/${roundArg}`);
  fs.mkdirSync(outDir, { recursive: true });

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

    console.log(`\n=== STAGE 4 DESIGN QUALITY CAPTURE & PIXEL AUDIT (${roundArg}) ===`);
    const lightRes = await captureSuiteForMode(browser, 'light', outDir);
    const darkRes = await captureSuiteForMode(browser, 'dark', outDir);

    assert(lightRes.fontInfo.geist400 && lightRes.fontInfo.geist600, `Geist font failed to load: ${JSON.stringify(lightRes.fontInfo)}`);
    console.log(`\n[Font] Geist loaded verified:`, lightRes.fontInfo.loadedFamilies);

    for (const r of lightRes.auditRows) {
      assert(r.overflow === 0, `[${r.mode}] ${r.name} overflow=${r.overflow}px`);
      assert(r.darkAnomalyPct <= 2.0, `[${r.mode}] ${r.name} dark<0.35=${r.darkAnomalyPct}% > 2%`);
      assert(r.saturatedPct <= 12.0, `[${r.mode}] ${r.name} sat>35%=${r.saturatedPct}% > 12%`);
    }
    for (const r of darkRes.auditRows) {
      assert(r.overflow === 0, `[${r.mode}] ${r.name} overflow=${r.overflow}px`);
      assert(r.lightAnomalyPct <= 2.0, `[${r.mode}] ${r.name} light>0.65=${r.lightAnomalyPct}% > 2%`);
      assert(r.saturatedPct <= 12.0, `[${r.mode}] ${r.name} sat>35%=${r.saturatedPct}% > 12%`);
    }

    if (roundArg === 'final' || roundArg === 'r2') {
      await generateLabeledContactSheet(browser, 'light', outDir, path.resolve('docs/screens/p4/contact-light.png'));
      await generateLabeledContactSheet(browser, 'dark', outDir, path.resolve('docs/screens/p4/contact-dark.png'));
    }

    fs.writeFileSync(path.join(outDir, 'audit-metrics.json'), JSON.stringify({ light: lightRes, dark: darkRes }, null, 2));
    console.log(`\n✅ Stage 4 capture (${roundArg}) & pixel luminance/saturation/font/overflow checks PASSED!`);
  } finally {
    await browser?.close().catch(() => {});
    server?.httpServer?.close();
  }
}

main().catch((err) => {
  console.error('❌ Stage 4 script failed:', err);
  process.exit(1);
});
