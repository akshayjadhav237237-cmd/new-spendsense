/**
 * SpendSense v2 - Borrowers Feature Module
 * Public interface for borrower analytics, profile modal, and credit reliability calculation.
 */

export { BorrowerProfileModal } from './BorrowerProfileModal';
export { BorrowerProfileView } from './BorrowerProfileView';
export { BorrowerStatementSheet } from './BorrowerStatementSheet';
export { useBorrowerProfile } from './useBorrowerProfile';
export {
  calculateBorrowerReliability,
  calculateReliabilityBreakdown,
  calculateBorrowerStats,
  getReliabilityGrade,
  buildBorrowerTimeline,
  generateBorrowerStatement,
  formatStatementAsText,
  RELIABILITY_FORMULA,
  ONE_DAY_MS,
} from './borrowerAnalytics';

export type {
  BorrowerStats,
  ReliabilityBreakdown,
  ReliabilityGrade,
  BorrowerTimelineEvent,
  TimelineEventType,
  BorrowerStatement,
  BorrowerProfileModalProps,
  BorrowerProfileViewProps,
} from './types';
