/**
 * SpendSense v2 - SMS Patterns & Heuristics
 * Regex definitions, bank identifier maps, and merchant-category knowledge base.
 */

import type { BankOrProvider } from './types';

// ==========================================
// 1. Bank & Provider Identifiers
// ==========================================

export interface BankSignature {
  bank: BankOrProvider;
  senderPatterns: RegExp[];
  bodyPatterns: RegExp[];
}

export const BANK_SIGNATURES: BankSignature[] = [
  {
    bank: 'HDFC',
    senderPatterns: [/HDFCBK/i, /HDFC/i],
    bodyPatterns: [/HDFC\s*Bank/i, /HDFC/i],
  },
  {
    bank: 'SBI',
    senderPatterns: [/SBIINB/i, /SBIPSG/i, /SBMSMS/i, /SBI/i, /SBICRD/i],
    bodyPatterns: [/State\s*Bank\s*of\s*India/i, /\bSBI\b/i],
  },
  {
    bank: 'ICICI',
    senderPatterns: [/ICICIB/i, /ICICI/i],
    bodyPatterns: [/ICICI\s*Bank/i, /\bICICI\b/i],
  },
  {
    bank: 'AXIS',
    senderPatterns: [/AXISBK/i, /AXIS/i, /AXISB/i],
    bodyPatterns: [/Axis\s*Bank/i, /\bAXIS\b/i],
  },
  {
    bank: 'KOTAK',
    senderPatterns: [/KOTAKB/i, /KOTAK/i, /KKBK/i],
    bodyPatterns: [/Kotak\s*Mahindra\s*Bank/i, /Kotak\s*Bank/i, /\bKotak\b/i],
  },
  {
    bank: 'PNB',
    senderPatterns: [/PNBSMS/i, /PNB/i],
    bodyPatterns: [/Punjab\s*National\s*Bank/i, /\bPNB\b/i],
  },
  {
    bank: 'BOB',
    senderPatterns: [/BARODB/i, /BOBTXN/i, /BOBSMS/i, /BOB/i],
    bodyPatterns: [/Bank\s*of\s*Baroda/i, /\bBOB\b/i],
  },
  {
    bank: 'CANARA',
    senderPatterns: [/CANBNK/i, /CANARA/i, /CNRB/i],
    bodyPatterns: [/Canara\s*Bank/i, /\bCanara\b/i],
  },
  {
    bank: 'IDFC',
    senderPatterns: [/IDFCFB/i, /IDFC/i, /IDFCFIRST/i],
    bodyPatterns: [/IDFC\s*FIRST\s*Bank/i, /\bIDFC\b/i],
  },
  {
    bank: 'YES_BANK',
    senderPatterns: [/YESBNK/i, /YESBK/i, /YES/i],
    bodyPatterns: [/Yes\s*Bank/i, /\bYES\b/i],
  },
  {
    bank: 'INDUSIND',
    senderPatterns: [/INDUSB/i, /INDUS/i],
    bodyPatterns: [/IndusInd\s*Bank/i, /\bIndusInd\b/i],
  },
  {
    bank: 'PAYTM',
    senderPatterns: [/PAYTM/i, /PYTM/i, /PAYTMB/i],
    bodyPatterns: [/Paytm\s*Payments\s*Bank/i, /\bPaytm\b/i],
  },
  {
    bank: 'PHONEPE',
    senderPatterns: [/PHONEPE/i, /PHNPE/i],
    bodyPatterns: [/\bPhonePe\b/i],
  },
  {
    bank: 'GPAY',
    senderPatterns: [/GOOGLE/i, /GPAY/i, /GOOG/i],
    bodyPatterns: [/Google\s*Pay/i, /\bGPay\b/i],
  },
  {
    bank: 'AMAZON_PAY',
    senderPatterns: [/AMAZON/i, /AMZPAY/i, /AMAZNP/i],
    bodyPatterns: [/Amazon\s*Pay/i, /Amazon/i],
  },
];

export function identifyBank(sender: string, body: string): BankOrProvider {
  for (const sig of BANK_SIGNATURES) {
    if (sig.senderPatterns.some((p) => p.test(sender))) {
      return sig.bank;
    }
  }
  for (const sig of BANK_SIGNATURES) {
    if (sig.bodyPatterns.some((p) => p.test(body))) {
      return sig.bank;
    }
  }
  return 'OTHER';
}

// Every pattern below (sections 2 to 7) has an exact copy in SmsParsingLogic.kt, which
// parses SMS while the app is closed. smsAuditRegressions.test.ts fails if they differ.

/** A person's phone number. Banks and payment apps send from a name or short code. */
export const PERSONAL_SENDER_REGEX = /^\+?\d{10,13}$/;

/** Senders whose alerts are trusted enough for auto-add. Others are left for review. */
export const TRUSTED_SENDER_REGEX =
  /(?:HDFC|SBI|SBM|ICICI|AXIS|KOTAK|KKBK|PNB|BOB|BARODB|CANBNK|CANARA|CNRB|IDFC|YESBNK|YESBK|INDUS|PAYTM|PYTM|PHONEPE|PHNPE|GPAY|GOOG|AMZPAY|AMAZNP|UNIONB|IDBI|FEDBNK|INDBNK|IOBCHN|UCOBNK|CENTBK|BOIIND|MAHABK|RBLBNK|AUBANK|DBSBNK|HSBC|CITI|AMEX)/i;

/** Sender headers ending in -P are registered as promotional. */
export const PROMO_SENDER_REGEX = /^[a-z]{2}-[a-z0-9]+-p$/i;

// Help text after the transaction ("Not you? Call 1800..."). Its numbers and words
// must not be read as an account, payee or reference.
export const HELP_TEXT_REGEX =
  /\b(?:not (?:you|u|done by you|initiated by you)\b|if (?:not|this was not|you did not|you have not)\b|(?:do not|don't|never) share\b|(?:sms|send) block|(?:pls |please )?call (?:on |us )?\+?\d|to (?:report|dispute|block)\b|for (?:help|dispute|queries)\b)/i;

// ==========================================
// 2. Ignore Patterns (OTP, Promos, Bal-Only, Failed)
// ==========================================

export const OTP_PATTERNS = [
  /\b(?:otp|one time password|verification code|secret code|security code|auth code|passcode)\b/i,
  /\bis your (?:secret |one-time |login |verification |security )?(?:otp|code|password|passcode)\b/i,
  /\bdo not share (?:your )?(?:otp|password|code|credentials|passcode)\b/i,
  /\bvalid for \d+\s*(?:mins?|minutes?|seconds?|hrs?|hours?)\b/i,
  /\buse code \d{4,8}\b/i,
  /\blogin with otp\b/i,
  /\benter this code\b/i,
  /\bnever share your (?:otp|code|password|passcode)\b/i,
  /\bdo not disclose\b/i,
];

/** An actual code in the message, as opposed to a "never share your OTP" footer. */
export const OTP_CODE_PATTERNS = [
  /\b(?:otp|code|passcode|password|pin)\b\s*(?:is|:|-|=)?\s*\d{4,8}\b/i,
  /\b(?:otp|code|passcode|password|pin)\b[^.]{0,80}?\bis\s*:?\s*\d{4,8}\b/i,
  /\b\d{4,8}\b\s*(?:is|as|-)\b[^.]{0,40}\b(?:otp|code|passcode|password|pin)\b/i,
];

export const PROMO_PATTERNS = [
  /\b(?:congratulations|pre-approved|apply now|avail instant|special offer|flat \d+% off)\b/i,
  /\b(?:limited period offer|win up to|upgrade your credit card|click here to apply)\b/i,
  /\b(?:exclusive loan offer|get loan up to|check your cibil score|zero processing fee)\b/i,
  /\b(?:free vouchers?|scratch card|claim your reward|use coupon code)\b/i,
  /\b(?:earn cash\s*back|unlock credit limit|pre-qualified)\b/i,
  /\bwin\s+(?:up\s+to\s+)?(?:rs\.?|inr|₹|\$|usd|eur|€|gbp|£)?\s*[\d,.]+(?:\s*(?:cashback|voucher|reward|prize))?\b/i,
  /\bstand a chance to win\b/i,
  /\b(?:flat|get)\s+(?:rs\.?|inr|₹|\$|usd)?\s*\d+\s*(?:off|cashback|discount)\b/i,
  /\b(?:enjoy|avail|earn|eligible for)\s+(?:up to\s+)?(?:rs\.?|inr|₹|\$|usd)?\s*\d*\s*cashback\b/i,
  /\b(?:voucher|gift card|reward)\s+worth\s+(?:rs\.?|inr|₹)\b/i,
  /\b(?:invest|sip)\s+(?:rs\.?|inr|₹)?\s*\d+/i,
  /\b(?:personal loan|credit card offer|instant approval|rate of interest|apply today)\b/i,
  /\b(?:use code|coupon code|promocode)\s+[a-z0-9]+\b/i,
  /\b(?:recharge and win|special recharge offer)\b/i,
  /\b(?:hurry|offer ends|limited time offer)\b/i,
  /\b(?:get|avail|claim)\s+(?:up to\s+)?(?:rs\.?|inr|₹)?\s*[\d,.]+\s*(?:off|discount|cashback)\b/i,
];

export const EMI_ANNOUNCEMENT_PATTERNS = [
  /\b(?:your emi of|emi for loan|upcoming emi)\b.*?\b(?:is due|is scheduled|payable on|due on)\b/i,
  /\b(?:is due on|scheduled for debit on|keep balance ready|please maintain balance)\b/i,
  /\b(?:is due for payment|reminder: emi of)\b/i,
];

/** Money that has not moved yet. Also cut out before looking for a completed payment. */
export const FUTURE_DEBIT_REGEX =
  /\b(?:will|shall|would|may|can|must|should|to|yet to)\s+(?:also\s+|now\s+)?(?:be|get)\s+(?:auto[\s-]*)?(?:debited|deducted|charged|paid|withdrawn|collected|presented)\b|\b(?:will|shall)\s+(?:auto[\s-]*)?(?:debit|deduct|charge)\b/i;
export const FUTURE_CREDIT_REGEX =
  /\b(?:will|shall|would|may|to)\s+(?:also\s+)?(?:be|get)\s+(?:auto[\s-]*)?(?:refunded|credited|reversed|received|returned|deposited)\b/i;

/** Notices: bills, statements, payment requests and mandates being set up. */
export const NOTICE_PATTERNS = [
  FUTURE_DEBIT_REGEX,
  /\b(?:total|min|minimum|amount|amt|payment|bill|balance)\s*(?:amount|amt)?\s*(?:is\s+)?due\b/i,
  /\bdue (?:date|by|on)\b/i,
  /\bstatement\b.{0,60}\b(?:generated|ready|available|sent|e-?mailed)\b/i,
  /\bbill\b.{0,60}\b(?:generated|is ready)\b/i,
  /\b(?:maintain|ensure|keep)\b.{0,30}\b(?:balance|funds?|funded)\b/i,
  /\b(?:has|have|is|are) request(?:ed|ing)\b/i,
  /\b(?:collect|payment|money) request\b/i,
  /\brequest(?:ed|ing)?\s+(?:money|payment|rs|inr|of)\b/i,
  /\b(?:mandate|auto\s?pay|standing instruction|e-?nach)\b.{0,80}\b(?:created|registered|set\s?up|activated|approved|revoked|paused|modified|scheduled)\b/i,
  /\b(?:set\s?up|created|registered|activated)\b.{0,40}\b(?:mandate|auto\s?pay|standing instruction|e-?nach)\b/i,
];

export const FAILED_OR_REVERSAL_PATTERNS = [
  /\b(?:declined|unsuccessful|failed|cancelled|rejected)\b/i,
  /\b(?:transaction failed|payment failed|could not be processed)\b/i,
  /\b(?:declined due to|insufficient funds|limit exceeded)\b/i,
  /\b(?:reversal of|reversed|refund initiated for failed|technical issue at bank)\b/i,
  /\b(?:mandate failed|autopay failed)\b/i,
  /\b(?:not|un)[\s-]*(?:been\s+)?(?:successful|processed|completed|debited|charged|honou?red|authori[sz]ed)\b/i,
  /\b(?:could not|couldn't|cannot|can't|unable to|was not able to)\s+(?:be\s+)?(?:complete|process|debit|pay)/i,
  /\b(?:timed out|bounced|returned unpaid|dishonou?red)\b/i,
];

export const BALANCE_ONLY_PATTERNS = [
  /^(?:dear customer,?\s*)?(?:avail(?:able)?|clear|current)?\s*bal(?:ance)?\s*(?:in a\/c|for a\/c|of your a\/c)?\s*(?:ending)?\s*[\w\d*x]+\s*(?:is|:)?\s*(?:rs\.?|inr|₹)?\s*[\d,.]+(?:\s*(?:as on|on)\s*[\w\d\s:-]+)?\.?$/i,
  /\byour (?:account |a\/c )?balance is (?:rs\.?|inr|₹)\s*[\d,.]+\.?$/i,
  /\bbalance enquiry alert\b/i,
  /\bclear bal(?:ance)? in your a\/c\b/i,
];

// ==========================================
// 3. Amount Extraction Patterns
// ==========================================

// A total takes priority when a message lists several figures ("Tax Rs 180. Total Rs 1180").
export const TOTAL_AMOUNT_PATTERNS = [
  /\b(?:total\s*(?:amount)?|grand\s*total|net\s*amount|final\s*amount)\s*(?:debited|paid|spent|charged)?\s*[:\s-]*\s*(rs\.?|inr|₹|usd|us\$|\$|eur|€|gbp|£|aed|cad|aud|sgd|jpy|¥|thb|myr|idr|chf|nzd|hkd|cny|lkr|npr|sar|qar|omr|kwd|bhd|krw|vnd|zar)\s*([0-9]+(?:,[0-9]+)*(?:\.[0-9]{1,2})?)/i,
  /\b(?:debited|paid|spent|charged)\s+(?:by|for|with)?\s*(?:a\s+)?total\s*(?:amount)?\s*(?:of)?\s*(rs\.?|inr|₹|usd|us\$|\$|eur|€|gbp|£|aed|cad|aud|sgd|jpy|¥|thb|myr|idr|chf|nzd|hkd|cny|lkr|npr|sar|qar|omr|kwd|bhd|krw|vnd|zar)\s*([0-9]+(?:,[0-9]+)*(?:\.[0-9]{1,2})?)/i,
];

/** "Rs. 1,234.50", "USD 45". Group 1 currency, group 2 number. */
export const CURRENCY_AMOUNT_REGEX =
  /(?:^|[^a-z])(rs\.?|inr|₹|usd|us\$|\$|eur|€|gbp|£|aed|cad|aud|sgd|jpy|¥|thb|myr|idr|chf|nzd|hkd|cny|lkr|npr|sar|qar|omr|kwd|bhd|krw|vnd|zar)[\s:.]*([0-9]+(?:,[0-9]+)*(?:\.[0-9]{1,2})?)/i;

/** "1,234.50 INR". Group 1 number, group 2 currency. */
export const AMOUNT_CURRENCY_REGEX =
  /\b([0-9]+(?:,[0-9]+)*(?:\.[0-9]{1,2})?)\s*(rs|inr|₹|usd|\$|eur|€|gbp|£|aed|cad|aud|sgd|jpy|¥|thb|myr|idr|chf|nzd|hkd|cny|lkr|npr|sar|qar|omr|kwd|bhd|krw|vnd|zar)(?![a-z])/i;

/** SBI style, no currency: "debited by 120.0 on date 22Dec26". */
export const BARE_AMOUNT_REGEX =
  /\b(?:debited|credited|spent|withdrawn|deducted|paid|received|sent)\s+(?:by|for|with|of)?\s*([0-9]+(?:,[0-9]+)*(?:\.[0-9]{1,2})?)(?![0-9,\/:*x-])/i;

/** The figure that follows is a balance, limit or due, not what was paid. */
export const BALANCE_BEFORE_REGEX =
  /(?:\b(?:avl|avbl|aval|avail|tot)?(?:bal|balance|limit|lmt|outstanding|due)|\b(?:avl|avbl|avlbl|avail|available)\.? am(?:oun)?t)\b[^0-9]*(?:[x*]+[0-9]{3,4}[^0-9]*)?$/i;

// ==========================================
// 4. Direction Patterns
// ==========================================

/** Money definitely left the account. */
export const HARD_DEBIT_REGEX =
  /\b(?:debited|spent|withdrawn|deducted|charged|autopay executed)\b|\bdr\.? from\b|\ba debit (?:by|of)\b|\bdebit (?:of )?(?:rs\.?|inr|₹)|\btransferred (?:to (?!you)|from (?:your|a\/c|ac|acct))|\b(?:paid|sent)\s+(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£)?\s*[0-9]|\b(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£)\s*[0-9][0-9,.]*\s+(?:(?:has been|have been|was|is)\s+)?(?:successfully\s+)?(?:paid|sent)\b(?! (?:to )?you| by (?!you\b|upi|card|debit|credit|net|neft|imps|cheque))|\bpaid\s+(?:successfully\s+)?to (?!you)/i;

/** Probably a payment, but worded loosely. Never enough for auto-add. */
export const WEAK_DEBIT_PATTERNS = [
  /\b(?:dr\.|dr)\b/i,
  /\bsent\s+to\b/i,
  /\b(?:payment|purchase|transaction|txn|authori[sz]ation)\s+(?:of|for|at)\b/i,
  /\bcard\s+transaction\b/i,
  /\bpos\s+(?:txn|transaction|debit)\b/i,
  /\batm\s+w\/d\b/i,
  /\b(?:atm|cash)\s+withdrawal\b/i,
  /\bauthori[sz]ed\s+for\b/i,
  /\bused (?:for|at)\b/i,
];

export const CREDIT_REGEX =
  /\b(?:credited|received|deposited|added to|refunded|sent you|paid you|paid to you|transferred to you(?:r)?)\b|\b(?:cr\.|cr)\b|\ba credit (?:by|of)\b|\bhas credit\b|\bcredit (?:of )?(?:rs\.?|inr|₹)|\b(?:paid|sent) by .{1,40}? to you/i;

/** "credited to your A/c": the user's own account is the one credited. */
export const CREDIT_TO_YOU_REGEX =
  /\b(?:credited (?:to|in|into) (?:your|a\/c|ac |acct|account|hdfc|sbi|icici|axis|kotak)|sent you|paid (?:to )?you|transferred to you|you(?:'ve| have) received|received (?:rs|inr|₹))/i;

/** A refund that has arrived, whatever else the message mentions. */
export const REFUND_REGEX =
  /\brefund(?:ed)?\b.{0,120}\b(?:credited|received|processed|added)\b|\b(?:credited|received)\b.{0,80}\brefund\b|\bcredited back\b|\brefunded\b/i;

/** A completed payment stated outright: the verb and the amount side by side. */
export const COMPLETED_DEBIT_PATTERNS = [
  /(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£|aed|cad|aud|sgd)\s*[0-9][0-9,.]*\s+(?:(?:has been|have been|was|is)\s+)?(?:successfully\s+)?(?:debited|spent|withdrawn|deducted|charged|paid|sent)\b/i,
  /\b(?:debited|spent|withdrawn|deducted|charged|paid|sent)\s*(?:by|for|with|of)?\s*(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£|aed|cad|aud|sgd)\s*[0-9]/i,
  /\bdebited by [0-9]/i,
  /(?:rs\.?|inr|₹)\s*[0-9][0-9,.]*\s+dr\.? from\b/i,
];

/** Real money movements that are not spending, or not certain yet. Left for review. */
export const REVIEW_PATTERNS = [
  /\b(?:atm|cash)\b.{0,20}\b(?:withdrawal|w\/d|wdl)\b|\bwithdrawn\b/i,
  /\bcredit\s*card\s*(?:bill|payment|dues)\b|\bcard\s*bill\b|\bcred\b/i,
  /\b(?:own account|self transfer|to self|fixed deposit|recurring deposit|add(?:ed)? money|wallet (?:load|top))\b/i,
  /\b(?:pending|initiated|processing|in process|under process|on hold|blocked|pre-?auth|authori[sz]ed|authori[sz]ation)\b/i,
  // Offers, spending summaries and "was this you" checks that mention a card and an amount
  /\b(?:every|each|per|earn(?:ed)?|points|up\s?to|offer|voucher|cashback|win|(?:if|when|once) you|did you)\b|\?/i,
  /\b(?:this|last|current|previous) (?:month|week|year|quarter|cycle)\b|\b(?:so far|monthly|weekly|summary|spends?)\b|\btotal spent\b/i,
  // Money sent to an account number: could be your own
  /\b(?:credited|transferred) to (?:a\/c|ac|acct|account|beneficiary)\b/i,
];

// ==========================================
// 5. Account Last 4 Patterns
// ==========================================

export const ACCOUNT_PATTERNS = [
  /(?:a\/c|\bac|acct|account|card|crd)\s*(?:no\.?|ending with|ending in|ending)?\s*[:\.\s-]*(?:\*+|x+)?[\s-]*[0-9]{0,14}([0-9]{4})\b/i,
  /(?:\*+|x+)([0-9]{4})\b/i,
  /ending\s*(?:with|in)?\s*(?:\*+|x+)?([0-9]{4})\b/i,
];

/** Any account or card mark, including banks that show three digits ("Acct XX123"). */
export const HAS_ACCOUNT_REGEX = /(?:a\/c|\bac|acct|account|card)\b[^0-9]{0,24}[0-9]{3,}/i;

// ==========================================
// 6. Merchant / Payee Patterns
// ==========================================

export const VPA_REGEX = /([a-zA-Z0-9.\-_]{2,}@[a-zA-Z0-9]{2,})/i;

// Patterns for Debits (Payee / Merchant)
export const DEBIT_MERCHANT_PATTERNS = [
  // at Merchant
  /\bat\s+([A-Za-z0-9\s&.'\-]{2,35}?)(?=\s+(?:on|dated|using|via|avl|avbl|avail|available|bal|balance|updated|a\/c|ac|acct|from|ref|refno|reference|rrn|utr|txn|tx|upi|info|thank|dear|as|(?:in|to) (?:your|you|a\/c|ac|acct))\b|\s*[,;:(\/|]|\s*\.?\s*$)/i,
  // to Payee / towards Payee / Paid to Payee
  /\b(?:to|towards)\s+([A-Za-z0-9\s&.'\-]{2,35}?)(?=\s+(?:on|dated|using|via|avl|avbl|avail|available|bal|balance|updated|a\/c|ac|acct|from|ref|refno|reference|rrn|utr|txn|tx|upi|info|thank|dear|as|(?:in|to) (?:your|you|a\/c|ac|acct))\b|\s*[,;:(\/|]|\s*\.?\s*$)/i,
  // on 21-Dec-26 on Merchant (ICICI cards)
  /[0-9]\s+on\s+([A-Za-z][A-Za-z0-9\s&.'\-]{1,34}?)(?=\s+(?:on|dated|using|via|avl|avbl|avail|available|bal|balance|updated|a\/c|ac|acct|from|ref|refno|reference|rrn|utr|txn|tx|upi|info|thank|dear|as|(?:in|to) (?:your|you|a\/c|ac|acct))\b|\s*[,;:(\/|]|\s*\.?\s*$)/i,
  // for order at / for Payee
  /\bfor\s+(?:order\s+at\s+)?([A-Za-z0-9\s&.'\-]{2,35}?)(?=\s+(?:on|dated|using|via|avl|avbl|avail|available|bal|balance|updated|a\/c|ac|acct|from|ref|refno|reference|rrn|utr|txn|tx|upi|info|thank|dear|as|(?:in|to) (?:your|you|a\/c|ac|acct))\b|\s*[,;:(\/|]|\s*\.?\s*$)/i,
  // MERCHANT credited (e.g. BLINKIT credited)
  /;\s*([A-Za-z0-9\s&.'\-]{2,30}?)\s+credited/i,
  // UPI/P2M/ref/MerchantName
  /UPI[\/-](?:(?:P2M|P2P|P2A)[\/-])?(?:[0-9]+[\/-])?([A-Za-z][A-Za-z0-9\s&.'\-]{2,35}?)(?:\/|\s+(?:on|ref|avl|bal)\b|\.|$)/i,
  // Info: Payee
  /\binfo[:\s]+([A-Za-z0-9\s&.'\-]{2,35}?)(?=\s+(?:on|dated|using|via|avl|avbl|avail|available|bal|balance|updated|a\/c|ac|acct|from|ref|refno|reference|rrn|utr|txn|tx|upi|info|thank|dear|as|(?:in|to) (?:your|you|a\/c|ac|acct))\b|\s*[,;:(\/|]|\s*\.?\s*$)/i,
];

// Patterns for Credits (Sender / Source of funds)
export const CREDIT_MERCHANT_PATTERNS = [
  // from Payee (excluding from A/c or from Bank)
  /\bfrom\s+(?!(?:a\/c|acct|account|card|hdfc|sbi|icici|axis|kotak|pnb|bob|canara|idfc|yes|indusind|paytm|phonepe)\b)([A-Za-z0-9\s&.'\-]{2,35}?)(?:(?=\s+by\b)|(?=\s+(?:on|dated|using|via|avl|avbl|avail|available|bal|balance|updated|a\/c|ac|acct|from|ref|refno|reference|rrn|utr|txn|tx|upi|info|thank|dear|as|(?:in|to) (?:your|you|a\/c|ac|acct))\b|\s*[,;:(\/|]|\s*\.?\s*$))/i,
  // Payee sent you
  /^([A-Za-z0-9\s&.'\-]{2,30}?)\s+(?:sent|paid)\s+you\b/i,
  // UPI/ref/SenderName/
  /UPI\/[0-9]+\/([A-Za-z][A-Za-z0-9\s&.'\-]{2,35}?)\//i,
  // by UPI transfer from Payee / by UPI from Payee
  /\bby\s+(?:UPI\s*(?:transfer\s*)?)?(?:ref\s*[\w\d]+\s*)?(?:from\s+)?([A-Za-z][A-Za-z0-9\s&.'\-]{2,35}?)(?=\s+(?:on|dated|using|via|avl|avbl|avail|available|bal|balance|updated|a\/c|ac|acct|from|ref|refno|reference|rrn|utr|txn|tx|upi|info|thank|dear|as|(?:in|to) (?:your|you|a\/c|ac|acct))\b|\s*[,;:(\/|]|\s*\.?\s*$)/i,
];

// ==========================================
// 7. Reference Number (UTR / RRN) Patterns
// ==========================================

// A reference always has a digit in it, so words such as "successful" can't be one.
export const REF_PATTERNS = [
  /\b(?:ref(?:erence)?|rrn|utr|txn|transaction)(?:\s*(?:number|num|no|id))?\b[\s.:#-]*((?=[A-Za-z]*[0-9])[A-Za-z0-9]{6,22})\b/i,
  /\bUPI[\/:\s-]+(?:(?:P2M|P2P|P2A)[\/-])?([0-9]{12})\b/i,
];

// ==========================================
// 8. Category Heuristics
// ==========================================

export interface CategoryRule {
  categoryId: string;
  keywords: string[];
}

export const CATEGORY_RULES: CategoryRule[] = [
  {
    categoryId: 'cat_food',
    keywords: [
      'swiggy', 'zomato', 'mcdonalds', 'kfc', 'burger king',
      'dominos', 'pizza', 'restaurant', 'cafe', 'dining', 'chai', 'tea',
      'baker', 'eats', 'biryani', 'sweet', 'food', 'barbeque', 'haldiram'
    ],
  },
  {
    categoryId: 'cat_transport',
    keywords: [
      'uber', 'ola', 'rapido', 'metro', 'irctc', 'railway', 'redbus',
      'makemytrip', 'flight', 'indigo', 'petrol', 'hpcl', 'bpcl', 'shell',
      'fuel', 'indian oil', 'fastag', 'toll', 'auto', 'cab'
    ],
  },
  {
    categoryId: 'cat_shopping',
    keywords: [
      'amazon', 'flipkart', 'myntra', 'ajio', 'meesho', 'zara', 'h&m',
      'reliancedigital', 'croma', 'supermarket', 'mart', 'store', 'retail',
      'blinkit', 'zepto', 'instamart', 'bigbasket', 'dmart', 'reliance fresh'
    ],
  },
  {
    categoryId: 'cat_utilities',
    keywords: [
      'electricity', 'bescom', 'water', 'bill', 'tatapower', 'gas',
      'indane', 'piped', 'broadband', 'airtel broadband', 'act fibernet'
    ],
  },
  {
    categoryId: 'cat_recharge',
    keywords: [
      'recharge', 'prepaid', 'dth', 'tata play', 'dishtv', 'airtel prepaid',
      'jio prepaid', 'vi recharge', 'mobile recharge'
    ],
  },
  {
    categoryId: 'cat_health',
    keywords: [
      'apollo', 'pharmeasy', 'medplus', '1mg', 'practo', 'hospital',
      'clinic', 'diagnostic', 'pharmacy', 'chemist', 'doctor', 'dental'
    ],
  },
  {
    categoryId: 'cat_entertainment',
    keywords: [
      'netflix', 'spotify', 'hotstar', 'bookmyshow', 'pvr', 'inox',
      'prime video', 'youtube', 'disney', 'movie', 'cinema', 'game'
    ],
  },
  {
    categoryId: 'cat_study',
    keywords: [
      'coursera', 'udemy', 'books', 'kindle', 'college', 'fees',
      'tuition', 'class', 'school', 'exam', 'coaching'
    ],
  },
  {
    categoryId: 'cat_rent',
    keywords: ['rent', 'nobroker', 'housing', 'landlord', 'society maintenance'],
  },
  {
    categoryId: 'cat_gym',
    keywords: ['gym', 'cult.fit', 'fitness', 'gold gym', 'workout'],
  },
  {
    categoryId: 'cat_coffee',
    keywords: ['starbucks', 'third wave', 'blue tokai', 'ccd', 'cafe coffee day', 'costa coffee'],
  },
];

export function inferCategory(merchant: string | null, rawBody: string): string {
  const text = `${merchant || ''} ${rawBody}`.toLowerCase();
  if (text.includes('swiggy instamart')) return 'cat_shopping';

  for (const rule of CATEGORY_RULES) {
    if (rule.keywords.some((k) => text.includes(k))) {
      return rule.categoryId;
    }
  }

  return 'cat_other';
}
