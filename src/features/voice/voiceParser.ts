/**
 * SpendSense v2 - Voice Parser
 * Offline natural-language expense parser for English, Hindi, and Hinglish spoken expressions.
 * Supports various word orders, Hindi/Hinglish number words, currency identifiers, and relative dates.
 */

export interface ParsedVoiceExpense {
  amount: number | null;
  description: string;
  date: number; // Unix timestamp in milliseconds
  raw: string;
  category?: string;
  categoryId?: string;
  paymentMode?: string;
  borrower?: string;
  payer?: string;
  type?: 'expense' | 'lend' | 'borrow';
}

// ---------------------------------------------------------------------------
// 1. Dictionaries & Mappings
// ---------------------------------------------------------------------------

/** Map Devanagari numerals to standard ASCII digits */
const DEVANAGARI_DIGIT_MAP: Record<string, string> = {
  '०': '0',
  '१': '1',
  '२': '2',
  '३': '3',
  '४': '4',
  '५': '5',
  '६': '6',
  '७': '7',
  '८': '8',
  '९': '9',
};

/** Number word mappings: single units, teens, tens, and Devanagari words */
const NUMBER_WORDS: Record<string, number> = {
  // English units & teens
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,

  // Hindi/Hinglish 1 - 10
  ek: 1,
  ik: 1,
  एक: 1,
  do: 2,
  doh: 2,
  दो: 2,
  teen: 3,
  tin: 3,
  तीन: 3,
  chaar: 4,
  char: 4,
  चार: 4,
  paanch: 5,
  panch: 5,
  पांच: 5,
  पाँच: 5,
  chhe: 6,
  che: 6,
  chheh: 6,
  chhah: 6,
  छह: 6,
  छः: 6,
  saat: 7,
  sat: 7,
  सात: 7,
  aath: 8,
  ath: 8,
  आठ: 8,
  nau: 9,
  no: 9,
  नौ: 9,
  das: 10,
  dus: 10,
  दस: 10,

  // Hindi/Hinglish 11 - 20
  gyarah: 11,
  gyara: 11,
  ग्यारह: 11,
  barah: 12,
  bara: 12,
  बारह: 12,
  terah: 13,
  tera: 13,
  तेरह: 13,
  chaudah: 14,
  chauda: 14,
  चौदह: 14,
  pandrah: 15,
  pandra: 15,
  पंद्रह: 15,
  solah: 16,
  sola: 16,
  सोलह: 16,
  satrah: 17,
  satra: 17,
  सत्रह: 17,
  atharah: 18,
  athara: 18,
  अठारह: 18,
  unnis: 19,
  unnees: 19,
  उन्नीस: 19,
  bees: 20,
  bis: 20,
  बीस: 20,

  // Hindi/Hinglish 21 - 30
  ikkees: 21,
  ikkis: 21,
  ikees: 21,
  इक्कीस: 21,
  baais: 22,
  bais: 22,
  बाईस: 22,
  teis: 23,
  tayis: 23,
  तेईस: 23,
  chaubees: 24,
  chaubis: 24,
  चौबीस: 24,
  pachis: 25,
  pachhees: 25,
  pacchees: 25,
  पच्चीस: 25,
  chhabis: 26,
  chhabees: 26,
  छब्बीस: 26,
  sattais: 27,
  sattayis: 27,
  सत्ताईस: 27,
  athaais: 28,
  athais: 28,
  अट्ठाईस: 28,
  untees: 29,
  untis: 29,
  उनतीस: 29,
  tees: 30,
  tis: 30,
  तीस: 30,

  // Hindi/Hinglish 31 - 40
  iktees: 31,
  iktis: 31,
  इकतीस: 31,
  battees: 32,
  battis: 32,
  बत्तीस: 32,
  tentees: 33,
  tentis: 33,
  तैंतीस: 33,
  chautees: 34,
  chautis: 34,
  चौंतीस: 34,
  paintees: 35,
  paintis: 35,
  पैंतीस: 35,
  chhatees: 36,
  chhattis: 36,
  chhatis: 36,
  छत्तीस: 36,
  saintees: 37,
  saintis: 37,
  सैंतीस: 37,
  adhtees: 38,
  arthees: 38,
  adhtis: 38,
  artis: 38,
  अड़तीस: 38,
  untalees: 39,
  untalis: 39,
  उनतालीस: 39,
  chalees: 40,
  chalis: 40,
  चालीस: 40,

  // Hindi/Hinglish 41 - 50
  iktalis: 41,
  ektalis: 41,
  इकतालीस: 41,
  bayalis: 42,
  bayalees: 42,
  बयालीस: 42,
  taintalis: 43,
  teintalis: 43,
  तैंतालीस: 43,
  chavalis: 44,
  chauvalis: 44,
  चवालीस: 44,
  paintalis: 45,
  paintalees: 45,
  पैंतालीस: 45,
  chhiyalis: 46,
  chhiyalees: 46,
  छियालीस: 46,
  saintalis: 47,
  saintalees: 47,
  सैंतालीस: 47,
  adhtalis: 48,
  arthalis: 48,
  अड़तालीस: 48,
  unchaas: 49,
  unchas: 49,
  उनचास: 49,
  pachaas: 50,
  pachas: 50,
  पचास: 50,

  // Tens 60 - 90
  saath: 60,
  sath: 60,
  साठ: 60,
  sattar: 70,
  सत्तर: 70,
  assi: 80,
  अस्सी: 80,
  nabbe: 90,
  nave: 90,
  nawwe: 90,
  नब्बे: 90,
};

/** Scale multipliers */
const SCALE_WORDS: Record<string, number> = {
  sau: 100,
  so: 100,
  hundred: 100,
  सौ: 100,

  hazaar: 1000,
  hazar: 1000,
  hajar: 1000,
  thousand: 1000,
  हज़ार: 1000,
  हजार: 1000,

  lakh: 100000,
  lac: 100000,
  laakh: 100000,
  लाख: 100000,

  crore: 10000000,
  kror: 10000000,
  करोड़: 10000000,
};

/** Compound expressions that can be directly mapped to numbers */
const COMPOUND_FRACTIONAL_REPLACEMENTS: [RegExp, string][] = [
  // Lakhs
  [/\b(dedh|derh)\s+(lakh|laakh)\b/gi, '150000'],
  [/\b(dhaai|dhai)\s+(lakh|laakh)\b/gi, '250000'],

  // Thousands
  [/\b(dedh|derh)\s+(hazaar|hazar|hajar)\b/gi, '1500'],
  [/\b(dhaai|dhai)\s+(hazaar|hazar|hajar)\b/gi, '2500'],
  [/\b(sava|sawa)\s+(hazaar|hazar|hajar)\b/gi, '1250'],
  [/\b(paune|pawne)\s+do\s+(hazaar|hazar)\b/gi, '1750'],
  [/\b(paune|pawne)\s+teen\s+(hazaar|hazar)\b/gi, '2750'],
  [/\b(saadhe|sadhe)\s+teen\s+(hazaar|hazar)\b/gi, '3500'],
  [/\b(saadhe|sadhe)\s+chaar\s+(hazaar|hazar)\b/gi, '4500'],
  [/\b(saadhe|sadhe)\s+paanch\s+(hazaar|hazar)\b/gi, '5500'],

  // Hundreds
  [/\b(dedh|derh)\s+(sau|so)\b/gi, '150'],
  [/\b(dhaai|dhai)\s+(sau|so)\b/gi, '250'],
  [/\b(sava|sawa)\s+(sau|so)\b/gi, '125'],
  [/\b(paune|pawne)\s+(sau|so)\b/gi, '75'],
  [/\b(paune|pawne)\s+do\s+(sau|so)\b/gi, '175'],
  [/\b(paune|pawne)\s+teen\s+(sau|so)\b/gi, '275'],
  [/\b(paune|pawne)\s+chaar\s+(sau|so)\b/gi, '375'],
  [/\b(paune|pawne)\s+paanch\s+(sau|so)\b/gi, '475'],
  [/\b(saadhe|sadhe)\s+teen\s+(sau|so)\b/gi, '350'],
  [/\b(saadhe|sadhe)\s+chaar\s+(sau|so)\b/gi, '450'],
  [/\b(saadhe|sadhe)\s+paanch\s+(sau|so)\b/gi, '550'],
  [/\b(saadhe|sadhe)\s+chhe\s+(sau|so)\b/gi, '650'],
  [/\b(saadhe|sadhe)\s+saat\s+(sau|so)\b/gi, '750'],
  [/\b(saadhe|sadhe)\s+aath\s+(sau|so)\b/gi, '850'],
  [/\b(saadhe|sadhe)\s+nau\s+(sau|so)\b/gi, '950'],

  // Devanagari compounds
  [/डेढ़\s+सौ/g, '150'],
  [/ढाई\s+सौ/g, '250'],
  [/डेढ़\s+(हज़ार|हजार)/g, '1500'],
  [/ढाई\s+(हज़ार|हजार)/g, '2500'],
];

/** Check if a token or word represents a currency identifier */
function isCurrencyToken(str: string): boolean {
  const clean = str.replace(/^[^\w₹\u0900-\u097F]+|[^\w₹\u0900-\u097F]+$/g, '');
  if (!clean) return false;
  if (clean === '₹' || clean === 'र' || clean === 'रू') return true;
  return /^(rupees?|rupaye|rupye|rupiya|rupiye|rupya|rs\.?|inr|bucks?|रुपये|रुपया|रुपयों|रुपयो)$/i.test(clean);
}

/** Category keywords mapping */
const CATEGORY_MAP: { id: string; name: string; keywords: string[] }[] = [
  {
    id: 'cat_coffee',
    name: 'Coffee',
    keywords: ['coffee', 'starbucks', 'cafe', 'espresso', 'cappuccino', 'ccd'],
  },
  {
    id: 'cat_food',
    name: 'Food',
    keywords: [
      'chai', 'tea', 'samosa', 'lunch', 'dinner', 'breakfast', 'food', 'snack', 'snacks',
      'dosa', 'pizza', 'burger', 'biryani', 'zomato', 'swiggy', 'restaurant',
      'mess', 'canteen', 'maggi', 'khana', 'nashta', 'sabzi', 'roti', 'sweets',
      'ice cream', 'cake', 'biscuit', 'panipuri', 'chaat', 'sandwich', 'drinks',
      'mcdonald', "mcdonald's", 'mcdonalds', 'kfc', 'subway', 'haldiram', 'dominos', 'pizza hut',
    ],
  },
  {
    id: 'cat_transport',
    name: 'Transport',
    keywords: [
      'auto', 'cab', 'uber', 'ola', 'rapido', 'taxi', 'metro', 'bus', 'train',
      'petrol', 'diesel', 'fuel', 'toll', 'parking', 'rikshaw', 'rickshaw',
      'bike', 'flight', 'railway',
    ],
  },
  {
    id: 'cat_shopping',
    name: 'Shopping',
    keywords: [
      'dmart', 'amazon', 'flipkart', 'myntra', 'clothes', 'shoes', 'shirt',
      'pants', 'jacket', 'mall', 'grocery', 'groceries', 'rashan', 'shopping',
      'jeans', 'tshirt',
    ],
  },
  {
    id: 'cat_study',
    name: 'Study',
    keywords: ['book', 'books', 'pen', 'notebook', 'stationery', 'course', 'xerox', 'print', 'printout', 'tuition', 'course fee', 'college fee', 'school fee'],
  },
  {
    id: 'cat_health',
    name: 'Health',
    keywords: ['medicine', 'doctor', 'pharmacy', 'tablet', 'clinic', 'hospital', 'test', 'med', 'medical', 'dentist'],
  },
  {
    id: 'cat_entertainment',
    name: 'Entertainment',
    keywords: ['movie', 'cinema', 'netflix', 'game', 'hotstar', 'spotify', 'concert', 'ticket', 'tickets'],
  },
  {
    id: 'cat_utilities',
    name: 'Utilities',
    keywords: ['electricity', 'bill', 'water', 'wifi', 'gas', 'cylinder', 'broadband', 'internet', 'power'],
  },
  {
    id: 'cat_rent',
    name: 'Rent',
    keywords: ['rent', 'room rent', 'flat rent', 'pg'],
  },
  {
    id: 'cat_gym',
    name: 'Gym',
    keywords: ['gym', 'protein', 'fitness', 'workout', 'creatine'],
  },
  {
    id: 'cat_recharge',
    name: 'Recharge',
    keywords: ['recharge', 'jio', 'airtel', 'vi', 'phone recharge', 'mobile recharge'],
  },
  {
    id: 'cat_lend',
    name: 'Lend',
    keywords: [
      'diya', 'diye', 'liye', 'liya', 'lent', 'borrowed', 'loan', 'udhar',
      'dost', 'friend', 'borrow', 'lending', 'repayment', 'wapas',
    ],
  },
];

/** Prepositions, fillers, and connective words to strip from description */
const FILLER_WORDS = new Set([
  'paid', 'pay', 'spent', 'spend', 'giving', 'gave', 'cost', 'costs',
  'for', 'on', 'at', 'in', 'to', 'of', 'worth', 'bought', 'buy', 'did',
  'via', 'through', 'using',
  'ka', 'ki', 'ke', 'liye', 'diye', 'diya', 'kharacha', 'kharch', 'lagaya',
  'bhare', 'bhara', 'pe', 'me', 'mein', 'ko', 'se', 'wala', 'wali', 'tha', 'thi', 'the',
  'around', 'about', 'approx', 'nearly', 'total',
]);

/**
 * Extract payment mode (upi / cash / card) and strip explicit payment-mode clauses
 * such as "via UPI", "by cash", "through GPay", or "credit card" from text.
 */
function extractPaymentMode(
  text: string
): { paymentMode?: string; cleanedText: string } {
  let cleaned = text;
  let paymentMode: string | undefined;

  const upiPattern =
    /\b(?:(?:via|by|through|using|with|on|in|from|se)\s+)?(upi|g\s*pay|google\s*pay|phone\s*pe|paytm|bhim)\b/i;
  const cardPrepositionPattern =
    /\b(?:via|by|through|using|with|on|from)\s+(?:a\s+)?((?:credit|debit)\s+card|card|visa|mastercard|rupay)\b/i;
  const explicitCardTypePattern = /\b(credit\s+card|debit\s+card|rupay)\b/i;
  const cashPrepositionPattern =
    /\b(?:via|by|through|using|with|in|on|from)\s+(cash|nakad)\b/i;
  const nakadPattern = /\b(nakad)\b/i;

  if (upiPattern.test(cleaned)) {
    paymentMode = 'upi';
    cleaned = cleaned.replace(upiPattern, ' ').replace(/\s+/g, ' ').trim();
  } else if (cardPrepositionPattern.test(cleaned)) {
    paymentMode = 'card';
    cleaned = cleaned.replace(cardPrepositionPattern, ' ').replace(/\s+/g, ' ').trim();
  } else if (explicitCardTypePattern.test(cleaned)) {
    paymentMode = 'card';
    cleaned = cleaned.replace(explicitCardTypePattern, ' ').replace(/\s+/g, ' ').trim();
  } else if (cashPrepositionPattern.test(cleaned)) {
    paymentMode = 'cash';
    cleaned = cleaned.replace(cashPrepositionPattern, ' ').replace(/\s+/g, ' ').trim();
  } else if (nakadPattern.test(cleaned)) {
    paymentMode = 'cash';
    cleaned = cleaned.replace(nakadPattern, ' ').replace(/\s+/g, ' ').trim();
  }

  return { paymentMode, cleanedText: cleaned };
}

// ---------------------------------------------------------------------------
// 2. Relative Date Parser
// ---------------------------------------------------------------------------

const WEEKDAYS: Record<string, number> = {
  sunday: 0,
  sun: 0,
  raviwar: 0,
  itwar: 0,
  monday: 1,
  mon: 1,
  somwar: 1,
  tuesday: 2,
  tue: 2,
  mangalwar: 2,
  wednesday: 3,
  wed: 3,
  budhwar: 3,
  thursday: 4,
  thu: 4,
  guruwar: 4,
  veerwar: 4,
  friday: 5,
  fri: 5,
  shukrawar: 5,
  saturday: 6,
  sat: 6,
  shaniwar: 6,
};

function extractRelativeDate(
  text: string,
  referenceDate: number
): { timestamp: number; cleanedText: string } {
  let cleaned = text;
  const ref = new Date(referenceDate);

  // Helper to adjust days
  const adjustDays = (days: number): number => {
    const d = new Date(ref);
    d.setDate(d.getDate() + days);
    return d.getTime();
  };

  // 1. Day before yesterday / Parso / Parson (-2 days)
  const parsoMatch = /\b(day\s+before\s+yesterday|parso|parson|kal\s+se\s+pehle)\b/i;
  if (parsoMatch.test(cleaned)) {
    return {
      timestamp: adjustDays(-2),
      cleanedText: cleaned.replace(parsoMatch, ' ').trim(),
    };
  }

  // 2. Narso / Tarso (-3 days)
  const tarsoMatch = /\b(narso|tarso)\b/i;
  if (tarsoMatch.test(cleaned)) {
    return {
      timestamp: adjustDays(-3),
      cleanedText: cleaned.replace(tarsoMatch, ' ').trim(),
    };
  }

  // 3. Yesterday / Kal (-1 day)
  const yesterdayMatch = /\b(yesterday\s+night|yesterday\s+evening|yesterday|beeta\s+kal|kal\s+raat|kal\s+ka|kal)\b/i;
  if (yesterdayMatch.test(cleaned)) {
    return {
      timestamp: adjustDays(-1),
      cleanedText: cleaned.replace(yesterdayMatch, ' ').trim(),
    };
  }

  // 4. Today / Aaj (0 days)
  const todayMatch = /\b(today|aaj\s+ka|aaj\s+raat|aaj)\b/i;
  if (todayMatch.test(cleaned)) {
    return {
      timestamp: adjustDays(0),
      cleanedText: cleaned.replace(todayMatch, ' ').trim(),
    };
  }

  // 5. N days ago / N din pehle
  const daysAgoMatch = /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|do|teen|chaar|paanch|chhe|saat)\s+(days?\s+ago|din\s+pehle)\b/i;
  const daMatch = cleaned.match(daysAgoMatch);
  if (daMatch) {
    const numWord = daMatch[1].toLowerCase();
    const count = NUMBER_WORDS[numWord] ?? parseInt(numWord, 10);
    if (!isNaN(count) && count > 0) {
      return {
        timestamp: adjustDays(-count),
        cleanedText: cleaned.replace(daysAgoMatch, ' ').trim(),
      };
    }
  }

  // 6. Last week / Pichle hafte (-7 days)
  const lastWeekMatch = /\b(last\s+week|pichle\s+hafte|pichla\s+hafta)\b/i;
  if (lastWeekMatch.test(cleaned)) {
    return {
      timestamp: adjustDays(-7),
      cleanedText: cleaned.replace(lastWeekMatch, ' ').trim(),
    };
  }

  // 7. Last <weekday> / Pichle <weekday>
  const lastWeekdayMatch = /\b(?:last|pichle|pichla)\s+(sunday|sun|raviwar|itwar|monday|mon|somwar|tuesday|tue|mangalwar|wednesday|wed|budhwar|thursday|thu|guruwar|veerwar|friday|fri|shukrawar|saturday|sat|shaniwar)\b/i;
  const lwMatch = cleaned.match(lastWeekdayMatch);
  if (lwMatch) {
    const targetDayName = lwMatch[1].toLowerCase();
    const targetDay = WEEKDAYS[targetDayName];
    if (targetDay !== undefined) {
      const currentDay = ref.getDay();
      let diff = (currentDay - targetDay + 7) % 7;
      if (diff === 0) diff = 7; // if today is Monday, 'last monday' was 7 days ago
      return {
        timestamp: adjustDays(-diff),
        cleanedText: cleaned.replace(lastWeekdayMatch, ' ').trim(),
      };
    }
  }

  // Default: no relative date found, return referenceDate (today)
  return {
    timestamp: referenceDate,
    cleanedText: cleaned,
  };
}

// ---------------------------------------------------------------------------
// 3. Multi-word Number Evaluator
// ---------------------------------------------------------------------------

function evaluateNumberTokens(tokens: string[]): number | null {
  if (tokens.length === 0) return null;

  // Single token that is purely numeric (e.g. "200" or "15.5")
  if (tokens.length === 1 && /^\d+(\.\d+)?$/.test(tokens[0])) {
    const val = parseFloat(tokens[0]);
    return isNaN(val) ? null : val;
  }

  let total = 0;
  let current = 0;
  let hasValidToken = false;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i].toLowerCase();

    // Ignore filler "and" inside numbers e.g. "one hundred and fifty"
    if (token === 'and' && current > 0) {
      continue;
    }

    // Direct digit token
    if (/^\d+(\.\d+)?$/.test(token)) {
      const num = parseFloat(token);
      hasValidToken = true;
      if (current === 0) {
        current = num;
      } else {
        total += current;
        current = num;
      }
      continue;
    }

    // Scale words (sau, hazaar, lakh, crore, etc.)
    if (SCALE_WORDS[token] !== undefined) {
      const scale = SCALE_WORDS[token];
      hasValidToken = true;
      if (scale === 100) {
        if (current === 0) current = 1;
        current = current * 100;
      } else {
        if (current === 0) current = 1;
        total += current * scale;
        current = 0;
      }
      continue;
    }

    // Additive number words (1 - 90)
    if (NUMBER_WORDS[token] !== undefined) {
      const val = NUMBER_WORDS[token];
      hasValidToken = true;
      current += val;
      continue;
    }

    // Unrecognized word inside candidate token list - cannot evaluate cleanly
    return null;
  }

  total += current;
  return hasValidToken ? total : null;
}

// ---------------------------------------------------------------------------
// 4. Main Parser Implementation
// ---------------------------------------------------------------------------

export function parseVoiceExpense(
  rawInput: string,
  referenceDate: number = Date.now()
): ParsedVoiceExpense {
  if (!rawInput || typeof rawInput !== 'string' || rawInput.trim().length === 0) {
    return {
      amount: null,
      description: '',
      date: referenceDate,
      raw: rawInput || '',
    };
  }

  const raw = rawInput.trim();

  // 1. Convert Devanagari numerals to standard digits
  let working = raw.replace(/[०-९]/g, (char) => DEVANAGARI_DIGIT_MAP[char] || char);

  // 2. Pre-process "5k" / "2.5k" -> "5000" / "2500"
  working = working.replace(/\b(\d+(?:\.\d+)?)\s*k\b/gi, (_, n) => {
    return String(Math.round(parseFloat(n) * 1000));
  });

  // 3. Normalize currency prefixes/suffixes and remove "/-"
  working = working.replace(/\/-(?=\s|$)/g, ' ');
  working = working.replace(/,/g, ''); // strip thousand separators like 1,000 -> 1000

  // 4. Replace compound fractional expressions (e.g. "dedh sau" -> "150", "dhaai hazaar" -> "2500")
  for (const [pattern, replacement] of COMPOUND_FRACTIONAL_REPLACEMENTS) {
    working = working.replace(pattern, ` ${replacement} `);
  }

  // 5. Extract relative date
  const { timestamp: parsedDate, cleanedText: textAfterDate } = extractRelativeDate(
    working,
    referenceDate
  );
  working = textAfterDate;

  // 5b. Extract payment mode (e.g. "via UPI", "by cash", "credit card")
  const { paymentMode: parsedPaymentMode, cleanedText: textAfterPayment } =
    extractPaymentMode(working);
  working = textAfterPayment;

  // 6. Normalize currency markers so numbers are separated: e.g. "₹500" -> "₹ 500", "500rs" -> "500 rs"
  working = working.replace(/₹\s*(\d+(?:\.\d+)?)/g, ' ₹ $1 ');
  working = working.replace(/(\d+(?:\.\d+)?)\s*₹/g, ' $1 ₹ ');
  working = working.replace(/\b(rs\.?|inr)\s*(\d+(?:\.\d+)?)/gi, ' $1 $2 ');
  working = working.replace(/(\d+(?:\.\d+)?)\s*(rs\.?|inr|rupees|rupaye|rupye|bucks?)\b/gi, ' $1 $2 ');

  // 7. Find and extract the amount
  // We tokenize into words, and search for the longest contiguous sequence of number-like tokens
  const words = working.split(/\s+/).filter(Boolean);
  let bestAmount: number | null = null;
  let bestSpan: [number, number] | null = null;

  // Helper: check if a single word is number-compatible
  const isNumberToken = (w: string): boolean => {
    const lw = w.toLowerCase();
    if (/^\d+(\.\d+)?$/.test(lw)) return true;
    if (NUMBER_WORDS[lw] !== undefined) return true;
    if (SCALE_WORDS[lw] !== undefined) return true;
    return false;
  };

  // Find candidate number spans (longest first)
  let i = 0;
  while (i < words.length) {
    if (isNumberToken(words[i])) {
      let j = i;
      while (
        j < words.length &&
        (isNumberToken(words[j]) || (words[j].toLowerCase() === 'and' && j + 1 < words.length && isNumberToken(words[j + 1])))
      ) {
        j++;
      }
      const candidateTokens = words.slice(i, j);
      const evaluated = evaluateNumberTokens(candidateTokens);
      if (evaluated !== null && evaluated > 0) {
        // If we haven't found an amount yet, or this span is adjacent to a currency marker, or larger
        const hasAdjacentCurrency =
          (i > 0 && isCurrencyToken(words[i - 1])) ||
          (j < words.length && isCurrencyToken(words[j]));

        if (bestAmount === null || hasAdjacentCurrency || evaluated > bestAmount) {
          bestAmount = evaluated;
          bestSpan = [i, j];
        }
      }
      i = j;
    } else {
      i++;
    }
  }

  // 8. Reconstruct description from words outside the best number span
  let remainingWords: string[] = [];
  if (bestSpan) {
    const [start, end] = bestSpan;
    remainingWords = [...words.slice(0, start), ...words.slice(end)];
  } else {
    // Check if there was any plain digit left anywhere
    const digitMatch = working.match(/\b\d+(\.\d+)?\b/);
    if (digitMatch) {
      bestAmount = parseFloat(digitMatch[0]);
      working = working.replace(digitMatch[0], ' ');
      remainingWords = working.split(/\s+/).filter(Boolean);
    } else {
      remainingWords = [...words];
    }
  }

  // 9. Remove currency identifiers and filler words from the description
  const cleanDescriptionTokens: string[] = [];
  for (const w of remainingWords) {
    const cleanWord = w.replace(/[.,!?;:()]/g, '').trim();
    if (!cleanWord) continue;

    if (isCurrencyToken(cleanWord)) continue;
    const lower = cleanWord.toLowerCase();
    if (FILLER_WORDS.has(lower)) continue;

    cleanDescriptionTokens.push(cleanWord);
  }

  let description = cleanDescriptionTokens.join(' ').trim();

  // If description is empty after removing amount and fillers, provide a friendly default
  if (!description) {
    description = bestAmount !== null ? 'Expense' : raw;
  }

  // 10. Infer category based on description and raw text
  const descLower = description.toLowerCase();
  const rawLower = raw.toLowerCase();
  let matchedCategoryName: string | undefined;
  let matchedCategoryId: string | undefined;
  for (const cat of CATEGORY_MAP) {
    if (cat.keywords.some((kw) => descLower.includes(kw) || rawLower.includes(kw))) {
      matchedCategoryName = cat.name;
      matchedCategoryId = cat.id;
      break;
    }
  }

  // 11. Detect lending / borrowing entities (borrower, payer, type)
  let borrower: string | undefined;
  let payer: string | undefined;
  let expenseType: 'expense' | 'lend' | 'borrow' = 'expense';

  // Hindi/Hinglish lending: "Dost ko 1000 diya", "Rahul ko 500 diye", "Priya ko 300 de diye"
  const hindiLendMatch =
    raw.match(/\b([A-Za-z\u0900-\u097F]+)\s+ko\s+.*?\b(?:diye|diya|de\s+diye|de\s+diya|bheje|bheja)\b/i) ||
    raw.match(/\b(?:diye|diya|de\s+diye)\s+([A-Za-z\u0900-\u097F]+)\s+ko\b/i);
  if (hindiLendMatch) {
    borrower = hindiLendMatch[1].trim();
    expenseType = 'lend';
  }

  // English lending: "Lent 500 to Priya", "Gave 500 to Rahul", "Paid 300 to Suresh"
  if (!borrower) {
    const engLendMatch =
      raw.match(/\b(?:lent|gave|given|give)\s+.*?\s+to\s+([A-Za-z]+)\b/i) ||
      raw.match(/\b([A-Za-z]+)\s+borrowed\s+/i);
    if (engLendMatch) {
      borrower = engLendMatch[1].trim();
      expenseType = 'lend';
    }
  }

  // Hindi/Hinglish borrowing: "Aman se 200 liye", "Ramesh se 500 liya", "Dost se 1000 udhar liye"
  const hindiBorrowMatch =
    raw.match(/\b([A-Za-z\u0900-\u097F]+)\s+se\s+.*?\b(?:liye|liya|le\s+liye|le\s+liya|udhar\s+liye|udhar\s+liya)\b/i);
  if (hindiBorrowMatch) {
    payer = hindiBorrowMatch[1].trim();
    expenseType = 'borrow';
  }

  // English borrowing: "Borrowed 300 from Amit", "Took 500 from Ramesh", "Received 1000 from Priya"
  if (!payer) {
    const engBorrowMatch = raw.match(/\b(?:borrowed|took|received|got)\s+.*?\s+from\s+([A-Za-z]+)\b/i);
    if (engBorrowMatch) {
      payer = engBorrowMatch[1].trim();
      expenseType = 'borrow';
    }
  }

  // If lending or borrowing is detected, categorize under Lend
  if (expenseType !== 'expense') {
    matchedCategoryName = 'Lend';
    matchedCategoryId = 'cat_lend';
  }

  return {
    amount: bestAmount,
    description,
    date: parsedDate,
    raw,
    category: matchedCategoryName,
    categoryId: matchedCategoryId,
    paymentMode: parsedPaymentMode,
    borrower,
    payer,
    type: expenseType,
  };
}
