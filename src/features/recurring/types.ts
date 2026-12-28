/**
 * SpendSense v2 - Recurring & Catch-up Engine Types
 */

export type RecurringFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface RecurringRule {
  id: string;
  account_id: string;
  category_id: string;
  amount: number;
  frequency: RecurringFrequency;
  start_date: number;
  next_due_date: number;
  /** Day of month the rule was set for, when next_due_date is clamped to a shorter month. */
  anchor_day?: number;
  note?: string | null;
  is_active: number; // 1 = active, 0 = paused
  created_at?: number;
  updated_at?: number;
}

export interface MissedOccurrence {
  ruleId: string;
  dueDate: number;
  amount: number;
  accountId: string;
  categoryId: string;
  note: string;
}

export interface CatchUpResult {
  processedRulesCount: number;
  missedOccurrencesCreated: number;
  occurrences: MissedOccurrence[];
  updatedNextDueDates: Record<string, number>;
}

export type BudgetThresholdBand = 'emerald' | 'amber' | 'rose' | 'over_budget';

export interface BudgetThresholdEvaluation {
  spent: number;
  limit: number;
  percentage: number;
  band: BudgetThresholdBand;
  isOverBudget: boolean;
  excess: number;
  colorName: 'Emerald green' | 'Amber warning' | 'Rose alert';
  showOverBudgetBanner: boolean;
}
