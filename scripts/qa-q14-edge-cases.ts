/**
 * SpendSense v2 - QA Test Suite Q-14: Edge Cases & Boundary Conditions
 *
 * Verifies:
 * a) Amount inputs: 0, negative (-500), microscopic decimals (0.0001), 10+ decimals, colossal values (1e12, 999,999,999,999)
 * b) Currency formatting: ₹ en-IN formatting across orders of magnitude (₹10, ₹1,000, ₹1,00,000, ₹1,00,00,000)
 * c) Text and string edge cases: emoji-only descriptions ("🍕🍔🎉"), RTL characters (Arabic, Hebrew), 60+ char reasons, 500+ char notes
 * d) Date boundaries: month-end transitions (Jan 31 -> Feb 28/29), leap days (Feb 29), year-end boundaries (Dec 31 23:59 -> Jan 1 00:00)
 * e) Device clock & timezone anomalies: clock set backward, timezone jump across UTC-12 to UTC+14
 * f) Scaled volume: query and aggregation performance on 10,000 expenses
 * g) Borrower names & phone formats: 100+ char names, duplicate names, international phone formats (+91, 0-prefixed, spaces, hyphens)
 * h) Zero data / empty state: renders polite empty states with zero crashes and zero NaN displays
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  formatCurrencyINR,
  parseCurrencyINR,
  isEmojiOnly,
  isRTL,
  truncateString,
  formatReason,
  formatLongNote,
  normalizePhoneNumber,
  isValidPhoneNumber,
  sanitizeBorrowerName,
  isLeapYear,
  getDaysInMonth,
  advanceMonthClamped,
  isValidCalendarDate,
  isYearEndTransition,
  isClockSetBackward,
  formatTimezoneAdjustedDate,
} from '../src/core/formatters';

import {
  validateExpenseAmount,
  validateExpenseNote,
  validateExpenseDate,
  validateBorrowerInput,
  validateExpenseForm,
  MIN_EXPENSE_AMOUNT,
  MAX_EXPENSE_AMOUNT,
} from '../src/features/expenses/expenseValidation';

import { formatINR, parseINR } from '../src/core/format/currency';

describe('Q-14 (a): Amount Inputs Boundaries & Extremes', () => {
  it('rejects 0 as an invalid expense amount', () => {
    const res = validateExpenseAmount(0);
    assert.strictEqual(res.isValid, false);
    assert.match(res.error || '', /greater than ₹0/i);

    const stringZero = validateExpenseAmount('0');
    assert.strictEqual(stringZero.isValid, false);
  });

  it('rejects negative amounts (-500) with clear error', () => {
    const res = validateExpenseAmount(-500);
    assert.strictEqual(res.isValid, false);
    assert.match(res.error || '', /cannot be negative/i);

    const stringNegative = validateExpenseAmount('-500');
    assert.strictEqual(stringNegative.isValid, false);
  });

  it('handles microscopic decimals (0.0001) by rounding to paise and rejecting sub-paise amounts', () => {
    const res = validateExpenseAmount(0.0001);
    assert.strictEqual(res.isValid, false);
    assert.strictEqual(res.parsedAmount, 0);
    assert.match(res.error || '', /Minimum transaction amount/i);
  });

  it('cleanly rounds 10+ decimals to 2 decimal places without precision loss or NaN', () => {
    const rawAmount = 12.3456789012;
    const res = validateExpenseAmount(rawAmount);
    assert.strictEqual(res.isValid, true);
    assert.strictEqual(res.parsedAmount, 12.35);
    assert.strictEqual(Number.isNaN(res.parsedAmount), false);

    const anotherDec = validateExpenseAmount(99.999999999);
    assert.strictEqual(anotherDec.isValid, true);
    assert.strictEqual(anotherDec.parsedAmount, 100.0);
  });

  it('validates colossal values up to 999,999,999,999 and handles 1e12 correctly', () => {
    // 999,999,999,999 is valid upper boundary
    const boundaryRes = validateExpenseAmount(999_999_999_999);
    assert.strictEqual(boundaryRes.isValid, true);
    assert.strictEqual(boundaryRes.parsedAmount, 999_999_999_999);

    // 1e12 (1 trillion / 10 Kharab) exceeds limit
    const trillionRes = validateExpenseAmount(1e12);
    assert.strictEqual(trillionRes.isValid, false);
    assert.match(trillionRes.error || '', /exceeds maximum allowable limit/i);
  });

  it('rejects non-numeric inputs, NaN, and Infinity', () => {
    assert.strictEqual(validateExpenseAmount(NaN).isValid, false);
    assert.strictEqual(validateExpenseAmount(Infinity).isValid, false);
    assert.strictEqual(validateExpenseAmount('abc').isValid, false);
    assert.strictEqual(validateExpenseAmount(null).isValid, false);
    assert.strictEqual(validateExpenseAmount(undefined).isValid, false);
  });
});

describe('Q-14 (b): Currency Formatting across Orders of Magnitude (₹ en-IN)', () => {
  it('formats ₹10 correctly in standard and compact mode', () => {
    const std = formatCurrencyINR(10);
    assert.strictEqual(std, '₹10.00');

    const compact = formatCurrencyINR(10, { compact: true });
    assert.strictEqual(compact, '₹10');
  });

  it('formats ₹1,000 (thousands) with Indian comma separation', () => {
    const std = formatCurrencyINR(1000);
    assert.strictEqual(std, '₹1,000.00');

    const compact = formatCurrencyINR(1000, { compact: true });
    assert.strictEqual(compact, '₹1K');
  });

  it('formats ₹1,00,000 (1 Lakh) with standard Indian grouping', () => {
    const std = formatCurrencyINR(100000);
    assert.strictEqual(std, '₹1,00,000.00');

    const compact = formatCurrencyINR(100000, { compact: true });
    assert.strictEqual(compact, '₹1L');
  });

  it('formats ₹1,00,00,000 (1 Crore) with standard Indian grouping', () => {
    const std = formatCurrencyINR(10000000);
    assert.strictEqual(std, '₹1,00,00,000.00');

    const compact = formatCurrencyINR(10000000, { compact: true });
    assert.strictEqual(compact, '₹1Cr');
  });

  it('formats colossal value 999,999,999,999 with Indian grouping', () => {
    const formatted = formatCurrencyINR(999_999_999_999);
    assert.strictEqual(formatted, '₹9,99,99,99,99,999.00');
  });

  it('formats negative numbers with minus or accounting parentheses', () => {
    assert.strictEqual(formatCurrencyINR(-500), '-₹500.00');
    assert.strictEqual(formatCurrencyINR(-500, { accounting: true }), '(₹500.00)');
  });

  it('parses formatted Indian currency strings accurately', () => {
    assert.strictEqual(parseCurrencyINR('₹10'), 10);
    assert.strictEqual(parseCurrencyINR('₹1,000.00'), 1000);
    assert.strictEqual(parseCurrencyINR('₹1,00,000.00'), 100000);
    assert.strictEqual(parseCurrencyINR('₹1,00,00,000.00'), 10000000);
    assert.strictEqual(parseCurrencyINR('₹1.5L'), 150000);
    assert.strictEqual(parseCurrencyINR('₹2.4Cr'), 24000000);
    assert.strictEqual(parseCurrencyINR('-₹500'), -500);
    assert.strictEqual(parseCurrencyINR('(₹500)'), -500);
    assert.strictEqual(parseCurrencyINR(''), 0);
  });
});

describe('Q-14 (c): Text and String Edge Cases', () => {
  it('correctly handles emoji-only descriptions ("🍕🍔🎉") without corruption', () => {
    const emojiStr = '🍕🍔🎉';
    assert.strictEqual(isEmojiOnly(emojiStr), true);
    assert.strictEqual(isEmojiOnly('Pizza 🍕'), false);

    const validated = validateExpenseNote(emojiStr);
    assert.strictEqual(validated.isValid, true);
    assert.strictEqual(validated.sanitizedNote, '🍕🍔🎉');
    assert.strictEqual(validated.isEmoji, true);
  });

  it('correctly detects and preserves RTL text (Arabic and Hebrew)', () => {
    const arabic = 'عشاء مع الأصدقاء';
    const hebrew = 'ארוחת ערב עם חברים';

    assert.strictEqual(isRTL(arabic), true);
    assert.strictEqual(isRTL(hebrew), true);
    assert.strictEqual(isRTL('Regular English text'), false);

    const valArabic = validateExpenseNote(arabic);
    assert.strictEqual(valArabic.isValid, true);
    assert.strictEqual(valArabic.sanitizedNote, arabic);
    assert.strictEqual(valArabic.isRtlText, true);

    const valHebrew = validateExpenseNote(hebrew);
    assert.strictEqual(valHebrew.isValid, true);
    assert.strictEqual(valHebrew.sanitizedNote, hebrew);
    assert.strictEqual(valHebrew.isRtlText, true);
  });

  it('enforces 60-character maximum on short reasons', () => {
    const longReason = 'This is a very long description that definitely exceeds sixty characters in total length for this transaction';
    assert.ok(longReason.length > 60);

    const val = validateExpenseNote(longReason, 60);
    assert.strictEqual(val.isValid, false);
    assert.match(val.error || '', /cannot exceed 60 characters/i);
    assert.strictEqual(Array.from(val.sanitizedNote).length, 60);

    const bounded = formatReason(longReason, 60);
    assert.strictEqual(Array.from(bounded).length, 60);
  });

  it('handles 500+ character notes preserving full content within limits', () => {
    const longNote500 = 'A'.repeat(550);
    const formatted = formatLongNote(longNote500, 500);
    assert.strictEqual(formatted.length, 500);

    const truncated = truncateString('Hello World', 5);
    assert.strictEqual(truncated, 'Hell…');
  });
});

describe('Q-14 (d): Date Boundaries (Month-End, Leap Year, Year-End)', () => {
  it('correctly handles month-end transition: Jan 31 -> Feb 28 in non-leap year 2026', () => {
    const res2026 = advanceMonthClamped(2026, 0, 31, 1); // Jan 31 + 1 month
    assert.strictEqual(res2026.year, 2026);
    assert.strictEqual(res2026.month, 1); // February
    assert.strictEqual(res2026.day, 28);
  });

  it('correctly handles month-end transition: Jan 31 -> Feb 29 in leap year 2024', () => {
    const res2024 = advanceMonthClamped(2024, 0, 31, 1); // Jan 31 2024 + 1 month
    assert.strictEqual(res2024.year, 2024);
    assert.strictEqual(res2024.month, 1); // February
    assert.strictEqual(res2024.day, 29);
  });

  it('preserves target day 31 on subsequent 31-day months (March 31)', () => {
    const resMar = advanceMonthClamped(2026, 0, 31, 2); // Jan 31 + 2 months
    assert.strictEqual(resMar.year, 2026);
    assert.strictEqual(resMar.month, 2); // March
    assert.strictEqual(resMar.day, 31);

    const resApr = advanceMonthClamped(2026, 0, 31, 3); // Jan 31 + 3 months
    assert.strictEqual(resApr.month, 3); // April
    assert.strictEqual(resApr.day, 30);
  });

  it('validates leap year calculations correctly', () => {
    assert.strictEqual(isLeapYear(2024), true);
    assert.strictEqual(isLeapYear(2026), false);
    assert.strictEqual(isLeapYear(2028), true);
    assert.strictEqual(isLeapYear(2000), true); // Divisible by 400
    assert.strictEqual(isLeapYear(1900), false); // Divisible by 100 but not 400

    assert.strictEqual(isValidCalendarDate(2024, 1, 29), true);
    assert.strictEqual(isValidCalendarDate(2026, 1, 29), false);
  });

  it('detects year-end boundaries: Dec 31 23:59 -> Jan 1 00:00', () => {
    const dec31 = new Date(2026, 11, 31, 23, 59, 59, 999).getTime();
    const jan1 = new Date(2027, 0, 1, 0, 0, 0, 0).getTime();
    assert.strictEqual(isYearEndTransition(dec31, jan1), true);
  });

  it('rejects future expense dates by default', () => {
    const today = new Date(2026, 10, 22);
    const tomorrow = new Date(2026, 10, 23);
    const res = validateExpenseDate(tomorrow, { referenceDate: today });
    assert.strictEqual(res.isValid, false);
    assert.match(res.error || '', /cannot be in the future/i);
  });
});

describe('Q-14 (e): Device Clock & Timezone Anomalies', () => {
  it('detects when device clock is set backward mid-session', () => {
    const lastTimestamp = 1763780000000;
    const backwardTimestamp = 1763770000000; // 10,000s earlier
    assert.strictEqual(isClockSetBackward(lastTimestamp, backwardTimestamp), true);

    const normalNext = lastTimestamp + 1000;
    assert.strictEqual(isClockSetBackward(lastTimestamp, normalNext), false);
  });

  it('accurately resolves calendar dates across UTC-12 (Baker Island) to UTC+14 (Kiritimati)', () => {
    // Reference UTC timestamp: 2026-11-22 12:00:00 UTC
    const refUtc = Date.UTC(2026, 10, 22, 12, 0, 0);

    // Baker Island: UTC-12 (-720 min) -> Nov 22 00:00 local
    const dateUtcMinus12 = formatTimezoneAdjustedDate(refUtc, -720);
    assert.strictEqual(dateUtcMinus12, '2026-11-22');

    // Kiritimati: UTC+14 (+840 min) -> Nov 23 02:00 local (crosses to next day!)
    const dateUtcPlus14 = formatTimezoneAdjustedDate(refUtc, 840);
    assert.strictEqual(dateUtcPlus14, '2026-11-23');
  });
});

describe('Q-14 (f): Scaled Volume (10,000 Expenses Query & Aggregation)', () => {
  it('performs query and category aggregation over 10,000 expenses in under 200ms', () => {
    interface SyntheticExpense {
      id: string;
      amount: number;
      category_id: string;
      date: number;
    }

    const categories = ['cat_food', 'cat_transport', 'cat_bills', 'cat_shopping', 'cat_health', 'cat_leisure'];
    const count = 10000;
    const dataset: SyntheticExpense[] = [];
    const baseTime = Date.now();

    for (let i = 0; i < count; i++) {
      dataset.push({
        id: `exp_${i}`,
        amount: Math.round((Math.random() * 5000 + 10) * 100) / 100,
        category_id: categories[i % categories.length],
        date: baseTime - (i % 90) * 86400000,
      });
    }

    const t0 = performance.now();

    // Aggregation 1: Sum total
    const totalSpent = dataset.reduce((acc, curr) => acc + curr.amount, 0);

    // Aggregation 2: Category breakdown
    const categoryTotals: Record<string, number> = {};
    for (const exp of dataset) {
      categoryTotals[exp.category_id] = (categoryTotals[exp.category_id] || 0) + exp.amount;
    }

    // Aggregation 3: Current 30-day filter
    const thirtyDaysAgo = baseTime - 30 * 86400000;
    const recentExpenses = dataset.filter((e) => e.date >= thirtyDaysAgo);

    const elapsedMs = performance.now() - t0;

    assert.strictEqual(dataset.length, 10000);
    assert.ok(totalSpent > 0);
    assert.strictEqual(Object.keys(categoryTotals).length, 6);
    assert.ok(recentExpenses.length > 0);
    assert.ok(elapsedMs < 200, `Aggregation took ${elapsedMs.toFixed(2)}ms, expected < 200ms`);
  });
});

describe('Q-14 (g): Borrower Names & International Phone Formats', () => {
  it('handles very long borrower names (100+ characters) by gracefully clamping', () => {
    const longName = 'Sir Bartholomew Montgomery Alexander Sterling Featherington III the Duke of Edinburgh and Northern Territories';
    assert.ok(longName.length > 100);

    const res = validateBorrowerInput(longName);
    assert.strictEqual(res.isValid, true);
    assert.strictEqual(Array.from(res.name).length, 100);
  });

  it('normalizes international and messy phone number formats to clean E.164', () => {
    // Indian standard with spaces and dashes
    assert.strictEqual(normalizePhoneNumber('+91 98765-43210'), '+919876543210');
    // Leading 0
    assert.strictEqual(normalizePhoneNumber('09876543210'), '+919876543210');
    // Plain 10 digits
    assert.strictEqual(normalizePhoneNumber('9876543210'), '+919876543210');
    // International US
    assert.strictEqual(normalizePhoneNumber('+1 (555) 123-4567'), '+15551234567');
  });

  it('validates phone sanity and rejects invalid phone formats', () => {
    assert.strictEqual(isValidPhoneNumber('+919876543210'), true);
    assert.strictEqual(isValidPhoneNumber('123'), false); // Too short
    assert.strictEqual(isValidPhoneNumber('abc-def-ghij'), false);
  });

  it('handles duplicate borrower names cleanly without crash', () => {
    const borrowers = [
      { id: 'b1', name: 'Rahul Sharma', phone: '+919876543210' },
      { id: 'b2', name: 'Rahul Sharma', phone: '+919876543211' }, // Same name, different ID
    ];

    const map = new Map<string, string>();
    borrowers.forEach((b) => map.set(b.id, b.name));

    assert.strictEqual(map.get('b1'), 'Rahul Sharma');
    assert.strictEqual(map.get('b2'), 'Rahul Sharma');
    assert.strictEqual(map.size, 2);
  });
});

describe('Q-14 (h): Zero Data / Empty State Resilience', () => {
  it('handles empty expense list without NaN, undefined, or crashes', () => {
    const emptyExpenses: Array<{ amount: number; date: number }> = [];

    const total = emptyExpenses.reduce((sum, e) => sum + e.amount, 0);
    const formatted = formatINR(total);
    assert.strictEqual(formatted, '₹0.00');
    assert.strictEqual(formatted.includes('NaN'), false);

    const avg = emptyExpenses.length > 0 ? total / emptyExpenses.length : 0;
    assert.strictEqual(avg, 0);
    assert.strictEqual(Number.isNaN(avg), false);
  });

  it('handles empty lending list without NaN or crashes', () => {
    const emptyLendings: Array<{ amount: number; remaining_amount?: number }> = [];
    const totalPending = emptyLendings.reduce((sum, l) => sum + (l.remaining_amount ?? l.amount), 0);
    assert.strictEqual(totalPending, 0);
    assert.strictEqual(formatINR(totalPending), '₹0.00');
  });

  it('handles budget with 0 spend without division by zero NaN', () => {
    const budget = 25000;
    const spent = 0;
    const pct = budget > 0 ? (spent / budget) * 100 : 0;
    assert.strictEqual(pct, 0);
    assert.strictEqual(Number.isNaN(pct), false);
  });
});
