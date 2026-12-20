/**
 * SpendSense v2 - OCR Receipt Extractor
 * 
 * Local, zero-external-network regex & heuristic engine tailored for Indian retail,
 * restaurant, supermarket (DMart, Reliance Fresh), pharmacy (Apollo), petrol, and cafe receipts.
 */

import type { OcrResult, OcrConfidence, OcrTextBlock, BoundingBox } from './types';

// Month abbreviation lookup
const MONTH_MAP: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

// Known Indian merchant dictionary with canonical names and default categories
interface KnownMerchantDef {
  regex: RegExp;
  canonicalName: string;
  category: string;
}

const KNOWN_MERCHANTS: KnownMerchantDef[] = [
  // Cafes & Coffee
  { regex: /\b(starbucks|tata\s+starbucks)\b/i, canonicalName: 'Starbucks Coffee', category: 'cat_coffee' },
  { regex: /\b(blue\s*tokai(\s*coffee\s*roasters)?)\b/i, canonicalName: 'Blue Tokai Coffee Roasters', category: 'cat_coffee' },
  { regex: /\b(third\s*wave(\s*coffee)?)\b/i, canonicalName: 'Third Wave Coffee', category: 'cat_coffee' },
  { regex: /\b(cafe\s*coffee\s*day|ccd)\b/i, canonicalName: 'Cafe Coffee Day', category: 'cat_coffee' },
  { regex: /\b(chaayos)\b/i, canonicalName: 'Chaayos', category: 'cat_coffee' },
  { regex: /\b(chai\s*point)\b/i, canonicalName: 'Chai Point', category: 'cat_coffee' },

  // Supermarkets & Groceries
  { regex: /\b(dmart|avenue\s+supermarts(\s+ltd)?)\b/i, canonicalName: 'DMart', category: 'cat_shopping' },
  { regex: /\b(reliance\s+(fresh|smart|retail|super))\b/i, canonicalName: 'Reliance Fresh', category: 'cat_shopping' },
  { regex: /\b(nature'?s\s+basket)\b/i, canonicalName: "Nature's Basket", category: 'cat_shopping' },
  { regex: /\b(more\s+(retail|megastore|supermarket)?)\b/i, canonicalName: 'More Retail', category: 'cat_shopping' },
  { regex: /\b(spencer'?s(\s+retail)?)\b/i, canonicalName: "Spencer's Retail", category: 'cat_shopping' },
  { regex: /\b(star\s+bazaar)\b/i, canonicalName: 'Star Bazaar', category: 'cat_shopping' },
  { regex: /\b(big\s+bazaar)\b/i, canonicalName: 'Big Bazaar', category: 'cat_shopping' },

  // Pharmacy & Medical
  { regex: /\b(apollo\s+pharmacy|apollo\s+hospitals?)\b/i, canonicalName: 'Apollo Pharmacy', category: 'cat_health' },
  { regex: /\b(medplus(\s+pharmacy)?)\b/i, canonicalName: 'MedPlus Pharmacy', category: 'cat_health' },
  { regex: /\b(wellness\s+forever)\b/i, canonicalName: 'Wellness Forever', category: 'cat_health' },
  { regex: /\b(netmeds)\b/i, canonicalName: 'Netmeds', category: 'cat_health' },
  { regex: /\b(tata\s+1mg|1mg)\b/i, canonicalName: 'Tata 1mg', category: 'cat_health' },

  // Petrol & Fuel
  { regex: /\b(indian\s*oil(\s*corp(\.|oration)?\s*(ltd)?)?|iocl)\b/i, canonicalName: 'Indian Oil', category: 'cat_transport' },
  { regex: /\b(bharat\s*petroleum(\s*corp(\.|oration)?\s*(ltd)?)?|bpcl)\b/i, canonicalName: 'Bharat Petroleum', category: 'cat_transport' },
  { regex: /\b(hindustan\s*petroleum(\s*corp(\.|oration)?\s*(ltd)?)?|hpcl|hp\s+auto\s+care)\b/i, canonicalName: 'Hindustan Petroleum', category: 'cat_transport' },
  { regex: /\b(shell(\s+india|\s+service\s+station)?)\b/i, canonicalName: 'Shell Service Station', category: 'cat_transport' },

  // Fast Food & Restaurants
  { regex: /\b(mcdonald'?s(\s+family\s+restaurant)?)\b/i, canonicalName: "McDonald's", category: 'cat_food' },
  { regex: /\b(domino'?s(\s+pizza)?)\b/i, canonicalName: "Domino's Pizza", category: 'cat_food' },
  { regex: /\b(subway)\b/i, canonicalName: 'Subway', category: 'cat_food' },
  { regex: /\b(burger\s+king)\b/i, canonicalName: 'Burger King', category: 'cat_food' },
  { regex: /\b(kfc)\b/i, canonicalName: 'KFC', category: 'cat_food' },
  { regex: /\b(pizza\s+hut)\b/i, canonicalName: 'Pizza Hut', category: 'cat_food' },
  { regex: /\b(haldiram'?s?)\b/i, canonicalName: "Haldiram's", category: 'cat_food' },
  { regex: /\b(bikanervala)\b/i, canonicalName: 'Bikanervala', category: 'cat_food' },
  { regex: /\b(barbeque\s+nation)\b/i, canonicalName: 'Barbeque Nation', category: 'cat_food' },
  { regex: /\b(saravanaa?\s+bhavan)\b/i, canonicalName: 'Saravanaa Bhavan', category: 'cat_food' },
  { regex: /\b(sagar\s+ratna)\b/i, canonicalName: 'Sagar Ratna', category: 'cat_food' },
  { regex: /\b(paradise\s+biryani)\b/i, canonicalName: 'Paradise Biryani', category: 'cat_food' },
  { regex: /\b(meghana\s+foods)\b/i, canonicalName: 'Meghana Foods', category: 'cat_food' },
  { regex: /\b(bawarchi(\s+restaurant)?)\b/i, canonicalName: 'Bawarchi Restaurant', category: 'cat_food' },
  { regex: /\b(punjab\s+grill)\b/i, canonicalName: 'Punjab Grill', category: 'cat_food' },
  { regex: /\b(social(\s+offline)?)\b/i, canonicalName: 'Social', category: 'cat_food' },
];

// Header lines that should NOT be considered as merchant names
const HEADER_IGNORE_PATTERNS = [
  /^(tax|retail|cash|credit|debit)?\s*(invoice|bill|receipt|memo|slip|order|estimate)(\s*(copy|original|duplicate|triplicate))?$/i,
  /^(original|duplicate|triplicate|customer copy|store copy|client copy|merchant copy)$/i,
  /^(welcome\s*(to)?|\*\*\*.*welcome.*?\*\*\*|thank\s*you(\s*for\s*visiting)?|visit\s*again)$/i,
  /^(gstin|gst\s*no|cin\s*no|pan\s*no|tin\s*no|fssai|dl\s*no|regn\s*no|st\s*no|vat\s*no)[:\s]/i,
  /^(tel|phone|ph|mob|mobile|fax|email|web|website|site|url)[:\s]/i,
  /^(invoice\s*no|bill\s*no|token\s*no|order\s*no|table\s*no|cashier|pos\s*id|terminal)[:\s]/i,
  /^(date|time|dated)[:\s]/i,
  /^(shop\s*no|plot\s*no|flat\s*no|h\.\s*no|survey\s*no|sector|block|floor|opp\.|near|behind|nagar|road|street|circle|cross|main|layout|bengaluru|bangalore|mumbai|delhi|hyderabad|chennai|pune|kolkata|ahmedabad|karnataka|maharashtra|pin\s*[-:]?\s*\d{6})[,\s]/i,
];

/**
 * Normalizes number string into valid float by removing currency symbols, commas, etc.
 */
export function cleanAmountString(raw: string): number | null {
  if (!raw) return null;
  // Remove currency signs (₹, Rs, INR, etc), trailing "/-" or "= "
  let cleaned = raw
    .replace(/[₹\u20B9]/g, '')
    .replace(/\b(rs\.?|inr\.?|r\.)\s*/gi, '')
    .replace(/\/-\s*$/g, '')
    .replace(/[=:]/g, ' ')
    .trim();

  // Remove commas used as thousands separators (e.g. 1,250.00 -> 1250.00, or 1,25,000 -> 125000)
  cleaned = cleaned.replace(/,/g, '');

  // Match standard floating or integer number
  const numMatch = cleaned.match(/(\d+(?:\.\d{1,2})?)/);
  if (!numMatch) return null;

  const val = parseFloat(numMatch[1]);
  if (isNaN(val) || val <= 0 || val > 5000000) return null;
  return val;
}

// Lines whose numbers are IDs, not money: bank account tails, UPI IDs,
// reference / transaction numbers, phone numbers, bill numbers.
const NON_MONEY_LINE =
  /(\bref\b|ref\.?\s*no|\butr\b|\btxn|transaction\s*(id|no)|upi\s*(id|ref)|\ba\/c\b|acc(ou)?n?t\s*(no|number)?|\bbank\b|x{2,}\d|\*{2,}\d|@|mobile|phone|\bph\b|gstin|invoice\s*no|bill\s*no|order\s*(id|no)|card\s*(no|ending)|ending\s+in)/i;

// A screenshot of a UPI / wallet payment rather than a shop bill.
const PAYMENT_SCREEN =
  /(paid\s+successfully|payment\s+successful|transaction\s+successful|sent\s+successfully|money\s+sent|paid\s+to|received\s+from|debited|completed|google\s*pay|phonepe|paytm|bhim)/i;

const CURRENCY_AMOUNT = /(?:₹|\u20B9|\brs\.?|\binr\b)\s*([0-9]{1,3}(?:,[0-9]{2,3})+(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)/gi;

const WORD_UNITS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fourty: 40,
  fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const WORD_SCALES: Record<string, number> = { hundred: 100, thousand: 1000, lakh: 100000, lakhs: 100000, lac: 100000, crore: 10000000, crores: 10000000 };

/**
 * Reads an amount written in words, e.g. "Three Thousand Two Hundred Fifty
 * Rupees" → 3250. Payment apps print this under the figure, which makes it a
 * reliable cross-check. Returns null when the line isn't an amount in words.
 */
export function parseAmountInWords(line: string): number | null {
  if (!/rupee/i.test(line)) return null;
  const words = line.toLowerCase().replace(/rupees?.*$/, '').replace(/[^a-z\s-]/g, ' ').split(/[\s-]+/).filter(Boolean);
  let total = 0;
  let current = 0;
  let seen = false;
  for (const w of words) {
    if (w === 'and') continue;
    if (w in WORD_UNITS) {
      current += WORD_UNITS[w];
      seen = true;
    } else if (w === 'hundred') {
      current = (current || 1) * 100;
      seen = true;
    } else if (w in WORD_SCALES) {
      total += (current || 1) * WORD_SCALES[w];
      current = 0;
      seen = true;
    } else if (seen) {
      return null;
    }
  }
  const val = total + current;
  return seen && val > 0 ? val : null;
}

/** Amounts written with ₹ / Rs / INR, skipping ID-like lines. */
function currencyMarkedAmounts(lines: string[]): Array<{ amount: number; lineIndex: number }> {
  const out: Array<{ amount: number; lineIndex: number }> = [];
  lines.forEach((line, i) => {
    if (!line || NON_MONEY_LINE.test(line)) return;
    CURRENCY_AMOUNT.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = CURRENCY_AMOUNT.exec(line)) !== null) {
      const val = cleanAmountString(m[1]);
      if (val !== null) out.push({ amount: val, lineIndex: i });
    }
  });
  return out;
}

/**
 * Extracts total amount from receipt text.
 * Prioritizes Level 1 (Grand Total / Net Payable / Amount Due / Total Payable / Sale Amount)
 * over Level 2 (Total / Subtotal / Net Amount) and ignores noise (Item counts, Savings, CGST, etc.).
 */
export function extractTotal(text: string): { amount: number | null; confidence: number; lineIndex: number } {
  const lines = text.split('\n');

  // 0. Amount in words ("Three Thousand Two Hundred Fifty Rupees"), and
  //    payment-app screenshots where the big ₹ figure is the amount.
  const marked = currencyMarkedAmounts(lines);
  let wordsAmount: { amount: number; lineIndex: number } | null = null;
  lines.forEach((line, i) => {
    const w = parseAmountInWords(line);
    if (w !== null && !wordsAmount) wordsAmount = { amount: w, lineIndex: i };
  });
  if (wordsAmount) {
    const w = wordsAmount as { amount: number; lineIndex: number };
    const match = marked.find((m) => Math.abs(m.amount - w.amount) < 0.01);
    return match
      ? { amount: match.amount, confidence: 0.99, lineIndex: match.lineIndex }
      : { amount: w.amount, confidence: 0.9, lineIndex: w.lineIndex };
  }
  if (PAYMENT_SCREEN.test(text) && marked.length > 0) {
    const best = marked.reduce((a, b) => (b.amount > a.amount ? b : a));
    return { amount: best.amount, confidence: 0.95, lineIndex: best.lineIndex };
  }
  if (PAYMENT_SCREEN.test(text)) {
    // The ₹ sign is often misread (as %, Z or 3), leaving a line with just the figure.
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].trim().match(/^[^0-9a-z]{0,2}\s*([0-9]{1,3}(?:,[0-9]{2,3})+(?:\.[0-9]{1,2})?|[0-9]{1,6}(?:\.[0-9]{1,2})?)$/i);
      if (m && !NON_MONEY_LINE.test(lines[i])) {
        const val = cleanAmountString(m[1]);
        if (val !== null) return { amount: val, confidence: 0.8, lineIndex: i };
      }
    }
  }

  // Specific negative keywords where numbers represent quantities or non-expense amounts
  const IGNORE_ROW_PATTERNS = [
    /\b(total\s+(items?|qty|quantit(y|ies)|pieces?|pcs?|lines?))\b/i,
    /\b(item\s+count|qty\s*total)\b/i,
    /\b(savings?|total\s+savings?|you\s+saved|discount|total\s+discount)\b/i,
    /\b(cgst|sgst|igst|vat|cess|service\s+tax)\b/i,
    /\b(taxable\s+(value|amount)|tax\s+amount)\b/i,
    /\b(change\s+(due|returned)|balance\s+returned)\b/i,
    /\b(cash\s+tendered|amount\s+tendered|cash\s+paid)\b/i,
    /\b(points?\s+earned|reward\s+points|loyalty)\b/i,
    /\b(volume|density|pump\s*no|nozzle|rate\s*\/\s*ltr)\b/i,
  ];

  // Highest priority total patterns (Level 1)
  const LEVEL_1_KEYWORDS = [
    /\b(grand\s+total)\b/i,
    /\b(net\s+payable|net\s+amount\s+payable|total\s+payable|payable\s+amount)\b/i,
    /\b(total\s+amount\s+due|amount\s+due)\b/i,
    /\b(final\s+total|bill\s+total|invoice\s+total)\b/i,
    /\b(sale\s+amount(\s*\(rs\))?)\b/i, // Petrol slips commonly use "Sale Amount"
    /\b(total\s+(inr|rs\.?))\b/i,
    /\b(net\s+amount)\b/i,
  ];

  // Secondary priority total patterns (Level 2)
  const LEVEL_2_KEYWORDS = [
    /\b(total\s+amount)\b/i,
    /\b(total)\b/i,
    /\b(sub\s*total|sub-total)\b/i,
    /\b(amount)\b/i,
  ];

  // Helper to extract amounts from a line or adjacent next line
  const findAmountInLines = (idx: number): number | null => {
    const currentLine = lines[idx] || '';
    const nextLine = lines[idx + 1] || '';

    // Look for numbers on current line first
    // Remove date patterns first so we don't pick year or day as amount
    const lineWithoutDate = currentLine.replace(/\b\d{1,2}[-/.][a-zA-Z0-9]{1,4}[-/.](20\d{2}|\d{2})\b/g, '');

    // Look for amount tokens
    const amountRegex = /(?:[₹\u20B9]|rs\.?|inr\.?)?\s*([0-9]{1,3}(?:,[0-9]{2,3})*(?:\.[0-9]{1,2})|\b[0-9]{2,7}(?:\.[0-9]{1,2})?|\b[0-9]{2,6}\b)(?:\s*\/-)?/gi;
    const matches: number[] = [];
    let match: RegExpExecArray | null;

    while ((match = amountRegex.exec(lineWithoutDate)) !== null) {
      const parsed = cleanAmountString(match[0]);
      if (parsed !== null && parsed > 0) {
        matches.push(parsed);
      }
    }

    if (matches.length > 0) {
      // Typically the last number on the total line is the final amount
      return matches[matches.length - 1];
    }

    // If current line only had the label (e.g. "GRAND TOTAL:"), check next line
    if (nextLine && !HEADER_IGNORE_PATTERNS.some((p) => p.test(nextLine))) {
      const nextLineWithoutDate = nextLine.replace(/\b\d{1,2}[-/.][a-zA-Z0-9]{1,4}[-/.](20\d{2}|\d{2})\b/g, '');
      while ((match = amountRegex.exec(nextLineWithoutDate)) !== null) {
        const parsed = cleanAmountString(match[0]);
        if (parsed !== null && parsed > 0) {
          matches.push(parsed);
        }
      }
      if (matches.length > 0) {
        return matches[matches.length - 1];
      }
    }

    return null;
  };

  // 1. Scan for Level 1 keywords (backward from bottom lines where totals usually reside)
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (!line) continue;

    // Check if line should be ignored (e.g. Total items / savings)
    if (IGNORE_ROW_PATTERNS.some((p) => p.test(line)) || NON_MONEY_LINE.test(line)) {
      continue;
    }

    for (const kwRegex of LEVEL_1_KEYWORDS) {
      if (kwRegex.test(line)) {
        const amt = findAmountInLines(i);
        if (amt !== null) {
          return { amount: amt, confidence: 0.98, lineIndex: i };
        }
      }
    }
  }

  // 2. Scan for Level 2 keywords
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (!line) continue;

    if (IGNORE_ROW_PATTERNS.some((p) => p.test(line)) || NON_MONEY_LINE.test(line)) {
      continue;
    }

    for (const kwRegex of LEVEL_2_KEYWORDS) {
      if (kwRegex.test(line)) {
        const amt = findAmountInLines(i);
        if (amt !== null) {
          return { amount: amt, confidence: 0.88, lineIndex: i };
        }
      }
    }
  }

  // 3. Fallback: the largest amount written with ₹ / Rs anywhere.
  const plausible = marked.filter((m) => m.amount <= 500000);
  if (plausible.length > 0) {
    const best = plausible.reduce((a, b) => (b.amount > a.amount ? b : a));
    return { amount: best.amount, confidence: 0.7, lineIndex: best.lineIndex };
  }

  // 4. Last resort: a money-looking number (with paise, e.g. 245.00) in the
  //    lower part of the bill. Bare whole numbers are too often IDs, so the
  //    amount is left empty for the user instead of guessing.
  let largestPlausible = 0;
  let fallbackLineIdx = -1;
  const startIdx = Math.floor(lines.length * 0.4);
  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i];
    if (!line || IGNORE_ROW_PATTERNS.some((p) => p.test(line)) || NON_MONEY_LINE.test(line)) continue;
    const decimals = line.match(/\b\d{1,3}(?:,\d{2,3})*\.\d{2}\b|\b\d+\.\d{2}\b/g) || [];
    for (const d of decimals) {
      const amt = cleanAmountString(d);
      if (amt !== null && amt > largestPlausible && amt <= 500000) {
        largestPlausible = amt;
        fallbackLineIdx = i;
      }
    }
  }

  if (largestPlausible > 0) {
    return { amount: largestPlausible, confidence: 0.55, lineIndex: fallbackLineIdx };
  }

  return { amount: null, confidence: 0, lineIndex: -1 };
}

/**
 * Extracts transaction date from receipt text.
 * Supports:
 * - DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY
 * - DD/MM/YY, DD-MM-YY, DD.MM.YY
 * - DD MMM YYYY, DD-MMM-YYYY, DD MMM YY, DD-MMM-YY
 * - YYYY-MM-DD, YYYY/MM/DD
 * Converts valid dates into millisecond epoch timestamp at 12:00 PM noon.
 */
export function extractDate(text: string): { date: number | null; confidence: number; lineIndex: number } {
  const lines = text.split('\n');

  // Helper to validate and convert components to timestamp
  const createTimestamp = (day: number, month: number, rawYear: number): number | null => {
    let year = rawYear;
    if (year < 100) {
      // 2-digit year conversion: '26' -> 2026, '99' -> 1999
      year = year < 50 ? 2000 + year : 1900 + year;
    }

    if (year < 2015 || year > 2035) return null;
    if (month < 1 || month > 12) return null;
    if (day < 1 || day > 31) return null;

    const d = new Date(year, month - 1, day, 12, 0, 0);
    if (isNaN(d.getTime())) return null;
    return d.getTime();
  };

  // Priority 1: Check lines with explicit "Date:" / "Dated:" label
  const dateLabelRegex = /\b(date|dated|dt|bill\s*date|inv(\.|oice)?\s*date|txn\s*date|date\s*&\s*time)[:\s]+([^\n\r]+)/i;

  // Comprehensive date pattern matchers
  const parseDateFromString = (str: string): { timestamp: number; isLabeled: boolean; isFourDigitYear: boolean } | null => {
    // 1. Text Month: "21-Nov-2026", "21 Nov 2026", "21-NOV-26", "21 November 2026", "21st Nov 2026"
    const textMonthRegex = /\b(\d{1,2})(?:st|nd|rd|th)?[\s\-_/]+([a-zA-Z]{3,9})[\s\-_/]+(20\d{2}|\d{2})\b/i;
    const tmMatch = str.match(textMonthRegex);
    if (tmMatch) {
      const day = parseInt(tmMatch[1], 10);
      const mStr = tmMatch[2].toLowerCase();
      const month = MONTH_MAP[mStr];
      const year = parseInt(tmMatch[3], 10);
      if (month && day) {
        const ts = createTimestamp(day, month, year);
        if (ts !== null) {
          return { timestamp: ts, isLabeled: false, isFourDigitYear: tmMatch[3].length === 4 };
        }
      }
    }

    // 2. Text Month reverse: "Nov 21, 2026" or "November 21 2026"
    const revTextMonthRegex = /\b([a-zA-Z]{3,9})[\s\-_/]+(\d{1,2})(?:st|nd|rd|th)?[,\s\-_/]+(20\d{2}|\d{2})\b/i;
    const rtmMatch = str.match(revTextMonthRegex);
    if (rtmMatch) {
      const mStr = rtmMatch[1].toLowerCase();
      const month = MONTH_MAP[mStr];
      const day = parseInt(rtmMatch[2], 10);
      const year = parseInt(rtmMatch[3], 10);
      if (month && day) {
        const ts = createTimestamp(day, month, year);
        if (ts !== null) {
          return { timestamp: ts, isLabeled: false, isFourDigitYear: rtmMatch[3].length === 4 };
        }
      }
    }

    // 3. ISO / YYYY-MM-DD format: "2026-11-21" or "2026/11/21"
    const isoRegex = /\b(20\d{2})[-/.](0?[1-9]|1[0-2])[-/.](0?[1-9]|[12]\d|3[01])\b/;
    const isoMatch = str.match(isoRegex);
    if (isoMatch) {
      const year = parseInt(isoMatch[1], 10);
      const month = parseInt(isoMatch[2], 10);
      const day = parseInt(isoMatch[3], 10);
      const ts = createTimestamp(day, month, year);
      if (ts !== null) {
        return { timestamp: ts, isLabeled: false, isFourDigitYear: true };
      }
    }

    // 4. Standard Indian DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY (4-digit year)
    const dmyFullRegex = /\b(0?[1-9]|[12]\d|3[01])[-/.](0?[1-9]|1[0-2])[-/.](20\d{2})\b/;
    const dmyFullMatch = str.match(dmyFullRegex);
    if (dmyFullMatch) {
      const day = parseInt(dmyFullMatch[1], 10);
      const month = parseInt(dmyFullMatch[2], 10);
      const year = parseInt(dmyFullMatch[3], 10);
      const ts = createTimestamp(day, month, year);
      if (ts !== null) {
        return { timestamp: ts, isLabeled: false, isFourDigitYear: true };
      }
    }

    // 5. Short Indian DD/MM/YY or DD-MM-YY or DD.MM.YY (2-digit year)
    const dmyShortRegex = /\b(0?[1-9]|[12]\d|3[01])[-/.](0?[1-9]|1[0-2])[-/.](2\d)\b/;
    const dmyShortMatch = str.match(dmyShortRegex);
    if (dmyShortMatch) {
      const day = parseInt(dmyShortMatch[1], 10);
      const month = parseInt(dmyShortMatch[2], 10);
      const year = parseInt(dmyShortMatch[3], 10);
      const ts = createTimestamp(day, month, year);
      if (ts !== null) {
        return { timestamp: ts, isLabeled: false, isFourDigitYear: false };
      }
    }

    return null;
  };

  // Check lines with explicit label first
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (dateLabelRegex.test(line)) {
      const parsed = parseDateFromString(line);
      if (parsed) {
        const conf = parsed.isFourDigitYear ? 0.98 : 0.88;
        return { date: parsed.timestamp, confidence: conf, lineIndex: i };
      }
    }
  }

  // Check top 15 lines without explicit label
  for (let i = 0; i < Math.min(lines.length, 25); i++) {
    const line = lines[i];
    const parsed = parseDateFromString(line);
    if (parsed) {
      const conf = parsed.isFourDigitYear ? 0.92 : 0.82;
      return { date: parsed.timestamp, confidence: conf, lineIndex: i };
    }
  }

  // Scan remaining lines
  for (let i = 25; i < lines.length; i++) {
    const line = lines[i];
    const parsed = parseDateFromString(line);
    if (parsed) {
      const conf = parsed.isFourDigitYear ? 0.85 : 0.75;
      return { date: parsed.timestamp, confidence: conf, lineIndex: i };
    }
  }

  return { date: null, confidence: 0, lineIndex: -1 };
}

/**
 * Cleans non-alphanumeric noise from a merchant string while preserving clean symbols.
 */
export function cleanMerchantString(raw: string): string {
  if (!raw) return '';
  return raw
    // Remove leading/trailing non-alphanumeric characters (asterisks, dashes, hashes, quotes, etc.)
    .replace(/^[\s*#=_\-~|:;.,'"()/[\]{}<>+]+/, '')
    .replace(/[\s*#=_\-~|:;.,'"()/[\]{}<>+]+$/, '')
    // Normalize excessive spaces
    .replace(/\s+/g, ' ')
    .trim();
}

// Payment-app screenshots (PhonePe, Google Pay, Paytm, bank apps) are not
// receipts: their top lines are a status ("Bill Payment Successful"), not a shop.
const PAYMENT_STATUS =
  /\b(payment|transaction|transfer|recharge|bill\s*payment|money\s*sent)\s+(was\s+)?(successful|success|completed|complete|failed|pending|processing)\b|^(paid|sent)\s+successfully\b|^(payment|transaction)\s+(successful|completed)$/i;
const PAYMENT_NOISE =
  /@|\b(upi|utr|txn|transaction|ref(erence)?)\s*(id|no|number|ref)\b|\b(debited|credited)\s+(from|to)\b|\bbanking\s+name\b|\b(view|share)\s+(details|receipt)\b|\bsplit\s+expense\b|\bpowered\s+by\b|^(completed|successful|success|pending|failed|done)$|^\+?\d[\d\s-]{7,}$/i;
const PAID_TO = /^(?:paid|sent|payment|transferred|bill\s+paid)\s+(?:successfully\s+)?to\b[:\s-]*(.*)$|^to\b[:\s-]+(.+)$|^to$/i;

function isPaymentScreenshot(lines: string[]): boolean {
  return lines.slice(0, 15).some((l) => PAYMENT_STATUS.test(l.trim()));
}

/** "Paid to Rahul Sharma" / "To: Airtel" / "Paid to" with the name on the next line. */
function extractPaidTo(lines: string[]): { name: string; lineIndex: number } | null {
  for (let i = 0; i < Math.min(lines.length, 20); i++) {
    const m = lines[i].trim().match(PAID_TO);
    if (!m) continue;
    const inline = cleanMerchantString(m[1] || m[2] || '');
    if (inline && /[a-z]{2,}/i.test(inline) && !PAYMENT_NOISE.test(inline)) return { name: inline, lineIndex: i };
    for (let j = i + 1; j < Math.min(lines.length, i + 4); j++) {
      const next = cleanMerchantString(lines[j].trim());
      if (!next || PAYMENT_NOISE.test(next) || PAYMENT_STATUS.test(next)) continue;
      if ((next.match(/[a-z]/gi) || []).length < 2) continue;
      return { name: next, lineIndex: j };
    }
  }
  return null;
}

/**
 * Extracts merchant name from receipt text.
 * Checks known Indian brands first, then inspects top lines while filtering noise/headers.
 * Payment-app screenshots use the "Paid to" name, or nothing rather than a status line.
 */
export function extractMerchant(text: string): {
  merchant: string | null;
  confidence: number;
  category: string;
  lineIndex: number;
} {
  const lines = text.split('\n');

  if (isPaymentScreenshot(lines)) {
    const paidTo = extractPaidTo(lines);
    if (!paidTo) return { merchant: null, confidence: 0, category: 'cat_other', lineIndex: -1 };
    const known = KNOWN_MERCHANTS.find((km) => km.regex.test(paidTo.name));
    return known
      ? { merchant: known.canonicalName, confidence: 0.9, category: known.category, lineIndex: paidTo.lineIndex }
      : { merchant: paidTo.name, confidence: 0.8, category: 'cat_other', lineIndex: paidTo.lineIndex };
  }

  // Check for known brands across first 10 lines
  const topText = lines.slice(0, 10).join(' ');
  for (const km of KNOWN_MERCHANTS) {
    if (km.regex.test(topText)) {
      // Find exact line index
      let foundLineIdx = 0;
      for (let i = 0; i < Math.min(lines.length, 10); i++) {
        if (km.regex.test(lines[i])) {
          foundLineIdx = i;
          break;
        }
      }
      return {
        merchant: km.canonicalName,
        confidence: 0.98,
        category: km.category,
        lineIndex: foundLineIdx,
      };
    }
  }

  // Generic heuristic extraction from top 6 lines
  for (let i = 0; i < Math.min(lines.length, 7); i++) {
    const rawLine = lines[i].trim();
    if (!rawLine || rawLine.length < 3) continue;

    // Check against ignored header patterns
    const isIgnored = HEADER_IGNORE_PATTERNS.some((pattern) => pattern.test(rawLine));
    if (isIgnored) continue;

    const cleaned = cleanMerchantString(rawLine);
    // Must contain at least 3 letters
    const letterCount = (cleaned.match(/[a-zA-Z]/g) || []).length;
    if (letterCount < 3) continue;

    // Reject lines that are mostly numbers or pure contact/tax identifiers
    if (/(?:gstin|cin|phone|fssai|road|nagar|street|floor)/i.test(cleaned)) {
      continue;
    }

    // Determine category based on keywords
    let cat = 'cat_other';
    const lower = cleaned.toLowerCase();
    if (/(cafe|coffee|tea|chai|roasters|espresso|bakery)/i.test(lower)) {
      cat = 'cat_coffee';
    } else if (/(restaurant|hotel|bhavan|dhaba|dining|kitchen|foods|sweets|biryani|pizza|burger|grill|treat)/i.test(lower)) {
      cat = 'cat_food';
    } else if (/(pharmacy|medicals?|chemist|health|clinic|hospital|drugs)/i.test(lower)) {
      cat = 'cat_health';
    } else if (/(mart|supermarket|bazaar|retail|store|hypermarket|groceries|provisions)/i.test(lower)) {
      cat = 'cat_shopping';
    } else if (/(petrol|fuels?|service\s+station|auto\s+care|oil)/i.test(lower)) {
      cat = 'cat_transport';
    }

    const conf = i <= 2 ? 0.88 : 0.72;
    return {
      merchant: cleaned,
      confidence: conf,
      category: cat,
      lineIndex: i,
    };
  }

  return { merchant: null, confidence: 0, category: 'cat_other', lineIndex: -1 };
}

/**
 * Generates structured OCR text blocks with bounding boxes for the visual overlay.
 */
export function generateOcrBlocks(
  text: string,
  totalResult: { amount: number | null; lineIndex: number; confidence: number },
  dateResult: { date: number | null; lineIndex: number; confidence: number },
  merchantResult: { merchant: string | null; lineIndex: number; confidence: number }
): OcrTextBlock[] {
  const lines = text.split('\n').filter((l) => l.trim().length > 0);
  const totalLines = Math.max(lines.length, 1);
  const blocks: OcrTextBlock[] = [];

  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    // Approximate vertical percentage
    const yPercent = Math.min(Math.round((index / totalLines) * 92) + 4, 94);
    const heightPercent = Math.max(Math.round(80 / totalLines), 4);

    let type: OcrTextBlock['type'] = 'other';
    let confidence = 0.5;

    if (index === merchantResult.lineIndex && merchantResult.merchant) {
      type = 'merchant';
      confidence = merchantResult.confidence;
    } else if (index === dateResult.lineIndex && dateResult.date) {
      type = 'date';
      confidence = dateResult.confidence;
    } else if (index === totalResult.lineIndex && totalResult.amount !== null) {
      type = 'amount';
      confidence = totalResult.confidence;
    } else if (/^(tax|cgst|sgst|vat|round\s*off)/i.test(trimmed)) {
      type = 'tax';
      confidence = 0.8;
    } else if (index < 3 && /invoice|bill|receipt/i.test(trimmed)) {
      type = 'header';
      confidence = 0.85;
    } else if (/\d+\.\d{2}/.test(trimmed) && index > 2 && index < totalLines - 2) {
      type = 'item';
      confidence = 0.75;
    }

    const boundingBox: BoundingBox = {
      x: type === 'amount' ? 12 : type === 'merchant' ? 10 : 8,
      y: yPercent,
      width: type === 'amount' ? 76 : type === 'merchant' ? 80 : 84,
      height: heightPercent,
    };

    blocks.push({
      id: `block-${index}-${type}`,
      text: trimmed,
      type,
      confidence,
      boundingBox,
      lineNumber: index + 1,
    });
  });

  return blocks;
}

/**
 * Main public extractor function:
 * Accepts raw OCR text dump and returns structured result with confidence metrics and blocks.
 */
export function extractFromOcr(rawText: string): OcrResult {
  if (!rawText || !rawText.trim()) {
    return {
      amount: null,
      date: null,
      merchant: null,
      confidence: {
        amount: 0,
        date: 0,
        merchant: 0,
      },
      rawText: '',
      suggestedCategory: 'cat_other',
      blocks: [],
    };
  }

  const cleanedText = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  const totalRes = extractTotal(cleanedText);
  const dateRes = extractDate(cleanedText);
  const merchantRes = extractMerchant(cleanedText);

  const confidence: OcrConfidence = {
    amount: totalRes.confidence,
    date: dateRes.confidence,
    merchant: merchantRes.confidence,
  };

  const blocks = generateOcrBlocks(cleanedText, totalRes, dateRes, merchantRes);

  return {
    amount: totalRes.amount,
    date: dateRes.date,
    merchant: merchantRes.merchant,
    confidence,
    rawText: cleanedText,
    suggestedCategory: merchantRes.category,
    blocks,
  };
}
