/**
 * SpendSense v2 - Split Feature Types & Data Contracts
 * Modes: Equal, Custom amounts, Percentage, By Shares.
 */

import type { SplitGroup, SplitShare, SplitMode } from '../../db/types';

export { type SplitGroup, type SplitShare, type SplitMode };

export const USER_BORROWER_ID = 'user';

/**
 * Input for an individual participant during split creation/calculation.
 */
export interface SplitParticipantInput {
  borrowerId: string;
  name: string;
  phone?: string | null;
  isPayer?: boolean;
  /** For 'custom' mode: user-specified rupee amount */
  customAmount?: number;
  /** For 'percentage' mode: user-specified percentage (0-100) */
  percentage?: number;
  /** For 'shares' mode: user-specified ratio/share weight (e.g. 1, 2, 3) */
  shares?: number;
}

/**
 * Computed breakdown for a single participant.
 */
export interface SplitResultShare {
  borrowerId: string;
  name: string;
  phone?: string | null;
  isPayer: boolean;
  /** Final calculated share in Rupees (2 decimal places) */
  amount: number;
  /** Final calculated share in integer paise */
  amountPaise: number;
  /** Original percentage if percentage mode */
  percentage?: number;
  /** Original share weight if shares mode */
  shares?: number;
  /** Original custom amount if custom mode */
  customAmount?: number;
  /** Any remainder paise allocated to this participant (only payer) */
  remainderPaise?: number;
}

/**
 * Result of the pure split calculation engine.
 */
export interface SplitCalculationResult {
  total: number;
  totalPaise: number;
  mode: SplitMode;
  shares: SplitResultShare[];
  payerShare: SplitResultShare;
  friendShares: SplitResultShare[];
  sum: number;
  sumPaise: number;
  /** Difference between total and sum in Rupees. 0 when balanced. */
  discrepancy: number;
  isValid: boolean;
  validationMessage?: string;
}

/**
 * Split share augmented with linked borrower, lending, and payment details.
 */
export interface SplitShareWithDetails extends SplitShare {
  borrower_name: string;
  borrower_phone?: string | null;
  is_payer: boolean;
  lending_status?: string | null;
  lending_amount?: number | null;
  total_paid: number;
  payment_count: number;
}

/**
 * Full details of a split associated with an expense.
 */
export interface SplitDetails {
  group: SplitGroup;
  shares: SplitShareWithDetails[];
  expense_id: string;
  total: number;
  mode: SplitMode;
  payerShare: SplitShareWithDetails;
  friendShares: SplitShareWithDetails[];
  canUndo: boolean;
  undoReason?: string;
  paymentsCount: number;
  totalPaid: number;
}

/**
 * Parameters to execute a split transaction.
 */
export interface ExecuteSplitInput {
  expenseId: string;
  total: number;
  mode: SplitMode;
  participants: SplitParticipantInput[];
  note?: string;
}

/**
 * Safety verification result before attempting to undo/edit a split.
 */
export interface CanUndoSplitResult {
  canUndo: boolean;
  message?: string;
  paymentsCount: number;
  totalPaid: number;
  paidBorrowers?: string[];
}

/**
 * Result of undo split operation.
 */
export interface UndoSplitResult {
  success: boolean;
  deletedGroupId: string;
  deletedSharesCount: number;
  deletedLendingsCount: number;
}
