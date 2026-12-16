/**
 * SpendSense v2 - Recap Engine Unit Tests
 * Testing leap years, last day of month, zero budget, % change calculations,
 * streak tracking, top category, and best day metrics.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isLeapYear,
  getDaysInMonth,
  getDaysRemainingInMonth,
  calculateSafeToSpend,
  calculatePercentageChange,
  calculateStreak,
  calculateWeeklyRecap,
} from '../recapEngine';

describe('Recap Engine - Calendar & Leap Year Logic', () => {
  it('correctly identifies leap years across centuries and standard leap cycles', () => {
    // Standard leap years
    assert.strictEqual(isLeapYear(2024), true, '2024 should be a leap year');
    assert.strictEqual(isLeapYear(2028), true, '2028 should be a leap year');
    assert.strictEqual(isLeapYear(2000), true, '2000 (divisible by 400) should be a leap year');

    // Non-leap years
    assert.strictEqual(isLeapYear(2023), false, '2023 should not be a leap year');
    assert.strictEqual(isLeapYear(2025), false, '2025 should not be a leap year');
    assert.strictEqual(isLeapYear(1900), false, '1900 (divisible by 100 but not 400) should not be a leap year');
    assert.strictEqual(isLeapYear(2100), false, '2100 should not be a leap year');
  });

  it('calculates exact total days in February for leap vs non-leap years', () => {
    // February is monthIndex 1
    assert.strictEqual(getDaysInMonth(2024, 1), 29, 'Feb 2024 must have 29 days');
    assert.strictEqual(getDaysInMonth(2028, 1), 29, 'Feb 2028 must have 29 days');
    assert.strictEqual(getDaysInMonth(2023, 1), 28, 'Feb 2023 must have 28 days');
    assert.strictEqual(getDaysInMonth(2025, 1), 28, 'Feb 2025 must have 28 days');
    assert.strictEqual(getDaysInMonth(2024, 0), 31, 'Jan 2024 has 31 days');
    assert.strictEqual(getDaysInMonth(2024, 3), 30, 'Apr 2024 has 30 days');
  });

  it('calculates days remaining in month correctly during leap year (Feb 2024)', () => {
    // 1st Feb 2024 -> 29 days remaining
    const feb1 = getDaysRemainingInMonth('2024-02-01');
    assert.strictEqual(feb1.totalDays, 29);
    assert.strictEqual(feb1.dayOfMonth, 1);
    assert.strictEqual(feb1.daysRemaining, 29);
    assert.strictEqual(feb1.isLeap, true);

    // 15th Feb 2024 -> 29 - 15 + 1 = 15 days remaining
    const feb15 = getDaysRemainingInMonth('2024-02-15');
    assert.strictEqual(feb15.daysRemaining, 15);

    // 29th Feb 2024 (Last day of leap month) -> exactly 1 day remaining
    const feb29 = getDaysRemainingInMonth('2024-02-29');
    assert.strictEqual(feb29.dayOfMonth, 29);
    assert.strictEqual(feb29.daysRemaining, 1);
  });

  it('calculates days remaining on the last day of different months', () => {
    // Non-leap Feb 28
    const feb28 = getDaysRemainingInMonth('2023-02-28');
    assert.strictEqual(feb28.totalDays, 28);
    assert.strictEqual(feb28.dayOfMonth, 28);
    assert.strictEqual(feb28.daysRemaining, 1);

    // 31-day month: March 31
    const mar31 = getDaysRemainingInMonth('2024-03-31');
    assert.strictEqual(mar31.totalDays, 31);
    assert.strictEqual(mar31.daysRemaining, 1);

    // 30-day month: April 30
    const apr30 = getDaysRemainingInMonth('2024-04-30');
    assert.strictEqual(apr30.totalDays, 30);
    assert.strictEqual(apr30.daysRemaining, 1);

    // First day of March: 31 days remaining
    const mar1 = getDaysRemainingInMonth('2024-03-01');
    assert.strictEqual(mar1.daysRemaining, 31);
  });
});

describe('Recap Engine - Safe-to-Spend Today Formula', () => {
  it('computes safe-to-spend today accurately according to formula', () => {
    // monthly_budget = 30000, spent_so_far = 10000, pending_recurring = 2000
    // Date: 2024-03-11 (March has 31 days, day 11 => remaining = 31 - 11 + 1 = 21 days)
    // remaining budget = 30000 - 10000 - 2000 = 18000
    // safe_to_spend_today = 18000 / 21 = 857.14
    const result = calculateSafeToSpend({
      monthlyBudget: 30000,
      spentSoFar: 10000,
      pendingRecurringDueThisMonth: 2000,
      currentDate: '2024-03-11',
    });

    assert.strictEqual(result.daysRemainingInMonth, 21);
    assert.strictEqual(result.remainingBudget, 18000);
    assert.strictEqual(result.safeToSpendToday, 857.14);
    assert.strictEqual(result.isBudgetSet, true);
    assert.strictEqual(result.status, 'comfortable');
    assert.strictEqual(result.statusLabel, 'Comfortable');
  });

  it('allocates the entire remaining budget on the last day of the month', () => {
    // On the last day, daysRemaining is 1
    // remaining = 30000 - 27000 = 3000 -> safe allowance today = 3000 / 1 = 3000
    const result = calculateSafeToSpend({
      monthlyBudget: 30000,
      spentSoFar: 27000,
      pendingRecurringDueThisMonth: 0,
      currentDate: '2024-03-31',
    });

    assert.strictEqual(result.daysRemainingInMonth, 1);
    assert.strictEqual(result.remainingBudget, 3000);
    assert.strictEqual(result.safeToSpendToday, 3000);
  });

  it('handles zero budget correctly (allowance = 0, status indicated)', () => {
    const resultZeroNoSpend = calculateSafeToSpend({
      monthlyBudget: 0,
      spentSoFar: 0,
      currentDate: '2024-03-15',
    });

    assert.strictEqual(resultZeroNoSpend.safeToSpendToday, 0);
    assert.strictEqual(resultZeroNoSpend.isBudgetSet, true);
    assert.strictEqual(resultZeroNoSpend.status, 'tight');

    const resultZeroWithSpend = calculateSafeToSpend({
      monthlyBudget: 0,
      spentSoFar: 500,
      currentDate: '2024-03-15',
    });

    assert.strictEqual(resultZeroWithSpend.safeToSpendToday, 0);
    assert.strictEqual(resultZeroWithSpend.status, 'exceeded');
    assert.strictEqual(resultZeroWithSpend.statusLabel, 'Exceeded');
  });

  it('returns 0 and "exceeded" status when spent exceeds budget', () => {
    // Budget: 20000, Spent: 22000 -> max(0, -2000 / 15) = 0
    const result = calculateSafeToSpend({
      monthlyBudget: 20000,
      spentSoFar: 22000,
      currentDate: '2024-03-15',
    });

    assert.strictEqual(result.safeToSpendToday, 0);
    assert.strictEqual(result.remainingBudget, -2000);
    assert.strictEqual(result.status, 'exceeded');
    assert.strictEqual(result.statusLabel, 'Exceeded');
  });

  it('falls back to 30-day average daily spend when no budget is set', () => {
    // No budget set (null or undefined)
    // 30 days total spend = 45000 -> average daily spend = 45000 / 30 = 1500
    const resultWithTotal = calculateSafeToSpend({
      monthlyBudget: null,
      spentSoFar: 5000,
      past30DaysSpend: 45000,
      currentDate: '2024-03-15',
    });

    assert.strictEqual(resultWithTotal.isBudgetSet, false);
    assert.strictEqual(resultWithTotal.monthlyBudget, null);
    assert.strictEqual(resultWithTotal.safeToSpendToday, 1500);
    assert.strictEqual(resultWithTotal.averageDailySpendGuideline, 1500);
    assert.strictEqual(resultWithTotal.status, 'comfortable');

    // Using raw expenses array fallback
    const resultWithArray = calculateSafeToSpend({
      monthlyBudget: undefined,
      spentSoFar: 2000,
      past30DaysExpenses: [
        { amount: 3000, date: '2024-03-01' },
        { amount: 6000, date: '2024-03-05' },
        { amount: 15000, date: '2024-03-10' },
      ],
      currentDate: '2024-03-15',
    });

    // Total = 24000 / 30 = 800
    assert.strictEqual(resultWithArray.safeToSpendToday, 800);
    assert.strictEqual(resultWithArray.isBudgetSet, false);
  });

  it('flags tight status when safe allowance is below 75% of ideal baseline', () => {
    // Monthly budget: 31000. Total days: 31. Ideal daily = 1000.
    // Day 1: remaining = 31 days.
    // If spent so far is 15000 on day 1 (or 16000 left for 31 days)
    // safeToSpendToday = 16000 / 31 = 516.13 (< 750)
    const result = calculateSafeToSpend({
      monthlyBudget: 31000,
      spentSoFar: 15000,
      currentDate: '2024-03-01',
    });

    assert.strictEqual(result.status, 'tight');
    assert.strictEqual(result.statusLabel, 'Tight');
  });
});

describe('Recap Engine - Percentage Change & Direction', () => {
  it('computes positive percentage change when spending increased', () => {
    // Last week: 2000, This week: 2500 -> +25%
    const change = calculatePercentageChange(2500, 2000);
    assert.strictEqual(change.percentage, 25);
    assert.strictEqual(change.direction, 'up');
    assert.strictEqual(change.diff, 500);
  });

  it('computes negative percentage change when spending decreased', () => {
    // Last week: 4000, This week: 3000 -> -25%
    const change = calculatePercentageChange(3000, 4000);
    assert.strictEqual(change.percentage, -25);
    assert.strictEqual(change.direction, 'down');
    assert.strictEqual(change.diff, -1000);
  });

  it('handles zero spend in previous week', () => {
    // Last week: 0, This week: 1500 -> +100% up
    const changeWithCurrent = calculatePercentageChange(1500, 0);
    assert.strictEqual(changeWithCurrent.percentage, 100);
    assert.strictEqual(changeWithCurrent.direction, 'up');

    // Both zero -> 0% flat
    const changeBothZero = calculatePercentageChange(0, 0);
    assert.strictEqual(changeBothZero.percentage, 0);
    assert.strictEqual(changeBothZero.direction, 'flat');
  });

  it('identifies flat spending when both values are identical', () => {
    const change = calculatePercentageChange(3250, 3250);
    assert.strictEqual(change.percentage, 0);
    assert.strictEqual(change.direction, 'flat');
  });
});

describe('Recap Engine - Consecutive Logging Streak', () => {
  it('counts streak starting today when an expense was logged today', () => {
    const refDate = '2026-11-20';
    // User logged on Nov 20, Nov 19, Nov 18 (3 days)
    const dates = ['2026-11-20', '2026-11-19', '2026-11-18'];
    const streak = calculateStreak(dates, refDate);
    assert.strictEqual(streak, 3);
  });

  it('counts active streak from yesterday when user has not yet logged today', () => {
    const refDate = '2026-11-20';
    // User logged on Nov 19, Nov 18, Nov 17, but nothing yet on Nov 20
    const dates = ['2026-11-19', '2026-11-18', '2026-11-17'];
    const streak = calculateStreak(dates, refDate);
    assert.strictEqual(streak, 3);
  });

  it('returns 0 when streak is broken (gap of more than 1 day)', () => {
    const refDate = '2026-11-20';
    // Last log was on Nov 17 (missed both 18 and 19)
    const dates = ['2026-11-17', '2026-11-16'];
    const streak = calculateStreak(dates, refDate);
    assert.strictEqual(streak, 0);
  });

  it('returns 0 for empty or null dates', () => {
    assert.strictEqual(calculateStreak([], '2026-11-20'), 0);
    assert.strictEqual(calculateStreak([null, undefined], '2026-11-20'), 0);
  });
});

describe('Recap Engine - Weekly Recap Full Computation', () => {
  it('correctly aggregates this week spend, top category, and best day', () => {
    // Reference date: Saturday 2026-11-21
    // Rolling 7-day window: 2026-11-15 to 2026-11-21
    // Previous 7-day window: 2026-11-08 to 2026-11-14
    const sampleExpenses = [
      // Last week expenses: total = 4000
      { amount: 1500, date: '2026-11-09', category_name: 'Groceries' },
      { amount: 2500, date: '2026-11-12', category_name: 'Dining' },

      // This week expenses: total = 3000
      // 2026-11-15: 500 (Groceries)
      // 2026-11-16: 0 spend (no entries)
      // 2026-11-17: 1500 (Shopping)
      // 2026-11-18: 300 (Groceries)
      // 2026-11-19: 700 (Travel)
      // 2026-11-20: 0 spend (no entries)
      // 2026-11-21: 0 spend (no entries)
      { amount: 500, date: '2026-11-15', category_name: 'Groceries' },
      { amount: 1500, date: '2026-11-17', category_name: 'Shopping' },
      { amount: 300, date: '2026-11-18', category_name: 'Groceries' },
      { amount: 700, date: '2026-11-19', category_name: 'Travel' },
    ];

    const recap = calculateWeeklyRecap({
      expenses: sampleExpenses,
      referenceDate: '2026-11-21',
      windowType: 'rolling7Days',
    });

    // 1. Totals & % Change: 3000 vs 4000 = -25%, direction = 'down'
    assert.strictEqual(recap.thisWeekTotal, 3000);
    assert.strictEqual(recap.lastWeekTotal, 4000);
    assert.strictEqual(recap.percentageChange, -25);
    assert.strictEqual(recap.direction, 'down');
    assert.strictEqual(recap.changeAmount, -1000);

    // 2. Top category: Shopping (1500), which is 50% of 3000
    assert.ok(recap.topCategory);
    assert.strictEqual(recap.topCategory.name, 'Shopping');
    assert.strictEqual(recap.topCategory.amount, 1500);
    assert.strictEqual(recap.topCategory.percentage, 50);

    // 3. Best day: A day with 0 spend (e.g. 2026-11-16 or 2026-11-20)
    assert.ok(recap.bestDay);
    assert.strictEqual(recap.bestDay.amount, 0);
    assert.strictEqual(recap.bestDay.isZeroSpend, true);

    // 4. Daily breakdown contains 7 items
    assert.strictEqual(recap.dailyBreakdown.length, 7);

    // 5. Total transactions count
    assert.strictEqual(recap.totalTransactionsThisWeek, 4);
  });

  it('identifies best day when every day has spend', () => {
    // 7 consecutive days with spend
    const expenses = [
      { amount: 800, date: '2026-11-15' },
      { amount: 1200, date: '2026-11-16' },
      { amount: 150, date: '2026-11-17' }, // lowest spend day
      { amount: 500, date: '2026-11-18' },
      { amount: 950, date: '2026-11-19' },
      { amount: 300, date: '2026-11-20' },
      { amount: 400, date: '2026-11-21' },
    ];

    const recap = calculateWeeklyRecap({
      expenses,
      referenceDate: '2026-11-21',
      windowType: 'rolling7Days',
    });

    assert.strictEqual(recap.bestDay.date, '2026-11-17');
    assert.strictEqual(recap.bestDay.amount, 150);
    assert.strictEqual(recap.bestDay.isZeroSpend, false);
  });

  it('handles calendarWeek window mode accurately', () => {
    // Reference date: Wednesday 2026-11-18
    // Calendar week Monday to Sunday is 2026-11-16 to 2026-11-22
    const expenses = [
      { amount: 1200, date: '2026-11-16', category_name: 'Bills' },
      { amount: 800, date: '2026-11-18', category_name: 'Food' },
      // Previous week: 2026-11-09 to 2026-11-15
      { amount: 2500, date: '2026-11-10', category_name: 'Food' },
    ];

    const recap = calculateWeeklyRecap({
      expenses,
      referenceDate: '2026-11-18',
      windowType: 'calendarWeek',
    });

    assert.strictEqual(recap.thisWeekTotal, 2000);
    assert.strictEqual(recap.lastWeekTotal, 2500);
    assert.strictEqual(recap.percentageChange, -20);
    assert.strictEqual(recap.direction, 'down');
  });

  it('tracks streaks correctly across month transitions', () => {
    // Oct 30, Oct 31, Nov 1, Nov 2
    const refDate = '2026-11-02';
    const dates = ['2026-11-02', '2026-11-01', '2026-10-31', '2026-10-30'];
    const streak = calculateStreak(dates, refDate);
    assert.strictEqual(streak, 4);
  });

  it('correctly aggregates multiple transactions in the same category', () => {
    const expenses = [
      { amount: 500, date: '2026-11-20', category_name: 'Groceries' },
      { amount: 300, date: '2026-11-20', category_name: 'Groceries' },
      { amount: 700, date: '2026-11-21', category_name: 'Groceries' },
      { amount: 1000, date: '2026-11-21', category_name: 'Electronics' },
    ];

    const recap = calculateWeeklyRecap({
      expenses,
      referenceDate: '2026-11-21',
      windowType: 'rolling7Days',
    });

    // Groceries: 500 + 300 + 700 = 1500 (count: 3)
    // Electronics: 1000 (count: 1)
    // Total: 2500
    assert.ok(recap.topCategory);
    assert.strictEqual(recap.topCategory.name, 'Groceries');
    assert.strictEqual(recap.topCategory.amount, 1500);
    assert.strictEqual(recap.topCategory.count, 3);
    assert.strictEqual(recap.topCategory.percentage, 60);
  });
});
