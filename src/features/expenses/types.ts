/**
 * SpendSense v2.2.0 - Expenses Feature Types & Constants
 */

export interface CategoryItem {
  id: string;
  name: string;
  icon: string;
  color: string;
}

export const EXPENSE_CATEGORIES: CategoryItem[] = [
  { id: 'cat_food', name: 'Food', icon: 'ForkKnife', color: 'var(--cat-food)' },
  { id: 'cat_transport', name: 'Transport', icon: 'Bus', color: 'var(--cat-transport)' },
  { id: 'cat_study', name: 'Study', icon: 'BookOpen', color: 'var(--cat-study)' },
  { id: 'cat_health', name: 'Health', icon: 'Pill', color: 'var(--cat-health)' },
  { id: 'cat_shopping', name: 'Shopping', icon: 'ShoppingBag', color: 'var(--cat-shopping)' },
  { id: 'cat_entertainment', name: 'Entertainment', icon: 'GameController', color: 'var(--cat-entertainment)' },
  { id: 'cat_utilities', name: 'Utilities', icon: 'Lightning', color: 'var(--cat-utilities)' },
  { id: 'cat_rent', name: 'Rent', icon: 'House', color: 'var(--cat-rent)' },
  { id: 'cat_gym', name: 'Gym', icon: 'Barbell', color: 'var(--cat-gym)' },
  { id: 'cat_coffee', name: 'Coffee', icon: 'Coffee', color: 'var(--cat-coffee)' },
  { id: 'cat_recharge', name: 'Recharge', icon: 'DeviceMobile', color: 'var(--cat-recharge)' },
  { id: 'cat_other', name: 'Other', icon: 'DotsThree', color: 'var(--cat-other)' },
];

export type SortMode = 'latest' | 'oldest' | 'highest' | 'lowest';

export interface PaymentModeItem {
  id: string;
  label: string;
  iconName?: string;
}

export const PAYMENT_MODES: PaymentModeItem[] = [
  { id: 'upi', label: 'UPI' },
  { id: 'cash', label: 'Cash' },
  { id: 'card', label: 'Card' },
  { id: 'other', label: 'Other' },
];

export const PAYMENT_MODE_LABELS: Record<string, string> = {
  upi: 'UPI',
  cash: 'Cash',
  card: 'Card',
  netbanking: 'Net banking',
  other: 'Other',
};
