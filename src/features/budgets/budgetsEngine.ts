/**
 * SpendSense v2 - Category Budgets Engine & Repository
 * Handles persistence, threshold calculation, period ranges, progress tracking,
 * and over-budget notifications.
 */

import { spentAmount } from '@/core/format/spent';
import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { getDb, saveStoreIfWeb } from '../../db/connection';
import { categoriesRepo } from '../../db/repositories/categories';
import { expensesRepo } from '../../db/repositories/expenses';
import type { Category } from '../../db/types';
import { toast } from '../../ui/useToast';
import { roundMoney } from '../../core/format/currency';
import { moneyText } from '../../core/privacy/moneyText';
import { hapticNotification } from '../../core/haptics/haptics';
import type {
  BudgetPeriod,
  BudgetStatusLevel,
  BudgetStatusResult,
  CategoryBudget,
  CategoryBudgetProgress,
  OverallBudgetSummary,
  OverBudgetCheckResult,
} from './types';

/**
 * Ensures the category_budgets table exists in the database.
 */
export async function ensureBudgetsTable(db?: SQLiteDBConnection): Promise<void> {
  const conn = db || (await getDb());
  await conn.execute(`
    CREATE TABLE IF NOT EXISTS category_budgets (
      id TEXT PRIMARY KEY,
      category_id TEXT NOT NULL,
      period TEXT NOT NULL DEFAULT 'monthly',
      "limit" REAL NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_category_budgets_category ON category_budgets(category_id);
    CREATE INDEX IF NOT EXISTS idx_category_budgets_period ON category_budgets(period);
  `);
}

/**
 * Generates a unique budget record ID.
 */
function generateBudgetId(): string {
  return `bg_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
}

// ============================================================================
// Repository Methods
// ============================================================================

export const budgetsRepo = {
  /**
   * Retrieves all category budgets, optionally filtered by period.
   */
  async getAllBudgets(
    period?: BudgetPeriod,
    db?: SQLiteDBConnection
  ): Promise<CategoryBudget[]> {
    const conn = db || (await getDb());
    await ensureBudgetsTable(conn);

    let sql = 'SELECT id, category_id, period, "limit", created_at, updated_at FROM category_budgets';
    const params: any[] = [];

    if (period) {
      sql += ' WHERE period = ?';
      params.push(period);
    }
    sql += ' ORDER BY created_at DESC;';

    const res = await conn.query(sql, params);
    return (res.values || []) as CategoryBudget[];
  },

  /**
   * Retrieves a single category budget by category ID and period.
   */
  async getBudgetByCategory(
    categoryId: string,
    period: BudgetPeriod = 'monthly',
    db?: SQLiteDBConnection
  ): Promise<CategoryBudget | null> {
    const conn = db || (await getDb());
    await ensureBudgetsTable(conn);

    const res = await conn.query(
      'SELECT id, category_id, period, "limit", created_at, updated_at FROM category_budgets WHERE category_id = ? AND period = ? LIMIT 1;',
      [categoryId, period]
    );

    if (res.values && res.values.length > 0) {
      return res.values[0] as CategoryBudget;
    }
    return null;
  },

  /**
   * Sets or updates a budget for a category and period (upsert).
   * If limit is <= 0, deletes the budget record.
   */
  async setBudget(
    categoryId: string,
    limit: number,
    period: BudgetPeriod = 'monthly',
    db?: SQLiteDBConnection
  ): Promise<CategoryBudget> {
    const conn = db || (await getDb());
    await ensureBudgetsTable(conn);

    const existing = await this.getBudgetByCategory(categoryId, period, conn);
    const now = Date.now();

    if (existing) {
      await conn.run(
        'UPDATE category_budgets SET "limit" = ?, updated_at = ? WHERE id = ?;',
        [limit, now, existing.id]
      );
      if (!db) await saveStoreIfWeb();
      return {
        ...existing,
        limit,
        updated_at: now,
      };
    }

    const newBudget: CategoryBudget = {
      id: generateBudgetId(),
      category_id: categoryId,
      period,
      limit,
      created_at: now,
      updated_at: now,
    };

    await conn.run(
      'INSERT INTO category_budgets (id, category_id, period, "limit", created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?);',
      [newBudget.id, newBudget.category_id, newBudget.period, newBudget.limit, newBudget.created_at, newBudget.updated_at]
    );

    if (!db) await saveStoreIfWeb();
    return newBudget;
  },

  /**
   * Deletes a budget by its primary ID.
   */
  async deleteBudget(id: string, db?: SQLiteDBConnection): Promise<boolean> {
    const conn = db || (await getDb());
    await ensureBudgetsTable(conn);

    const res = await conn.run('DELETE FROM category_budgets WHERE id = ?;', [id]);
    if (!db) await saveStoreIfWeb();
    return (res.changes?.changes ?? 0) > 0;
  },

  /**
   * Deletes a budget for a category and period.
   */
  async deleteBudgetByCategory(
    categoryId: string,
    period?: BudgetPeriod,
    db?: SQLiteDBConnection
  ): Promise<boolean> {
    const conn = db || (await getDb());
    await ensureBudgetsTable(conn);

    let sql = 'DELETE FROM category_budgets WHERE category_id = ?';
    const params: any[] = [categoryId];

    if (period) {
      sql += ' AND period = ?';
      params.push(period);
    }

    const res = await conn.run(sql, params);
    if (!db) await saveStoreIfWeb();
    return (res.changes?.changes ?? 0) > 0;
  },
};

// ============================================================================
// Date Period Calculation Helpers
// ============================================================================

/**
 * Returns the timestamp boundaries (inclusive) for the current month.
 */
export function getCurrentMonthDateRange(referenceDate: Date = new Date()): {
  startDate: number;
  endDate: number;
} {
  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth();

  const start = new Date(year, month, 1, 0, 0, 0, 0);
  const end = new Date(year, month + 1, 0, 23, 59, 59, 999);

  return {
    startDate: start.getTime(),
    endDate: end.getTime(),
  };
}

/**
 * Returns the timestamp boundaries (inclusive) for the current week (Monday 00:00:00 to Sunday 23:59:59).
 */
export function getCurrentWeekDateRange(referenceDate: Date = new Date()): {
  startDate: number;
  endDate: number;
} {
  const day = referenceDate.getDay(); // 0: Sunday, 1: Monday, ... 6: Saturday
  // Convert so Monday is 0, Sunday is 6
  const diffToMonday = day === 0 ? -6 : 1 - day;

  const monday = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate() + diffToMonday,
    0,
    0,
    0,
    0
  );

  const sunday = new Date(
    monday.getFullYear(),
    monday.getMonth(),
    monday.getDate() + 6,
    23,
    59,
    59,
    999
  );

  return {
    startDate: monday.getTime(),
    endDate: sunday.getTime(),
  };
}

/**
 * Gets the date range for a given BudgetPeriod.
 */
export function getDateRangeForPeriod(
  period: BudgetPeriod,
  referenceDate: Date = new Date()
): { startDate: number; endDate: number } {
  return period === 'weekly'
    ? getCurrentWeekDateRange(referenceDate)
    : getCurrentMonthDateRange(referenceDate);
}

/**
 * Checks if a given timestamp or Date falls within the period for the reference date.
 */
export function isExpenseInPeriod(
  expenseDate: number | Date,
  period: BudgetPeriod,
  referenceDate: Date = new Date()
): boolean {
  const timestamp = typeof expenseDate === 'number' ? expenseDate : expenseDate.getTime();
  const { startDate, endDate } = getDateRangeForPeriod(period, referenceDate);
  return timestamp >= startDate && timestamp <= endDate;
}

/**
 * Filters an array of items with a `date` property to those within the period.
 */
export function filterExpensesByPeriod<T extends { date: number }>(
  expenses: T[],
  period: BudgetPeriod,
  referenceDate: Date = new Date()
): T[] {
  const { startDate, endDate } = getDateRangeForPeriod(period, referenceDate);
  return expenses.filter((e) => e.date >= startDate && e.date <= endDate);
}

// ============================================================================
// Thresholds & Status Calculation
// ============================================================================

/**
 * Consistent threshold evaluation:
 * - Normal: <70% (green)
 * - Warning: 70–90% (yellow)
 * - Critical: >90% (red)
 * - Over budget: >100% with excess amount
 */
export function calculateBudgetStatus(spent: number, limit: number): BudgetStatusResult {
  // Rounded, so three amounts that add up to exactly the limit don't read as over it.
  const safeSpent = Math.max(0, roundMoney(spent));
  const safeLimit = Math.max(0, limit);

  // If limit is 0 or unassigned
  if (safeLimit <= 0) {
    if (safeSpent > 0) {
      return {
        spent: safeSpent,
        limit: 0,
        remaining: 0,
        excess: safeSpent,
        percentage: 100,
        status: 'over_budget',
        isOverBudget: true,
        label: 'Over',
        color: 'var(--semantic-expense)',
        textColor: 'text-[var(--semantic-expense)]',
        bgColor: 'bg-[var(--semantic-expense-subtle)]',
        borderColor: 'border-[var(--semantic-expense)]',
        badgeClass: 'bg-[var(--semantic-expense-subtle)] text-[var(--semantic-expense)] border-[var(--semantic-expense)]',
        progressClass: 'bg-[var(--semantic-expense)]',
      };
    }
    return {
      spent: 0,
      limit: 0,
      remaining: 0,
      excess: 0,
      percentage: 0,
      status: 'normal',
      isOverBudget: false,
      label: 'No limit',
      color: 'var(--semantic-success)',
      textColor: 'text-[var(--semantic-success)]',
      bgColor: 'bg-[var(--semantic-success-subtle)]',
      borderColor: 'border-[var(--semantic-success)]',
      badgeClass: 'bg-[var(--semantic-success-subtle)] text-[var(--semantic-success)] border-[var(--semantic-success)]',
      progressClass: 'bg-[var(--semantic-success)]',
    };
  }

  const rawPercentage = (safeSpent / safeLimit) * 100;
  const percentage = Math.round(rawPercentage * 10) / 10;
  const isOverBudget = safeSpent > safeLimit;
  const excess = isOverBudget ? safeSpent - safeLimit : 0;
  const remaining = isOverBudget ? 0 : safeLimit - safeSpent;

  let status: BudgetStatusLevel;
  let label: string;
  let color: string;
  let textColor: string;
  let bgColor: string;
  let borderColor: string;
  let badgeClass: string;
  let progressClass: string;

  if (isOverBudget) {
    status = 'over_budget';
    label = 'Over';
    color = 'var(--semantic-expense)';
    textColor = 'text-[var(--semantic-expense)]';
    bgColor = 'bg-[var(--semantic-expense-subtle)]';
    borderColor = 'border-[var(--semantic-expense)]';
    badgeClass = 'bg-[var(--semantic-expense-subtle)] text-[var(--semantic-expense)] border-[var(--semantic-expense)]';
    progressClass = 'bg-[var(--semantic-expense)]';
  } else if (rawPercentage > 90) {
    status = 'critical';
    label = 'Critical';
    color = 'var(--semantic-expense)';
    textColor = 'text-[var(--semantic-expense)]';
    bgColor = 'bg-[var(--semantic-expense-subtle)]';
    borderColor = 'border-[var(--semantic-expense)]';
    badgeClass = 'bg-[var(--semantic-expense-subtle)] text-[var(--semantic-expense)] border-[var(--semantic-expense)]';
    progressClass = 'bg-[var(--semantic-expense)]';
  } else if (rawPercentage >= 70) {
    status = 'warning';
    label = 'Warning';
    color = 'var(--semantic-warning)';
    textColor = 'text-[var(--semantic-warning)]';
    bgColor = 'bg-[var(--semantic-warning-subtle)]';
    borderColor = 'border-[var(--semantic-warning)]';
    badgeClass = 'bg-[var(--semantic-warning-subtle)] text-[var(--semantic-warning)] border-[var(--semantic-warning)]';
    progressClass = 'bg-[var(--semantic-warning)]';
  } else {
    status = 'normal';
    label = 'Normal';
    color = 'var(--semantic-success)';
    textColor = 'text-[var(--semantic-success)]';
    bgColor = 'bg-[var(--semantic-success-subtle)]';
    borderColor = 'border-[var(--semantic-success)]';
    badgeClass = 'bg-[var(--semantic-success-subtle)] text-[var(--semantic-success)] border-[var(--semantic-success)]';
    progressClass = 'bg-[var(--semantic-success)]';
  }

  return {
    spent: safeSpent,
    limit: safeLimit,
    remaining,
    excess,
    percentage,
    status,
    isOverBudget,
    label,
    color,
    textColor,
    bgColor,
    borderColor,
    badgeClass,
    progressClass,
  };
}

// ============================================================================
// Progress & Aggregations
// ============================================================================

/**
 * Computes progress and status for a specific category within a period.
 */
export function calculateCategoryBudgetProgress(
  category: Category,
  budget: CategoryBudget | null | undefined,
  expenses: Array<{ category_id: string; date: number; amount: number }>,
  period: BudgetPeriod = 'monthly',
  referenceDate: Date = new Date()
): CategoryBudgetProgress {
  const periodExpenses = filterExpensesByPeriod(
    expenses.filter((e) => e.category_id === category.id),
    period,
    referenceDate
  );

  const spent = periodExpenses.reduce((acc, curr) => acc + spentAmount(curr), 0);
  const limit = budget && budget.limit > 0 ? Number(budget.limit) : 0;
  const hasBudget = Boolean(budget && budget.limit > 0);

  const statusResult = calculateBudgetStatus(spent, limit);

  return {
    categoryId: category.id,
    categoryName: category.name,
    categoryIcon: category.icon,
    categoryColor: category.color,
    period,
    limit,
    spent,
    remaining: statusResult.remaining,
    excess: statusResult.excess,
    percentage: statusResult.percentage,
    status: statusResult.status,
    isOverBudget: statusResult.isOverBudget,
    hasBudget,
    budgetId: budget?.id,
    createdAt: budget?.created_at,
    updatedAt: budget?.updated_at,
  };
}

/**
 * Computes aggregate summary across all categories for a period.
 */
export function calculateOverallBudget(
  categories: Category[],
  budgets: CategoryBudget[],
  expenses: Array<{ category_id: string; date: number; amount: number }>,
  period: BudgetPeriod = 'monthly',
  referenceDate: Date = new Date()
): OverallBudgetSummary {
  const budgetMap = new Map<string, CategoryBudget>();
  budgets
    .filter((b) => b.period === period)
    .forEach((b) => budgetMap.set(b.category_id, b));

  const progressList = categories.map((cat) =>
    calculateCategoryBudgetProgress(cat, budgetMap.get(cat.id), expenses, period, referenceDate)
  );

  const budgetedList = progressList.filter((p) => p.hasBudget);

  const totalLimit = budgetedList.reduce((acc, curr) => acc + curr.limit, 0);
  const totalSpent = budgetedList.reduce((acc, curr) => acc + curr.spent, 0);

  // Overall spent in period across all categories (including unbudgeted)
  const allPeriodExpenses = filterExpensesByPeriod(expenses, period, referenceDate);
  const overallSpent = allPeriodExpenses.reduce((acc, curr) => acc + spentAmount(curr), 0);

  const overallStatus = calculateBudgetStatus(totalSpent, totalLimit);

  const statusCounts = {
    normal: 0,
    warning: 0,
    critical: 0,
    over_budget: 0,
  };

  budgetedList.forEach((p) => {
    statusCounts[p.status] += 1;
  });

  return {
    period,
    totalLimit,
    totalSpent,
    overallSpent,
    remaining: overallStatus.remaining,
    excess: overallStatus.excess,
    percentage: overallStatus.percentage,
    status: overallStatus.status,
    isOverBudget: overallStatus.isOverBudget,
    budgetedCategoriesCount: budgetedList.length,
    totalCategoriesCount: categories.length,
    statusCounts,
  };
}

/**
 * Fetches all category budgets with computed progress from the database.
 */
export async function getCategoryBudgetsWithProgress(
  period: BudgetPeriod = 'monthly',
  referenceDate: Date = new Date(),
  db?: SQLiteDBConnection
): Promise<CategoryBudgetProgress[]> {
  const conn = db || (await getDb());
  const [categories, budgets, { startDate, endDate }] = await Promise.all([
    categoriesRepo.getAll(conn),
    budgetsRepo.getAllBudgets(period, conn),
    getDateRangeForPeriod(period, referenceDate),
  ]);

  const expenses = await expensesRepo.getAll({ startDate, endDate }, conn);

  const budgetMap = new Map<string, CategoryBudget>();
  budgets.forEach((b) => budgetMap.set(b.category_id, b));

  return categories.map((cat) =>
    calculateCategoryBudgetProgress(cat, budgetMap.get(cat.id), expenses, period, referenceDate)
  );
}

/**
 * Computes the overall budget summary directly from the database.
 */
export async function getOverallBudgetSummary(
  period: BudgetPeriod = 'monthly',
  referenceDate: Date = new Date(),
  db?: SQLiteDBConnection
): Promise<OverallBudgetSummary> {
  const conn = db || (await getDb());
  const [categories, budgets, { startDate, endDate }] = await Promise.all([
    categoriesRepo.getAll(conn),
    budgetsRepo.getAllBudgets(period, conn),
    getDateRangeForPeriod(period, referenceDate),
  ]);

  const expenses = await expensesRepo.getAll({ startDate, endDate }, conn);

  return calculateOverallBudget(categories, budgets, expenses, period, referenceDate);
}

// ============================================================================
// Over-Budget Check Helper
// ============================================================================

/**
 * Pure helper to test if an expense will push spending past 100% of the budget.
 */
export function checkExpensePushingOverBudget(
  previousSpent: number,
  newExpenseAmount: number,
  limit: number
): {
  isOverBudget: boolean;
  wasOverBudget: boolean;
  justCrossed: boolean;
  previousSpent: number;
  newSpent: number;
  limit: number;
  excess: number;
} {
  const safePrev = Math.max(0, roundMoney(previousSpent));
  const safeAmount = Math.max(0, newExpenseAmount);
  const safeLimit = Math.max(0, limit);

  const newSpent = roundMoney(safePrev + safeAmount);

  if (safeLimit <= 0) {
    return {
      isOverBudget: false,
      wasOverBudget: false,
      justCrossed: false,
      previousSpent: safePrev,
      newSpent,
      limit: 0,
      excess: 0,
    };
  }

  const wasOverBudget = safePrev > safeLimit;
  const isOverBudget = newSpent > safeLimit;
  const justCrossed = !wasOverBudget && isOverBudget;
  const excess = isOverBudget ? newSpent - safeLimit : 0;

  return {
    isOverBudget,
    wasOverBudget,
    justCrossed,
    previousSpent: safePrev,
    newSpent,
    limit: safeLimit,
    excess,
  };
}

export interface OverBudgetCheckOptions {
  notify?: boolean;
  showToast?: boolean;
  period?: BudgetPeriod;
  referenceDate?: Date;
}

/**
 * Helper to check whether adding an expense causes the category budget to exceed 100%.
 * If it crosses or is over budget, triggers an in-app toast notification and optional system notification.
 */
export async function checkExpenseOverBudget(
  expense: { category_id: string; amount: number; date?: number },
  options?: OverBudgetCheckOptions,
  db?: SQLiteDBConnection
): Promise<OverBudgetCheckResult | null> {
  const period = options?.period || 'monthly';
  const refDate = options?.referenceDate || (expense.date ? new Date(expense.date) : new Date());
  const showToastNotification = options?.showToast ?? true;
  const sendSystemNotification = options?.notify ?? true;

  const conn = db || (await getDb());
  const budget = await budgetsRepo.getBudgetByCategory(expense.category_id, period, conn);

  if (!budget || budget.limit <= 0) {
    return null;
  }

  // Calculate current spent in period for this category
  const { startDate, endDate } = getDateRangeForPeriod(period, refDate);
  const currentExpenses = await expensesRepo.getAll(
    {
      categoryId: expense.category_id,
      startDate,
      endDate,
    },
    conn
  );

  const previousSpent = currentExpenses.reduce(
    (acc, curr) => acc + spentAmount(curr),
    0
  );

  const check = checkExpensePushingOverBudget(previousSpent, Number(expense.amount) || 0, budget.limit);

  // Retrieve category name for user-friendly alert
  let categoryName = 'Category';
  try {
    const cat = await categoriesRepo.getById(expense.category_id, conn);
    if (cat?.name) {
      categoryName = cat.name;
    }
  } catch {
    // ignore
  }

  const result: OverBudgetCheckResult = {
    isOverBudget: check.isOverBudget,
    wasOverBudget: check.wasOverBudget,
    justCrossed: check.justCrossed,
    previousSpent: check.previousSpent,
    newSpent: check.newSpent,
    limit: check.limit,
    excess: check.excess,
    categoryId: expense.category_id,
    categoryName,
    period,
  };

  // If budget was exceeded or just crossed, trigger alert
  if (check.isOverBudget && (check.justCrossed || previousSpent <= budget.limit)) {
    const formattedExcess = moneyText(check.excess);
    const formattedLimit = moneyText(check.limit);
    const formattedSpent = moneyText(check.newSpent);

    // Haptic feedback
    try {
      hapticNotification('warning');
    } catch {
      // ignore
    }

    // In-app toast
    if (showToastNotification) {
      toast.error(
        `${categoryName} is over budget: ${formattedSpent} of ${formattedLimit}`,
        {
          title: 'Budget',
          duration: 4500,
        }
      );
    }

    // System/Local notification if supported and allowed
    if (
      sendSystemNotification &&
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'granted'
    ) {
      try {
        new Notification(`${categoryName} is over budget`, {
          body: `You have spent ${formattedSpent} against your ${period} limit of ${formattedLimit} (Over by ${formattedExcess}).`,
          icon: '/favicon.ico',
        });
      } catch {
        // notification failed or blocked
      }
    }
  }

  return result;
}

export const budgetsEngine = {
  ensureBudgetsTable,
  getAllBudgets: budgetsRepo.getAllBudgets.bind(budgetsRepo),
  getBudgetByCategory: budgetsRepo.getBudgetByCategory.bind(budgetsRepo),
  setBudget: budgetsRepo.setBudget.bind(budgetsRepo),
  deleteBudget: budgetsRepo.deleteBudget.bind(budgetsRepo),
  deleteBudgetByCategory: budgetsRepo.deleteBudgetByCategory.bind(budgetsRepo),
  getCurrentMonthDateRange,
  getCurrentWeekDateRange,
  getDateRangeForPeriod,
  isExpenseInPeriod,
  filterExpensesByPeriod,
  calculateBudgetStatus,
  calculateCategoryBudgetProgress,
  calculateOverallBudget,
  getCategoryBudgetsWithProgress,
  getOverallBudgetSummary,
  checkExpensePushingOverBudget,
  checkExpenseOverBudget,
};
