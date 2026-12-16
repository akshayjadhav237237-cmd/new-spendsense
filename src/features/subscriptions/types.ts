/**
 * SpendSense v2 - Subscriptions Feature Types
 */

export type SubscriptionStatus = 'active' | 'paused' | 'cancelled' | 'dismissed';

export type SubscriptionInterval = 'weekly' | 'monthly' | 'quarterly' | 'yearly';

export interface Subscription {
  id: string;
  merchant: string;
  amount: number;
  interval_days: number;
  next_due: number;
  status: SubscriptionStatus;
  category_id: string | null;
  created_at: number;
  updated_at: number;
}

export interface RawTransactionInput {
  id: string;
  merchant: string;
  amount: number;
  date: number; // millisecond timestamp
  categoryId?: string | null;
  accountId?: string | null;
  source?: 'expense' | 'sms';
}

export interface IntervalMatchResult {
  matched: boolean;
  interval: SubscriptionInterval;
  intervalDays: number;
  toleranceDays: number;
  meanIntervalDays: number;
  confidence: number;
}

export interface DetectedCandidate {
  id: string;
  merchant: string;
  normalizedMerchant: string;
  amount: number;
  intervalDays: number;
  interval: SubscriptionInterval;
  nextDue: number;
  confidence: number;
  occurrences: number;
  lastDate: number;
  firstDate: number;
  categoryId?: string | null;
  accountId?: string | null;
  sampleTransactionIds: string[];
  isNewCandidate: boolean;
}

export interface SubscriptionItem {
  id: string;
  merchant: string;
  amount: number;
  interval_days: number;
  next_due: number;
  status: SubscriptionStatus;
  category_id?: string | null;
  created_at: number;
  updated_at: number;
  isCandidate?: boolean;
  confidence?: number;
  occurrences?: number;
  interval?: SubscriptionInterval;
}

export interface ConvertToRecurringOptions {
  accountId?: string;
  categoryId?: string;
  note?: string;
}

export interface DetectionOptions {
  amountTolerancePercent?: number; // default: 5 (±5%)
  minOccurrences?: number; // default: 2
  lookbackDays?: number; // default: 365
}
