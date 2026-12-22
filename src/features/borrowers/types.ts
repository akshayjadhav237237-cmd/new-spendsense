/**
 * SpendSense v2 - Borrower Types
 * Data definitions for borrower analytics, profile views, timeline, and statements.
 */

import type { Borrower } from '../../db/types';

export interface ReliabilityBreakdown {
  /** Initial starting score before penalties and bonuses (100) */
  baseScore: number;
  /** Penalty accumulated from overdue days (-10 per day) */
  overdueDaysPenalty: number;
  /** Penalty accumulated from unpaid overdue loans (-15 per loan) */
  unpaidOverduePenalty: number;
  /** Bonus awarded for settling loans on or before due date (+5 per loan) */
  onTimeSettlementBonus: number;
  /** Total number of overdue days across all loans */
  totalOverdueDays: number;
  /** Count of currently unpaid loans past their due date */
  unpaidOverdueLoansCount: number;
  /** Count of loans settled on or before due date */
  onTimeSettlementsCount: number;
  /** Count of loans settled past due date */
  lateSettlementsCount: number;
  /** Active (unsettled) loans count */
  activeLoansCount: number;
  /** Settled loans count */
  settledLoansCount: number;
  /** Total loans count for this borrower */
  totalLoansCount: number;
}

export type ReliabilityGrade = 'excellent' | 'fair' | 'poor';

export interface BorrowerStats {
  /** Sum of original amounts lent to this borrower (₹) */
  totalLent: number;
  /** Total payments received from this borrower (₹) */
  totalReturned: number;
  /** Current remaining unpaid amount (₹) */
  outstandingBalance: number;
  /** What you still owe them for money you borrowed. Never part of the figures above. */
  youOwe: number;
  /** Average days taken to fully repay settled loans (null if no settled loans) */
  averageDaysToRepay: number | null;
  /** Percentage of settled loans that were repaid on or before due date (0 - 100), or null when no loans evaluated */
  onTimePercentage: number | null;
  /** Deterministic reliability score clamped between 0 and 100, or null when no loans evaluated */
  reliabilityScore: number | null;
  /** Categorical grade: 'excellent' (>=80), 'fair' (50-79), 'poor' (<50), or null when no loans evaluated */
  reliabilityGrade: ReliabilityGrade | null;
  /** Comprehensive breakdown of all penalties and bonuses */
  reliabilityBreakdown: ReliabilityBreakdown;
}

export type TimelineEventType = 'loan' | 'payment';

export interface BorrowerTimelineEvent {
  id: string;
  type: TimelineEventType;
  date: number;
  amount: number;
  lendingId: string;
  note?: string | null;
  /** Running borrower outstanding balance immediately following this transaction */
  remainingBalance: number;
  /** Specific loan status at that point or metadata */
  status?: string;
  dueDate?: number | null;
}

export interface BorrowerStatement {
  borrower: Borrower;
  generatedAt: number;
  totalLent: number;
  totalReturned: number;
  outstandingBalance: number;
  activeLoansCount: number;
  settledLoansCount: number;
  reliabilityScore: number | null;
  onTimePercentage: number | null;
  transactions: BorrowerTimelineEvent[];
}

export interface BorrowerProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  borrowerId?: string | null;
  borrowerName?: string | null;
  onGenerateStatement?: (statement: BorrowerStatement) => void;
  onRemindBorrower?: (borrower: Borrower, outstanding: number) => void;
}

export interface BorrowerProfileViewProps {
  borrowerId?: string | null;
  borrowerName?: string | null;
  onClose?: () => void;
  onGenerateStatement?: (statement: BorrowerStatement) => void;
}
