/**
 * SpendSense v2 - BudgetsSettingsSection
 * Category budget manager shown in the Settings sheet. It reuses the same
 * minimal list as the Summary screen so both places look and behave alike.
 */

import React from 'react';
import { CategoryBudgetsList } from './CategoryBudgetsList';
import type { BudgetPeriod } from './types';

export interface BudgetsSettingsSectionProps {
  className?: string;
  defaultPeriod?: BudgetPeriod;
}

export const BudgetsSettingsSection: React.FC<BudgetsSettingsSectionProps> = ({
  className = '',
  defaultPeriod = 'monthly',
}) => <CategoryBudgetsList initialPeriod={defaultPeriod} className={className} />;
