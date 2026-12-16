/**
 * SpendSense v2 - Categorizer Engine
 * 
 * Provides:
 * - High-speed dictionary matching across 350+ Indian merchants & keywords.
 * - Learned merchant map integration with SQLite `merchant_map` table (frequency-weighted, recency-boosted).
 * - `suggestCategory(text: string)` returning top 3 candidates with confidence and reasons.
 * - `recordCategoryMapping(merchantToken: string, categoryId: string)` reinforcement.
 * - Management helpers: `getLearnedRules`, `updateLearnedRule`, `deleteLearnedRule`, `clearAllLearnedRules`.
 */

import { getDb, saveStoreIfWeb } from '@/db/connection';
import type { CategoryCandidate, LearnedRuleItem } from './types';
import { CATEGORY_MAP } from './types';
import { SORTED_DICTIONARY_ENTRIES } from './dictionary';

// In-memory fallback cache to ensure zero-failure operation across all environments
const inMemoryLearnedRules = new Map<string, { categoryId: string; hits: number; lastUsed: number }>();

// Cache SQLite accessibility to prevent noisy errors in environments without wasm
let isDbAccessible: boolean | null = null;

async function safeGetDb() {
  // In Node.js testing environments without browser DOM, use inMemoryLearnedRules
  if (typeof window === 'undefined') {
    return null;
  }
  if (isDbAccessible === false) return null;
  try {
    const conn = await getDb();
    isDbAccessible = true;
    return conn;
  } catch {
    isDbAccessible = false;
    return null;
  }
}

/**
 * Common noise words in Indian bank SMS, UPI handles, and payment receipts
 */
const NOISE_WORDS = new Set([
  'upi', 'pos', 'imps', 'neft', 'rtgs', 'txn', 'txnid', 'ref', 'rrn',
  'payment', 'paid', 'to', 'for', 'via', 'at', 'inr', 'rs', 'order',
  'bill', 'bank', 'pvt', 'ltd', 'private', 'limited', 'pay', 'vpa',
  'debit', 'debited', 'credit', 'credited', 'card', 'account', 'ac', 'no',
]);

/**
 * Format relative time for human-readable reasons
 */
function getRelativeTimeDesc(timestamp: number): string {
  const diffMs = Date.now() - timestamp;
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'yesterday';
  if (diffDays < 30) return `${diffDays}d ago`;
  const diffMonths = Math.floor(diffDays / 30);
  return `${diffMonths}mo ago`;
}

/**
 * Normalize and clean a merchant token or transaction string.
 * Strips VPA handles, transaction codes, numbers, and noise words.
 */
export function cleanMerchantToken(text: string): string {
  if (!text) return '';

  let cleaned = text.trim();

  // 1. Remove UPI handles (e.g. "@icici", "@okaxis", "@paytm")
  cleaned = cleaned.replace(/@[a-zA-Z0-9.-]+/g, ' ');

  // 2. Remove URLs or domains (e.g. "www.swiggy.com", "zomato.in")
  cleaned = cleaned.replace(/https?:\/\/\S+/g, ' ');
  cleaned = cleaned.replace(/\b[\w.-]+\.(com|in|co|org|net|app|io)\b/gi, ' ');

  // 3. Remove common banking transaction prefix markers
  cleaned = cleaned.replace(/^(upi|pos|imps|neft|rtgs|autopay|auto-debit|debit|nach)[-/: ]+/gi, ' ');
  cleaned = cleaned.replace(/\b(ref|rrn|txn|txnid|id|order|no)[:# -]*\w+/gi, ' ');

  // 4. Preserve brands like cult.fit
  cleaned = cleaned.replace(/cult\.fit/gi, '__CULTFIT__');
  cleaned = cleaned.replace(/[^\w\s-]/g, ' ');
  cleaned = cleaned.replace(/__CULTFIT__/g, 'cult.fit');

  // 5. Remove standalone digits and hex numbers
  cleaned = cleaned.replace(/\b\d+\b/g, ' ');
  cleaned = cleaned.replace(/\b[a-f0-9]{8,}\b/gi, ' ');

  // 6. Split words and filter noise
  const words = cleaned
    .toLowerCase()
    .split(/[\s-_]+/)
    .filter((w) => w.length > 1 && !NOISE_WORDS.has(w));

  if (words.length === 0) {
    return text.trim().toLowerCase();
  }

  const joined = words.join(' ');

  // Check if joined text contains a prominent merchant brand from dictionary (priority >= 10)
  for (const entry of SORTED_DICTIONARY_ENTRIES) {
    if (entry.priority && entry.priority >= 10) {
      const wordRegex = new RegExp(`(^|\\s)${entry.keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`, 'i');
      if (wordRegex.test(joined)) {
        return entry.keyword;
      }
    }
  }

  // Return the first 3 cleaned words if no prominent brand matched
  return words.slice(0, 3).join(' ');
}

/**
 * Standardizes a merchant token for storage and querying.
 */
export function normalizeMerchantToken(raw: string): string {
  if (!raw) return '';
  const cleaned = cleanMerchantToken(raw).toLowerCase().trim();
  return cleaned || raw.toLowerCase().trim();
}

/**
 * Ensures the `merchant_map` table exists in SQLite.
 */
async function ensureMerchantTable(): Promise<void> {
  const conn = await safeGetDb();
  if (!conn) return;

  try {
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS merchant_map (
        token TEXT PRIMARY KEY,
        category_id TEXT NOT NULL,
        hits INTEGER NOT NULL DEFAULT 1,
        last_used INTEGER NOT NULL
      );
    `);
  } catch {
    // Ignore error if database isn't ready
  }
}

/**
 * Query learned rules matching tokens in the text.
 */
async function queryLearnedRulesForText(
  rawText: string,
  cleanedText: string,
  tokens: string[]
): Promise<Array<{ token: string; categoryId: string; hits: number; lastUsed: number }>> {
  const matches: Array<{ token: string; categoryId: string; hits: number; lastUsed: number }> = [];
  const seenTokens = new Set<string>();

  // 1. Query in-memory rules first
  const checkMemory = (tokenKey: string) => {
    const mem = inMemoryLearnedRules.get(tokenKey);
    if (mem && !seenTokens.has(tokenKey)) {
      seenTokens.add(tokenKey);
      matches.push({ token: tokenKey, ...mem });
    }
  };

  const normRaw = normalizeMerchantToken(rawText);
  const normCleaned = normalizeMerchantToken(cleanedText);

  checkMemory(normRaw);
  checkMemory(normCleaned);
  checkMemory(rawText.toLowerCase().trim());
  checkMemory(cleanedText.toLowerCase().trim());
  for (const t of tokens) {
    checkMemory(normalizeMerchantToken(t));
    checkMemory(t);
  }

  // 2. Query SQLite DB if accessible
  const conn = await safeGetDb();
  if (conn) {
    try {
      await ensureMerchantTable();
      const candidates = Array.from(new Set([
        normRaw,
        normCleaned,
        rawText.toLowerCase().trim(),
        cleanedText.toLowerCase().trim(),
        ...tokens,
      ])).filter(Boolean);

      if (candidates.length > 0) {
        const placeholders = candidates.map(() => '?').join(',');
        const res = await conn.query(
          `SELECT token, category_id, hits, last_used FROM merchant_map WHERE token IN (${placeholders});`,
          candidates
        );

        if (res.values) {
          for (const row of res.values) {
            const t = row.token as string;
            if (!seenTokens.has(t)) {
              seenTokens.add(t);
              matches.push({
                token: t,
                categoryId: row.category_id as string,
                hits: Number(row.hits ?? 1),
                lastUsed: Number(row.last_used ?? Date.now()),
              });
            }
          }
        }
      }
    } catch {
      // Continue gracefully with in-memory rules
    }
  }

  return matches;
}

/**
 * Suggests top 3 categories for a given transaction text or merchant description.
 * Utilizes learned mappings (frequency-weighted + recency-boosted) and 350+ Indian dictionary entries.
 *
 * @param text Transaction note, merchant name, or SMS description
 * @returns Top 3 candidates sorted by confidence descending
 */
export async function suggestCategory(
  text: string
): Promise<Array<CategoryCandidate>> {
  if (!text || !text.trim()) {
    // Empty text fallback
    return [
      { categoryId: 'cat_food', confidence: 0.25, reason: 'Default fallback (frequent category)' },
      { categoryId: 'cat_other', confidence: 0.20, reason: 'Default fallback' },
      { categoryId: 'cat_shopping', confidence: 0.15, reason: 'Default fallback' },
    ];
  }

  const rawLower = text.toLowerCase().trim();
  const cleaned = cleanMerchantToken(text);
  const words = rawLower.split(/[\s-_.,/]+/).filter((w) => w.length > 1);

  // Map to store candidate scores keyed by categoryId
  const candidateScores = new Map<string, { confidence: number; reason: string; priority: number }>();

  const recordCandidate = (categoryId: string, confidence: number, reason: string, priority = 0) => {
    const existing = candidateScores.get(categoryId);
    if (!existing || confidence > existing.confidence) {
      candidateScores.set(categoryId, {
        confidence: Math.min(0.99, Number(confidence.toFixed(2))),
        reason,
        priority,
      });
    }
  };

  // ===================================================
  // 1. Check Learned Rules (Frequency-weighted & Recency-boosted)
  // ===================================================
  const learnedMatches = await queryLearnedRulesForText(rawLower, cleaned, words);

  for (const match of learnedMatches) {
    const baseScore = 0.90;
    // Frequency weight: logarithmic scaling up to +0.07 for multiple confirmations
    const freqBoost = Math.min(0.07, Math.log2(match.hits + 1) * 0.02);

    // Recency boost: positive for recent usage, slight decay for >90 days
    const daysSince = (Date.now() - match.lastUsed) / (1000 * 60 * 60 * 24);
    let recencyBoost = 0;
    if (daysSince <= 7) {
      recencyBoost = 0.05;
    } else if (daysSince <= 30) {
      recencyBoost = 0.03;
    } else if (daysSince <= 90) {
      recencyBoost = 0.01;
    } else {
      recencyBoost = -0.02;
    }

    const totalConfidence = Math.min(0.99, baseScore + freqBoost + recencyBoost);
    const timeAgo = getRelativeTimeDesc(match.lastUsed);
    const hitLabel = match.hits === 1 ? '1 time' : `${match.hits} times`;
    const reason = `Learned rule: "${match.token}" (${hitLabel}, ${timeAgo})`;

    recordCandidate(match.categoryId, totalConfidence, reason, 100 + match.hits);
  }

  // ===================================================
  // 2. Check Dictionary of 350+ Indian Merchants/Keywords
  // ===================================================
  for (const entry of SORTED_DICTIONARY_ENTRIES) {
    const kw = entry.keyword;

    // A. Exact match with cleaned or raw text
    if (cleaned === kw || rawLower === kw) {
      recordCandidate(
        entry.categoryId,
        0.95,
        `Direct merchant match: "${kw}"`,
        entry.priority ?? 10
      );
      continue;
    }

    // B. Word boundary regex match (e.g., "Swiggy order #123")
    const regex = new RegExp(`(^|[^a-z0-9])${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`, 'i');
    if (regex.test(rawLower)) {
      const conf = entry.priority && entry.priority >= 11 ? 0.93 : 0.89;
      recordCandidate(
        entry.categoryId,
        conf,
        `Matched keyword: "${kw}"`,
        entry.priority ?? 8
      );
      continue;
    }

    // C. Substring match for keywords with at least 4 characters
    if (kw.length >= 4 && rawLower.includes(kw)) {
      recordCandidate(
        entry.categoryId,
        0.78,
        `Keyword match: "${kw}"`,
        (entry.priority ?? 5) - 2
      );
    }
  }

  // ===================================================
  // 3. Fallbacks and Ranking
  // ===================================================
  const sortedCandidates = Array.from(candidateScores.entries())
    .map(([categoryId, data]) => ({
      categoryId,
      confidence: data.confidence,
      reason: data.reason,
      priority: data.priority,
    }))
    .sort((a, b) => {
      if (b.confidence !== a.confidence) return b.confidence - a.confidence;
      return b.priority - a.priority;
    });

  // Ensure we have at least 3 distinct candidates
  const fallbacks: Array<{ categoryId: string; confidence: number; reason: string }> = [
    { categoryId: 'cat_other', confidence: 0.20, reason: 'General fallback category' },
    { categoryId: 'cat_food', confidence: 0.15, reason: 'Frequent expense category' },
    { categoryId: 'cat_shopping', confidence: 0.12, reason: 'Common expense category' },
    { categoryId: 'cat_transport', confidence: 0.10, reason: 'Transit fallback category' },
  ];

  const result: CategoryCandidate[] = [];
  const usedCategories = new Set<string>();

  for (const cand of sortedCandidates) {
    if (!usedCategories.has(cand.categoryId)) {
      usedCategories.add(cand.categoryId);
      result.push({
        categoryId: cand.categoryId,
        confidence: cand.confidence,
        reason: cand.reason,
      });
      if (result.length === 3) break;
    }
  }

  if (result.length < 3) {
    for (const fb of fallbacks) {
      if (!usedCategories.has(fb.categoryId)) {
        usedCategories.add(fb.categoryId);
        result.push(fb);
        if (result.length === 3) break;
      }
    }
  }

  return result.slice(0, 3);
}

/**
 * Records a category mapping for a merchant token, incrementing hits and updating last_used.
 * Integrates with `merchant_map` table in SQLite and maintains in-memory sync.
 *
 * @param merchantToken The raw or cleaned merchant name/token
 * @param categoryId Target category ID (e.g. 'cat_food')
 */
export async function recordCategoryMapping(
  merchantToken: string,
  categoryId: string
): Promise<void> {
  const token = normalizeMerchantToken(merchantToken);
  if (!token) return;

  const now = Date.now();

  // 1. Update in-memory fallback
  const existingMem = inMemoryLearnedRules.get(token);
  const newHits = existingMem ? existingMem.hits + 1 : 1;
  inMemoryLearnedRules.set(token, {
    categoryId,
    hits: newHits,
    lastUsed: now,
  });

  // 2. Persist to SQLite if accessible
  const conn = await safeGetDb();
  if (conn) {
    try {
      await ensureMerchantTable();
      const res = await conn.query('SELECT hits FROM merchant_map WHERE token = ?;', [token]);

      if (res.values && res.values.length > 0) {
        const dbHits = Number(res.values[0].hits ?? 1) + 1;
        await conn.run(
          `UPDATE merchant_map SET category_id = ?, hits = ?, last_used = ? WHERE token = ?;`,
          [categoryId, dbHits, now, token]
        );
        inMemoryLearnedRules.set(token, { categoryId, hits: dbHits, lastUsed: now });
      } else {
        await conn.run(
          `INSERT INTO merchant_map (token, category_id, hits, last_used) VALUES (?, ?, ?, ?);`,
          [token, categoryId, 1, now]
        );
      }

      await saveStoreIfWeb();
    } catch {
      // Continue gracefully
    }
  }
}

/**
 * Retrieve all learned category rules from SQLite (and in-memory fallback).
 */
export async function getLearnedRules(): Promise<LearnedRuleItem[]> {
  const rulesMap = new Map<string, { categoryId: string; hits: number; lastUsed: number }>();

  // 1. Load from in-memory fallback
  for (const [token, data] of inMemoryLearnedRules.entries()) {
    rulesMap.set(token, { ...data });
  }

  // 2. Load from SQLite if accessible
  const conn = await safeGetDb();
  if (conn) {
    try {
      await ensureMerchantTable();
      const res = await conn.query('SELECT token, category_id, hits, last_used FROM merchant_map ORDER BY last_used DESC;');
      if (res.values) {
        for (const row of res.values) {
          rulesMap.set(row.token as string, {
            categoryId: row.category_id as string,
            hits: Number(row.hits ?? 1),
            lastUsed: Number(row.last_used ?? Date.now()),
          });
        }
      }
    } catch {
      // Continue with in-memory rules
    }
  }

  const items: LearnedRuleItem[] = [];
  for (const [token, data] of rulesMap.entries()) {
    const cat = CATEGORY_MAP[data.categoryId] || {
      id: data.categoryId,
      name: 'Other',
      icon: 'Coins',
    };

    items.push({
      token,
      categoryId: data.categoryId,
      categoryName: cat.name,
      categoryIcon: cat.icon,
      hits: data.hits,
      lastUsed: data.lastUsed,
    });
  }

  return items.sort((a, b) => b.lastUsed - a.lastUsed);
}

/**
 * Update the category for an existing learned rule.
 */
export async function updateLearnedRule(token: string, categoryId: string): Promise<void> {
  const normToken = normalizeMerchantToken(token);
  const now = Date.now();

  const mem = inMemoryLearnedRules.get(normToken);
  if (mem) {
    inMemoryLearnedRules.set(normToken, {
      ...mem,
      categoryId,
      lastUsed: now,
    });
  }

  const conn = await safeGetDb();
  if (conn) {
    try {
      await ensureMerchantTable();
      await conn.run(
        'UPDATE merchant_map SET category_id = ?, last_used = ? WHERE token = ?;',
        [categoryId, now, normToken]
      );
      await saveStoreIfWeb();
    } catch {
      // Continue gracefully
    }
  }
}

/**
 * Delete a learned rule.
 */
export async function deleteLearnedRule(token: string): Promise<void> {
  const normToken = normalizeMerchantToken(token);
  inMemoryLearnedRules.delete(normToken);

  const conn = await safeGetDb();
  if (conn) {
    try {
      await ensureMerchantTable();
      await conn.run('DELETE FROM merchant_map WHERE token = ?;', [normToken]);
      await saveStoreIfWeb();
    } catch {
      // Continue gracefully
    }
  }
}

/**
 * Clear all learned rules.
 */
export async function clearAllLearnedRules(): Promise<void> {
  inMemoryLearnedRules.clear();

  const conn = await safeGetDb();
  if (conn) {
    try {
      await ensureMerchantTable();
      await conn.run('DELETE FROM merchant_map;');
      await saveStoreIfWeb();
    } catch {
      // Continue gracefully
    }
  }
}
