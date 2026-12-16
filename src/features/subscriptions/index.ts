/**
 * SpendSense v2 - Subscriptions Feature Public API
 */

// Public Components
export { SubscriptionsSheet } from './SubscriptionsSheet';
export type { SubscriptionsSheetProps } from './SubscriptionsSheet';

export { SubscriptionCard } from './SubscriptionCard';
export type { SubscriptionCardProps } from './SubscriptionCard';

export { SubscriptionDueAlert } from './SubscriptionDueAlert';
export type { SubscriptionDueAlertProps } from './SubscriptionDueAlert';

// Public Reactive Hook
export { useSubscriptions } from './useSubscriptions';
export type { UseSubscriptionsResult } from './useSubscriptions';

// Core Engine & Detection Pipeline
export {
  subscriptionEngine,
  clusterTransactions,
  detectSubscriptionCandidatesFromTransactions,
  SUBSCRIPTION_TABLE_SQL,
} from './subscriptionEngine';

// Normalization & Interval Utilities
export {
  normalizeMerchant,
  getMerchantTokens,
  isSimilarMerchant,
  levenshteinDistance,
  stringSimilarity,
  tokenOverlap,
} from './merchantNormalizer';

export {
  isNearEqualAmount,
  classifySingleInterval,
  matchIntervalSequence,
  calculateNextDue,
  formatDueCountdown,
  INTERVAL_CONFIG,
} from './intervalMatcher';

// Types
export type {
  Subscription,
  SubscriptionStatus,
  SubscriptionInterval,
  DetectedCandidate,
  SubscriptionItem,
  RawTransactionInput,
  IntervalMatchResult,
  ConvertToRecurringOptions,
  DetectionOptions,
} from './types';
