/**
 * SpendSense v2 - Budget Calculation Thresholds Evaluator
 * Exact boundaries:
 * - 69% of budget -> Emerald green (< 70%)
 * - 70% of budget -> Amber warning (70-90%)
 * - 90% of budget -> Amber warning (70-90%)
 * - 91% of budget -> Rose alert (> 90%)
 * - Over 100% -> Over-budget alert banner displayed
 */

import type { BudgetThresholdBand, BudgetThresholdEvaluation } from './types';

export function evaluateBudgetThreshold(
  spent: number,
  limit: number
): BudgetThresholdEvaluation {
  const safeSpent = Math.max(0, spent);
  const safeLimit = Math.max(0, limit);

  if (safeLimit <= 0) {
    const isOver = safeSpent > 0;
    return {
      spent: safeSpent,
      limit: 0,
      percentage: isOver ? 100 : 0,
      band: isOver ? 'over_budget' : 'emerald',
      isOverBudget: isOver,
      excess: safeSpent,
      colorName: isOver ? 'Rose alert' : 'Emerald green',
      showOverBudgetBanner: isOver,
    };
  }

  const rawPercentage = (safeSpent / safeLimit) * 100;
  const roundedPercentage = Math.round(rawPercentage);
  const isOverBudget = safeSpent > safeLimit;
  const excess = isOverBudget ? safeSpent - safeLimit : 0;

  let band: BudgetThresholdBand;
  let colorName: 'Emerald green' | 'Amber warning' | 'Rose alert';
  let showOverBudgetBanner = false;

  if (isOverBudget) {
    band = 'over_budget';
    colorName = 'Rose alert';
    showOverBudgetBanner = true;
  } else if (roundedPercentage > 90) {
    // 91% - 100%
    band = 'rose';
    colorName = 'Rose alert';
    showOverBudgetBanner = false;
  } else if (roundedPercentage >= 70) {
    // 70% - 90%
    band = 'amber';
    colorName = 'Amber warning';
    showOverBudgetBanner = false;
  } else {
    // < 70% (e.g. 69%)
    band = 'emerald';
    colorName = 'Emerald green';
    showOverBudgetBanner = false;
  }

  return {
    spent: safeSpent,
    limit: safeLimit,
    percentage: roundedPercentage,
    band,
    isOverBudget,
    excess,
    colorName,
    showOverBudgetBanner,
  };
}
