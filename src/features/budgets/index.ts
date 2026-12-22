/**
 * SpendSense v2 - Category Budgets Feature Module
 * Public components, hooks, engine, and types.
 */

// Components
export { CategoryBudgetsList } from './CategoryBudgetsList';
export type { CategoryBudgetsListProps } from './CategoryBudgetsList';

export { EditBudgetModal } from './EditBudgetModal';
export type { EditBudgetModalProps } from './EditBudgetModal';

export { BudgetsSettingsSection } from './BudgetsSettingsSection';
export type { BudgetsSettingsSectionProps } from './BudgetsSettingsSection';

// The overall monthly budget
export { getMonthlyBudget } from './monthlyBudget';

// Hooks
export { useBudgets } from './useBudgets';
export type { UseBudgetsOptions, UseBudgetsReturn } from './useBudgets';

// Budgets Engine & Repository
export {
  budgetsEngine,
  budgetsRepo,
  ensureBudgetsTable,
  calculateBudgetStatus,
  calculateCategoryBudgetProgress,
  calculateOverallBudget,
  checkExpensePushingOverBudget,
  checkExpenseOverBudget,
  getCurrentMonthDateRange,
  getCurrentWeekDateRange,
  getDateRangeForPeriod,
  isExpenseInPeriod,
  filterExpensesByPeriod,
  getCategoryBudgetsWithProgress,
  getOverallBudgetSummary,
} from './budgetsEngine';

// Types
export type {
  BudgetPeriod,
  BudgetStatusLevel,
  CategoryBudget,
  CreateCategoryBudgetInput,
  UpdateCategoryBudgetInput,
  BudgetStatusResult,
  CategoryBudgetProgress,
  OverallBudgetSummary,
  OverBudgetCheckResult,
} from './types';
