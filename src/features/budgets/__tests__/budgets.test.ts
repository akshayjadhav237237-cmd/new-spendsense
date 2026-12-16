/**
 * SpendSense v2 - Comprehensive Unit Tests for Budgets Engine & Repository
 * Tests:
 * 1. Consistent Thresholds: Normal (<70%), Warning (70-90%), Critical (>90%), Over budget (>100%)
 * 2. Date Period Filtering: Monthly & Weekly boundary and inclusion/exclusion tests
 * 3. Excess & Remaining calculations
 * 4. Over-Budget Check Helper logic
 * 5. Category Progress & Overall Aggregations
 * 6. Repository & SQLite CRUD Operations (Upsert, Retrieval, Deletion)
 */

import { test, describe } from 'node:test';
import assert from 'node:assert';
import {
  calculateBudgetStatus,
  getCurrentMonthDateRange,
  getCurrentWeekDateRange,
  getDateRangeForPeriod,
  isExpenseInPeriod,
  filterExpensesByPeriod,
  checkExpensePushingOverBudget,
  calculateCategoryBudgetProgress,
  calculateOverallBudget,
  budgetsRepo,
  ensureBudgetsTable,
} from '../budgetsEngine';
import type { Category } from '../../../db/types';
import type { CategoryBudget } from '../types';
import type { SQLiteDBConnection } from '@capacitor-community/sqlite';

describe('Budgets Engine - Threshold Calculations', () => {
  test('Normal threshold: < 70% spend should be normal (green)', () => {
    // 0% spend
    const res0 = calculateBudgetStatus(0, 10000);
    assert.strictEqual(res0.status, 'normal');
    assert.strictEqual(res0.percentage, 0);
    assert.strictEqual(res0.isOverBudget, false);
    assert.strictEqual(res0.remaining, 10000);
    assert.strictEqual(res0.excess, 0);

    // 50% spend
    const res50 = calculateBudgetStatus(5000, 10000);
    assert.strictEqual(res50.status, 'normal');
    assert.strictEqual(res50.percentage, 50);
    assert.strictEqual(res50.remaining, 5000);
    assert.strictEqual(res50.excess, 0);

    // 69.9% spend
    const res69 = calculateBudgetStatus(6990, 10000);
    assert.strictEqual(res69.status, 'normal');
    assert.strictEqual(res69.percentage, 69.9);
  });

  test('Warning threshold: 70% - 90% spend should be warning (yellow)', () => {
    // Exactly 70%
    const res70 = calculateBudgetStatus(7000, 10000);
    assert.strictEqual(res70.status, 'warning');
    assert.strictEqual(res70.percentage, 70);
    assert.strictEqual(res70.remaining, 3000);
    assert.strictEqual(res70.excess, 0);

    // 80% spend
    const res80 = calculateBudgetStatus(8000, 10000);
    assert.strictEqual(res80.status, 'warning');
    assert.strictEqual(res80.percentage, 80);

    // Exactly 90%
    const res90 = calculateBudgetStatus(9000, 10000);
    assert.strictEqual(res90.status, 'warning');
    assert.strictEqual(res90.percentage, 90);
    assert.strictEqual(res90.remaining, 1000);
    assert.strictEqual(res90.excess, 0);
  });

  test('Critical threshold: > 90% and <= 100% spend should be critical (red)', () => {
    // 90.1% spend
    const res901 = calculateBudgetStatus(9010, 10000);
    assert.strictEqual(res901.status, 'critical');
    assert.strictEqual(res901.percentage, 90.1);
    assert.strictEqual(res901.isOverBudget, false);
    assert.strictEqual(res901.remaining, 990);
    assert.strictEqual(res901.excess, 0);

    // 95% spend
    const res95 = calculateBudgetStatus(9500, 10000);
    assert.strictEqual(res95.status, 'critical');
    assert.strictEqual(res95.percentage, 95);
    assert.strictEqual(res95.remaining, 500);

    // Exactly 100% spend
    const res100 = calculateBudgetStatus(10000, 10000);
    assert.strictEqual(res100.status, 'critical');
    assert.strictEqual(res100.percentage, 100);
    assert.strictEqual(res100.isOverBudget, false);
    assert.strictEqual(res100.remaining, 0);
    assert.strictEqual(res100.excess, 0);
  });

  test('Over budget threshold: > 100% spend should be over_budget with excess amount', () => {
    // 100.1% spend
    const res1001 = calculateBudgetStatus(10010, 10000);
    assert.strictEqual(res1001.status, 'over_budget');
    assert.strictEqual(res1001.percentage, 100.1);
    assert.strictEqual(res1001.isOverBudget, true);
    assert.strictEqual(res1001.remaining, 0);
    assert.strictEqual(res1001.excess, 10);

    // 150% spend
    const res150 = calculateBudgetStatus(15000, 10000);
    assert.strictEqual(res150.status, 'over_budget');
    assert.strictEqual(res150.percentage, 150);
    assert.strictEqual(res150.isOverBudget, true);
    assert.strictEqual(res150.remaining, 0);
    assert.strictEqual(res150.excess, 5000);
  });

  test('Edge cases: zero limit and negative amounts', () => {
    // Zero limit with zero spend -> normal
    const zeroZero = calculateBudgetStatus(0, 0);
    assert.strictEqual(zeroZero.status, 'normal');
    assert.strictEqual(zeroZero.isOverBudget, false);
    assert.strictEqual(zeroZero.excess, 0);

    // Zero limit with positive spend -> over_budget
    const zeroSpend = calculateBudgetStatus(500, 0);
    assert.strictEqual(zeroSpend.status, 'over_budget');
    assert.strictEqual(zeroSpend.isOverBudget, true);
    assert.strictEqual(zeroSpend.excess, 500);

    // Negative amounts are clamped safely to zero
    const negSpend = calculateBudgetStatus(-500, 1000);
    assert.strictEqual(negSpend.spent, 0);
    assert.strictEqual(negSpend.status, 'normal');
  });

  test('Decimal precision & floating point amounts', () => {
    const res = calculateBudgetStatus(4999.5, 10000);
    assert.strictEqual(res.percentage, 50);
    assert.strictEqual(res.remaining, 5000.5);
    assert.strictEqual(res.status, 'normal');
  });
});

describe('Budgets Engine - Date Period Filtering', () => {
  // Reference date: Wednesday, 15 October 2025 at 14:30:00
  const refDate = new Date(2025, 9, 15, 14, 30, 0, 0);

  test('Monthly date range covers start of month 00:00:00 to end of month 23:59:59', () => {
    const range = getCurrentMonthDateRange(refDate);

    const expectedStart = new Date(2025, 9, 1, 0, 0, 0, 0).getTime();
    const expectedEnd = new Date(2025, 9, 31, 23, 59, 59, 999).getTime();

    assert.strictEqual(range.startDate, expectedStart);
    assert.strictEqual(range.endDate, expectedEnd);
  });

  test('Monthly filtering correctly includes in-month and excludes out-of-month dates', () => {
    const range = getCurrentMonthDateRange(refDate);

    // First ms of month
    assert.strictEqual(isExpenseInPeriod(range.startDate, 'monthly', refDate), true);
    // Mid month
    assert.strictEqual(isExpenseInPeriod(refDate.getTime(), 'monthly', refDate), true);
    // Last ms of month
    assert.strictEqual(isExpenseInPeriod(range.endDate, 'monthly', refDate), true);

    // 1 ms before month starts (30 Sept 23:59:59.999)
    assert.strictEqual(isExpenseInPeriod(range.startDate - 1, 'monthly', refDate), false);
    // 1 ms after month ends (1 Nov 00:00:00.000)
    assert.strictEqual(isExpenseInPeriod(range.endDate + 1, 'monthly', refDate), false);

    // Filter array of expenses
    const sampleExpenses = [
      { id: '1', date: new Date(2025, 8, 30).getTime(), amount: 100 }, // September
      { id: '2', date: new Date(2025, 9, 1).getTime(), amount: 200 },  // 1 Oct
      { id: '3', date: new Date(2025, 9, 15).getTime(), amount: 300 }, // 15 Oct
      { id: '4', date: new Date(2025, 9, 31).getTime(), amount: 400 }, // 31 Oct
      { id: '5', date: new Date(2025, 10, 1).getTime(), amount: 500 }, // 1 Nov
    ];

    const filtered = filterExpensesByPeriod(sampleExpenses, 'monthly', refDate);
    assert.strictEqual(filtered.length, 3);
    assert.deepStrictEqual(
      filtered.map((e) => e.id),
      ['2', '3', '4']
    );
  });

  test('Weekly date range covers Monday 00:00:00 to Sunday 23:59:59', () => {
    // 15 October 2025 is a Wednesday.
    // The Monday of this week is 13 October 2025.
    // The Sunday of this week is 19 October 2025.
    const weekRange = getCurrentWeekDateRange(refDate);

    const expectedMonday = new Date(2025, 9, 13, 0, 0, 0, 0).getTime();
    const expectedSunday = new Date(2025, 9, 19, 23, 59, 59, 999).getTime();

    assert.strictEqual(weekRange.startDate, expectedMonday);
    assert.strictEqual(weekRange.endDate, expectedSunday);
  });

  test('Weekly filtering includes days in current week and excludes prior/subsequent weeks', () => {
    const weekRange = getCurrentWeekDateRange(refDate);

    // Monday 00:00:00
    assert.strictEqual(isExpenseInPeriod(weekRange.startDate, 'weekly', refDate), true);
    // Wednesday 14:30:00
    assert.strictEqual(isExpenseInPeriod(refDate.getTime(), 'weekly', refDate), true);
    // Sunday 23:59:59.999
    assert.strictEqual(isExpenseInPeriod(weekRange.endDate, 'weekly', refDate), true);

    // Prior Sunday 23:59:59.999 (12 Oct) -> out
    assert.strictEqual(isExpenseInPeriod(weekRange.startDate - 1, 'weekly', refDate), false);
    // Following Monday 00:00:00 (20 Oct) -> out
    assert.strictEqual(isExpenseInPeriod(weekRange.endDate + 1, 'weekly', refDate), false);
  });

  test('Sunday reference date correctly resolves previous Monday to current Sunday', () => {
    // 19 October 2025 is a Sunday
    const sundayDate = new Date(2025, 9, 19, 18, 0, 0, 0);
    const weekRange = getCurrentWeekDateRange(sundayDate);

    const expectedMonday = new Date(2025, 9, 13, 0, 0, 0, 0).getTime();
    const expectedSunday = new Date(2025, 9, 19, 23, 59, 59, 999).getTime();

    assert.strictEqual(weekRange.startDate, expectedMonday);
    assert.strictEqual(weekRange.endDate, expectedSunday);
  });

  test('getDateRangeForPeriod correctly routes monthly and weekly', () => {
    const mRange = getDateRangeForPeriod('monthly', refDate);
    const wRange = getDateRangeForPeriod('weekly', refDate);

    assert.strictEqual(mRange.startDate, getCurrentMonthDateRange(refDate).startDate);
    assert.strictEqual(wRange.startDate, getCurrentWeekDateRange(refDate).startDate);
  });
});

describe('Budgets Engine - Excess & Remaining Calculations', () => {
  test('Excess is 0 and remaining is positive when spent < limit', () => {
    const res = calculateBudgetStatus(3500, 5000);
    assert.strictEqual(res.spent, 3500);
    assert.strictEqual(res.limit, 5000);
    assert.strictEqual(res.remaining, 1500);
    assert.strictEqual(res.excess, 0);
    assert.strictEqual(res.isOverBudget, false);
  });

  test('Excess is 0 and remaining is 0 when spent == limit', () => {
    const res = calculateBudgetStatus(5000, 5000);
    assert.strictEqual(res.spent, 5000);
    assert.strictEqual(res.limit, 5000);
    assert.strictEqual(res.remaining, 0);
    assert.strictEqual(res.excess, 0);
    assert.strictEqual(res.isOverBudget, false);
  });

  test('Excess is positive and remaining is 0 when spent > limit', () => {
    const res = calculateBudgetStatus(6250, 5000);
    assert.strictEqual(res.spent, 6250);
    assert.strictEqual(res.limit, 5000);
    assert.strictEqual(res.remaining, 0);
    assert.strictEqual(res.excess, 1250);
    assert.strictEqual(res.isOverBudget, true);
  });
});

describe('Budgets Engine - Over-Budget Check Helper', () => {
  test('Expense that stays within limit does not trigger over-budget', () => {
    // Previous spent: 2000, New: 1500, Limit: 5000 -> Total 3500 (70%)
    const check = checkExpensePushingOverBudget(2000, 1500, 5000);
    assert.strictEqual(check.isOverBudget, false);
    assert.strictEqual(check.wasOverBudget, false);
    assert.strictEqual(check.justCrossed, false);
    assert.strictEqual(check.previousSpent, 2000);
    assert.strictEqual(check.newSpent, 3500);
    assert.strictEqual(check.excess, 0);
  });

  test('Expense that pushes category beyond 100% triggers justCrossed and over-budget', () => {
    // Previous spent: 4800, New: 500, Limit: 5000 -> Total 5300
    const check = checkExpensePushingOverBudget(4800, 500, 5000);
    assert.strictEqual(check.isOverBudget, true);
    assert.strictEqual(check.wasOverBudget, false);
    assert.strictEqual(check.justCrossed, true);
    assert.strictEqual(check.previousSpent, 4800);
    assert.strictEqual(check.newSpent, 5300);
    assert.strictEqual(check.excess, 300);
  });

  test('Subsequent expense when already over budget flags wasOverBudget: true, justCrossed: false', () => {
    // Previous spent: 5500, New: 500, Limit: 5000 -> Total 6000
    const check = checkExpensePushingOverBudget(5500, 500, 5000);
    assert.strictEqual(check.isOverBudget, true);
    assert.strictEqual(check.wasOverBudget, true);
    assert.strictEqual(check.justCrossed, false);
    assert.strictEqual(check.previousSpent, 5500);
    assert.strictEqual(check.newSpent, 6000);
    assert.strictEqual(check.excess, 1000);
  });

  test('Unbudgeted category (limit = 0) returns isOverBudget: false', () => {
    const check = checkExpensePushingOverBudget(1000, 500, 0);
    assert.strictEqual(check.isOverBudget, false);
    assert.strictEqual(check.justCrossed, false);
    assert.strictEqual(check.excess, 0);
  });
});

describe('Budgets Engine - Category Progress & Overall Aggregations', () => {
  const refDate = new Date(2025, 9, 15);

  const mockCategories: Category[] = [
    { id: 'cat_food', name: 'Food', icon: 'ForkKnife', color: 'var(--semantic-expense)', type: 'expense', is_default: 1, sort_order: 1 },
    { id: 'cat_transport', name: 'Transport', icon: 'Bus', color: 'var(--accent)', type: 'expense', is_default: 1, sort_order: 2 },
    { id: 'cat_shopping', name: 'Shopping', icon: 'ShoppingBag', color: 'var(--accent)', type: 'expense', is_default: 1, sort_order: 3 },
  ];

  const mockBudgets: CategoryBudget[] = [
    { id: 'b1', category_id: 'cat_food', period: 'monthly', limit: 10000, created_at: 1, updated_at: 1 },
    { id: 'b2', category_id: 'cat_transport', period: 'monthly', limit: 5000, created_at: 1, updated_at: 1 },
    // cat_shopping is unbudgeted
  ];

  const mockExpenses = [
    // Food in Oct: total 6000 (60% -> normal)
    { category_id: 'cat_food', date: new Date(2025, 9, 5).getTime(), amount: 4000 },
    { category_id: 'cat_food', date: new Date(2025, 9, 10).getTime(), amount: 2000 },
    // Transport in Oct: total 6000 (120% -> over_budget by 1000)
    { category_id: 'cat_transport', date: new Date(2025, 9, 8).getTime(), amount: 6000 },
    // Shopping in Oct (unbudgeted): 1500
    { category_id: 'cat_shopping', date: new Date(2025, 9, 12).getTime(), amount: 1500 },
    // Expense in previous month (September) -> should be excluded
    { category_id: 'cat_food', date: new Date(2025, 8, 20).getTime(), amount: 9999 },
  ];

  test('calculateCategoryBudgetProgress computes category metrics correctly', () => {
    // Food progress
    const foodProgress = calculateCategoryBudgetProgress(
      mockCategories[0],
      mockBudgets[0],
      mockExpenses,
      'monthly',
      refDate
    );
    assert.strictEqual(foodProgress.categoryId, 'cat_food');
    assert.strictEqual(foodProgress.limit, 10000);
    assert.strictEqual(foodProgress.spent, 6000);
    assert.strictEqual(foodProgress.remaining, 4000);
    assert.strictEqual(foodProgress.excess, 0);
    assert.strictEqual(foodProgress.percentage, 60);
    assert.strictEqual(foodProgress.status, 'normal');
    assert.strictEqual(foodProgress.isOverBudget, false);
    assert.strictEqual(foodProgress.hasBudget, true);

    // Transport progress (over budget)
    const transportProgress = calculateCategoryBudgetProgress(
      mockCategories[1],
      mockBudgets[1],
      mockExpenses,
      'monthly',
      refDate
    );
    assert.strictEqual(transportProgress.categoryId, 'cat_transport');
    assert.strictEqual(transportProgress.limit, 5000);
    assert.strictEqual(transportProgress.spent, 6000);
    assert.strictEqual(transportProgress.remaining, 0);
    assert.strictEqual(transportProgress.excess, 1000);
    assert.strictEqual(transportProgress.percentage, 120);
    assert.strictEqual(transportProgress.status, 'over_budget');
    assert.strictEqual(transportProgress.isOverBudget, true);
    assert.strictEqual(transportProgress.hasBudget, true);

    // Unbudgeted shopping progress
    const shoppingProgress = calculateCategoryBudgetProgress(
      mockCategories[2],
      null,
      mockExpenses,
      'monthly',
      refDate
    );
    assert.strictEqual(shoppingProgress.categoryId, 'cat_shopping');
    assert.strictEqual(shoppingProgress.limit, 0);
    assert.strictEqual(shoppingProgress.spent, 1500);
    assert.strictEqual(shoppingProgress.hasBudget, false);
  });

  test('calculateOverallBudget computes totals and status breakdown correctly', () => {
    const summary = calculateOverallBudget(
      mockCategories,
      mockBudgets,
      mockExpenses,
      'monthly',
      refDate
    );

    // Total budgeted limit: 10,000 (Food) + 5,000 (Transport) = 15,000
    assert.strictEqual(summary.totalLimit, 15000);
    // Total spent on budgeted categories: 6,000 + 6,000 = 12,000
    assert.strictEqual(summary.totalSpent, 12000);
    // Overall spent including unbudgeted shopping: 12,000 + 1,500 = 13,500
    assert.strictEqual(summary.overallSpent, 13500);
    // 12,000 / 15,000 = 80% -> warning
    assert.strictEqual(summary.percentage, 80);
    assert.strictEqual(summary.status, 'warning');
    assert.strictEqual(summary.isOverBudget, false);
    assert.strictEqual(summary.remaining, 3000);
    assert.strictEqual(summary.excess, 0);
    assert.strictEqual(summary.budgetedCategoriesCount, 2);
    assert.strictEqual(summary.totalCategoriesCount, 3);

    // Status breakdown: 1 normal (Food), 0 warning, 0 critical, 1 over_budget (Transport)
    assert.strictEqual(summary.statusCounts.normal, 1);
    assert.strictEqual(summary.statusCounts.warning, 0);
    assert.strictEqual(summary.statusCounts.critical, 0);
    assert.strictEqual(summary.statusCounts.over_budget, 1);
  });
});

describe('Budgets Repository - In-Memory SQLite Mock Operations', () => {
  // In-memory mock database connection
  const mockTable: Map<string, CategoryBudget> = new Map();

  const mockDb = {
    async execute(_sql: string) {
      return {};
    },
    async query(sql: string, params: any[] = []) {
      const records = Array.from(mockTable.values());
      if (sql.includes('WHERE category_id = ? AND period = ?')) {
        const found = records.find(
          (r) => r.category_id === params[0] && r.period === params[1]
        );
        return { values: found ? [found] : [] };
      }
      if (sql.includes('WHERE period = ?')) {
        const filtered = records.filter((r) => r.period === params[0]);
        return { values: filtered };
      }
      return { values: records };
    },
    async run(sql: string, params: any[] = []) {
      if (sql.startsWith('INSERT INTO category_budgets')) {
        const [id, category_id, period, limit, created_at, updated_at] = params;
        mockTable.set(id, { id, category_id, period, limit, created_at, updated_at });
        return { changes: { changes: 1 } };
      }
      if (sql.startsWith('UPDATE category_budgets')) {
        const [limit, updated_at, id] = params;
        const existing = mockTable.get(id);
        if (existing) {
          mockTable.set(id, { ...existing, limit, updated_at });
          return { changes: { changes: 1 } };
        }
        return { changes: { changes: 0 } };
      }
      if (sql.startsWith('DELETE FROM category_budgets WHERE id = ?')) {
        const id = params[0];
        const deleted = mockTable.delete(id);
        return { changes: { changes: deleted ? 1 : 0 } };
      }
      if (sql.startsWith('DELETE FROM category_budgets WHERE category_id = ?')) {
        const [catId, period] = params;
        let count = 0;
        for (const [id, item] of mockTable.entries()) {
          if (item.category_id === catId && (!period || item.period === period)) {
            mockTable.delete(id);
            count++;
          }
        }
        return { changes: { changes: count } };
      }
      return { changes: { changes: 0 } };
    },
  } as unknown as SQLiteDBConnection;

  test('ensureBudgetsTable runs without errors', async () => {
    await assert.doesNotReject(async () => {
      await ensureBudgetsTable(mockDb);
    });
  });

  test('setBudget inserts a new budget record if none exists', async () => {
    const created = await budgetsRepo.setBudget('cat_groceries', 8000, 'monthly', mockDb);
    assert.strictEqual(created.category_id, 'cat_groceries');
    assert.strictEqual(created.limit, 8000);
    assert.strictEqual(created.period, 'monthly');
    assert.ok(created.id);
  });

  test('getBudgetByCategory retrieves the created budget', async () => {
    const fetched = await budgetsRepo.getBudgetByCategory('cat_groceries', 'monthly', mockDb);
    assert.ok(fetched);
    assert.strictEqual(fetched?.category_id, 'cat_groceries');
    assert.strictEqual(fetched?.limit, 8000);
  });

  test('setBudget updates existing budget on conflict', async () => {
    const updated = await budgetsRepo.setBudget('cat_groceries', 9500, 'monthly', mockDb);
    assert.strictEqual(updated.limit, 9500);

    const fetched = await budgetsRepo.getBudgetByCategory('cat_groceries', 'monthly', mockDb);
    assert.strictEqual(fetched?.limit, 9500);
  });

  test('getAllBudgets retrieves list of budgets filtered by period', async () => {
    // Add a weekly budget for transport
    await budgetsRepo.setBudget('cat_transport', 1500, 'weekly', mockDb);

    const monthlyBudgets = await budgetsRepo.getAllBudgets('monthly', mockDb);
    assert.strictEqual(monthlyBudgets.length, 1);
    assert.strictEqual(monthlyBudgets[0].category_id, 'cat_groceries');

    const weeklyBudgets = await budgetsRepo.getAllBudgets('weekly', mockDb);
    assert.strictEqual(weeklyBudgets.length, 1);
    assert.strictEqual(weeklyBudgets[0].category_id, 'cat_transport');

    const allBudgets = await budgetsRepo.getAllBudgets(undefined, mockDb);
    assert.strictEqual(allBudgets.length, 2);
  });

  test('deleteBudgetByCategory removes budget record', async () => {
    const deleted = await budgetsRepo.deleteBudgetByCategory('cat_groceries', 'monthly', mockDb);
    assert.strictEqual(deleted, true);

    const fetched = await budgetsRepo.getBudgetByCategory('cat_groceries', 'monthly', mockDb);
    assert.strictEqual(fetched, null);
  });
});
