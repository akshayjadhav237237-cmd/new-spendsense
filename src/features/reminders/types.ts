/**
 * SpendSense v2 - Lending Reminders Types & Interfaces
 * 
 * Defines schema types for reminder rules, audit logs, evaluation results,
 * template variables, and component props.
 */

import type { LendingWithDetails } from '../../db/types';

/**
 * Scheduled reminder rule stored in SQLite `reminder_rules` table.
 */
export interface ReminderRule {
  /** Unique primary key */
  id: string;
  /** Foreign key referencing lendings(id) */
  lending_id: string;
  /** 1 = enabled, 0 = paused/disabled */
  enabled: number;
  /** ISO weekday: 1 (Mon), 2 (Tue), 3 (Wed), 4 (Thu), 5 (Fri), 6 (Sat), 7 (Sun) */
  weekday: number;
  /** 24-hour time string in HH:mm format, e.g. "10:00" */
  time_hhmm: string;
  /** Timestamp (epoch ms) of last successfully dispatched reminder */
  last_sent_at: number | null;
  /** Strict legal/consent confirmation: 1 = confirmed, 0 = not confirmed (REQUIRED to be 1 to enable) */
  consent_confirmed: number;
  /** Custom template override or null to use default Wave 1 template */
  template?: string | null;
}

/**
 * Audit log entry stored in SQLite `reminder_log` table.
 */
export interface ReminderLog {
  /** Unique primary key */
  id: string;
  /** Foreign key referencing lendings(id) */
  lending_id: string;
  /** Timestamp (epoch ms) when the reminder was dispatched */
  sent_at: number;
  /** Final status of the nudge */
  status: 'sent' | 'failed' | 'delivered';
  /** Message content that was sent */
  message: string;
  /** Optional channel used (sms, whatsapp, clipboard) */
  channel?: 'sms' | 'whatsapp' | 'clipboard';
  /** Optional borrower name for display */
  borrower_name?: string;
}

/**
 * Variables available for reminder template interpolation.
 */
export interface ReminderTemplateVariables {
  /** Borrower's display name */
  name?: string;
  /** Outstanding balance formatted with currency symbol, e.g. "₹5,000" */
  amount?: number | string;
  /** Alias for amount (remaining balance) */
  remaining?: number | string;
  /** Original loan amount formatted */
  original?: number | string;
  /** Total amount repaid so far */
  repaid?: number | string;
  /** Note/reason for loan, e.g. "Dinner split" */
  reason?: string;
  /** Date loan was created formatted */
  date?: string;
}

/**
 * Result of evaluating an individual reminder rule.
 */
export interface ReminderEvaluationResult {
  ruleId: string;
  lendingId: string;
  borrowerName: string;
  due: boolean;
  actionTaken: 'due' | 'sent' | 'skipped' | 'failed';
  reason?: string;
  message?: string;
}

/**
 * Aggregate summary statistics for reminders.
 */
export interface ReminderStats {
  totalRules: number;
  activeRules: number;
  totalLogs: number;
  deliveredCount: number;
  sentCount: number;
  failedCount: number;
  globalEnabled: boolean;
}

/**
 * Props for LendingReminderSheet.
 */
export interface LendingReminderSheetProps {
  isOpen: boolean;
  onClose: () => void;
  lending: LendingWithDetails | null;
  onRuleSaved?: (rule: ReminderRule) => void;
}

/**
 * Props for RemindersSettingsSection.
 */
export interface RemindersSettingsSectionProps {
  onOpenLendingReminder?: (lending: LendingWithDetails) => void;
  currencySymbol?: string;
}

/**
 * Props for ReminderLogModal.
 */
export interface ReminderLogModalProps {
  isOpen: boolean;
  onClose: () => void;
  lendingId?: string;
}
