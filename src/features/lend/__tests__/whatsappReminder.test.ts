/**
 * Unit tests for WhatsApp Reminder formatting, phone normalization,
 * Android Capacitor WebView handling, and clipboard fallbacks.
 * Run with: npx tsx src/features/lend/__tests__/whatsappReminder.test.ts
 */

import assert from 'node:assert/strict';
import type { LendingWithDetails } from '../../../db/types';
import {
  buildReminderMessage,
  cleanPhoneNumber,
  copyToClipboard,
  formatWhatsAppNumber,
  getWhatsAppReminderUrl,
  normalizeStoredPhone,
  sendBatchReminders,
  sendWhatsAppMessage,
  sendWhatsAppReminder,
} from '../reminders';

function makeLending(overrides: Partial<LendingWithDetails> = {}): LendingWithDetails {
  return {
    id: 'lend-1',
    borrower_id: 'bor-1',
    borrower_name: 'Aarav',
    borrower_phone: '9876543210',
    amount: 5000,
    total_paid: 1500,
    remaining_amount: 3500,
    note: 'Dinner split',
    type: 'lent',
    status: 'partial',
    created_at: new Date('2026-01-15T10:00:00Z').getTime(),
    updated_at: new Date('2026-01-15T10:00:00Z').getTime(),
    ...overrides,
  } as LendingWithDetails;
}

interface EnvBackup {
  hasWindow: boolean;
  windowDesc: PropertyDescriptor | undefined;
  hasNavigator: boolean;
  navigatorDesc: PropertyDescriptor | undefined;
  hasDocument: boolean;
  documentDesc: PropertyDescriptor | undefined;
}

function captureEnv(): EnvBackup {
  return {
    hasWindow: Object.prototype.hasOwnProperty.call(globalThis, 'window'),
    windowDesc: Object.getOwnPropertyDescriptor(globalThis, 'window'),
    hasNavigator: Object.prototype.hasOwnProperty.call(globalThis, 'navigator'),
    navigatorDesc: Object.getOwnPropertyDescriptor(globalThis, 'navigator'),
    hasDocument: Object.prototype.hasOwnProperty.call(globalThis, 'document'),
    documentDesc: Object.getOwnPropertyDescriptor(globalThis, 'document'),
  };
}

function setGlobal(name: 'window' | 'navigator' | 'document', value: unknown) {
  Object.defineProperty(globalThis, name, {
    value,
    configurable: true,
    writable: true,
  });
}

function restoreEnv(backup: EnvBackup) {
  const restore = (
    name: 'window' | 'navigator' | 'document',
    had: boolean,
    desc: PropertyDescriptor | undefined
  ) => {
    if (had && desc) {
      Object.defineProperty(globalThis, name, desc);
    } else {
      delete (globalThis as Record<string, unknown>)[name];
    }
  };
  restore('window', backup.hasWindow, backup.windowDesc);
  restore('navigator', backup.hasNavigator, backup.navigatorDesc);
  restore('document', backup.hasDocument, backup.documentDesc);
}

interface FakeTextarea {
  value: string;
  style: Record<string, string>;
  attributes: Record<string, string>;
  parentNode: { removeChild: (el: FakeTextarea) => void } | null;
  focused: boolean;
  selected: boolean;
  selectionRange: [number, number] | null;
  setAttribute: (k: string, v: string) => void;
  focus: () => void;
  select: () => void;
  setSelectionRange: (start: number, end: number) => void;
}

function makeFakeDocument(execCopyResult = true, throwOnExec = false) {
  const appended: FakeTextarea[] = [];
  const removed: FakeTextarea[] = [];
  const execCalls: string[] = [];

  const body = {
    appendChild(el: FakeTextarea) {
      el.parentNode = body;
      appended.push(el);
    },
    removeChild(el: FakeTextarea) {
      el.parentNode = null;
      removed.push(el);
    },
  };

  const doc = {
    hidden: false,
    activeElement: null,
    body,
    createElement(tag: string) {
      assert.equal(tag, 'textarea');
      const el: FakeTextarea = {
        value: '',
        style: {},
        attributes: {},
        parentNode: null,
        focused: false,
        selected: false,
        selectionRange: null,
        setAttribute(k, v) {
          this.attributes[k] = v;
        },
        focus() {
          this.focused = true;
        },
        select() {
          this.selected = true;
        },
        setSelectionRange(start, end) {
          this.selectionRange = [start, end];
        },
      };
      return el;
    },
    execCommand(cmd: string) {
      execCalls.push(cmd);
      if (throwOnExec) throw new Error('execCommand blocked');
      return execCopyResult;
    },
    addEventListener() {},
    removeEventListener() {},
  };

  return { doc, appended, removed, execCalls };
}

async function runTests() {
  let passed = 0;
  async function test(name: string, fn: () => Promise<void> | void) {
    const backup = captureEnv();
    try {
      await fn();
      passed++;
      console.log(`PASS: ${name}`);
    } finally {
      restoreEnv(backup);
    }
  }

  // 1. Indian phone format edge cases
  await test('formats Indian phone numbers across +91, 0-prefix, (091), 0091, spaces, dashes', () => {
    const cases: Array<[string, string, string]> = [
      ['9876543210', '9876543210', '919876543210'],
      ['+91 98765 43210', '9876543210', '919876543210'],
      ['09876543210', '9876543210', '919876543210'],
      ['+91-9876-543210', '9876543210', '919876543210'],
      ['(091) 98765 43210', '9876543210', '919876543210'],
      ['0091 9876543210', '9876543210', '919876543210'],
      ['919876543210', '9876543210', '919876543210'],
      ['(+91) 98765.43210', '9876543210', '919876543210'],
      ['+91 (0) 98765 43210', '9876543210', '919876543210'],
      ['0091 09876543210', '9876543210', '919876543210'],
      ['\u202A+91 98765 43210\u202C', '9876543210', '919876543210'],
      ['tel:+91 98765-43210', '9876543210', '919876543210'],
      // Critical distinction: 10-digit starting with '91' vs 12-digit '91...' vs 11-digit '091...'
      ['9112345678', '9112345678', '919112345678'],
      ['09112345678', '9112345678', '919112345678'],
      ['+91 91123 45678', '9112345678', '919112345678'],
    ];

    for (const [input, expectedClean, expectedWa] of cases) {
      assert.equal(cleanPhoneNumber(input), expectedClean, `cleanPhoneNumber(${JSON.stringify(input)})`);
      assert.equal(formatWhatsAppNumber(input), expectedWa, `formatWhatsAppNumber(${JSON.stringify(input)})`);
    }
  });

  // 2. International phone formats
  await test('formats international phone numbers (US, UK, SG, UAE) without prepending 91', () => {
    const cases: Array<[string, string, string]> = [
      ['+1 415 555 0199', '14155550199', '+14155550199'],
      ['+1 (415) 555-0199', '14155550199', '+14155550199'],
      ['001 415 555 0199', '14155550199', '+14155550199'],
      ['+44 7911 123456', '447911123456', '+447911123456'],
      ['+44 (0) 7911 123456', '447911123456', '+447911123456'],
      ['0044 7911 123456', '447911123456', '+447911123456'],
      // 10-digit total with non-91 country code (+65 + 8 digits) must NOT get 91 prepended
      ['+65 9123 4567', '6591234567', '+6591234567'],
      ['+971 50 123 4567', '971501234567', '+971501234567'],
    ];

    for (const [input, expectedWa, expectedStored] of cases) {
      assert.equal(formatWhatsAppNumber(input), expectedWa, `formatWhatsAppNumber(${input})`);
      assert.equal(normalizeStoredPhone(input), expectedStored, `normalizeStoredPhone(${input})`);
    }
    assert.equal(normalizeStoredPhone('+91 98765 43210'), '9876543210');
  });

  // 3. Empty, short, and invalid numbers
  await test('rejects empty, short, malformed, and invalid phone strings', () => {
    const invalids = [
      '',
      '   ',
      null,
      undefined,
      '123',
      '12345',
      '987654321', // 9 digits, no CC
      '+91 98765',
      '+91 987654321', // 9 digits after +91
      '098765',
      '0123456789', // 10 digits with leading 0 (only 9 local digits)
      '91987654321', // 11 digits starting with 91
      '0000000000',
      'N/A',
      'abc',
      '98765abc43210',
      '++919876543210',
      '98765+43210',
      '98765432101234567', // > 15 digits
    ];

    for (const bad of invalids) {
      assert.equal(cleanPhoneNumber(bad), '', `cleanPhoneNumber(${String(bad)}) should be empty`);
      assert.equal(formatWhatsAppNumber(bad), '', `formatWhatsAppNumber(${String(bad)}) should be empty`);
      assert.equal(normalizeStoredPhone(bad), '', `normalizeStoredPhone(${String(bad)}) should be empty`);
    }
  });

  // 4. URL generation (wa.me + whatsapp:// + itemized message)
  await test('getWhatsAppReminderUrl builds wa.me and whatsapp:// deep links with W1-9 message', () => {
    const lending = makeLending({ borrower_phone: '(091) 98765 43210' });
    const res = getWhatsAppReminderUrl(lending);
    const expectedMsg = buildReminderMessage(lending);

    assert.equal(res.phone, '919876543210');
    assert.equal(res.message, expectedMsg);
    assert.ok(expectedMsg.includes('Hi Aarav'));
    assert.ok(expectedMsg.includes('₹5,000'));
    assert.ok(expectedMsg.includes('Dinner split'));
    assert.ok(expectedMsg.includes('₹1,500'));
    assert.ok(expectedMsg.includes('₹3,500'));
    assert.equal(
      res.url,
      `https://wa.me/919876543210?text=${encodeURIComponent(expectedMsg)}`
    );
    assert.equal(
      res.nativeUrl,
      `whatsapp://send?phone=919876543210&text=${encodeURIComponent(expectedMsg)}`
    );

    const noPhone = getWhatsAppReminderUrl(makeLending({ borrower_phone: 'invalid' }));
    assert.equal(noPhone.url, null);
    assert.equal(noPhone.nativeUrl, null);
    assert.equal(noPhone.phone, '');
  });

  // 5. copyToClipboard primary + execCommand fallback
  await test('copyToClipboard uses navigator.clipboard and falls back to textarea + execCommand on failure', async () => {
    let copiedWithApi = '';
    setGlobal('navigator', {
      clipboard: {
        writeText: async (txt: string) => {
          copiedWithApi = txt;
        },
      },
    });
    assert.equal(await copyToClipboard('hello-api'), true);
    assert.equal(copiedWithApi, 'hello-api');

    // Simulate older WebView / rejected Clipboard API -> textarea + execCommand fallback
    const { doc, appended, removed, execCalls } = makeFakeDocument(true);
    setGlobal('navigator', {
      clipboard: {
        writeText: async () => {
          throw new Error('NotAllowedError');
        },
      },
    });
    setGlobal('document', doc);

    assert.equal(await copyToClipboard('hello-fallback'), true);
    assert.equal(appended.length, 1);
    assert.equal(removed.length, 1);
    assert.equal(appended[0].value, 'hello-fallback');
    assert.equal(appended[0].attributes.readonly, '');
    assert.deepEqual(appended[0].selectionRange, [0, 'hello-fallback'.length]);
    assert.deepEqual(execCalls, ['copy']);

    // Simulate missing navigator.clipboard and failing execCommand -> returns false & cleans up textarea
    const failDoc = makeFakeDocument(false, true);
    setGlobal('navigator', {});
    setGlobal('document', failDoc.doc);
    assert.equal(await copyToClipboard('fail-case'), false);
    assert.equal(failDoc.appended.length, 1);
    assert.equal(failDoc.removed.length, 1);
  });

  // 6. Browser window.open success (omits 'noopener,noreferrer' and clears opener)
  await test('sendWhatsAppReminder opens wa.me without noopener feature and clears opener on success', async () => {
    const openCalls: Array<{ url: string; target?: string; features?: string }> = [];
    const fakePopup: { closed: boolean; opener: unknown } = {
      closed: false,
      opener: { sentinel: true },
    };
    const fakeLocation = { href: 'https://app.spendsense.local/' };

    setGlobal('window', {
      location: fakeLocation,
      open(url: string, target?: string, features?: string) {
        openCalls.push({ url, target, features });
        return fakePopup;
      },
    });
    const clipboardWrites: string[] = [];
    setGlobal('navigator', {
      userAgent: 'Mozilla/5.0',
      clipboard: {
        writeText: async (t: string) => {
          clipboardWrites.push(t);
        },
      },
    });

    const result = await sendWhatsAppReminder(makeLending({ borrower_phone: '+91 98765 43210' }));
    assert.deepEqual(result, { success: true, method: 'whatsapp' });
    assert.equal(openCalls.length, 1);
    assert.ok(openCalls[0].url.startsWith('https://wa.me/919876543210?text='));
    assert.equal(openCalls[0].target, '_blank');
    assert.equal(openCalls[0].features, undefined);
    assert.equal(fakePopup.opener, null);
    assert.equal(fakeLocation.href, 'https://app.spendsense.local/');
    assert.equal(clipboardWrites.length, 1);
  });

  // 7. Blocked window.open (returns null) -> clipboard fallback without hijacking location.href
  await test('sendWhatsAppReminder copies to clipboard without navigating when window.open returns null', async () => {
    const fakeLocation = { href: 'https://app.spendsense.local/' };
    setGlobal('window', {
      location: fakeLocation,
      open: () => null,
    });
    const { doc, appended, execCalls } = makeFakeDocument(true);
    setGlobal('document', doc);
    setGlobal('navigator', { userAgent: 'Mozilla/5.0' });

    const lending = makeLending({ borrower_phone: '9876543210' });
    const result = await sendWhatsAppReminder(lending);

    assert.deepEqual(result, { success: true, method: 'clipboard' });
    assert.equal(fakeLocation.href, 'https://app.spendsense.local/');
    assert.equal(appended.length, 1);
    assert.equal(appended[0].value, buildReminderMessage(lending));
    assert.deepEqual(execCalls, ['copy']);
  });

  // 8. Missing phone / failed copy fallback
  await test('sendWhatsAppReminder handles missing phone and copy failure gracefully', async () => {
    setGlobal('window', { open: () => ({ closed: false }) });
    setGlobal('navigator', {});
    setGlobal('document', makeFakeDocument(false).doc);

    const failed = await sendWhatsAppReminder(makeLending({ borrower_phone: null }));
    assert.deepEqual(failed, { success: false, method: 'clipboard' });

    setGlobal('document', makeFakeDocument(true).doc);
    const copied = await sendWhatsAppReminder(makeLending({ borrower_phone: '' }));
    assert.deepEqual(copied, { success: true, method: 'clipboard' });
  });

  // 9. Android Capacitor WebView: AppLauncher available vs WhatsApp missing vs raw WebView
  await test('handles Android Capacitor AppLauncher (whatsapp://send) and falls back when WhatsApp is missing', async () => {
    const clipboardWrites: string[] = [];
    setGlobal('navigator', {
      userAgent: 'Android',
      clipboard: {
        writeText: async (t: string) => {
          clipboardWrites.push(t);
        },
      },
    });

    // Case A: WhatsApp Business installed (com.whatsapp.w4b true)
    const launchedUrls: string[] = [];
    const probedUrls: string[] = [];
    setGlobal('window', {
      Capacitor: {
        isNativePlatform: () => true,
        getPlatform: () => 'android',
        Plugins: {
          AppLauncher: {
            canOpenUrl: async ({ url }: { url: string }) => {
              probedUrls.push(url);
              return { value: url === 'com.whatsapp.w4b' };
            },
            openUrl: async ({ url }: { url: string }) => {
              launchedUrls.push(url);
              return { completed: true };
            },
          },
        },
      },
    });

    const okRes = await sendWhatsAppReminder(makeLending({ borrower_phone: '9876543210' }));
    assert.deepEqual(okRes, { success: true, method: 'whatsapp' });
    assert.deepEqual(probedUrls, ['whatsapp://send', 'com.whatsapp', 'com.whatsapp.w4b']);
    assert.equal(launchedUrls.length, 1);
    assert.ok(launchedUrls[0].startsWith('whatsapp://send?phone=919876543210&text='));

    // Case B: WhatsApp not installed -> canOpenUrl returns false -> clipboard fallback
    launchedUrls.length = 0;
    clipboardWrites.length = 0;
    setGlobal('window', {
      Capacitor: {
        isNativePlatform: () => true,
        getPlatform: () => 'android',
        Plugins: {
          AppLauncher: {
            canOpenUrl: async () => ({ value: false }),
            openUrl: async ({ url }: { url: string }) => {
              launchedUrls.push(url);
              return { completed: true };
            },
          },
        },
      },
    });

    const missingRes = await sendWhatsAppReminder(makeLending({ borrower_phone: '9876543210' }));
    assert.deepEqual(missingRes, { success: true, method: 'clipboard' });
    assert.equal(launchedUrls.length, 0);
    assert.equal(clipboardWrites.length, 1);

    // Case C: Raw Capacitor Android WebView without AppLauncher, window.open uses whatsapp://send and returns null without backgrounding
    const rawOpenUrls: string[] = [];
    clipboardWrites.length = 0;
    setGlobal('document', makeFakeDocument(true).doc);
    setGlobal('window', {
      Capacitor: {
        isNativePlatform: () => true,
        getPlatform: () => 'android',
      },
      open(url: string) {
        rawOpenUrls.push(url);
        return null;
      },
      addEventListener() {},
      removeEventListener() {},
    });

    const rawRes = await sendWhatsAppReminder(makeLending({ borrower_phone: '9876543210' }));
    assert.deepEqual(rawRes, { success: true, method: 'clipboard' });
    assert.equal(rawOpenUrls.length, 1);
    assert.ok(rawOpenUrls[0].startsWith('whatsapp://send?phone=919876543210&text='));
    assert.equal(clipboardWrites.length, 1);
  });

  // 10. sendWhatsAppMessage shared helper (used by BorrowerProfileView & BorrowerStatementSheet)
  await test('sendWhatsAppMessage handles custom message and blocked popup fallback', async () => {
    const writes: string[] = [];
    setGlobal('navigator', {
      clipboard: {
        writeText: async (t: string) => {
          writes.push(t);
        },
      },
    });
    setGlobal('window', { open: () => null });

    const res = await sendWhatsAppMessage({
      phone: '+44 7911 123456',
      message: 'Statement for Aarav',
    });
    assert.deepEqual(res, { success: true, method: 'clipboard' });
    assert.deepEqual(writes, ['Statement for Aarav']);
  });

  // 11. sendBatchReminders tracks blocked popups & missing phones accurately
  await test('sendBatchReminders counts popup-blocked items as copied and preserves all skipped texts', async () => {
    let callIdx = 0;
    const writes: string[] = [];
    setGlobal('navigator', {
      clipboard: {
        writeText: async (t: string) => {
          writes.push(t);
        },
      },
    });
    setGlobal('window', {
      open: () => {
        callIdx++;
        return callIdx === 1 ? { closed: false, opener: null } : null;
      },
    });

    const loans = [
      makeLending({ id: '1', borrower_name: 'One', borrower_phone: '9876543210' }),
      makeLending({ id: '2', borrower_name: 'Two', borrower_phone: '9876543211' }), // blocked popup
      makeLending({ id: '3', borrower_name: 'Three', borrower_phone: null }), // no phone
    ];

    const summary = await sendBatchReminders(loans);
    assert.deepEqual(summary, { total: 3, sent: 1, copied: 2 });
    const lastClipboard = writes[writes.length - 1];
    assert.ok(lastClipboard.includes('Hi Two'));
    assert.ok(lastClipboard.includes('Hi Three'));
  });

  console.log(`\nAll ${passed} WhatsApp reminder tests passed.`);
}

runTests().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
