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
  date?: number | string | Date;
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
  amount: number;
  direction: SmsDirection;
  merchant: string | null;
  accountLast4: string | null;
  date: number; // Unix timestamp in ms
  bank: BankOrProvider;
  referenceNumber: string | null;
  isIgnored: boolean;
  ignoreReason: IgnoreReason | null;
  isRepaymentCandidate: boolean;
  categoryHint: string | null;
  confidence: number;
}
