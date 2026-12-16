/**
 * SpendSense v2 - Merchant Normalization and Fuzzy Clustering
 */

// Common transaction and payment noise words to strip
const NOISE_WORDS = new Set([
  'pvt',
  'ltd',
  'private',
  'limited',
  'inc',
  'llc',
  'corp',
  'corporation',
  'co',
  'ab',
  'sa',
  'ag',
  'gmbh',
  'bv',
  'plc',
  'pty',
  'vpa',
  'upi',
  'billdesk',
  'razorpay',
  'paytm',
  'phonepe',
  'gpay',
  'autopay',
  'mandate',
  'emandate',
  'si',
  'pos',
  'india',
  'in',
  'com',
  'net',
  'org',
  'payment',
  'paid',
  'bill',
  'sub',
  'subscription',
  'recurring',
  'autodebit',
  'debit',
  'charge',
  'store',
  'app',
  'services',
  'service',
  'online',
]);

const STOP_WORDS = new Set(['to', 'for', 'at', 'by', 'of', 'and', 'the', 'a', 'an', '&']);

/**
 * Normalizes a raw merchant name into a clean, searchable identifier.
 */
export function normalizeMerchant(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';

  // 1. Lowercase and replace punctuation/symbols with spaces
  let text = raw
    .toLowerCase()
    .replace(/[._\-–—/\\+*#@!?,;:'"()[\]{}|<>~`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // 2. Split into tokens
  const tokens = text.split(' ').filter(Boolean);

  // 3. Filter noise and stop words
  const cleanTokens = tokens.filter(
    (tok) => !NOISE_WORDS.has(tok) && !STOP_WORDS.has(tok) && tok.length > 1
  );

  // Fallback if all tokens were filtered out (e.g. short name)
  if (cleanTokens.length === 0) {
    return tokens.join(' ') || raw.trim().toLowerCase();
  }

  return cleanTokens.join(' ');
}

/**
 * Extracts unique descriptive tokens from a merchant string.
 */
export function getMerchantTokens(raw: string): string[] {
  const normalized = normalizeMerchant(raw);
  if (!normalized) return [];
  return Array.from(new Set(normalized.split(' ').filter((t) => t.length > 1)));
}

/**
 * Computes the Levenshtein distance between two strings.
 */
export function levenshteinDistance(s1: string, s2: string): number {
  const m = s1.length;
  const n = s2.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));

  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1, // deletion
        dp[i][j - 1] + 1, // insertion
        dp[i - 1][j - 1] + cost // substitution
      );
    }
  }

  return dp[m][n];
}

/**
 * Computes string similarity between 0 (completely different) and 1 (identical).
 */
export function stringSimilarity(s1: string, s2: string): number {
  if (s1 === s2) return 1.0;
  if (!s1 || !s2) return 0.0;
  const maxLen = Math.max(s1.length, s2.length);
  if (maxLen === 0) return 1.0;
  const dist = levenshteinDistance(s1, s2);
  return Math.max(0, 1 - dist / maxLen);
}

/**
 * Computes Jaccard token overlap between two token arrays.
 */
export function tokenOverlap(tokens1: string[], tokens2: string[]): number {
  if (!tokens1.length || !tokens2.length) return 0;
  const set1 = new Set(tokens1);
  const set2 = new Set(tokens2);

  let intersection = 0;
  for (const t of set1) {
    if (set2.has(t)) intersection++;
  }

  const union = new Set([...set1, ...set2]).size;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Determines whether two merchant names are similar enough to belong to the same entity.
 */
export function isSimilarMerchant(
  name1: string,
  name2: string,
  threshold: number = 0.7
): boolean {
  if (!name1 || !name2) return false;

  const norm1 = normalizeMerchant(name1);
  const norm2 = normalizeMerchant(name2);

  // Exact match after normalization
  if (norm1 === norm2) return true;

  // Substring or prefix match with significant length
  if (
    (norm1.includes(norm2) && norm2.length >= 4) ||
    (norm2.includes(norm1) && norm1.length >= 4)
  ) {
    return true;
  }

  // Token overlap check (e.g. "disney hotstar" vs "hotstar")
  const tokens1 = getMerchantTokens(name1);
  const tokens2 = getMerchantTokens(name2);

  if (tokens1.length > 0 && tokens2.length > 0) {
    const overlap = tokenOverlap(tokens1, tokens2);
    // If they share the primary brand token (e.g. single unique token)
    const shared = tokens1.filter((t) => tokens2.includes(t));
    if (shared.some((t) => t.length >= 5)) {
      return true;
    }
    if (overlap >= threshold) {
      return true;
    }
  }

  // Levenshtein similarity on normalized string
  const sim = stringSimilarity(norm1, norm2);
  return sim >= threshold;
}
