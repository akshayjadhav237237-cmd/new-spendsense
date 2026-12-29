/**
 * UI regressions from the launch audit, checked in the built app:
 * Android Back, long totals, 320 px layouts, Hide amounts, missing budget,
 * the voice notice, double taps and the privacy policy.
 */
import assert from 'node:assert/strict';
import { QaBrowser, insertExpense, insertLoan, sleep, type Phone } from './qaBrowser';

const checks: Array<{ name: string; run: (qa: QaBrowser) => Promise<void> }> = [];
const check = (name: string, run: (qa: QaBrowser) => Promise<void>) => checks.push({ name, run });

const setSetting = (key: string, value: string): [string, unknown[]] => [
  'INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?);',
  [key, value, Date.now()],
];

/** Controls whose right edge is off the screen, outside intended horizontal scrollers. */
const offscreen = (phone: Phone) =>
  phone.page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('button, input, [role="tab"], [role="tablist"]'))
      .filter((el) => {
        const r = el.getBoundingClientRect();
        if (!r.width || el.closest('.no-scrollbar[role], .overflow-x-auto')) return false;
        return r.right > innerWidth + 0.5 || r.left < -0.5;
      })
      .map((el) => `${el.getAttribute('aria-label') || el.innerText} (${Math.round(el.getBoundingClientRect().right)})`)
  );

/** Money text that overflows its own box, or a box above it that would clip it. */
const clippedAmounts = (phone: Phone) =>
  phone.page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('span.font-tabular'))
      .filter((el) => /\d/.test(el.innerText) && el.getBoundingClientRect().width > 0)
      .filter((el) => {
        const right = el.getBoundingClientRect().right;
        for (let p = el.parentElement; p && p.id !== 'root'; p = p.parentElement) {
          const cs = getComputedStyle(p);
          if (cs.overflowX !== 'visible' && right > p.getBoundingClientRect().right + 1) return true;
        }
        return false;
      })
      .map((el) => el.innerText)
  );

const openVoice = async (phone: Phone) => {
  await phone.page.locator('[data-testid="home-radial-trigger"]').click();
  await sleep(400);
  await phone.page.locator('[data-testid="home-radial-voice"]').click();
  await phone.page.waitForSelector('#voice-manual-input');
  await sleep(700);
};

const fakeSpeech = () => {
  (window as any).__micStarts = 0;
  class FakeRecognition {
    onstart?: () => void;
    onend?: () => void;
    start() {
      (window as any).__micStarts++;
      setTimeout(() => this.onstart?.(), 20);
    }
    stop() {
      this.onend?.();
    }
    abort() {}
  }
  (window as any).SpeechRecognition = FakeRecognition;
  (window as any).webkitSpeechRecognition = FakeRecognition;
};

check('Android Back closes the Home add menu first, then leaves the app', async (qa) => {
  const phone = await qa.openPhone();
  await phone.page.locator('[data-testid="home-radial-trigger"]').click();
  await phone.page.waitForSelector('[role="menu"][aria-label="Quick add"]');
  await sleep(300);
  assert.equal(await phone.back(), 'closed_sheet');
  assert.equal(
    await phone.page.locator('[data-testid="home-radial-trigger"]').getAttribute('aria-expanded'),
    'false',
    'menu is closed'
  );
  await phone.page.waitForSelector('[role="menu"]', { state: 'detached', timeout: 2000 });
  assert.equal(await phone.back(), 'exit');
  await phone.close();
});

check('Android Back closes the row menu and the sort menu before changing tab', async (qa) => {
  const phone = await qa.openPhone();
  await phone.run([insertExpense('e1', 120, 'Chai', Date.now())], 'expenses:changed');
  await phone.tab('expenses');
  for (const opener of ['button[aria-label="Sort"]', 'button[aria-label="Actions for Chai"]']) {
    await phone.page.locator(opener).click();
    await phone.page.waitForSelector('[role="menu"]');
    assert.equal(await phone.back(), 'closed_sheet', opener);
    assert.equal(await phone.page.locator('[role="menu"]').count(), 0, opener);
  }
  assert.equal(await phone.back(), 'switched_to_home');
  await phone.close();
});

for (const width of [320, 390]) {
  check(`Long totals are shortened, never cut mid-number (${width}px)`, async (qa) => {
    const phone = await qa.openPhone({ width, height: 700 });
    await phone.run(
      [
        insertExpense('big', 99999999.99, 'Flat', Date.now()),
        ...insertLoan('l1', 'Asha', 12505850),
        ...insertLoan('l2', 'Ravi', 1055850, 'borrowed'),
      ],
      'expenses:changed',
      'lendings:changed'
    );
    for (const tab of ['home', 'expenses', 'summary'] as const) {
      await phone.tab(tab);
      await sleep(300);
      assert.deepEqual(await clippedAmounts(phone), [], `${tab}: clipped amounts`);
    }
    await phone.tab('home');
    const tile = phone.page.locator('button[aria-label^="To collect, "]');
    assert.match((await tile.getAttribute('aria-label'))!, /1,25,05,850/, 'the label always has the full figure');
    assert.match(await tile.innerText(), width === 320 ? /1\.25Cr/ : /1\.25Cr|1,25,05,850/);
    await phone.close();
  });
}

check('Nothing is pushed off a 320px screen', async (qa) => {
  const phone = await qa.openPhone({ width: 320, height: 640, init: fakeSpeech });
  await phone.run([insertExpense('e1', 120, 'Chai', Date.now())], 'expenses:changed');
  await phone.tab('expenses');
  assert.deepEqual(await offscreen(phone), [], 'expenses header');
  const all = await phone.page.locator('[role="tab"][aria-label="All"]').boundingBox();
  assert.ok(all!.width >= 44, `All chip is ${all!.width}px wide`);
  await phone.page.locator('button:has-text("Select")').click();
  await sleep(200);
  assert.deepEqual(await offscreen(phone), [], 'select mode header');
  await phone.tab('home');
  await phone.page.locator('button[aria-label="Settings"]').click();
  await phone.page.waitForSelector('[data-settings-scroll]');
  await sleep(300);
  assert.deepEqual(await offscreen(phone), [], 'settings');
  await phone.back();
  await openVoice(phone);
  assert.deepEqual(await offscreen(phone), [], 'voice sheet');
  await phone.close();
});

check('Hide amounts: no figure on screen or in accessibility text', async (qa) => {
  const phone = await qa.openPhone();
  const now = Date.now();
  await phone.run(
    [
      insertExpense('e1', 4321, 'Dinner', now),
      insertExpense('e0', 100, 'Earlier', new Date(new Date().getFullYear(), new Date().getMonth() - 1, 10).getTime()),
      ["INSERT INTO split_groups (id, expense_id, total, mode, created_at) VALUES ('g', 'e1', 4321, 'equal', ?);", [now]],
      ["INSERT INTO split_shares (id, group_id, borrower_id, share, lending_id, created_at) VALUES ('s', 'g', 'user', 2111, NULL, ?);", [now]],
      ...insertLoan('l1', 'Asha', 7654),
      setSetting('monthly_budget', '45678'),
      setSetting('hide_amounts', '1'),
    ],
    'expenses:changed',
    'lendings:changed'
  );
  // The app reads the switch from settings on start; use the real button.
  await phone.page.locator('button[aria-label="Hide amounts"], button[aria-label="Show amounts"]').first().click();
  await sleep(400);
  if (await phone.page.locator('button[aria-label="Hide amounts"]').count()) {
    await phone.page.locator('button[aria-label="Hide amounts"]').click();
    await sleep(400);
  }
  const leaks = () =>
    phone.page.evaluate(() => {
      const money = /[₹$€£¥]\s?\d|4,?321|2,?111|7,?654|45,?678/;
      const out: string[] = [];
      document.querySelectorAll('[aria-label], [aria-valuetext], [aria-valuenow], [title]').forEach((el) => {
        // The calendar belongs to another feature and has its own test.
        if (el.closest('[data-date]') || / \d{4}: /.test(el.getAttribute('aria-label') || '')) return;
        for (const a of ['aria-label', 'aria-valuetext', 'aria-valuenow', 'title']) {
          const v = el.getAttribute(a);
          if (v && money.test(v)) out.push(`${a}=${v}`);
        }
      });
      const hero = document.querySelector('[role="tabpanel"]') as HTMLElement;
      const text = Array.from(hero.querySelectorAll('.font-tabular')).map((e) => (e as HTMLElement).innerText);
      out.push(...text.filter((t) => money.test(t)));
      return out;
    });
  assert.deepEqual(await leaks(), [], 'home');
  assert.equal(
    await phone.page.locator('button button, button [role="button"]').count(),
    0,
    'no button inside a button on Home'
  );
  await phone.tab('expenses');
  assert.deepEqual(await leaks(), [], 'expenses');
  await phone.page.locator('button[aria-label="Actions for Dinner"]').click();
  await phone.page.locator('[role="menuitem"]:has-text("Delete")').click();
  await phone.page.waitForSelector('[role="alertdialog"]');
  assert.doesNotMatch(await phone.page.locator('[role="alertdialog"]').innerText(), /4,?321/, 'delete dialog');
  await phone.back();
  await phone.tab('summary');
  await sleep(500);
  assert.deepEqual(await leaks(), [], 'summary');
  await phone.close();
});

check('No budget set: Home shows spending only and Settings is empty', async (qa) => {
  const phone = await qa.openPhone();
  await phone.run([insertExpense('e1', 500, 'Books', Date.now())], 'expenses:changed');
  const hero = phone.page.locator('section[aria-label="Spending overview"]');
  const text = await hero.innerText();
  assert.match(text, /Spent this month/);
  assert.match(text, /500/);
  assert.doesNotMatch(text, /25,000|30,000|Safe to spend|Tight/);
  assert.equal(await hero.locator('[role="progressbar"]').count(), 0);

  await hero.locator('button:has-text("Set a budget")').click();
  const input = phone.page.locator('input[aria-label="Monthly budget"]');
  await input.waitFor();
  assert.equal(await input.inputValue(), '');
  await sleep(300);
  assert.equal(await input.evaluate((el) => el === document.activeElement), true, 'opens at the budget field');
  await sleep(1200);
  assert.equal((await phone.query("SELECT value FROM settings WHERE key = 'monthly_budget';")).length, 0, 'opening saves nothing');

  await input.fill('20000');
  await input.press('Enter');
  await sleep(500);
  await phone.back();
  await sleep(300);
  assert.match(await hero.innerText(), /Safe to spend today[\s\S]*of ₹20,000/);

  await phone.page.locator('button[aria-label="Settings"]').click();
  await phone.page.locator('button[aria-controls="settings-advanced-panel"]').click();
  await input.fill('');
  await input.press('Enter');
  await sleep(500);
  assert.equal(await phone.page.locator('text=Enter an amount').count(), 0, 'empty is allowed');
  await phone.back();
  assert.match(await hero.innerText(), /Set a budget/);
  await phone.close();
});

check('Voice explains itself before the first microphone request, once', async (qa) => {
  const phone = await qa.openPhone({ init: fakeSpeech });
  const starts = () => phone.page.evaluate(() => (window as any).__micStarts as number);
  const notice = phone.page.locator('[data-testid="voice-notice"]');

  await openVoice(phone);
  assert.match(await notice.innerText(), /may send the\s+audio to its servers/);
  assert.equal(await starts(), 0, 'nothing recorded yet');
  await notice.locator('button:has-text("Not now")').click();
  await sleep(300);
  assert.equal(await notice.count(), 0);
  assert.equal(await starts(), 0, 'Not now does not record');

  await phone.page.locator('button[aria-label="Start voice expense input"]').click();
  await sleep(200);
  assert.equal(await notice.count(), 1, 'asks again, because it was never accepted');
  await notice.locator('button:has-text("Continue")').click();
  await sleep(400);
  assert.equal(await starts(), 1);

  while ((await phone.back()) === 'closed_sheet');
  await openVoice(phone);
  assert.equal(await notice.count(), 0, 'remembered');
  assert.equal(await starts(), 2);
  assert.deepEqual(phone.errors.filter((e) => /path/.test(e)), [], 'no broken waveform path');
  await phone.close();
});

check('A triple tap on a confirm button acts once', async (qa) => {
  const phone = await qa.openPhone({ init: fakeSpeech });
  await phone.run([insertExpense('e1', 120, 'Chai', Date.now())], 'expenses:changed');
  await phone.tab('expenses');
  await phone.page.locator('button[aria-label="Actions for Chai"]').click();
  await phone.page.locator('[role="menuitem"]:has-text("Delete")').click();
  await phone.page.waitForSelector('[role="alertdialog"]');
  await sleep(250);
  await phone.page.evaluate(() => {
    const b = Array.from(document.querySelectorAll<HTMLElement>('[role="alertdialog"] button')).pop()!;
    b.click();
    b.click();
    b.click();
  });
  await sleep(500);
  assert.equal(await phone.page.locator('text=Expense deleted').count(), 1);

  await phone.tab('home');
  await openVoice(phone);
  await phone.page.fill('#voice-manual-input', '50 chai, 20 auto and 300 books');
  await phone.page.locator('button[aria-label="Read this"]').click();
  const addAll = phone.page.locator('button:has-text("Add all 3")');
  await addAll.waitFor();
  await addAll.evaluate((b: HTMLElement) => {
    b.click();
    b.click();
    b.click();
  });
  await sleep(1200);
  assert.equal(Number((await phone.query('SELECT COUNT(*) AS n FROM expenses;'))[0].n), 3);
  await phone.close();
});

check('Privacy policy opens from Settings, offline, and Back closes it', async (qa) => {
  const phone = await qa.openPhone({ width: 320, height: 640 });
  await phone.page.locator('button[aria-label="Settings"]').click();
  await phone.page.waitForSelector('[data-settings-scroll]');
  await phone.page.context().setOffline(true);
  await phone.page.locator('text=Privacy policy').click();
  await phone.page.waitForSelector('article');
  await sleep(400);
  const text = await phone.page.locator('article').innerText();
  for (const fact of [/no internet permission/, /speech service/, /text of the message is not stored/, /under 18/, /Erase all data/, /github\.com/]) {
    assert.match(text, fact);
  }
  assert.ok(
    await phone.page.locator('article').evaluate((el) => el.scrollWidth <= el.clientWidth),
    'long link wraps at 320px'
  );
  assert.equal(await phone.back(), 'closed_sheet');
  assert.equal(await phone.page.locator('article').count(), 0);
  assert.equal(await phone.page.locator('[data-settings-scroll]').count(), 1, 'Settings is still open');
  await phone.close();
});

check('With reduced motion the voice wave stands still', async (qa) => {
  const phone = await qa.openPhone({ init: fakeSpeech });
  await phone.page.emulateMedia({ reducedMotion: 'reduce' });
  await phone.page.evaluate(() => localStorage.setItem('spendsense_voice_notice_accepted', '1'));
  await phone.page.reload();
  await phone.page.waitForSelector('#nav-tab-home');
  await sleep(800);
  await openVoice(phone);
  const wave = phone.page.locator('svg[viewBox="0 0 400 32"] path');
  const first = await wave.getAttribute('d');
  await sleep(500);
  assert.equal(await wave.getAttribute('d'), first);
  await phone.close();
});

check('SMS View button closes Settings and opens SMS activity', async (qa) => {
  const phone = await qa.openPhone();
  // 1. Open Settings, trigger auto-add notice, tap View
  await phone.page.locator('button[aria-label*="Settings" i]').first().click();
  await phone.page.waitForSelector('[data-settings-scroll]');
  await phone.page.evaluate(() => {
    window.dispatchEvent(
      new CustomEvent('spendsense:sms-auto-added', {
        detail: { expenses: 1, repayments: 0, highlightIds: ['sms_test_view'] },
      })
    );
  });
  await phone.page.locator('button:has-text("View")').first().click();
  await phone.page.waitForSelector('h2:has-text("Added from SMS")', { timeout: 5000 });
  assert.equal(await phone.page.locator('[data-settings-scroll]').count(), 0, 'Settings closed after tapping View');
  assert.equal(
    await phone.page.locator('main[data-active-tab]').getAttribute('data-active-tab'),
    'expenses',
    'Switched to expenses tab'
  );

  // 2. Switch to Expenses list while already on Expenses, trigger again, tap View
  await phone.page.locator('[role="tablist"][aria-label="Expenses view"] [role="tab"]:has-text("Expenses")').click();
  await phone.page.waitForSelector('h2:has-text("Added from SMS")', { state: 'detached' });
  await phone.page.evaluate(() => {
    window.dispatchEvent(
      new CustomEvent('spendsense:sms-auto-added', {
        detail: { expenses: 1, repayments: 0, highlightIds: ['sms_test_view_2'] },
      })
    );
  });
  await phone.page.locator('button:has-text("View")').first().click();
  await phone.page.waitForSelector('h2:has-text("Added from SMS")', { timeout: 5000 });
  await phone.close();
});

const smsRow = (
  id: string,
  amount: number,
  merchant: string,
  direction: 'debit' | 'credit',
  status = 'pending'
): [string, unknown[]] => [
  `INSERT INTO sms_inbox (id, sender, body_hash, amount, merchant, direction, parsed_at, status)
   VALUES (?, 'VM-HDFCBK', ?, ?, ?, ?, ?, ?);`,
  [id, id, amount, merchant, direction, Date.now() - 60_000, status],
];

check('Money lent, seen in an SMS, goes to Lend and back without counting twice', async (qa) => {
  const phone = await qa.openPhone({ width: 320, height: 800 });
  const total = async (sql: string) => Number(((await phone.query(sql)) as any[])[0].n);
  const spent = () => total('SELECT COALESCE(SUM(amount), 0) AS n FROM expenses;');
  const lent = () => total("SELECT COALESCE(SUM(amount), 0) AS n FROM lendings WHERE type = 'lent';");
  const balance = () => total('SELECT COALESCE(SUM(balance), 0) AS n FROM accounts;');
  const start = await balance();

  await phone.run([smsRow('s1', 1500, 'MEERA NAIR', 'debit')], 'sms:changed');
  await phone.tab('expenses');
  await phone.page.locator('[role="tab"][aria-label="SMS, 1 to review"]').click();
  await phone.page.locator('button:has-text("I lent this")').click();
  await phone.page.locator('button:has-text("Save as lent")').click();
  const row = phone.page.locator('li[data-sms-id="s1"]');
  await row.waitFor();
  assert.deepEqual([await spent(), await lent(), await balance()], [0, 1500, start], 'lent');

  await row.locator('button:has-text("Make it an expense")').click();
  await row.locator('button:has-text("I lent this")').waitFor();
  assert.deepEqual([await spent(), await lent(), await balance()], [1500, 0, start - 1500], 'moved to Expenses');

  await row.locator('button:has-text("Undo")').click();
  await row.waitFor({ state: 'detached' });
  assert.deepEqual([await spent(), await lent(), await balance()], [0, 0, start], 'undone');
  await phone.page.waitForSelector('[role="tab"][aria-label="SMS, 1 to review"]');
  assert.deepEqual(await offscreen(phone), []);
  await phone.close();
});

check('Money received is never offered as an expense, and shops can be added together', async (qa) => {
  const phone = await qa.openPhone();
  await phone.run(
    [
      smsRow('in', 700, 'MEERA NAIR', 'credit'),
      smsRow('shop1', 450, 'SWIGGY', 'debit'),
      smsRow('shop2', 320, 'ZOMATO', 'debit'),
      smsRow('person', 900, 'KABIR SHAH', 'debit'),
    ],
    'sms:changed'
  );
  await phone.tab('expenses');
  await phone.page.locator('[role="tab"][aria-label^="SMS"]').click();
  await phone.page.locator('button:has-text("Add all as expenses")').click();
  await phone.page.waitForSelector('[role="tab"][aria-label="SMS, 2 to review"]');
  const rows = (await phone.query("SELECT id FROM sms_inbox WHERE status = 'pending' ORDER BY id;")) as any[];
  assert.deepEqual(rows.map((r) => r.id), ['in', 'person'], 'people wait for the user');
  assert.equal(await phone.page.getByRole('button', { name: 'Expense', exact: true }).count(), 1, 'only for money out');
  assert.equal(await phone.page.getByRole('button', { name: 'I borrowed this' }).count(), 1);
  await phone.close();
});

check('The Expenses / SMS switch stays below the status bar', async (qa) => {
  const phone = await qa.openPhone();
  await phone.page.evaluate(() => document.documentElement.style.setProperty('--ss-inset-top', '40px'));
  await phone.tab('expenses');
  const bar = phone.page.locator('[role="tablist"][aria-label="Expenses view"]');
  for (const view of ['Expenses', 'SMS']) {
    await bar.locator(`[role="tab"]:has-text("${view}")`).click();
    await sleep(300);
    const box = (await bar.boundingBox())!;
    assert.ok(box.y >= 40 && box.y < 60, `${view}: switch at ${box.y}px`);
  }
  await phone.close();
});

async function main() {
  const only = process.argv[2];
  const qa = await QaBrowser.start(4186);
  let failed = 0;
  const selected = checks.filter((c) => !only || c.name.includes(only));
  for (const c of selected) {
    try {
      await c.run(qa);
      console.log(`[PASS] ${c.name}`);
    } catch (err: any) {
      failed++;
      console.error(`[FAIL] ${c.name}\n       ${err?.message ?? err}`);
    }
  }
  await qa.stop();
  console.log(`\nUI REGRESSIONS: ${selected.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
