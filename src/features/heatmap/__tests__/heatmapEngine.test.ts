/**
 * SpendSense v2 - Heatmap Engine Unit Tests
 * 
 * Verifies:
 * 1. Leap year handling across multiple centuries & standard years
 * 2. Date boundary alignments & Monday-first weekday calendar padding
 * 3. Daily spend aggregates from expenses (filtering income, negative amounts, date normalization)
 * 4. 5-level intensity quantile buckets (0: ₹0, 1: low, 2: med, 3: high, 4: max)
 * 5. Month navigation & future month clamping
 * 6. Accessible summary metrics & natural language generation
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  isLeapYear,
  getDaysInMonth,
  getMondayFirstWeekday,
  formatDateKey,
  parseExpenseDate,
  computeDailySpendAggregates,
  quantile,
  computeIntensityQuantiles,
  getIntensityLevel,
  generateMonthGrid,
  getPreviousMonth,
  getNextMonth,
  isNextMonthDisabled,
  clampToMaxMonth,
  generateHeatmapSummary,
} from '../heatmapEngine';
import type { ExpenseWithDetails } from '@/db/types';

describe('Heatmap Engine - Leap Year Handling', () => {
  it('correctly identifies leap years and non-leap years', () => {
    // Standard leap years (divisible by 4)
    assert.strictEqual(isLeapYear(2024), true, '2024 should be a leap year');
    assert.strictEqual(isLeapYear(2020), true, '2020 should be a leap year');
    assert.strictEqual(isLeapYear(2028), true, '2028 should be a leap year');

    // Standard non-leap years
    assert.strictEqual(isLeapYear(2026), false, '2026 is not a leap year');
    assert.strictEqual(isLeapYear(2025), false, '2025 is not a leap year');
    assert.strictEqual(isLeapYear(2023), false, '2023 is not a leap year');

    // Century years divisible by 400 (leap year)
    assert.strictEqual(isLeapYear(2000), true, '2000 is divisible by 400 -> leap year');
    assert.strictEqual(isLeapYear(2400), true, '2400 is divisible by 400 -> leap year');

    // Century years not divisible by 400 (non-leap year)
    assert.strictEqual(isLeapYear(1900), false, '1900 is not a leap year');
    assert.strictEqual(isLeapYear(2100), false, '2100 is not a leap year');
    assert.strictEqual(isLeapYear(1800), false, '1800 is not a leap year');
  });

  it('correctly reports days in February for leap and non-leap years', () => {
    // February is month index 1
    assert.strictEqual(getDaysInMonth(2024, 1), 29, 'Feb 2024 must have 29 days');
    assert.strictEqual(getDaysInMonth(2026, 1), 28, 'Feb 2026 must have 28 days');
    assert.strictEqual(getDaysInMonth(2000, 1), 29, 'Feb 2000 must have 29 days');
    assert.strictEqual(getDaysInMonth(1900, 1), 28, 'Feb 1900 must have 28 days');
  });

  it('correctly reports days for all 12 calendar months', () => {
    const daysIn2026 = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    for (let m = 0; m < 12; m++) {
      assert.strictEqual(getDaysInMonth(2026, m), daysIn2026[m], `Month ${m} in 2026`);
    }
  });
});

describe('Heatmap Engine - Weekday & Date Boundary Alignments', () => {
  it('converts JS Date getDay() into Monday-first index (0=Mon .. 6=Sun)', () => {
    // 2026-02-01 is Sunday -> getDay() is 0 -> Monday-first should be 6
    const sunDate = new Date(2026, 1, 1);
    assert.strictEqual(getMondayFirstWeekday(sunDate), 6, 'Sunday should be index 6');

    // 2026-02-02 is Monday -> getDay() is 1 -> Monday-first should be 0
    const monDate = new Date(2026, 1, 2);
    assert.strictEqual(getMondayFirstWeekday(monDate), 0, 'Monday should be index 0');

    // 2026-02-04 is Wednesday -> Monday-first should be 2
    const wedDate = new Date(2026, 1, 4);
    assert.strictEqual(getMondayFirstWeekday(wedDate), 2, 'Wednesday should be index 2');

    // 2026-02-07 is Saturday -> Monday-first should be 5
    const satDate = new Date(2026, 1, 7);
    assert.strictEqual(getMondayFirstWeekday(satDate), 5, 'Saturday should be index 5');
  });

  it('pads beginning and end of month to form complete 7-day Monday..Sunday weeks', () => {
    // Feb 2026: Feb 1 is Sunday (index 6) -> needs 6 leading padding days (Mon Jan 26..Sat Jan 31)
    // Feb 28 is Saturday (index 5) -> needs 1 trailing padding day (Sun Mar 1)
    // Total days: 6 + 28 + 1 = 35 days (exactly 5 weeks)
    const feb2026 = generateMonthGrid({ year: 2026, month: 1 });
    assert.strictEqual(feb2026.weeks.length, 5, 'Feb 2026 has 5 weeks');
    assert.strictEqual(feb2026.allDays.length, 35, 'Feb 2026 has 35 total grid days');
    assert.strictEqual(feb2026.monthDays.length, 28, 'Feb 2026 has 28 month days');

    // Verify leading padding days
    const leading = feb2026.allDays.filter((d) => !d.isCurrentMonth && d.month === 0);
    assert.strictEqual(leading.length, 6, 'Must have 6 leading January days');
    assert.strictEqual(leading[0].dayOfMonth, 26, 'First leading day is Jan 26');
    assert.strictEqual(leading[0].weekday, 0, 'First leading day is Monday (weekday 0)');
    assert.strictEqual(leading[5].dayOfMonth, 31, 'Last leading day is Jan 31');

    // Verify trailing padding days
    const trailing = feb2026.allDays.filter((d) => !d.isCurrentMonth && d.month === 2);
    assert.strictEqual(trailing.length, 1, 'Must have 1 trailing March day');
    assert.strictEqual(trailing[0].dayOfMonth, 1, 'Trailing day is Mar 1');
    assert.strictEqual(trailing[0].weekday, 6, 'Trailing day is Sunday (weekday 6)');

    // Verify every single week is exactly 7 days
    for (const week of feb2026.weeks) {
      assert.strictEqual(week.length, 7, 'Each week must contain 7 days');
      assert.strictEqual(week[0].weekday, 0, 'First day of week is Monday');
      assert.strictEqual(week[6].weekday, 6, 'Last day of week is Sunday');
    }
  });

  it('handles month starting on Monday with 0 leading padding days', () => {
    // June 2026: June 1 is Monday -> 0 leading padding days
    // June 30 is Tuesday (index 1) -> 5 trailing padding days (Wed..Sun)
    // Total days: 30 + 5 = 35 (5 weeks)
    const jun2026 = generateMonthGrid({ year: 2026, month: 5 });
    assert.strictEqual(jun2026.weeks.length, 5);
    assert.strictEqual(jun2026.allDays[0].dayOfMonth, 1);
    assert.strictEqual(jun2026.allDays[0].isCurrentMonth, true);
    assert.strictEqual(jun2026.allDays[0].weekday, 0);
  });

  it('handles month spanning 6 full weeks', () => {
    // August 2026: Aug 1 is Saturday (index 5) -> 5 leading padding days
    // Aug 31 is Monday (index 0) -> 6 trailing padding days
    // Total: 5 + 31 + 6 = 42 days (6 weeks)
    const aug2026 = generateMonthGrid({ year: 2026, month: 7 });
    assert.strictEqual(aug2026.weeks.length, 6);
    assert.strictEqual(aug2026.allDays.length, 42);
    assert.strictEqual(aug2026.monthDays.length, 31);
  });
});

describe('Heatmap Engine - Daily Spend Aggregates', () => {
  it('aggregates multiple expenses on the same date and filters out income/zero amounts', () => {
    const testExpenses: ExpenseWithDetails[] = [
      {
        id: 'exp1',
        account_id: 'acc1',
        category_id: 'cat_food',
        category_name: 'Food',
        amount: 250,
        date: new Date(2026, 1, 10, 10, 0).getTime(),
        note: 'Breakfast',
        payment_mode: 'upi',
        is_recurring: 0,
        created_at: 1,
        updated_at: 1,
      },
      {
        id: 'exp2',
        account_id: 'acc1',
        category_id: 'cat_food',
        category_name: 'Food',
        amount: 450,
        date: new Date(2026, 1, 10, 20, 0).getTime(),
        note: 'Dinner',
        payment_mode: 'upi',
        is_recurring: 0,
        created_at: 1,
        updated_at: 1,
      },
      {
        id: 'exp3_income',
        account_id: 'acc1',
        category_id: 'cat_salary',
        category_type: 'income', // Must be excluded from spend
        amount: 50000,
        date: new Date(2026, 1, 10, 9, 0).getTime(),
        note: 'Salary',
        payment_mode: 'netbanking',
        is_recurring: 0,
        created_at: 1,
        updated_at: 1,
      },
      {
        id: 'exp4_other_month',
        account_id: 'acc1',
        category_id: 'cat_food',
        amount: 1000,
        date: new Date(2026, 2, 10).getTime(), // March, must be excluded for Feb
        note: 'March lunch',
        payment_mode: 'cash',
        is_recurring: 0,
        created_at: 1,
        updated_at: 1,
      },
    ];

    const aggregates = computeDailySpendAggregates(2026, 1, testExpenses);
    const dayData = aggregates.get('2026-02-10');

    assert.ok(dayData, '2026-02-10 should have aggregated spend');
    assert.strictEqual(dayData.totalSpend, 700, 'Total spend should be 250 + 450 = 700');
    assert.strictEqual(dayData.expenses.length, 2, 'Should only include the 2 expenses');
  });

  it('safely normalizes unix epoch seconds vs milliseconds and string dates', () => {
    // Unix epoch seconds (< 10 billion)
    const dateInSec = 1770720000; // ~Feb 2026
    const parsedFromSec = parseExpenseDate(dateInSec);
    assert.ok(parsedFromSec.getFullYear() >= 2026, 'Seconds timestamp should parse to 2026');

    // Milliseconds
    const nowMs = 1770720000000;
    const parsedFromMs = parseExpenseDate(nowMs);
    assert.strictEqual(parsedFromMs.getTime(), nowMs);

    // ISO string YYYY-MM-DD
    const parsedFromIso = parseExpenseDate('2026-02-15');
    assert.strictEqual(parsedFromIso.getFullYear(), 2026);
    assert.strictEqual(parsedFromIso.getMonth(), 1);
    assert.strictEqual(parsedFromIso.getDate(), 15);
  });
});

describe('Heatmap Engine - 5-Level Intensity Quantile Buckets', () => {
  it('returns level 0 for zero or negative spend', () => {
    const thresholds = { q1: 100, q2: 250, q3: 500, min: 50, max: 1000, count: 10 };
    assert.strictEqual(getIntensityLevel(0, thresholds), 0, '₹0 spend should be level 0');
    assert.strictEqual(getIntensityLevel(-50, thresholds), 0, 'Negative spend should be level 0');
    assert.strictEqual(getIntensityLevel(NaN, thresholds), 0, 'NaN spend should be level 0');
  });

  it('correctly partitions spends across 4 positive quartile buckets (1, 2, 3, 4)', () => {
    // 8 positive values: [100, 200, 300, 400, 500, 600, 700, 800]
    // count = 8, min = 100, max = 800
    // Q1 = quantile(0.25) = 275
    // Q2 = quantile(0.50) = 450
    // Q3 = quantile(0.75) = 625
    const values = [100, 200, 300, 400, 500, 600, 700, 800];
    const thresholds = computeIntensityQuantiles(values);

    assert.strictEqual(thresholds.min, 100);
    assert.strictEqual(thresholds.max, 800);
    assert.strictEqual(thresholds.count, 8);

    // Level 1: spend <= Q1 (275)
    assert.strictEqual(getIntensityLevel(100, thresholds), 1, '100 <= Q1 -> Level 1');
    assert.strictEqual(getIntensityLevel(200, thresholds), 1, '200 <= Q1 -> Level 1');
    assert.strictEqual(getIntensityLevel(275, thresholds), 1, '275 <= Q1 -> Level 1');

    // Level 2: spend <= Q2 (450)
    assert.strictEqual(getIntensityLevel(300, thresholds), 2, '300 <= Q2 -> Level 2');
    assert.strictEqual(getIntensityLevel(400, thresholds), 2, '400 <= Q2 -> Level 2');
    assert.strictEqual(getIntensityLevel(450, thresholds), 2, '450 <= Q2 -> Level 2');

    // Level 3: spend <= Q3 (625)
    assert.strictEqual(getIntensityLevel(500, thresholds), 3, '500 <= Q3 -> Level 3');
    assert.strictEqual(getIntensityLevel(600, thresholds), 3, '600 <= Q3 -> Level 3');
    assert.strictEqual(getIntensityLevel(625, thresholds), 3, '625 <= Q3 -> Level 3');

    // Level 4: spend > Q3 (625)
    assert.strictEqual(getIntensityLevel(700, thresholds), 4, '700 > Q3 -> Level 4 (Max)');
    assert.strictEqual(getIntensityLevel(800, thresholds), 4, '800 > Q3 -> Level 4 (Max)');
    assert.strictEqual(getIntensityLevel(1500, thresholds), 4, '1500 > Q3 -> Level 4 (Max)');
  });

  it('handles edge case when all active spend days have identical amounts', () => {
    // When min === max (e.g. user spent ₹500 on 3 separate days)
    const values = [500, 500, 500];
    const thresholds = computeIntensityQuantiles(values);
    assert.strictEqual(thresholds.min, 500);
    assert.strictEqual(thresholds.max, 500);

    // Zero spend is still 0
    assert.strictEqual(getIntensityLevel(0, thresholds), 0);
    // Identical amount is given high/prominent level (level 3)
    assert.strictEqual(getIntensityLevel(500, thresholds), 3);
  });

  it('handles single expense in the entire month gracefully', () => {
    const thresholds = computeIntensityQuantiles([1000]);
    assert.strictEqual(thresholds.count, 1);
    assert.strictEqual(getIntensityLevel(0, thresholds), 0);
    assert.strictEqual(getIntensityLevel(1000, thresholds), 3);
  });

  it('handles empty spend list gracefully with all 0s', () => {
    const thresholds = computeIntensityQuantiles([]);
    assert.strictEqual(thresholds.count, 0);
    assert.strictEqual(getIntensityLevel(0, thresholds), 0);
  });
});

describe('Heatmap Engine - Month Navigation & Clamping', () => {
  it('correctly shifts backward and rolls over year', () => {
    // Normal month shift
    const oct = getPreviousMonth(2026, 9);
    assert.deepStrictEqual(oct, { year: 2026, month: 8 });

    // Jan rollover to previous year Dec
    const decPrev = getPreviousMonth(2026, 0);
    assert.deepStrictEqual(decPrev, { year: 2025, month: 11 });
  });

  it('correctly shifts forward and rolls over year', () => {
    const maxFuture = new Date(2028, 11, 31);
    // Normal month shift
    const nov = getNextMonth(2026, 9, maxFuture);
    assert.deepStrictEqual(nov, { year: 2026, month: 10 });

    // Dec rollover to next year Jan
    const janNext = getNextMonth(2026, 11, maxFuture);
    assert.deepStrictEqual(janNext, { year: 2027, month: 0 });
  });

  it('clamps next month navigation when at or past maxDate', () => {
    const referenceNow = new Date(2026, 10, 21); // November 2026
    // Attempt to go to December 2026 should be disabled
    assert.strictEqual(isNextMonthDisabled(2026, 10, referenceNow), true);
    assert.strictEqual(isNextMonthDisabled(2026, 9, referenceNow), false);

    // getNextMonth when at max returns current month (clamped)
    const clampedNext = getNextMonth(2026, 10, referenceNow);
    assert.deepStrictEqual(clampedNext, { year: 2026, month: 10 });

    // clampToMaxMonth clamps future inputs
    const clampedFuture = clampToMaxMonth(2027, 5, referenceNow);
    assert.deepStrictEqual(clampedFuture, { year: 2026, month: 10 });
    assert.strictEqual(formatDateKey(2026, 1, 14), '2026-02-14');
    assert.strictEqual(quantile([10, 20, 30], 0.5), 20);
  });
});

describe('Heatmap Engine - Accessible Summary Generation', () => {
  it('computes peak spend day, active spending count, daily average, and weekly breakdown', () => {
    const expenses: ExpenseWithDetails[] = [
      {
        id: '1',
        account_id: 'a',
        category_id: 'c',
        amount: 2000,
        date: new Date(2026, 1, 14, 12, 0).getTime(), // Feb 14
        note: null,
        payment_mode: 'card',
        is_recurring: 0,
        created_at: 1,
        updated_at: 1,
      },
      {
        id: '2',
        account_id: 'a',
        category_id: 'c',
        amount: 800,
        date: new Date(2026, 1, 20, 12, 0).getTime(), // Feb 20
        note: null,
        payment_mode: 'upi',
        is_recurring: 0,
        created_at: 1,
        updated_at: 1,
      },
    ];

    const result = generateMonthGrid({ year: 2026, month: 1, expenses });
    const summary = result.summary;

    assert.strictEqual(summary.year, 2026);
    assert.strictEqual(summary.month, 1);
    assert.strictEqual(summary.totalMonthSpend, 2800);
    assert.strictEqual(summary.activeSpendingDaysCount, 2);
    assert.strictEqual(summary.totalDaysInMonth, 28);
    assert.strictEqual(summary.dailyAverageSpend, 100); // 2800 / 28 = 100
    assert.strictEqual(summary.dailyActiveAverageSpend, 1400); // 2800 / 2 = 1400

    assert.ok(summary.peakSpendDay);
    assert.strictEqual(summary.peakSpendDay.dayOfMonth, 14);
    assert.strictEqual(summary.peakSpendDay.amount, 2000);
    assert.ok(summary.summaryText.includes('February 2026'));
    assert.ok(summary.summaryText.includes('Peak spending occurred on'));

    // Directly test generateHeatmapSummary function as well
    const manualSummary = generateHeatmapSummary(2026, 1, result.monthDays, result.weeks, result.thresholds);
    assert.strictEqual(manualSummary.totalMonthSpend, 2800);
    assert.strictEqual(manualSummary.peakSpendDay?.dayOfMonth, 14);
    assert.strictEqual(summary.activeSpendingDaysCount, 2);
    assert.strictEqual(summary.totalDaysInMonth, 28);
    assert.strictEqual(summary.dailyAverageSpend, 100); // 2800 / 28 = 100
    assert.strictEqual(summary.dailyActiveAverageSpend, 1400); // 2800 / 2 = 1400

    assert.ok(summary.peakSpendDay);
    assert.strictEqual(summary.peakSpendDay.dayOfMonth, 14);
    assert.strictEqual(summary.peakSpendDay.amount, 2000);
    assert.ok(summary.summaryText.includes('February 2026'));
    assert.ok(summary.summaryText.includes('Peak spending occurred on'));
  });
});
