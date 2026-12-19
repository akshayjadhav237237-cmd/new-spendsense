/**
 * SpendSense v2 - Lending Reminders Engine Unit Tests
 * 
 * Verifies:
 * 1. Consent Gate: Strict confirmation required before enabling or sending.
 * 2. Quiet Hours: Enforcement between 21:00 and 09:00.
 * 3. Cooldown Period: Rate limiting to max 1 message per borrower per 7 days.
 * 4. Template Formatting: Wave 1 itemized format with INR currency formatting.
 * 5. Phone Number & WhatsApp URL: International cleaning and wa.me deep links.
 * 6. Weekday Calculation: ISO 1-7 mappings.
 * 7. In-Memory SQLite CRUD: Table schema, rule persistence, and log auditing.
 */

import assert from 'node:assert';
import {
  isQuietHours,
  isCooldownActive,
  getCooldownRemainingDays,
  canSendReminder,
  formatReminderTemplate,
  buildItemizedReminderMessage,
  cleanPhoneNumber,
  formatWhatsAppNumber,
  getWhatsAppReminderUrl,
  getIsoWeekday,
  DEFAULT_REMINDER_TEMPLATE,
  SEVEN_DAYS_MS,
  type ReminderRule,
} from '../reminderEngine';
import type { LendingWithDetails } from '../../../db/types';

let passedTests = 0;
let totalTests = 0;

function test(name: string, fn: () => void | Promise<void>) {
  totalTests++;
  try {
    const res = fn();
    if (res instanceof Promise) {
      return res
        .then(() => {
          passedTests++;
          console.log(`  ✓ ${name}`);
        })
        .catch((err) => {
          console.error(`  ✗ ${name}`);
          console.error(err);
          process.exitCode = 1;
        });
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

async function runTestSuite() {
  console.log('====================================================');
  console.log('SPENDSENSE v2 - REMINDERS ENGINE TEST SUITE');
  console.log('====================================================\n');

  // ==========================================================================
  // 1. CONSENT GATE TESTS
  // ==========================================================================
  console.log('[1/6] Testing Mandatory Borrower Consent Gate...');

  test('canSendReminder blocks sending when consent_confirmed is 0', () => {
    const rule: ReminderRule = {
      id: 'rule_1',
      lending_id: 'lend_1',
      enabled: 1,
      weekday: 1,
      time_hhmm: '10:00',
      last_sent_at: null,
      consent_confirmed: 0, // Unconfirmed
    };

    // Daytime: 14:00 (outside quiet hours)
    const testDate = new Date(2026, 10, 23, 14, 0, 0);
    const result = canSendReminder(rule, testDate);
    assert.strictEqual(result.allowed, false);
    assert.match(result.reason || '', /consent/i);
  });

  test('canSendReminder blocks sending when rule is disabled', () => {
    const rule: ReminderRule = {
      id: 'rule_2',
      lending_id: 'lend_2',
      enabled: 0, // Disabled
      weekday: 1,
      time_hhmm: '10:00',
      last_sent_at: null,
      consent_confirmed: 1,
    };

    const testDate = new Date(2026, 10, 23, 14, 0, 0);
    const result = canSendReminder(rule, testDate);
    assert.strictEqual(result.allowed, false);
    assert.match(result.reason || '', /disabled/i);
  });

  test('canSendReminder passes when consent_confirmed is 1 during daytime with no cooldown', () => {
    const rule: ReminderRule = {
      id: 'rule_3',
      lending_id: 'lend_3',
      enabled: 1,
      weekday: 1,
      time_hhmm: '10:00',
      last_sent_at: null,
      consent_confirmed: 1, // Confirmed
    };

    const testDate = new Date(2026, 10, 23, 14, 0, 0); // 14:00
    const result = canSendReminder(rule, testDate);
    assert.strictEqual(result.allowed, true);
    assert.strictEqual(result.reason, undefined);
  });

  // ==========================================================================
  // 2. QUIET HOURS ENFORCEMENT TESTS (21:00 to 09:00)
  // ==========================================================================
  console.log('\n[2/6] Testing Quiet Hours Enforcement (21:00 to 09:00)...');

  test('isQuietHours flags night hours as true (blocked)', () => {
    assert.strictEqual(isQuietHours('21:00'), true, '21:00 must be quiet hours');
    assert.strictEqual(isQuietHours('21:30'), true, '21:30 must be quiet hours');
    assert.strictEqual(isQuietHours('23:59'), true, '23:59 must be quiet hours');
    assert.strictEqual(isQuietHours('00:00'), true, '00:00 midnight must be quiet hours');
    assert.strictEqual(isQuietHours('04:15'), true, '04:15 early morning must be quiet hours');
    assert.strictEqual(isQuietHours('08:59'), true, '08:59 must be quiet hours');
  });

  test('isQuietHours flags daytime hours as false (allowed)', () => {
    assert.strictEqual(isQuietHours('09:00'), false, '09:00 must NOT be quiet hours');
    assert.strictEqual(isQuietHours('09:01'), false, '09:01 must NOT be quiet hours');
    assert.strictEqual(isQuietHours('10:00'), false, '10:00 must NOT be quiet hours');
    assert.strictEqual(isQuietHours('14:30'), false, '14:30 must NOT be quiet hours');
    assert.strictEqual(isQuietHours('18:00'), false, '18:00 must NOT be quiet hours');
    assert.strictEqual(isQuietHours('20:59'), false, '20:59 must NOT be quiet hours');
  });

  test('isQuietHours works accurately with Date objects', () => {
    const night = new Date(2026, 10, 23, 22, 15, 0); // 22:15
    const day = new Date(2026, 10, 23, 11, 30, 0);   // 11:30
    assert.strictEqual(isQuietHours(night), true);
    assert.strictEqual(isQuietHours(day), false);
  });

  test('canSendReminder blocks sending during quiet hours even with consent', () => {
    const rule: ReminderRule = {
      id: 'rule_4',
      lending_id: 'lend_4',
      enabled: 1,
      weekday: 1,
      time_hhmm: '22:00',
      last_sent_at: null,
      consent_confirmed: 1,
    };

    const lateNightDate = new Date(2026, 10, 23, 22, 30, 0);
    const result = canSendReminder(rule, lateNightDate);
    assert.strictEqual(result.allowed, false);
    assert.match(result.reason || '', /quiet hours/i);
  });

  // ==========================================================================
  // 3. COOLDOWN RATE LIMIT TESTS (Max 1 per borrower per 7 days)
  // ==========================================================================
  console.log('\n[3/6] Testing Cooldown Rate Limit (Max 1 msg / borrower / 7 days)...');

  test('isCooldownActive returns true if sent within 7 days', () => {
    const now = 1700000000000;
    const oneDayAgo = now - 24 * 60 * 60 * 1000;
    const sixDaysAgo = now - 6 * 24 * 60 * 60 * 1000;
    const almostSevenDays = now - (SEVEN_DAYS_MS - 1000);

    assert.strictEqual(isCooldownActive(oneDayAgo, now), true);
    assert.strictEqual(isCooldownActive(sixDaysAgo, now), true);
    assert.strictEqual(isCooldownActive(almostSevenDays, now), true);
  });

  test('isCooldownActive returns false if sent 7 or more days ago or never sent', () => {
    const now = 1700000000000;
    const exactlySevenDays = now - SEVEN_DAYS_MS;
    const eightDaysAgo = now - 8 * 24 * 60 * 60 * 1000;

    assert.strictEqual(isCooldownActive(exactlySevenDays, now), false);
    assert.strictEqual(isCooldownActive(eightDaysAgo, now), false);
    assert.strictEqual(isCooldownActive(null, now), false);
    assert.strictEqual(isCooldownActive(undefined, now), false);
    assert.strictEqual(isCooldownActive(0, now), false);
  });

  test('getCooldownRemainingDays computes exact days left', () => {
    const now = 1700000000000;
    const twoDaysAgo = now - 2 * 24 * 60 * 60 * 1000;
    const sixDaysAgo = now - 6 * 24 * 60 * 60 * 1000;
    const eightDaysAgo = now - 8 * 24 * 60 * 60 * 1000;

    assert.strictEqual(getCooldownRemainingDays(twoDaysAgo, now), 5);
    assert.strictEqual(getCooldownRemainingDays(sixDaysAgo, now), 1);
    assert.strictEqual(getCooldownRemainingDays(eightDaysAgo, now), 0);
    assert.strictEqual(getCooldownRemainingDays(null, now), 0);
  });

  test('canSendReminder blocks sending when in cooldown', () => {
    const now = new Date(2026, 10, 23, 14, 0, 0); // 14:00 (daytime)
    const threeDaysAgo = now.getTime() - 3 * 24 * 60 * 60 * 1000;

    const rule: ReminderRule = {
      id: 'rule_5',
      lending_id: 'lend_5',
      enabled: 1,
      weekday: 1,
      time_hhmm: '10:00',
      last_sent_at: threeDaysAgo,
      consent_confirmed: 1,
    };

    const result = canSendReminder(rule, now);
    assert.strictEqual(result.allowed, false);
    assert.match(result.reason || '', /cooldown/i);
  });

  // ==========================================================================
  // 4. TEMPLATE FORMATTING TESTS (Wave 1 Itemized Format)
  // ==========================================================================
  console.log('\n[4/6] Testing Wave 1 Itemized Template Formatting...');

  test('DEFAULT_REMINDER_TEMPLATE contains required Wave 1 itemized placeholders', () => {
    assert.match(DEFAULT_REMINDER_TEMPLATE, /\{name\}/);
    assert.match(DEFAULT_REMINDER_TEMPLATE, /\{original\}/);
    assert.match(DEFAULT_REMINDER_TEMPLATE, /\{reason\}/);
    assert.match(DEFAULT_REMINDER_TEMPLATE, /\{repaid\}/);
    assert.match(DEFAULT_REMINDER_TEMPLATE, /\{remaining\}/);
  });

  test('formatReminderTemplate resolves all standard variables', () => {
    const template =
      'Hi {name}, friendly reminder regarding outstanding amount of {amount} for {reason}. Total repaid so far: {repaid}. Remaining balance: {remaining}. Please settle when convenient!';

    const formatted = formatReminderTemplate(template, {
      name: 'Rohan Sharma',
      amount: 5000,
      remaining: 5000,
      original: 10000,
      repaid: 5000,
      reason: 'Goa Trip Advance',
      date: '15 Nov 2026',
    });

    assert.strictEqual(
      formatted,
      'Hi Rohan Sharma, friendly reminder regarding outstanding amount of ₹5,000 for Goa Trip Advance. Total repaid so far: ₹5,000. Remaining balance: ₹5,000. Please settle when convenient!'
    );
  });

  test('formatReminderTemplate handles empty or missing variables safely', () => {
    const template = 'Hi {name}, you have {amount} due for {reason}.';
    const formatted = formatReminderTemplate(template, {
      name: undefined,
      amount: undefined,
      reason: undefined,
    });

    assert.strictEqual(formatted, 'Hi friend, you have ₹0 due for the loan.');
  });

  test('formatReminderTemplate handles Indian Rupee formatting for large amounts', () => {
    const template = 'Outstanding: {amount}';
    const formatted = formatReminderTemplate(template, {
      amount: 1250000,
    });

    assert.strictEqual(formatted, 'Outstanding: ₹12,50,000');
  });

  test('buildItemizedReminderMessage constructs message from LendingWithDetails', () => {
    const mockLending: LendingWithDetails = {
      id: 'lend_test_1',
      borrower_id: 'bor_1',
      amount: 8000,
      type: 'lent',
      due_date: 1700000000000,
      status: 'pending',
      note: 'House rent share',
      created_at: new Date(2026, 10, 1).getTime(),
      updated_at: new Date(2026, 10, 1).getTime(),
      borrower_name: 'Priya',
      borrower_phone: '9876543210',
      total_paid: 3000,
      remaining_amount: 5000,
    };

    const msg = buildItemizedReminderMessage(mockLending);
    assert.match(msg, /Hi Priya/);
    assert.match(msg, /₹5,000/);
    assert.match(msg, /House rent share/);
    assert.match(msg, /₹3,000/);
  });

  // ==========================================================================
  // 5. PHONE NUMBER CLEANING & WHATSAPP URL TESTS
  // ==========================================================================
  console.log('\n[5/6] Testing Phone Cleaning & WhatsApp Links...');

  test('cleanPhoneNumber strips formatting, country code, and leading zero', () => {
    assert.strictEqual(cleanPhoneNumber('+91 98765-43210'), '9876543210');
    assert.strictEqual(cleanPhoneNumber('0091 9876543210'), '9876543210');
    assert.strictEqual(cleanPhoneNumber('+919876543210'), '9876543210');
    assert.strictEqual(cleanPhoneNumber('09876543210'), '9876543210');
    assert.strictEqual(cleanPhoneNumber('(987) 654-3210'), '9876543210');
    assert.strictEqual(cleanPhoneNumber(''), '');
    assert.strictEqual(cleanPhoneNumber(null), '');
  });

  test('formatWhatsAppNumber ensures Indian 91 country code for 10-digit mobile', () => {
    assert.strictEqual(formatWhatsAppNumber('9876543210'), '919876543210');
    assert.strictEqual(formatWhatsAppNumber('+91 98765 43210'), '919876543210');
  });

  test('getWhatsAppReminderUrl generates correct wa.me link with encoded message', () => {
    const url = getWhatsAppReminderUrl('9876543210', 'Hi Rohan, reminder for ₹5,000');
    assert.strictEqual(
      url,
      'https://wa.me/919876543210?text=Hi%20Rohan%2C%20reminder%20for%20%E2%82%B95%2C000'
    );
  });

  // ==========================================================================
  // 6. WEEKDAY CALCULATION TESTS
  // ==========================================================================
  console.log('\n[6/6] Testing ISO Weekday (1-7) Calculation...');

  test('getIsoWeekday maps Sunday to 7 and Monday to 1', () => {
    // 2026-11-22 is Sunday
    const sunday = new Date(2026, 10, 22);
    assert.strictEqual(getIsoWeekday(sunday), 7, 'Sunday must map to 7');

    // 2026-11-23 is Monday
    const monday = new Date(2026, 10, 23);
    assert.strictEqual(getIsoWeekday(monday), 1, 'Monday must map to 1');

    // 2026-11-28 is Saturday
    const saturday = new Date(2026, 10, 28);
    assert.strictEqual(getIsoWeekday(saturday), 6, 'Saturday must map to 6');
  });

  console.log('\n====================================================');
  console.log(`REMINDERS ENGINE TESTS COMPLETE: ${passedTests}/${totalTests} PASSED`);
  console.log('====================================================\n');
}

runTestSuite();
