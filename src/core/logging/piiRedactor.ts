/**
 * SpendSense v2 - Strict Privacy & PII Redactor
 * 
 * Non-negotiable privacy guarantee:
 * - Redacts currency amounts (INR, USD, EUR, etc. and contextual amounts) -> [AMOUNT REDACTED]
 * - Redacts phone numbers (international, Indian 10-digit, formatted) -> [PHONE REDACTED]
 * - Redacts account numbers (a/c, cards, masked XX1234, 16-digit cards) -> [ACCT REDACTED]
 * - Redacts raw SMS text and personal names -> [SMS TEXT REDACTED] / [NAME REDACTED]
 * - Redacts emails -> [EMAIL REDACTED]
 */

const REDACTION_PATTERNS = [
  // 1. Raw SMS text / message body
  {
    regex: /\b(smsBody|smsText|messageBody|rawSms|sms_body|sms)\s*[:=]\s*(['"][^'"]*['"]|[^\n,;]{2,})/gi,
    replacement: '$1: [SMS TEXT REDACTED]',
  },

  // 2. Personal names, merchants, payees, and free-text notes in key-value contexts
  {
    regex: /\b(borrowerName|borrower_name|borrower|contactName|contact_name|contact|userName|user_name|fullName|full_name|payee|merchant|shop|shopName|shop_name|vendor|recipient|note|notes|memo|description)\s*[:=]\s*(['"][^'"]*['"]|[^\n,;]{2,})/gi,
    replacement: '$1: [NAME REDACTED]',
  },

  // 2b. UPI IDs (e.g. name@okaxis, 9876543210@ybl, shop.upi@paytm)
  {
    regex: /\b[A-Za-z0-9._-]{2,}@(?:okaxis|okhdfcbank|okicici|oksbi|ybl|ibl|axl|paytm|upi|apl|fbl|icici|hdfcbank|sbi|kotak|axisbank|indus|airtel|jio|waicici|waaxis|wahdfcbank|wasbi|barodampay|pnb|boi|canara|federal|idbi|idfcfirst|indianbank|kvb|rbl|sib|unionbank|yesbank|hsbc|citi|scb|slice|jupiteraxis|fi|naviaxis|postbank|fam|freecharge|mobikwik|gpay)\b/gi,
    replacement: '[UPI REDACTED]',
  },

  // 3. Email addresses
  {
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    replacement: '[EMAIL REDACTED]',
  },

  // 4. Phone numbers (10-12 digits, formatted with spaces, dashes, parentheses, 5-5 splits)
  {
    regex: /(?:\+?91[-.\s]?)?[6-9]\d{4}[-.\s]?\d{5}\b/g,
    replacement: '[PHONE REDACTED]',
  },
  {
    regex: /(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/g,
    replacement: '[PHONE REDACTED]',
  },
  {
    regex: /\+?\b[6-9]\d{9}\b/g,
    replacement: '[PHONE REDACTED]',
  },
  {
    regex: /\+?\b\d{10,12}\b/g,
    replacement: '[PHONE REDACTED]',
  },

  // 5. Account and card numbers
  {
    regex: /\b(a\/c|acct|account|card)\s*(?:no\.?|number|ending|#)?\s*[:=]?\s*([X*]*\d{4,}|\d{4,})\b/gi,
    replacement: '$1: [ACCT REDACTED]',
  },
  {
    regex: /\b([X*]{2,}\d{2,}|XX\d{4,})\b/gi,
    replacement: '[ACCT REDACTED]',
  },
  {
    regex: /\b\d{4}[-\s]\d{4}[-\s]\d{4}[-\s]\d{4}\b/g,
    replacement: '[ACCT REDACTED]',
  },

  // 6. Direct currency symbols with amounts (₹, Rs., $, €, £, AED, CAD, AUD, INR, USD)
  {
    regex: /(?:₹|Rs\.?|INR|USD|\$|EUR|€|GBP|£|AED|CAD|AUD)\s*[\d,]+(?:\.\d+)?/gi,
    replacement: '[AMOUNT REDACTED]',
  },

  // 7. Contextual financial keywords followed by amounts
  {
    regex: /\b(amount|amt|spent|spend|paid|pay|debited|debit|credited|credit|balance|bal|total|cost|price|limit|fee)\s*[:=]?\s*(?:₹|Rs\.?|\$|€|£|INR)?\s*[\d,]+(?:\.\d+)?\b/gi,
    replacement: '$1: [AMOUNT REDACTED]',
  },
  {
    regex: /\b(debited\s+by|spent|paid|credited\s+with|transfer(?:red)?(?:\s+to)?)\s+[\d,]+(?:\.\d+)?\b/gi,
    replacement: '$1 [AMOUNT REDACTED]',
  },
];

/**
 * Redacts PII from a plain string.
 */
export function redactPii(input: string): string {
  if (!input || typeof input !== 'string') {
    return '';
  }

  let result = input;
  for (const { regex, replacement } of REDACTION_PATTERNS) {
    result = result.replace(regex, replacement);
  }
  return result;
}

/**
 * Recursively redacts PII from an object or value.
 */
export function sanitizeContext(data: unknown): unknown {
  if (data === null || data === undefined) {
    return data;
  }

  if (typeof data === 'string') {
    return redactPii(data);
  }

  if (typeof data === 'number' || typeof data === 'boolean') {
    return data;
  }

  if (Array.isArray(data)) {
    return data.map((item) => sanitizeContext(item));
  }

  if (typeof data === 'object') {
    const cleanObj: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(data as Record<string, unknown>)) {
      const lowerKey = key.toLowerCase();

      // Explicitly block high-risk financial / personal fields
      if (
        lowerKey.includes('amount') ||
        lowerKey.includes('balance') ||
        lowerKey.includes('price') ||
        lowerKey.includes('spent') ||
        lowerKey.includes('debt') ||
        lowerKey.includes('fee')
      ) {
        cleanObj[key] = '[AMOUNT REDACTED]';
      } else if (
        lowerKey.includes('phone') ||
        lowerKey.includes('mobile') ||
        lowerKey.includes('contact')
      ) {
        cleanObj[key] = '[PHONE REDACTED]';
      } else if (
        lowerKey.includes('account') ||
        lowerKey.includes('card') ||
        lowerKey.includes('bank')
      ) {
        cleanObj[key] = '[ACCT REDACTED]';
      } else if (
        lowerKey.includes('sms') ||
        lowerKey.includes('message') ||
        lowerKey.includes('body')
      ) {
        cleanObj[key] = '[SMS TEXT REDACTED]';
      } else if (
        lowerKey.includes('upi') ||
        lowerKey === 'vpa'
      ) {
        cleanObj[key] = '[UPI REDACTED]';
      } else if (
        lowerKey.includes('borrower') ||
        lowerKey.includes('name') ||
        lowerKey.includes('person') ||
        lowerKey.includes('merchant') ||
        lowerKey.includes('payee') ||
        lowerKey.includes('shop') ||
        lowerKey.includes('vendor') ||
        lowerKey.includes('note') ||
        lowerKey.includes('memo')
      ) {
        cleanObj[key] = '[NAME REDACTED]';
      } else {
        cleanObj[key] = sanitizeContext(val);
      }
    }
    return cleanObj;
  }

  return String(data);
}
