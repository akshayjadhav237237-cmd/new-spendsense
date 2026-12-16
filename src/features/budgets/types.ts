/**
 * SpendSense v2 - Category Budgets Types
 */

export type BudgetPeriod = 'monthly' | 'weekly';

export type BudgetStatusLevel = 'normal' | 'warning' | 'critical' | 'over_budget';

export interface CategoryBudget {
  id: string;
  category_id: string;
  period: BudgetPeriod;
  limit: number;
  created_at: number;
  updated_at: number;
}

export interface CreateCategoryBudgetInput {
  id?: string;
  category_id: string;
  period?: BudgetPeriod;
  limit: number;
  created_at?: number;
  updated_at?: number;
}

export interface UpdateCategoryBudgetInput {
  id?: string;
  category_id: string;
  period?: BudgetPeriod;
  limit: number;
  updated_at?: number;
}

export interface BudgetStatusResult {
  spent: number;
  limit: number;
  remaining: number;
  excess: number;
  percentage: number;
  status: BudgetStatusLevel;
  isOverBudget: boolean;
  label: string;
  color: string;
  textColor: string;
  bgColor: string;
  borderColor: string;
  badgeClass: string;
  progressClass: string;
}

export interface CategoryBudgetProgress {
  categoryId: string;
  categoryName: string;
  categoryIcon: string;
  categoryColor: string;
  period: BudgetPeriod;
  limit: number;
  spent: number;
  remaining: number;
  excess: number;
  percentage: number;
  status: BudgetStatusLevel;
  isOverBudget: boolean;
  hasBudget: boolean;
  budgetId?: string;
  createdAt?: number;
  updatedAt?: number;
}

export interface OverallBudgetSummary {
  period: BudgetPeriod;
  totalLimit: number;
  totalSpent: number; // Sum of spent amounts in budgeted categories
  overallSpent: number; // Total expenses in the period across all categories
  remaining: number;
  excess: number;
  percentage: number;
  status: BudgetStatusLevel;
  isOverBudget: boolean;
  budgetedCategoriesCount: number;
  totalCategoriesCount: number;
  statusCounts: {
    normal: number;
    warning: number;
    critical: number;
    over_budget: number;
  };
}

export interface OverBudgetCheckResult {
  isOverBudget: boolean;
  wasOverBudget: boolean;
  justCrossed: boolean;
  previousSpent: number;
  newSpent: number;
  limit: number;
  excess: number;
  categoryId: string;
  categoryName?: string;
  period: BudgetPeriod;
}
