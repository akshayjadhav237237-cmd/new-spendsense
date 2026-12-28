/**
 * SpendSense v2 - SMS Parser Types
 * Pure TypeScript definitions for Indian bank & UPI SMS parsing.
 */

export type SmsDirection = 'debit' | 'credit';

export type BankOrProvider =
  | 'HDFC'
  | 'SBI'
  | 'ICICI'
  | 'AXIS'
  | 'KOTAK'
  | 'PNB'
  | 'BOB'
  | 'CANARA'
  | 'IDFC'
  | 'YES_BANK'
  | 'INDUSIND'
  | 'PAYTM'
  | 'PHONEPE'
  | 'GPAY'
  | 'AMAZON_PAY'
  | 'OTHER';

export type IgnoreReason =
  | 'otp'
  | 'promo'
  | 'balance_only'
  | 'failed'
  | 'reversal'
  | 'irrelevant';

export interface RawSmsMessage {
  id?: string;
  sender: string;
  body: string;
  /** When the phone received it. */
  date?: number | string | Date;
  /** When the bank sent it, if the phone knows. */
  dateSent?: number | string | Date;
  timestamp?: number;
  address?: string;
}

/**
 * Individual PDU / SMS segment as delivered by Telephony intents or multi-part bridges.
 */
export interface SmsPduPart {
  sender?: string;
  address?: string;
  displayOriginatingAddress?: string;
  originatingAddress?: string;
  body?: string;
  displayMessageBody?: string;
  messageBody?: string;
  date?: number | string | Date;
  timestamp?: number;
  timestampMillis?: number;
}

/**
 * PII-free transaction metadata queued in Android SharedPreferences by SmsReceiver.
 * Never contains raw SMS message text.
 */
export interface QueuedSmsMetadata {
  queue_id: string;
  hash: string;
  sender: string;
  amount: number;
  direction: SmsDirection;
  merchant: string | null;
  last4: string | null;
  account_last4?: string | null;
  timestamp: number;
  date?: number;
  category: string;
  referenceNumber?: string | null;
  /** When the phone received it. Missing on items queued by 2.13.1 and older. */
  received_at?: number | null;
  currency?: string | null;
  /** True when it must not be added without asking. */
  needs_review?: boolean;
}

export interface SmsQueueAckResult {
  removed: number;
  remaining: number;
}

export interface ParsedSmsResult {
  id: string;
  hash: string;
  sender: string;
  body: string;
  /** Hash stored by 2.13.1 and older, to recognise messages already in the inbox. */
  legacyHash?: string;
  amount: number;
  /** ISO code, or null when the message shows no currency. */
  currency: string | null;
  direction: SmsDirection;
  merchant: string | null;
  accountLast4: string | null;
  date: number; // When the payment happened, ms
  /** When the phone received the SMS, ms. Null when unknown. */
  receivedAt: number | null;
  /** False when the inbox didn't say when the bank sent it, so `date` may be the arrival time. */
  hasSentTime: boolean;
  bank: BankOrProvider;
  referenceNumber: string | null;
  isIgnored: boolean;
  ignoreReason: IgnoreReason | null;
  /** Looks like a transaction but isn't clear-cut. Never added without asking. */
  needsReview: boolean;
  isRepaymentCandidate: boolean;
  categoryHint: string | null;
  confidence: number;
}
