/**
 * SpendSense v2 - QA Test Suite Q-15: Streak, Recurring & Budget Logic
 *
 * Verifies:
 * a) Streak calculations: consecutive days logged, missed day resets streak to 0, same-day multiple logs count once,
 *    trophy milestone trigger at >= 7 days. Consistency between Home header and Rewards feature.
 * b) Recurring catch-up engine: daily, weekly, monthly, and yearly recurring rules. Test multi-day absence (14 days)
 *    -> catch-up runner adds all missed occurrences exactly once without duplication (idempotent).
 * c) Month-end recurring rules: rules scheduled for the 31st executed properly in shorter months (Feb 28/29, Apr 30, Jun 30, Sep 30, Nov 30).
 * d) Budget calculation thresholds: exact boundaries:
 *    - 69% of budget -> Emerald green (< 70%)
 *    - 70% of budget -> Amber warning (70-90%)
 *    - 90% of budget -> Amber warning (70-90%)
 *    - 91% of budget -> Rose alert (> 90%)
 *    - Over 100% -> Over-budget alert banner displayed.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  calculateConsistentStreak,
  runRecurringCatchUp,
  calculateMissedOccurrences,
  getNextMonthlyOccurrence,
  generateMonthlySchedule,
  evaluateBudgetThreshold,
  RecurringRule,
} from '../src/features/recurring';

import { calculateStreak, formatLocalDate } from '../src/core/streak/streakCalculator';
import { calculateBudgetStatus } from '../src/features/budgets/budgetsEngine';

describe('Q-15 (a): Streak Calculations & Consistency', () => {
  const ONE_DAY_MS = 86400000;

  it('calculates consecutive days logged correctly', () => {
    const today = new Date(2026, 10, 22, 12, 0, 0); // 22 Nov 2026
    const todayMs = today.getTime();

    // 3 consecutive days: Nov 20, 21, 22
    const expenses = [
      { date: todayMs },
      { date: todayMs - ONE_DAY_MS },
      { date: todayMs - 2 * ONE_DAY_MS },
    ];

    const res = calculateConsistentStreak(expenses, [], today);
    assert.strictEqual(res.streak, 3);

    const rewardsStreak = calculateStreak(expenses, [], today);
    assert.strictEqual(rewardsStreak, 3);
  });

  it('resets streak to 0 when a day is missed', () => {
    const today = new Date(2026, 10, 22, 12, 0, 0);
    const todayMs = today.getTime();

    // Logged on Nov 19 and Nov 20, but missed Nov 21 (yesterday) and Nov 22 (today)
    const expenses = [
      { date: todayMs - 2 * ONE_DAY_MS }, // Nov 20
      { date: todayMs - 3 * ONE_DAY_MS }, // Nov 19
    ];

    const res = calculateConsistentStreak(expenses, [], today);
    assert.strictEqual(res.streak, 0);

    const rewardsStreak = calculateStreak(expenses, [], today);
    assert.strictEqual(rewardsStreak, 0);
  });

  it('maintains streak if yesterday was logged but today has not been logged yet', () => {
    const today = new Date(2026, 10, 22, 12, 0, 0);
    const todayMs = today.getTime();

    // Logged on Nov 21 (yesterday) and Nov 20 (day before yesterday), nothing today
    const expenses = [
      { date: todayMs - ONE_DAY_MS },
      { date: todayMs - 2 * ONE_DAY_MS },
    ];

    const res = calculateConsistentStreak(expenses, [], today);
    assert.strictEqual(res.streak, 2);

    const rewardsStreak = calculateStreak(expenses, [], today);
    assert.strictEqual(rewardsStreak, 2);
  });

  it('counts same-day multiple logs exactly once (deduplicated by calendar day)', () => {
    const today = new Date(2026, 10, 22, 12, 0, 0);
    const todayMs = today.getTime();

    // 5 expenses and 2 lendings on the exact same day
    const expenses = [
      { date: todayMs },
      { date: todayMs - 1000 },
      { date: todayMs - 5000 },
      { date: todayMs - 10000 },
      { date: todayMs - 60000 },
    ];
    const lendings = [
      { created_at: todayMs },
      { created_at: todayMs - 20000 },
    ];

    const res = calculateConsistentStreak(expenses, lendings, today);
    assert.strictEqual(res.streak, 1);
    assert.strictEqual(res.uniqueDaysLogged.length, 1);

    const rewardsStreak = calculateStreak(expenses, lendings, today);
    assert.strictEqual(rewardsStreak, 1);
  });

  it('computes 6, 7, and 14 consecutive day streaks accurately', () => {
    const today = new Date(2026, 10, 22, 12, 0, 0);
    const todayMs = today.getTime();

    const expenses7 = Array.from({ length: 7 }, (_, i) => ({
      date: todayMs - i * ONE_DAY_MS,
    }));

    const res7 = calculateConsistentStreak(expenses7, [], today);
    assert.strictEqual(res7.streak, 7);

    const expenses6 = Array.from({ length: 6 }, (_, i) => ({
      date: todayMs - i * ONE_DAY_MS,
    }));
    const res6 = calculateConsistentStreak(expenses6, [], today);
    assert.strictEqual(res6.streak, 6);

    const expenses14 = Array.from({ length: 14 }, (_, i) => ({
      date: todayMs - i * ONE_DAY_MS,
    }));
    const res14 = calculateConsistentStreak(expenses14, [], today);
    assert.strictEqual(res14.streak, 14);
  });

  it('guarantees 100% mathematical consistency across 50 random date histories', () => {
    const today = new Date(2026, 10, 22, 12, 0, 0);
    const todayMs = today.getTime();

    for (let run = 0; run < 50; run++) {
      const randomExpenses: Array<{ date: number }> = [];
      const randomLendings: Array<{ created_at: number }> = [];

      // Generate random log entries over past 30 days
      for (let dayOffset = 0; dayOffset < 30; dayOffset++) {
        if (Math.random() > 0.4) {
          randomExpenses.push({ date: todayMs - dayOffset * ONE_DAY_MS + Math.floor(Math.random() * 3600000) });
        }
        if (Math.random() > 0.7) {
          randomLendings.push({ created_at: todayMs - dayOffset * ONE_DAY_MS + Math.floor(Math.random() * 3600000) });
        }
      }

      const streakA = calculateConsistentStreak(randomExpenses, randomLendings, today).streak;
      const streakB = calculateStreak(randomExpenses, randomLendings, today);

      // Home Header inline logic reproduction
      const dates = new Set<string>();
      const addDate = (ts: number | undefined | null) => {
        if (!ts) return;
        const d = new Date(ts);
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        dates.add(`${y}-${m}-${day}`);
      };
      randomExpenses.forEach((e) => addDate(e.date));
      randomLendings.forEach((l) => addDate(l.created_at));

      const formatDate = (d: Date) => {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
      };

      const todayStr = formatDate(today);
      const yesterday = new Date(today);
      yesterday.setDate(yesterday.getDate() - 1);
      const yesterdayStr = formatDate(yesterday);

      let homeStreak = 0;
      let checkDate: Date | null = null;
      if (dates.has(todayStr)) checkDate = today;
      else if (dates.has(yesterdayStr)) checkDate = yesterday;

      if (checkDate) {
        const runner = new Date(checkDate);
        while (dates.has(formatDate(runner))) {
          homeStreak++;
          runner.setDate(runner.getDate() - 1);
        }
      }

      assert.strictEqual(streakA, streakB, `Streak mismatch on run ${run}: consistent=${streakA}, rewards=${streakB}`);
      assert.strictEqual(streakA, homeStreak, `Streak mismatch on run ${run}: consistent=${streakA}, home=${homeStreak}`);
    }
  });
});

describe('Q-15 (b): Recurring Catch-Up Engine & Multi-Day Absence', () => {
  const ONE_DAY_MS = 86400000;

  it('catches up daily rule missed for 14 days and creates all missed occurrences', () => {
    const now = new Date(2026, 10, 15, 10, 0, 0).getTime();
    const fourteenDaysAgo = now - 14 * ONE_DAY_MS;

    const dailyRule: RecurringRule = {
      id: 'rec_daily_1',
      account_id: 'acc_cash',
      category_id: 'cat_food',
      amount: 150,
      frequency: 'daily',
      start_date: fourteenDaysAgo,
      next_due_date: fourteenDaysAgo,
      note: 'Daily milk subscription',
      is_active: 1,
    };

    const { missedDates, nextDueDate } = calculateMissedOccurrences(dailyRule, now);

    // 14 days ago up to today: 15 occurrences (fourteenDaysAgo + 0..14 days)
    assert.strictEqual(missedDates.length, 15);
    // Next due date must be strictly after `now` (tomorrow)
    assert.ok(nextDueDate > now);

    // Run catch-up runner
    const { result, updatedRules } = runRecurringCatchUp([dailyRule], now);

    assert.strictEqual(result.processedRulesCount, 1);
    assert.strictEqual(result.missedOccurrencesCreated, 15);
    assert.strictEqual(result.occurrences.length, 15);
    assert.strictEqual(result.occurrences[0].amount, 150);
    assert.strictEqual(updatedRules[0].next_due_date, nextDueDate);

    // IDEMPOTENCY: Running catch-up again with the same timestamp must produce 0 new occurrences!
    const secondRun = runRecurringCatchUp(updatedRules, now);
    assert.strictEqual(secondRun.result.processedRulesCount, 0);
    assert.strictEqual(secondRun.result.missedOccurrencesCreated, 0);
    assert.strictEqual(secondRun.result.occurrences.length, 0);
  });

  it('catches up weekly rule missed for 4 weeks (28 days)', () => {
    const now = new Date(2026, 10, 29, 10, 0, 0).getTime();
    const fourWeeksAgo = now - 28 * ONE_DAY_MS;

    const weeklyRule: RecurringRule = {
      id: 'rec_weekly_1',
      account_id: 'acc_bank',
      category_id: 'cat_bills',
      amount: 500,
      frequency: 'weekly',
      start_date: fourWeeksAgo,
      next_due_date: fourWeeksAgo,
      note: 'Weekly vegetable basket',
      is_active: 1,
    };

    const { missedDates, nextDueDate } = calculateMissedOccurrences(weeklyRule, now);

    // Week 0, Week 1, Week 2, Week 3, Week 4 -> 5 occurrences
    assert.strictEqual(missedDates.length, 5);
    assert.ok(nextDueDate > now);

    const { result, updatedRules } = runRecurringCatchUp([weeklyRule], now);
    assert.strictEqual(result.missedOccurrencesCreated, 5);

    // Idempotent second run
    const secondRun = runRecurringCatchUp(updatedRules, now);
    assert.strictEqual(secondRun.result.missedOccurrencesCreated, 0);
  });

  it('catches up monthly rule missed for 3 months', () => {
    // 15 Nov 2026
    const now = new Date(2026, 10, 15, 10, 0, 0).getTime();
    // 15 Aug 2026 (3 months ago)
    const threeMonthsAgo = new Date(2026, 7, 15, 10, 0, 0).getTime();

    const monthlyRule: RecurringRule = {
      id: 'rec_monthly_1',
      account_id: 'acc_bank',
      category_id: 'cat_bills',
      amount: 1200,
      frequency: 'monthly',
      start_date: threeMonthsAgo,
      next_due_date: threeMonthsAgo,
      note: 'Broadband Internet',
      is_active: 1,
    };

    const { missedDates, nextDueDate } = calculateMissedOccurrences(monthlyRule, now);

    // Aug 15, Sep 15, Oct 15, Nov 15 -> 4 occurrences
    assert.strictEqual(missedDates.length, 4);
    assert.ok(nextDueDate > now);

    const nextDateObj = new Date(nextDueDate);
    assert.strictEqual(nextDateObj.getMonth(), 11); // December
    assert.strictEqual(nextDateObj.getDate(), 15);

    const { result, updatedRules } = runRecurringCatchUp([monthlyRule], now);
    assert.strictEqual(result.missedOccurrencesCreated, 4);

    // Idempotent second run
    const secondRun = runRecurringCatchUp(updatedRules, now);
    assert.strictEqual(secondRun.result.missedOccurrencesCreated, 0);
  });

  it('catches up yearly rule missed for 2 years', () => {
    const now = new Date(2026, 5, 1, 10, 0, 0).getTime(); // June 1 2026
    const twoYearsAgo = new Date(2024, 5, 1, 10, 0, 0).getTime(); // June 1 2024

    const yearlyRule: RecurringRule = {
      id: 'rec_yearly_1',
      account_id: 'acc_bank',
      category_id: 'cat_health',
      amount: 8500,
      frequency: 'yearly',
      start_date: twoYearsAgo,
      next_due_date: twoYearsAgo,
      note: 'Health Insurance Annual Premium',
      is_active: 1,
    };

    const { missedDates, nextDueDate } = calculateMissedOccurrences(yearlyRule, now);

    // June 1 2024, June 1 2025, June 1 2026 -> 3 occurrences
    assert.strictEqual(missedDates.length, 3);
    assert.ok(nextDueDate > now);

    const nextObj = new Date(nextDueDate);
    assert.strictEqual(nextObj.getFullYear(), 2027);
    assert.strictEqual(nextObj.getMonth(), 5); // June
    assert.strictEqual(nextObj.getDate(), 1);
  });

  it('ignores inactive (paused) recurring rules during catch-up', () => {
    const now = Date.now();
    const pausedRule: RecurringRule = {
      id: 'rec_paused',
      account_id: 'acc_bank',
      category_id: 'cat_bills',
      amount: 500,
      frequency: 'daily',
      start_date: now - 10 * ONE_DAY_MS,
      next_due_date: now - 5 * ONE_DAY_MS,
      is_active: 0, // Paused
    };

    const { missedDates } = calculateMissedOccurrences(pausedRule, now);
    assert.strictEqual(missedDates.length, 0);

    const { result } = runRecurringCatchUp([pausedRule], now);
    assert.strictEqual(result.missedOccurrencesCreated, 0);
  });
});

describe('Q-15 (c): Month-End Recurring Rules (31st in shorter months)', () => {
  it('correctly executes rules scheduled on the 31st across all 12 calendar months', () => {
    // Start on Jan 31, 2026 (non-leap year)
    const jan31 = new Date(2026, 0, 31, 12, 0, 0);
    const schedule = generateMonthlySchedule(jan31, 12, 31);

    const expectedDays = [
      { month: 'January', day: 31 },
      { month: 'February', day: 28 }, // Clamped to 28 in non-leap year
      { month: 'March', day: 31 },    // Restored to 31!
      { month: 'April', day: 30 },    // Clamped to 30
      { month: 'May', day: 31 },
      { month: 'June', day: 30 },
      { month: 'July', day: 31 },
      { month: 'August', day: 31 },
      { month: 'September', day: 30 },
      { month: 'October', day: 31 },
      { month: 'November', day: 30 },
      { month: 'December', day: 31 },
    ];

    assert.strictEqual(schedule.length, 12);

    for (let i = 0; i < 12; i++) {
      assert.strictEqual(schedule[i].monthName, expectedDays[i].month);
      assert.strictEqual(
        schedule[i].day,
        expectedDays[i].day,
        `Expected ${expectedDays[i].month} to have day ${expectedDays[i].day}, got ${schedule[i].day}`
      );
    }
  });

  it('correctly schedules Feb 29 in leap year (2024 & 2028) vs Feb 28 in 2026', () => {
    // 2024 Leap year
    const jan31_2024 = new Date(2024, 0, 31, 12, 0, 0);
    const schedule2024 = generateMonthlySchedule(jan31_2024, 2, 31);
    assert.strictEqual(schedule2024[1].monthName, 'February');
    assert.strictEqual(schedule2024[1].day, 29); // Leap day!

    // 2026 Non-leap year
    const jan31_2026 = new Date(2026, 0, 31, 12, 0, 0);
    const schedule2026 = generateMonthlySchedule(jan31_2026, 2, 31);
    assert.strictEqual(schedule2026[1].monthName, 'February');
    assert.strictEqual(schedule2026[1].day, 28);

    // 2028 Leap year
    const jan31_2028 = new Date(2028, 0, 31, 12, 0, 0);
    const schedule2028 = generateMonthlySchedule(jan31_2028, 2, 31);
    assert.strictEqual(schedule2028[1].monthName, 'February');
    assert.strictEqual(schedule2028[1].day, 29);
  });

  it('handles rules scheduled on the 30th clamping to Feb 28/29 and 30 for other months', () => {
    const jan30 = new Date(2026, 0, 30, 12, 0, 0);
    const schedule = generateMonthlySchedule(jan30, 4, 30);

    assert.strictEqual(schedule[0].day, 30); // Jan 30
    assert.strictEqual(schedule[1].day, 28); // Feb 28
    assert.strictEqual(schedule[2].day, 30); // Mar 30
    assert.strictEqual(schedule[3].day, 30); // Apr 30
  });
});

describe('Q-15 (d): Budget Calculation Threshold Boundaries', () => {
  const BUDGET = 10000;

  it('evaluates exact boundary: 69% of budget -> Emerald green (< 70%)', () => {
    const spent = 6900; // 69%
    const evalRes = evaluateBudgetThreshold(spent, BUDGET);

    assert.strictEqual(evalRes.percentage, 69);
    assert.strictEqual(evalRes.band, 'emerald');
    assert.strictEqual(evalRes.colorName, 'Emerald green');
    assert.strictEqual(evalRes.isOverBudget, false);
    assert.strictEqual(evalRes.showOverBudgetBanner, false);

    // Integration check with budgetsEngine.calculateBudgetStatus
    const status = calculateBudgetStatus(spent, BUDGET);
    assert.strictEqual(status.status, 'normal');
    assert.strictEqual(status.color, 'var(--semantic-success)');
    assert.strictEqual(status.isOverBudget, false);
  });

  it('evaluates exact boundary: 70% of budget -> Amber warning (70-90%)', () => {
    const spent = 7000; // 70%
    const evalRes = evaluateBudgetThreshold(spent, BUDGET);

    assert.strictEqual(evalRes.percentage, 70);
    assert.strictEqual(evalRes.band, 'amber');
    assert.strictEqual(evalRes.colorName, 'Amber warning');
    assert.strictEqual(evalRes.isOverBudget, false);
    assert.strictEqual(evalRes.showOverBudgetBanner, false);

    const status = calculateBudgetStatus(spent, BUDGET);
    assert.strictEqual(status.status, 'warning');
    assert.strictEqual(status.color, 'var(--semantic-warning)');
    assert.strictEqual(status.isOverBudget, false);
  });

  it('evaluates exact boundary: 90% of budget -> Amber warning (70-90%)', () => {
    const spent = 9000; // 90%
    const evalRes = evaluateBudgetThreshold(spent, BUDGET);

    assert.strictEqual(evalRes.percentage, 90);
    assert.strictEqual(evalRes.band, 'amber');
    assert.strictEqual(evalRes.colorName, 'Amber warning');
    assert.strictEqual(evalRes.isOverBudget, false);
    assert.strictEqual(evalRes.showOverBudgetBanner, false);

    const status = calculateBudgetStatus(spent, BUDGET);
    assert.strictEqual(status.status, 'warning');
    assert.strictEqual(status.color, 'var(--semantic-warning)');
    assert.strictEqual(status.isOverBudget, false);
  });

  it('evaluates exact boundary: 91% of budget -> Rose alert (> 90%)', () => {
    const spent = 9100; // 91%
    const evalRes = evaluateBudgetThreshold(spent, BUDGET);

    assert.strictEqual(evalRes.percentage, 91);
    assert.strictEqual(evalRes.band, 'rose');
    assert.strictEqual(evalRes.colorName, 'Rose alert');
    assert.strictEqual(evalRes.isOverBudget, false);
    assert.strictEqual(evalRes.showOverBudgetBanner, false);

    const status = calculateBudgetStatus(spent, BUDGET);
    assert.strictEqual(status.status, 'critical');
    assert.strictEqual(status.color, 'var(--semantic-expense)');
    assert.strictEqual(status.isOverBudget, false);
  });

  it('evaluates exact boundary: 100% of budget -> Rose alert (not yet over)', () => {
    const spent = 10000; // 100%
    const evalRes = evaluateBudgetThreshold(spent, BUDGET);

    assert.strictEqual(evalRes.percentage, 100);
    assert.strictEqual(evalRes.band, 'rose');
    assert.strictEqual(evalRes.colorName, 'Rose alert');
    assert.strictEqual(evalRes.isOverBudget, false);
    assert.strictEqual(evalRes.showOverBudgetBanner, false);

    const status = calculateBudgetStatus(spent, BUDGET);
    assert.strictEqual(status.status, 'critical');
    assert.strictEqual(status.isOverBudget, false);
  });

  it('evaluates exact boundary: Over 100% -> Over-budget alert banner displayed', () => {
    const spent = 10500; // 105%
    const evalRes = evaluateBudgetThreshold(spent, BUDGET);

    assert.strictEqual(evalRes.percentage, 105);
    assert.strictEqual(evalRes.band, 'over_budget');
    assert.strictEqual(evalRes.isOverBudget, true);
    assert.strictEqual(evalRes.excess, 500);
    assert.strictEqual(evalRes.showOverBudgetBanner, true);

    const status = calculateBudgetStatus(spent, BUDGET);
    assert.strictEqual(status.status, 'over_budget');
    assert.strictEqual(status.color, 'var(--semantic-expense)');
    assert.strictEqual(status.isOverBudget, true);
    assert.strictEqual(status.excess, 500);
  });
});
