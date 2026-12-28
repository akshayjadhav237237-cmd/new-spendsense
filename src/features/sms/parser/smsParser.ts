/**
 * SpendSense v2 - Indian Bank & UPI SMS Parser
 * Pure TypeScript parsing engine for alerts from HDFC, SBI, ICICI, Axis, Kotak,
 * PNB, BoB, Canara, IDFC, Yes, IndusInd, Paytm, PhonePe, GPay, Amazon Pay.
 */

import type {
  RawSmsMessage,
  ParsedSmsResult,
  IgnoreReason,
  SmsDirection,
  SmsPduPart,
} from './types';
import { hashSms } from './hash';
import {
  identifyBank,
  PERSONAL_SENDER_REGEX,
  TRUSTED_SENDER_REGEX,
  PROMO_SENDER_REGEX,
  HELP_TEXT_REGEX,
  OTP_PATTERNS,
  OTP_CODE_PATTERNS,
  PROMO_PATTERNS,
  EMI_ANNOUNCEMENT_PATTERNS,
  FUTURE_DEBIT_REGEX,
  FUTURE_CREDIT_REGEX,
  NOTICE_PATTERNS,
  FAILED_OR_REVERSAL_PATTERNS,
  BALANCE_ONLY_PATTERNS,
  TOTAL_AMOUNT_PATTERNS,
  CURRENCY_AMOUNT_REGEX,
  AMOUNT_CURRENCY_REGEX,
  BARE_AMOUNT_REGEX,
  BALANCE_BEFORE_REGEX,
  HARD_DEBIT_REGEX,
  WEAK_DEBIT_PATTERNS,
  CREDIT_REGEX,
  CREDIT_TO_YOU_REGEX,
  REFUND_REGEX,
  COMPLETED_DEBIT_PATTERNS,
  REVIEW_PATTERNS,
  ACCOUNT_PATTERNS,
  HAS_ACCOUNT_REGEX,
  VPA_REGEX,
  DEBIT_MERCHANT_PATTERNS,
  CREDIT_MERCHANT_PATTERNS,
  REF_PATTERNS,
  inferCategory,
} from './patterns';

export const BANK_NAMES_REGEX =
  /^(?:your\s+)?(?:hdfc(?:\s*bank)?|state\s*bank(?:\s*of\s*india)?|sbi|icici(?:\s*bank)?|axis(?:\s*bank)?|kotak(?:\s*mahindra)?(?:\s*bank)?|pnb|punjab\s*national\s*bank|bank\s*of\s*baroda|bob|canara(?:\s*bank)?|idfc(?:\s*first)?(?:\s*bank)?|yes(?:\s*bank)?|indusind(?:\s*bank)?|paytm(?:\s*payments)?(?:\s*bank)?|phonepe|google(?:\s*pay)?|gpay|amazon(?:\s*pay)?)(?:\s*a\/c|\s*account|\s*(?:(?:credit|debit)\s*)?card.*)?$/i;

export const GENERIC_MERCHANT_REGEX =
  /^(?:(?:your|the|a|an|any|our)\b.*|rs|inr|clearing|transfer\b.*|a\/c.*|acct.*|account.*|card.*|bank|upi|vpa|via|ref|no|you|me|merchant|order|payment|purchase|(?:upi\s+)?(?:txn|transaction).*|.*\b(?:credit|debit) card)$/i;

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

const DAY_MS = 24 * 60 * 60 * 1000;

// "2026-12-22:16:30:15", "2026-12-22 16:30"
export const ISO_DATE_REGEX =
  /\b(20\d{2})-(\d{1,2})-(\d{1,2})(?:[T\s:,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/i;
// "21-Nov-26", "21/11/2026", "22Dec26", "22-12-26, 16:30:15"
export const DMY_DATE_REGEX =
  /\b(\d{1,2})(?:[-\/](\d{1,2})[-\/]|[-\/ ]?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-\/ ,]{0,2})(\d{4}|\d{2})\b(?:[\s,:]+(?:at\s+)?(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([ap])\.?m\b)?)?/i;

/**
 * When the payment happened. A full date and time in the text wins. With a date but
 * no time, the time the SMS was sent is used if it was sent that day, else noon.
 * Dates that can't be the payment date (a due date, an offer's end date) are ignored.
 */
export function extractDateFromSms(body: string, fallbackTimestamp: number): number {
  const found = findDateInSms(body);
  if (!found) return fallbackTimestamp;
  const { ts, hasTime } = found;
  if (ts > fallbackTimestamp + DAY_MS || ts < fallbackTimestamp - 90 * DAY_MS) {
    return fallbackTimestamp;
  }
  return !hasTime && isSameDay(ts, fallbackTimestamp) ? fallbackTimestamp : ts;
}

function isSameDay(a: number, b: number): boolean {
  return new Date(a).toDateString() === new Date(b).toDateString();
}

/** The first date written in the text (noon when it has no time), or null. */
function findDateInSms(body: string): { ts: number; hasTime: boolean } | null {
  let year: number, month: number, day: number;
  let time: Array<string | undefined>;

  const iso = body.match(ISO_DATE_REGEX);
  const dmy = iso ? null : body.match(DMY_DATE_REGEX);
  if (iso) {
    year = parseInt(iso[1], 10);
    month = parseInt(iso[2], 10) - 1;
    day = parseInt(iso[3], 10);
    time = [iso[4], iso[5], iso[6]];
  } else if (dmy) {
    day = parseInt(dmy[1], 10);
    month = dmy[3] ? MONTH_MAP[dmy[3].toLowerCase()] : parseInt(dmy[2], 10) - 1;
    year = parseInt(dmy[4], 10);
    if (year < 100) year += 2000;
    let hour = dmy[5];
    if (hour && dmy[8]) {
      hour = String((parseInt(hour, 10) % 12) + (dmy[8].toLowerCase() === 'p' ? 12 : 0));
    }
    time = [hour, dmy[6], dmy[7]];
  } else {
    return null;
  }
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;

  const hasTime = time[0] !== undefined;
  const hours = hasTime ? parseInt(time[0]!, 10) : 12;
  const minutes = hasTime ? parseInt(time[1]!, 10) : 0;
  const seconds = time[2] ? parseInt(time[2], 10) : 0;
  if (hours > 23 || minutes > 59 || seconds > 59) return null;

  return { ts: new Date(year, month, day, hours, minutes, seconds).getTime(), hasTime };
}

/**
 * The hash 2.13.1 and older stored for this message. Without it, the first scan after
 * an update would list messages that are already in the inbox a second time.
 */
function legacyHashSms(sender: string, body: string, receivedAt: number): string {
  let date = receivedAt;
  const m = body.match(
    /\b(\d{1,2})[-/]([A-Za-z]{3}|\d{1,2})[-/](\d{2,4})(?:\s+(?:at\s+)?(\d{1,2}):(\d{2})(?::(\d{2}))?)?\b/i
  );
  if (m) {
    const month = MONTH_MAP[m[2].toLowerCase()] ?? parseInt(m[2], 10) - 1;
    const day = parseInt(m[1], 10);
    const year = parseInt(m[3], 10);
    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      date = new Date(
        year < 100 ? year + 2000 : year,
        month,
        day,
        m[4] ? parseInt(m[4], 10) : 12,
        m[5] ? parseInt(m[5], 10) : 0,
        m[6] ? parseInt(m[6], 10) : 0
      ).getTime();
    }
  }
  return hashSms(sender, body, date);
}

/**
 * Cleans extracted merchant strings by stripping common trailing noise words and punctuation.
 */
export function cleanMerchant(merchant: string | null): string | null {
  if (!merchant) return null;

  let cleaned = merchant.trim();

  // Strip leading noise
  cleaned = cleaned.replace(/^(?:to|at|towards|from|info:?|paid to|sent to)\s+/i, '');

  // "CROMA. Special offer" is the shop and the start of the next sentence; "Dr. Sharma" is one name
  cleaned = cleaned.replace(/^(?!mrs\.)(.*?[A-Za-z0-9]{3,})\.\s.*$/i, '$1');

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
    GENERIC_MERCHANT_REGEX.test(cleaned) ||
    BANK_NAMES_REGEX.test(cleaned)
  ) {
    return null;
  }

  return cleaned;
}

interface AmountHit {
  value: number;
  currency: string | null;
}

/** "Rs.", "₹" and "INR" all mean INR. */
export function normalizeCurrency(token: string): string {
  const t = token.toUpperCase().replace(/\./g, '');
  if (t === 'RS' || t === '₹') return 'INR';
  if (t === '$' || t === 'US$') return 'USD';
  if (t === '€') return 'EUR';
  if (t === '£') return 'GBP';
  if (t === '¥') return 'JPY';
  return t;
}

function matchAll(text: string, pattern: RegExp): RegExpExecArray[] {
  const re = new RegExp(pattern.source, 'gi');
  const out: RegExpExecArray[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    out.push(m);
    if (m[0].length === 0) re.lastIndex++;
  }
  return out;
}

/** Every payment-like figure in reading order, a stated total first. Balances and limits are left out. */
function extractAmounts(text: string): AmountHit[] {
  const hits: AmountHit[] = [];
  const add = (num: string, currency: string | null, at: number) => {
    const value = parseFloat(num.replace(/,/g, ''));
    if (!(value > 0)) return;
    if (BALANCE_BEFORE_REGEX.test(text.slice(Math.max(0, at - 45), at))) return;
    hits.push({ value, currency });
  };
  for (const pattern of TOTAL_AMOUNT_PATTERNS) {
    const m = pattern.exec(text);
    if (m) add(m[2], normalizeCurrency(m[1]), m.index);
  }
  for (const m of matchAll(text, CURRENCY_AMOUNT_REGEX)) {
    add(m[2], normalizeCurrency(m[1]), m.index + m[0].indexOf(m[1]));
  }
  if (hits.length === 0) {
    for (const m of matchAll(text, AMOUNT_CURRENCY_REGEX)) add(m[1], normalizeCurrency(m[2]), m.index);
  }
  if (hits.length === 0) {
    const m = BARE_AMOUNT_REGEX.exec(text);
    if (m) add(m[1], null, m.index);
  }
  return hits;
}

function firstMerchant(text: string, patterns: RegExp[]): string | null {
  for (const pattern of patterns) {
    for (const m of matchAll(text, pattern)) {
      const candidate = cleanMerchant(m[1]);
      if (candidate) return candidate;
    }
  }
  return null;
}

function toTimestamp(value: number | string | Date | undefined): number {
  if (value === undefined || value === null) return 0;
  const ts = typeof value === 'number' ? value : new Date(value).getTime();
  return Number.isFinite(ts) && ts > 0 ? ts : 0;
}

/**
 * Parses one SMS. SmsParsingLogic.kt must make the same decisions in the same order.
 *
 * A message that looks like a payment but isn't clear-cut comes back with
 * needsReview: it is listed for the user and never added on its own.
 */
export function parseSms(
  sms: RawSmsMessage | string,
  defaultTimestamp?: number
): ParsedSmsResult {
  const rawSender = typeof sms === 'string' ? 'UNKNOWN' : sms.sender || sms.address || 'UNKNOWN';
  const rawBody = typeof sms === 'string' ? sms : sms.body || '';
  const receivedAt =
    (typeof sms === 'string' ? 0 : toTimestamp(sms.date) || toTimestamp(sms.timestamp)) ||
    defaultTimestamp ||
    Date.now();
  // The time the bank sent it is the same in the inbox and in the background receiver,
  // even when the phone was off and the message arrived later.
  const sentAt = (typeof sms === 'string' ? 0 : toTimestamp(sms.dateSent)) || receivedAt;

  const body = rawBody.trim();
  const full = body.replace(/\s+/g, ' ');
  const bank = identifyBank(rawSender, body);
  const date = extractDateFromSms(full, sentAt);
  const hash = hashSms(rawSender, body, date);

  const base = {
    id: hash,
    hash,
    legacyHash: legacyHashSms(rawSender, body, receivedAt),
    sender: rawSender,
    body,
    date,
    receivedAt,
    hasSentTime: typeof sms !== 'string' && toTimestamp(sms.dateSent) > 0,
    bank,
  };
  const ignored = (ignoreReason: IgnoreReason, confidence = 0.95): ParsedSmsResult => ({
    ...base,
    amount: 0,
    currency: null,
    direction: 'debit',
    merchant: null,
    accountLast4: null,
    referenceNumber: null,
    isIgnored: true,
    ignoreReason,
    needsReview: false,
    isRepaymentCandidate: false,
    categoryHint: null,
    confidence,
  });

  // 1. Messages from people
  if (PERSONAL_SENDER_REGEX.test(rawSender.replace(/[\s()-]/g, ''))) return ignored('irrelevant');

  // 2. Drop the help text at the end, and anything that has not happened yet
  const help = HELP_TEXT_REGEX.exec(full);
  const core = help && help.index >= 25 ? full.slice(0, help.index).trim() : full;
  const happened = core
    .replace(new RegExp(FUTURE_DEBIT_REGEX.source, 'gi'), ' ')
    .replace(new RegExp(FUTURE_CREDIT_REGEX.source, 'gi'), ' ');
  const completed =
    HAS_ACCOUNT_REGEX.test(happened) && COMPLETED_DEBIT_PATTERNS.some((p) => p.test(happened));

  // 3. OTPs. A finished payment with a "never share your OTP" footer is still a payment.
  if (
    OTP_PATTERNS.some((p) => p.test(full)) &&
    (!completed || OTP_CODE_PATTERNS.some((p) => p.test(full)))
  ) {
    return ignored('otp', 1.0);
  }

  // 4. Offers and notices. With a finished payment in the same message, let the user decide.
  const isPromo = PROMO_PATTERNS.some((p) => p.test(core));
  const isNotice =
    EMI_ANNOUNCEMENT_PATTERNS.some((p) => p.test(core)) || NOTICE_PATTERNS.some((p) => p.test(core));
  if (isPromo && !completed) return ignored('promo');

  // 5. Failed and reversed payments
  if (FAILED_OR_REVERSAL_PATTERNS.some((p) => p.test(core))) {
    return ignored(/revers/i.test(core) ? 'reversal' : 'failed');
  }
  if (isNotice && !completed) return ignored('promo');

  // 6. Direction. Credits are checked before loosely worded payments ("Payment of Rs 500
  // received"), so money coming in is not mistaken for spending.
  const hardDebitAt = happened.search(HARD_DEBIT_REGEX);
  const creditToYouAt = happened.search(CREDIT_TO_YOU_REGEX);
  const hasCredit = CREDIT_REGEX.test(happened);
  const isWeakDebit = WEAK_DEBIT_PATTERNS.some((p) => p.test(happened));

  let direction: SmsDirection | null = null;
  let isClear = false;
  if (REFUND_REGEX.test(happened)) {
    direction = 'credit';
    isClear = hardDebitAt < 0;
  } else if (hardDebitAt >= 0 && creditToYouAt >= 0 && creditToYouAt < hardDebitAt) {
    direction = 'credit';
  } else if (hardDebitAt >= 0) {
    direction = 'debit';
    isClear = true;
  } else if (hasCredit) {
    direction = 'credit';
    isClear = true;
  } else if (isWeakDebit) {
    direction = 'debit';
  }

  // 7. Balance alerts and anything else that isn't a transaction
  if (
    BALANCE_ONLY_PATTERNS.some((p) => p.test(full)) ||
    (!direction && /\b(?:bal|balance|limit)\b/i.test(full))
  ) {
    return ignored('balance_only');
  }
  if (!direction) return ignored('irrelevant', 0.9);

  // 8. Amount
  const amounts = extractAmounts(happened);
  if (amounts.length === 0) return ignored('irrelevant', 0.9);
  const { value: amount, currency } = amounts[0];
  const hasOtherAmounts = amounts.some((a) => a.value !== amount || a.currency !== currency);

  // 9. Account
  let accountLast4: string | null = null;
  for (const pattern of ACCOUNT_PATTERNS) {
    const match = core.match(pattern);
    if (match) {
      accountLast4 = match[1];
      break;
    }
  }

  // 10. Payee. A name in the text reads better than a UPI address.
  const patternsToTry =
    direction === 'credit'
      ? [...CREDIT_MERCHANT_PATTERNS, ...DEBIT_MERCHANT_PATTERNS]
      : [...DEBIT_MERCHANT_PATTERNS, ...CREDIT_MERCHANT_PATTERNS];
  const vpa = core.match(VPA_REGEX);
  const merchant = firstMerchant(core, patternsToTry) ?? cleanMerchant(vpa ? vpa[1] : null);

  // 11. Reference
  let referenceNumber: string | null = null;
  for (const pattern of REF_PATTERNS) {
    const match = core.match(pattern);
    if (match) {
      referenceNumber = match[1];
      break;
    }
  }

  // 12. Is this certain enough to add without asking?
  const hasAnchor = HAS_ACCOUNT_REGEX.test(core) || referenceNumber !== null;
  const isTrustedSender =
    !PROMO_SENDER_REGEX.test(rawSender) &&
    (TRUSTED_SENDER_REGEX.test(rawSender) || (/[a-z]/i.test(rawSender) && /\bbank\b/i.test(core)));
  // A payment dated tomorrow or later hasn't happened yet.
  const dated = findDateInSms(core);
  const isFutureDated = dated !== null && dated.ts > sentAt && !isSameDay(dated.ts, sentAt);
  const needsReview =
    !isClear ||
    isFutureDated ||
    isPromo ||
    isNotice ||
    hasOtherAmounts ||
    !hasAnchor ||
    !isTrustedSender ||
    (direction === 'debit' && REVIEW_PATTERNS.some((p) => p.test(core)));

  let confidence = 0.9;
  if (accountLast4) confidence += 0.05;
  if (merchant) confidence += 0.05;

  return {
    ...base,
    amount,
    currency,
    direction,
    merchant,
    accountLast4,
    referenceNumber,
    isIgnored: false,
    ignoreReason: null,
    needsReview,
    isRepaymentCandidate: direction === 'credit',
    categoryHint: inferCategory(merchant, body),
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
