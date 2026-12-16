/**
 * SpendSense v2 - Categorization Feature Module
 * Public API exports for Categorizer Engine, Hooks, and UI Components.
 */

// Types & Metadata
export * from './types';

// Dictionary
export {
  INDIAN_MERCHANT_ENTRIES,
  SORTED_DICTIONARY_ENTRIES,
} from './dictionary';
export type { DictionaryEntry } from './dictionary';

// Engine Functions
export {
  suggestCategory,
  recordCategoryMapping,
  getLearnedRules,
  updateLearnedRule,
  deleteLearnedRule,
  clearAllLearnedRules,
  cleanMerchantToken,
} from './categorizerEngine';

// Hooks
export { useSuggestCategory } from './useSuggestCategory';
export type {
  UseSuggestCategoryOptions,
  UseSuggestCategoryResult,
} from './useSuggestCategory';

// UI Components
export { CategorySuggestionChips } from './CategorySuggestionChips';
export type { CategorySuggestionChipsProps } from './CategorySuggestionChips';

export { AlwaysCategorizeDialog } from './AlwaysCategorizeDialog';
export type { AlwaysCategorizeDialogProps } from './AlwaysCategorizeDialog';

export { LearnedRulesSheet } from './LearnedRulesSheet';
export type { LearnedRulesSheetProps } from './LearnedRulesSheet';
