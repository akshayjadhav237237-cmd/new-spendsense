/**
 * SpendSense v2 - Categorization Feature Types
 */

export interface CategoryCandidate {
  categoryId: string;
  confidence: number; // 0.0 to 1.0
  reason: string;
}

export interface CategorySuggestion extends CategoryCandidate {
  categoryName: string;
  categoryIcon: string;
}

export interface LearnedRuleItem {
  token: string;
  categoryId: string;
  categoryName: string;
  categoryIcon: string;
  hits: number;
  lastUsed: number;
}

export interface CategoryMeta {
  id: string;
  name: string;
  icon: string;
  color?: string;
}

export const CATEGORY_META_LIST: CategoryMeta[] = [
  { id: 'cat_food', name: 'Food', icon: 'ForkKnife' },
  { id: 'cat_transport', name: 'Transport', icon: 'Bus' },
  { id: 'cat_study', name: 'Study', icon: 'BookOpen' },
  { id: 'cat_health', name: 'Health', icon: 'Pill' },
  { id: 'cat_shopping', name: 'Shopping', icon: 'ShoppingBag' },
  { id: 'cat_entertainment', name: 'Entertainment', icon: 'GameController' },
  { id: 'cat_utilities', name: 'Utilities', icon: 'Lightning' },
  { id: 'cat_rent', name: 'Rent', icon: 'House' },
  { id: 'cat_gym', name: 'Gym', icon: 'Barbell' },
  { id: 'cat_coffee', name: 'Coffee', icon: 'Coffee' },
  { id: 'cat_recharge', name: 'Recharge', icon: 'DeviceMobile' },
  { id: 'cat_other', name: 'Other', icon: 'Coins' },
];

export const CATEGORY_MAP: Record<string, CategoryMeta> = CATEGORY_META_LIST.reduce(
  (acc, cat) => {
    acc[cat.id] = cat;
    return acc;
  },
  {} as Record<string, CategoryMeta>
);
