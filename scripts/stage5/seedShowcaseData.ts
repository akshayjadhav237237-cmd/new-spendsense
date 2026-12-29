import type { Page } from 'playwright';

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function seedShowcaseData(page: Page) {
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
      { id: 'acc_hdfc_bank', name: 'Salary account', type: 'bank', balance: 84263, is_default: 1 },
      { id: 'acc_cash_default', name: 'Cash', type: 'cash', balance: 1840, is_default: 0 },
      { id: 'acc_icici_card', name: 'Credit card', type: 'card', balance: 18920, is_default: 0 },
    ];
    for (const a of accounts) {
      await db.run(
        "INSERT OR REPLACE INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at) VALUES (?, ?, ?, ?, '₹', ?, ?, ?);",
        [a.id, a.name, a.type, a.balance, a.is_default, now - 90 * ONE_DAY, now]
      );
    }

    const borrowers = [
      { id: 'bor_rahul', name: 'Rahul Sharma', phone: '+91 98765 43210', email: 'rahul.s@example.com', notes: 'college friend' },
      { id: 'bor_priya', name: 'Priya Mehta', phone: '+91 98234 56781', email: 'priya.m@example.com', notes: 'office' },
      { id: 'bor_neha', name: 'Neha Kulkarni', phone: '+91 99102 33445', email: 'neha.k@example.com', notes: '' },
      { id: 'bor_arjun', name: 'Arjun Kapoor', phone: '+91 97123 45678', email: 'arjun.k@example.com', notes: 'cycling group' },
    ];
    for (const b of borrowers) {
      await db.run(
        'INSERT OR REPLACE INTO borrowers (id, name, phone, email, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?);',
        [b.id, b.name, b.phone, b.email, b.notes, now - 45 * ONE_DAY, now]
      );
    }

    const lendings = [
      { id: 'len_rahul_goa', bor: 'bor_rahul', amt: 4850, type: 'lent', due: now + 5 * ONE_DAY, status: 'pending', note: 'Goa villa share', created: now - 1 * ONE_DAY },
      { id: 'len_priya_conf', bor: 'bor_priya', amt: 3200, type: 'lent', due: now + 9 * ONE_DAY, status: 'pending', note: 'conference ticket', created: now - 8 * ONE_DAY },
      { id: 'len_neha_lens', bor: 'bor_neha', amt: 4200, type: 'lent', due: now - 4 * ONE_DAY, status: 'overdue', note: 'lens deposit', created: now - 20 * ONE_DAY },
      { id: 'len_arjun_show', bor: 'bor_arjun', amt: 1750, type: 'borrowed', due: now + 6 * ONE_DAY, status: 'pending', note: 'concert ticket', created: now - 12 * ONE_DAY },
      { id: 'len_rahul_dinner', bor: 'bor_rahul', amt: 2380, type: 'lent', due: now - 10 * ONE_DAY, status: 'settled', note: 'team dinner', created: now - 18 * ONE_DAY },
    ];
    for (const l of lendings) {
      await db.run(
        'INSERT OR REPLACE INTO lendings (id, borrower_id, amount, type, due_date, status, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);',
        [l.id, l.bor, l.amt, l.type, l.due, l.status, l.note, l.created, now]
      );
    }

    const payments = [
      { id: 'pay_1', lid: 'len_rahul_goa', amt: 2000, date: now - 3 * ONE_DAY, note: 'UPI' },
      { id: 'pay_2', lid: 'len_neha_lens', amt: 1200, date: now - 6 * ONE_DAY, note: 'cash' },
      { id: 'pay_3', lid: 'len_rahul_dinner', amt: 2380, date: now - 7 * ONE_DAY, note: 'GPay' },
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
      { id: 'exp_01', cat: 'cat_food', amt: 2385, note: 'Brunch with friends', daysAgo: 0, mode: 'upi', acc: 'acc_hdfc_bank', receipt: true, at: [13, 15] },
      { id: 'exp_02', cat: 'cat_coffee', amt: 260, note: 'Filter coffee', daysAgo: 0, mode: 'upi', acc: 'acc_hdfc_bank', receipt: true, at: [9, 10] },
      { id: 'exp_03', cat: 'cat_transport', amt: 687, note: 'Cab to airport', daysAgo: Math.min(1, maxOffsetDays), mode: 'card', acc: 'acc_icici_card', receipt: true, at: [6, 40] },
      { id: 'exp_04', cat: 'cat_shopping', amt: 1799, note: 'Hoodie', daysAgo: Math.min(1, maxOffsetDays), mode: 'card', acc: 'acc_icici_card', receipt: false, at: [18, 25] },
      { id: 'exp_05', cat: 'cat_utilities', amt: 1179, note: 'Airtel wifi', daysAgo: Math.min(2, maxOffsetDays), mode: 'upi', acc: 'acc_hdfc_bank', receipt: false, at: [11, 5] },
      { id: 'exp_06', cat: 'cat_food', amt: 412, note: 'Lunch at work', daysAgo: Math.min(2, maxOffsetDays), mode: 'upi', acc: 'acc_hdfc_bank', receipt: false, at: [13, 50] },
      { id: 'exp_07', cat: 'cat_health', amt: 646, note: 'Medicines', daysAgo: Math.min(3, maxOffsetDays), mode: 'cash', acc: 'acc_cash_default', receipt: false, at: [20, 15] },
      { id: 'exp_08', cat: 'cat_entertainment', amt: 649, note: 'Movie streaming', daysAgo: Math.min(3, maxOffsetDays), mode: 'card', acc: 'acc_icici_card', receipt: false, at: [8, 0] },
      { id: 'exp_09', cat: 'cat_study', amt: 1449, note: 'DDIA book', daysAgo: Math.min(4, maxOffsetDays), mode: 'card', acc: 'acc_icici_card', receipt: false, at: [16, 30] },
      { id: 'exp_10', cat: 'cat_gym', amt: 2100, note: 'Gym', daysAgo: Math.min(5, maxOffsetDays), mode: 'upi', acc: 'acc_hdfc_bank', receipt: false, at: [7, 20] },
      { id: 'exp_11', cat: 'cat_shopping', amt: 2499, note: 'Linen shirt', daysAgo: Math.min(6, maxOffsetDays), mode: 'card', acc: 'acc_icici_card', receipt: false, at: [17, 45] },
      { id: 'exp_12', cat: 'cat_food', amt: 1863, note: 'Groceries', daysAgo: Math.min(6, maxOffsetDays), mode: 'upi', acc: 'acc_hdfc_bank', receipt: false, at: [19, 30] },
    ];
    for (let i = 0; i < curExpenses.length; i++) {
      const e = curExpenses[i];
      // Realistic time of day; if that time hasn't come yet today, use a few minutes ago.
      const d = new Date(now - e.daysAgo * ONE_DAY);
      d.setHours(e.at[0], e.at[1], 0, 0);
      let t = d.getTime();
      if (t > now) t = now - (i + 1) * 7 * 60000;
      const dt = Math.max(currentMonthStart + 3600000, t);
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
        [`exp_prev_${i}`, pastCats[i % pastCats.length], [318, 742, 129, 1460, 86, 540, 2210, 299, 655, 180, 970, 1349, 245, 612, 88, 1105][i - 1], ['Dinner out', 'Groceries', 'Auto', 'Electricity bill', 'Chai', 'Takeaway', 'Shoes', 'Movie', 'Petrol', 'Coffee', 'Snacks', 'Haircut', 'Bike taxi', 'Dinner', 'Chai', 'Gift for Mom'][i - 1], dt, dt, dt]
      );
    }

    await db.run("INSERT INTO split_groups (id, expense_id, total, mode, created_at) VALUES ('sg_1', 'exp_01', 2385, 'equal', ?);", [now]);
    await db.run("INSERT INTO split_shares (id, group_id, borrower_id, share, lending_id, created_at) VALUES ('ss_1', 'sg_1', 'user', 795, NULL, ?);", [now]);
    await db.run("INSERT INTO split_shares (id, group_id, borrower_id, share, lending_id, created_at) VALUES ('ss_2', 'sg_1', 'bor_rahul', 795, 'len_rahul_dinner', ?);", [now]);
    await db.run("INSERT INTO split_shares (id, group_id, borrower_id, share, lending_id, created_at) VALUES ('ss_3', 'sg_1', 'bor_priya', 795, NULL, ?);", [now]);

    await db.run(
      "INSERT INTO goals (id, name, target_amount, current_amount, deadline, color, icon, status, created_at) VALUES ('goal_1', 'Emergency fund', 100000, 68400, ?, '#10B981', 'Shield', 'active', ?);",
      [now + 60 * ONE_DAY, now - 30 * ONE_DAY]
    );
    await db.run(
      "INSERT INTO goals (id, name, target_amount, current_amount, deadline, color, icon, status, created_at) VALUES ('goal_2', 'Japan trip', 150000, 51250, ?, '#3B82F6', 'Airplane', 'active', ?);",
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
      "INSERT INTO subscriptions (id, merchant, amount, interval_days, next_due, status, category_id, created_at, updated_at) VALUES ('sub_1', 'Movie streaming', 649, 30, ?, 'active', 'cat_entertainment', ?, ?);",
      [now + 3 * ONE_DAY, now - 30 * ONE_DAY, now]
    );

    const smsRows = [
      { id: 'sms_1', sender: 'VM-MYBANK', amt: 485, merchant: 'Corner Grocers', dir: 'debit', status: 'pending', body: 'Rs. 485.00 debited from A/c **4521 to CORNER GROCERS via UPI.', last4: '4521' },
      { id: 'sms_2', sender: 'VK-MYCARD', amt: 1899, merchant: 'City Books', dir: 'debit', status: 'pending', body: 'INR 1,899.00 spent on Card XX8910 at CITY BOOKS.', last4: '8910' },
      { id: 'sms_3', sender: 'VM-MYBANK', amt: 2000, merchant: 'Rahul Sharma', dir: 'credit', status: 'pending', body: 'INR 2,000.00 credited to A/c XX2210 from RAHUL SHARMA.', last4: '2210' },
    ];
    for (let i = 0; i < smsRows.length; i++) {
      const s = smsRows[i];
      await db.run(
        'INSERT INTO sms_inbox (id, sms_id, sender, body_hash, amount, merchant, direction, parsed_at, status, raw_body, account_last4) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
        [s.id, s.id, s.sender, `showcase_hash_${i}`, s.amt, s.merchant, s.dir, now - (i + 1) * 1800000, s.status, s.body, s.last4]
      );
    }

    await db.run("INSERT INTO chat (id, role, content, metadata, created_at) VALUES ('c1', 'user', 'How much did I spend this month?', NULL, ?);", [now - 600000]);
    await db.run("INSERT INTO chat (id, role, content, metadata, created_at) VALUES ('c2', 'assistant', 'So far this month you''ve spent **₹14,338** across 12 expenses.\n\nWhere it went:\n• Shopping: ₹4,298 (30%)\n• Food: ₹3,070 (21%)\n• Gym: ₹2,100 (15%)', NULL, ?);", [now - 500000]);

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
