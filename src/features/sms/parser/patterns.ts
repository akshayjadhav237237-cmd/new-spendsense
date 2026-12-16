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
  /\bwill be debited\b/i,
  /\b(?:is due for payment|reminder: emi of)\b/i,
];

export const FAILED_OR_REVERSAL_PATTERNS = [
  /\b(?:declined|unsuccessful|failed|cancelled|rejected)\b/i,
  /\b(?:transaction failed|payment failed|could not be processed)\b/i,
  /\b(?:declined due to|insufficient funds|limit exceeded)\b/i,
  /\b(?:reversal of|reversed|refund initiated for failed|technical issue at bank)\b/i,
  /\b(?:mandate failed|autopay failed)\b/i,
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

export const TOTAL_AMOUNT_PATTERNS = [
  // Total Rs 1180 debited / Total amount debited: Rs 1180 / Total: Rs 1180
  /(?:total\s*(?:amount)?|grand\s*total|net\s*amount|final\s*amount)\s*(?:debited|paid|spent|charged)?\s*[:\s-]*\s*(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£|aed|cad|aud|sgd)?\s*([0-9]+(?:,[0-9]+)*(?:\.[0-9]{1,2})?)/i,
  // debited with total of Rs 1180 / total Rs 1180 debited
  /(?:debited|paid|spent|charged)\s+(?:by|for|with)?\s*(?:a\s+)?total\s*(?:amount)?\s*(?:of)?\s*(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£|aed|cad|aud|sgd)?\s*([0-9]+(?:,[0-9]+)*(?:\.[0-9]{1,2})?)/i,
];

export const AMOUNT_PATTERNS = [
  // Total amounts take highest priority when multiple figures appear
  ...TOTAL_AMOUNT_PATTERNS,
  // Rs. 1,234.50 or USD 45.00 or EUR 18.50
  /(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£|aed|cad|aud|sgd)\s*([0-9]+(?:,[0-9]+)*(?:\.[0-9]{1,2})?)/i,
  // 1,234.50 INR / Rs / USD
  /([0-9]+(?:,[0-9]+)*(?:\.[0-9]{1,2})?)\s*(?:inr|rs\.?|₹|usd|eur|gbp|aed|cad|aud|sgd)/i,
  // debited by / for Rs / USD...
  /(?:debited|credited|spent|withdrawn|paid|received|authorized|auth)\s+(?:by|for|with)?\s*(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£|aed|cad|aud|sgd)?\s*([0-9]+(?:,[0-9]+)*(?:\.[0-9]{1,2})?)/i,
];

// ==========================================
// 4. Direction Patterns
// ==========================================

export const DEBIT_PATTERNS = [
  /\b(?:debited|debited by|debited with|spent|withdrawn|deducted)\b/i,
  /\b(?:transferred to|purchase of|purchase at|autopay executed|mandate debited)\b/i,
  /\b(?:dr\.|dr)\b/i,
  /\bpaid\s+(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£)?\s*[\d,.]+/i,
  /\bsent\s+(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£)?\s*[\d,.]+/i,
  /\bpaid\s+to\b/i,
  /\bsent\s+to\b/i,
  /\bcharged\b/i,
  /\bcard\s+transaction\b/i,
  /\bpos\s+(?:txn|transaction|debit)\b/i,
  /\batm\s+w\/d\b/i,
  /\batm\s+withdrawal\b/i,
  /\bcash\s+withdrawal\b/i,
  /\bpayment\s+of\b/i,
  /\bauthorized\s+for\b/i,
  /\bauthorization\s+of\b/i,
];

export const CREDIT_PATTERNS = [
  /\b(?:credited|credited to|credited with|received|deposited|added to|refunded)\b/i,
  /\b(?:cr\.|cr)\b/i,
  /\breceived from\b/i,
  /\bcashback credited\b/i,
  /\bsent you\b/i,
  /\bmoney deposited\b/i,
  /\bcredited\b/i,
  /\breceived\s+(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£)?\s*[\d,.]+/i,
];

// ==========================================
// 5. Account Last 4 Patterns
// ==========================================

export const ACCOUNT_PATTERNS = [
  /(?:a\/c|acct|account|card|crd)\s*(?:no\.?|ending with|ending in|ending|\*+|x+|xx)?\s*[:\.\s-]*([0-9]{4})\b/i,
  /(?:\*+|x+|xx)([0-9]{4})\b/i,
  /ending\s*(?:with|in)?\s*([0-9]{4})\b/i,
  /card\s+([0-9]{4})\b/i,
];

// ==========================================
// 6. Merchant / Payee Patterns
// ==========================================

export const VPA_REGEX = /([a-zA-Z0-9.\-_]{2,}@[a-zA-Z0-9]{2,})/i;

// Patterns for Debits (Payee / Merchant)
export const DEBIT_MERCHANT_PATTERNS = [
  // at Merchant
  /\bat\s+([A-Za-z0-9\s&.'\-]{2,35}?)(?=\s+(?:on|dated|using|via|avl|bal|a\/c|ref|tx|utr|\.|\,|$)|(?:\s*[\.,]\s*$)|$)/i,
  // to Payee / towards Payee
  /\b(?:to|towards)\s+([A-Za-z0-9\s&.'\-]{2,35}?)(?=\s+(?:on|dated|using|via|avl|bal|a\/c|ref|tx|utr|\.|\,|$)|(?:\s*[\.,]\s*$)|$)/i,
  // Paid to Payee
  /paid\s+to\s+([A-Za-z0-9\s&.'\-]{2,35}?)(?=\s+(?:on|dated|using|ref|via|\.|\,|$)|(?:\s*[\.,]\s*$)|$)/i,
  // for order at / for Payee
  /for\s+(?:order\s+at\s+)?([A-Za-z0-9\s&.'\-]{2,35}?)(?=\s+(?:using|on|dated|ref|via|\.|\,|$)|(?:\s*[\.,]\s*$)|$)/i,
  // MERCHANT credited (e.g. BLINKIT credited)
  /;\s*([A-Za-z0-9\s&.'\-]{2,30}?)\s+credited/i,
  // UPI/ref/MerchantName/ (must contain alphabet letters)
  /UPI\/(?:(?:P2M|P2P)\/)?(?:[0-9]+\/)?([A-Za-z][A-Za-z0-9\s&.'\-]{2,35}?)(?:\/|\s+(?:on|ref|avl|bal)|\.|$)/i,
  // Info: Payee
  /info[:\s]+([A-Za-z0-9\s&.'\-]{2,35}?)(?=\s+(?:on|dated|ref|\.|\,|$)|(?:\s*[\.,]\s*$)|$)/i,
];

// Patterns for Credits (Sender / Source of funds)
export const CREDIT_MERCHANT_PATTERNS = [
  // from Payee (excluding from A/c or from Bank)
  /\bfrom\s+(?!(?:a\/c|acct|account|card|hdfc|sbi|icici|axis|kotak|pnb|bob|canara|idfc|yes|indusind|paytm|phonepe))\s*([A-Za-z0-9\s&.'\-]{2,35}?)(?=\s+(?:on|dated|using|via|avl|bal|a\/c|ref|by|\.|\,|$))/i,
  // Payee sent you
  /^([A-Za-z0-9\s&.'\-]{2,30}?)\s+sent\s+you\b/i,
  // UPI/ref/SenderName/
  /UPI\/[0-9]+\/([A-Za-z][A-Za-z0-9\s&.'\-]{2,35}?)\//i,
  // by UPI transfer from Payee / by UPI from Payee
  /by\s+(?:UPI\s*(?:transfer\s*)?)?(?:ref\s*[\w\d]+\s*)?(?:from\s+)?([A-Za-z][A-Za-z0-9\s&.'\-]{2,35}?)(?=\s+(?:on|dated|using|via|avl|bal|a\/c|ref|\.|\,|$))/i,
  // by Payee (excluding currency / numbers)
  /\bby\s+(?!(?:rs\.?|inr|₹|\d|upi))\s*([A-Za-z][A-Za-z0-9\s&.'\-]{2,35}?)(?=\s+(?:on|dated|using|via|avl|bal|a\/c|ref|\.|\,|$))/i,
];

// ==========================================
// 7. Reference Number (UTR / RRN) Patterns
// ==========================================

export const REF_PATTERNS = [
  /(?:ref\s*(?:no\.?)?|rrn|utr|txn\s*(?:id)?)\s*[:\s#]*([A-Za-z0-9]{6,22})/i,
  /UPI\/(?:[A-Za-z0-9]+\/)?([0-9]{12})\//i,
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
      'swiggy', 'zomato', 'mcdonalds', 'kfc', 'starbucks', 'burger king',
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

  for (const rule of CATEGORY_RULES) {
    if (rule.keywords.some((k) => text.includes(k))) {
      return rule.categoryId;
    }
  }

  return 'cat_other';
}
