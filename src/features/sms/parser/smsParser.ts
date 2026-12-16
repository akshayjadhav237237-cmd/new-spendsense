/**
 * SpendSense v2 - Indian Bank & UPI SMS Parser
 * Pure TypeScript parsing engine for alerts from HDFC, SBI, ICICI, Axis, Kotak,
 * PNB, BoB, Canara, IDFC, Yes, IndusInd, Paytm, PhonePe, GPay, Amazon Pay.
 */

import type {
  RawSmsMessage,
  ParsedSmsResult,
  SmsDirection,
  SmsPduPart,
} from './types';
import { hashSms } from './hash';
import {
  identifyBank,
  OTP_PATTERNS,
  PROMO_PATTERNS,
  EMI_ANNOUNCEMENT_PATTERNS,
  FAILED_OR_REVERSAL_PATTERNS,
  BALANCE_ONLY_PATTERNS,
  AMOUNT_PATTERNS,
  DEBIT_PATTERNS,
  CREDIT_PATTERNS,
  ACCOUNT_PATTERNS,
  VPA_REGEX,
  DEBIT_MERCHANT_PATTERNS,
  CREDIT_MERCHANT_PATTERNS,
  REF_PATTERNS,
  inferCategory,
} from './patterns';

const BANK_NAMES_REGEX =
  /^(?:your\s+)?(?:hdfc(?:\s*bank)?|state\s*bank(?:\s*of\s*india)?|sbi|icici(?:\s*bank)?|axis(?:\s*bank)?|kotak(?:\s*mahindra)?(?:\s*bank)?|pnb|punjab\s*national\s*bank|bank\s*of\s*baroda|bob|canara(?:\s*bank)?|idfc(?:\s*first)?(?:\s*bank)?|yes(?:\s*bank)?|indusind(?:\s*bank)?|paytm(?:\s*payments)?(?:\s*bank)?|phonepe|google(?:\s*pay)?|gpay|amazon(?:\s*pay)?)(?:\s*a\/c|\s*account)?$/i;

const MONTH_MAP: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

/**
 * Parses a date string embedded in an SMS message, or returns fallback timestamp.
 */
export function extractDateFromSms(body: string, fallbackTimestamp: number): number {
  try {
    // Pattern: 21-Nov-26 or 21-Nov-2026 or 21/11/2026 or 21-11-26
    const dateMatch = body.match(
      /\b(\d{1,2})[-/]([A-Za-z]{3}|\d{1,2})[-/](\d{2,4})(?:\s+(?:at\s+)?(\d{1,2}):(\d{2})(?::(\d{2}))?)?\b/i
    );

    if (dateMatch) {
      const day = parseInt(dateMatch[1], 10);
      const rawMonth = dateMatch[2].toLowerCase();
      let year = parseInt(dateMatch[3], 10);
      if (year < 100) year += 2000;

      let month: number;
      if (MONTH_MAP[rawMonth] !== undefined) {
        month = MONTH_MAP[rawMonth];
      } else {
        month = parseInt(rawMonth, 10) - 1;
      }

      const hours = dateMatch[4] ? parseInt(dateMatch[4], 10) : 12;
      const minutes = dateMatch[5] ? parseInt(dateMatch[5], 10) : 0;
      const seconds = dateMatch[6] ? parseInt(dateMatch[6], 10) : 0;

      if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
        const parsedDate = new Date(year, month, day, hours, minutes, seconds).getTime();
        if (!isNaN(parsedDate)) {
          return parsedDate;
        }
      }
    }
  } catch {
    // Graceful fallback to provided timestamp
  }

  return fallbackTimestamp;
}

/**
 * Cleans extracted merchant strings by stripping common trailing noise words and punctuation.
 */
export function cleanMerchant(merchant: string | null): string | null {
  if (!merchant) return null;

  let cleaned = merchant.trim();

  // Strip leading noise
  cleaned = cleaned.replace(/^(?:to|at|towards|from|info:?|paid to|sent to)\s+/i, '');

  // Strip trailing noise
  cleaned = cleaned
    .replace(/\s+(?:on|dated|ref|using|via|avl|bal|a\/c|acct|txn|upi|vpa|no|id|ending)\b.*$/i, '')
    .replace(/[\/\\,\.\-\:]+$/, '')
    .trim();

  // Strip enclosing quotes or brackets
  cleaned = cleaned.replace(/^["'([{]+|[)"'\]}]+$/g, '').trim();

  // If result is generic, too short, purely digits, or an amount string
  if (
    cleaned.length < 2 ||
    /^\d+$/.test(cleaned) ||
    /^(?:rs\.?|inr|₹)?\s*[\d,.]+(?:\s*(?:inr|rs\.?|₹))?$/i.test(cleaned) ||
    /^(?:your|a\/c|account|card|bank|upi|via|ref|no)$/i.test(cleaned) ||
    BANK_NAMES_REGEX.test(cleaned)
  ) {
    return null;
  }

  return cleaned;
}

/**
 * Primary engine function to parse a single SMS message.
 * Pure TS, idempotent, robust against noise, OTPs, balance alerts, and promos.
 */
export function parseSms(
  sms: RawSmsMessage | string,
  defaultTimestamp?: number
): ParsedSmsResult {
  const rawSender = typeof sms === 'string' ? 'UNKNOWN' : sms.sender || sms.address || 'UNKNOWN';
  const rawBody = typeof sms === 'string' ? sms : sms.body || '';
  const fallbackDate =
    typeof sms === 'string'
      ? defaultTimestamp || Date.now()
      : sms.date
      ? typeof sms.date === 'number'
        ? sms.date
        : new Date(sms.date).getTime()
      : sms.timestamp || defaultTimestamp || Date.now();

  const body = rawBody.trim();
  const bank = identifyBank(rawSender, body);
  const parsedDate = extractDateFromSms(body, fallbackDate);

  // Generate deterministic idempotent hash
  const hash = hashSms(rawSender, body, parsedDate);

  // 1. Check for OTP messages
  for (const pattern of OTP_PATTERNS) {
    if (pattern.test(body)) {
      return {
        id: hash,
        hash,
        sender: rawSender,
        body,
        amount: 0,
        direction: 'debit',
        merchant: null,
        accountLast4: null,
        date: parsedDate,
        bank,
        referenceNumber: null,
        isIgnored: true,
        ignoreReason: 'otp',
        isRepaymentCandidate: false,
        categoryHint: null,
        confidence: 1.0,
      };
    }
  }

  // 2. Check for Promotional / Marketing messages
  for (const pattern of PROMO_PATTERNS) {
    if (pattern.test(body)) {
      return {
        id: hash,
        hash,
        sender: rawSender,
        body,
        amount: 0,
        direction: 'debit',
        merchant: null,
        accountLast4: null,
        date: parsedDate,
        bank,
        referenceNumber: null,
        isIgnored: true,
        ignoreReason: 'promo',
        isRepaymentCandidate: false,
        categoryHint: null,
        confidence: 0.95,
      };
    }
  }

  // 2.5. Check for EMI Announcements & Upcoming reminders (non-debit notices)
  for (const pattern of EMI_ANNOUNCEMENT_PATTERNS) {
    if (pattern.test(body)) {
      return {
        id: hash,
        hash,
        sender: rawSender,
        body,
        amount: 0,
        direction: 'debit',
        merchant: null,
        accountLast4: null,
        date: parsedDate,
        bank,
        referenceNumber: null,
        isIgnored: true,
        ignoreReason: 'promo',
        isRepaymentCandidate: false,
        categoryHint: null,
        confidence: 0.95,
      };
    }
  }

  // 3. Check for Failed or Reversal messages
  for (const pattern of FAILED_OR_REVERSAL_PATTERNS) {
    if (pattern.test(body)) {
      return {
        id: hash,
        hash,
        sender: rawSender,
        body,
        amount: 0,
        direction: 'debit',
        merchant: null,
        accountLast4: null,
        date: parsedDate,
        bank,
        referenceNumber: null,
        isIgnored: true,
        ignoreReason: /revers/i.test(body) ? 'reversal' : 'failed',
        isRepaymentCandidate: false,
        categoryHint: null,
        confidence: 0.95,
      };
    }
  }

  // 4. Direction Detection (Debit vs Credit)
  const isDebit = DEBIT_PATTERNS.some((p) => p.test(body));
  const isCredit = CREDIT_PATTERNS.some((p) => p.test(body));

  // 5. Balance-only check
  const isBalanceOnly =
    BALANCE_ONLY_PATTERNS.some((p) => p.test(body)) ||
    (!isDebit && !isCredit && /\b(?:bal|balance|limit)\b/i.test(body));

  if (isBalanceOnly) {
    return {
      id: hash,
      hash,
      sender: rawSender,
      body,
      amount: 0,
      direction: 'debit',
      merchant: null,
      accountLast4: null,
      date: parsedDate,
      bank,
      referenceNumber: null,
      isIgnored: true,
      ignoreReason: 'balance_only',
      isRepaymentCandidate: false,
      categoryHint: null,
      confidence: 0.95,
    };
  }

  // If neither debit nor credit pattern matched, ignore as non-transactional message
  if (!isDebit && !isCredit) {
    return {
      id: hash,
      hash,
      sender: rawSender,
      body,
      amount: 0,
      direction: 'debit',
      merchant: null,
      accountLast4: null,
      date: parsedDate,
      bank,
      referenceNumber: null,
      isIgnored: true,
      ignoreReason: 'irrelevant',
      isRepaymentCandidate: false,
      categoryHint: null,
      confidence: 0.9,
    };
  }

  // 6. Extract Amount
  let amount = 0;
  for (const pattern of AMOUNT_PATTERNS) {
    const match = body.match(pattern);
    if (match && match[1]) {
      const cleanNum = match[1].replace(/,/g, '');
      const parsed = parseFloat(cleanNum);
      if (!isNaN(parsed) && parsed > 0) {
        amount = parsed;
        break;
      }
    }
  }

  if (amount <= 0) {
    return {
      id: hash,
      hash,
      sender: rawSender,
      body,
      amount: 0,
      direction: 'debit',
      merchant: null,
      accountLast4: null,
      date: parsedDate,
      bank,
      referenceNumber: null,
      isIgnored: true,
      ignoreReason: 'irrelevant',
      isRepaymentCandidate: false,
      categoryHint: null,
      confidence: 0.9,
    };
  }

  // Determine definitive direction
  let direction: SmsDirection = 'debit';
  if (isCredit && !isDebit) {
    direction = 'credit';
  } else if (isDebit) {
    direction = 'debit';
  } else if (isCredit) {
    direction = 'credit';
  }

  // 7. Extract Account Last 4
  let accountLast4: string | null = null;
  for (const pattern of ACCOUNT_PATTERNS) {
    const match = body.match(pattern);
    if (match && match[1]) {
      accountLast4 = match[1];
      break;
    }
  }

  // 8. Extract Merchant / Payee
  let merchant: string | null = null;

  // First check VPA
  const vpaMatch = body.match(VPA_REGEX);
  if (vpaMatch && vpaMatch[1]) {
    merchant = vpaMatch[1];
  }

  // Next check direction-specific patterns
  const patternsToTry =
    direction === 'credit'
      ? [...CREDIT_MERCHANT_PATTERNS, ...DEBIT_MERCHANT_PATTERNS]
      : [...DEBIT_MERCHANT_PATTERNS, ...CREDIT_MERCHANT_PATTERNS];

  if (!merchant) {
    for (const pattern of patternsToTry) {
      const match = body.match(pattern);
      if (match && match[1]) {
        const candidate = cleanMerchant(match[1]);
        if (candidate) {
          merchant = candidate;
          break;
        }
      }
    }
  }

  // If VPA was matched but a cleaner human/merchant name is present in body (e.g. "to SWIGGY UPI:..."), prefer the cleaner merchant name
  if (merchant && merchant.includes('@')) {
    for (const pattern of patternsToTry) {
      const match = body.match(pattern);
      if (match && match[1]) {
        const candidate = cleanMerchant(match[1]);
        if (candidate && !candidate.includes('@')) {
          merchant = candidate;
          break;
        }
      }
    }
  }

  if (merchant) {
    merchant = cleanMerchant(merchant);
  }

  // 9. Extract Reference Number
  let referenceNumber: string | null = null;
  for (const pattern of REF_PATTERNS) {
    const match = body.match(pattern);
    if (match && match[1]) {
      referenceNumber = match[1];
      break;
    }
  }

  // Category Hint
  const categoryHint = inferCategory(merchant, body);

  // Confidence calculation
  let confidence = 0.85;
  if (amount > 0) confidence += 0.05;
  if (accountLast4) confidence += 0.05;
  if (merchant) confidence += 0.05;

  // Credits are candidate for loan repayment matching
  const isRepaymentCandidate = direction === 'credit';

  return {
    id: hash,
    hash,
    sender: rawSender,
    body,
    amount,
    direction,
    merchant,
    accountLast4,
    date: parsedDate,
    bank,
    referenceNumber,
    isIgnored: false,
    ignoreReason: null,
    isRepaymentCandidate,
    categoryHint,
    confidence: Math.min(1.0, confidence),
  };
}

/**
 * Concatenates multi-part SMS PDU segments grouped by originating sender in PDU order
 * using zero-separator concatenation so tokens split across GSM-7/UCS-2 boundaries
 * (numbers, merchants, A/c markers) remain intact before parsing.
 */
export function assembleSmsParts(parts: SmsPduPart[]): RawSmsMessage[] {
  if (!parts || parts.length === 0) return [];

  const grouped = new Map<string, SmsPduPart[]>();
  let fallbackSender: string | undefined;

  for (const part of parts) {
    const rawAddr =
      part.displayOriginatingAddress ||
      part.originatingAddress ||
      part.sender ||
      part.address;
    if (!fallbackSender && rawAddr && rawAddr.trim()) {
      fallbackSender = rawAddr.trim();
    }
    const key = rawAddr && rawAddr.trim() ? rawAddr.trim() : fallbackSender || 'UNKNOWN';
    const existing = grouped.get(key);
    if (existing) {
      existing.push(part);
    } else {
      grouped.set(key, [part]);
    }
  }

  const assembled: RawSmsMessage[] = [];
  for (const [sender, senderParts] of grouped.entries()) {
    const body = senderParts
      .map((p) => p.displayMessageBody ?? p.messageBody ?? p.body ?? '')
      .join('');
    if (!body.trim()) continue;

    let resolvedDate: number | string | Date | undefined;
    for (const p of senderParts) {
      if (typeof p.timestampMillis === 'number' && p.timestampMillis > 0) {
        resolvedDate = p.timestampMillis;
        break;
      }
      if (p.date !== undefined && p.date !== null && p.date !== 0) {
        resolvedDate = p.date;
        break;
      }
      if (typeof p.timestamp === 'number' && p.timestamp > 0) {
        resolvedDate = p.timestamp;
        break;
      }
    }

    assembled.push({
      sender,
      body,
      date: resolvedDate,
    });
  }

  return assembled;
}

/**
 * Batch parse multiple raw SMS messages.
 */
export function parseSmsBatch(messages: RawSmsMessage[]): ParsedSmsResult[] {
  return messages.map((m) => parseSms(m));
}

/**
 * Assembles multi-part PDU segments and parses the resulting full messages.
 */
export function parseSmsParts(parts: SmsPduPart[]): ParsedSmsResult[] {
  return parseSmsBatch(assembleSmsParts(parts));
}
