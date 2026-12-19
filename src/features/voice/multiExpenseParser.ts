/**
 * Splits one spoken sentence that lists several expenses into separate ones,
 * e.g. "50 chai, 20 auto and 300 books" or "chai 50 auto 20 books 300".
 */
import { parseVoiceExpense } from './voiceParser';
import type { ParsedVoiceExpense } from './types';

const SCALE_BEFORE_AND = /^(hundred|thousand|lakh|lakhs|lac|crore|sau|so|hazaar|hazar|hajar)$/i;
const NUMBER_WORD =
  /^(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|ek|do|teen|char|chaar|paanch|panch|chhe|saat|aath|nau|das|bees|tees|chalis|pachas|pachaas)$/i;

/** Breaks on commas, semicolons, full stops, new lines, "then", "phir", "also", "plus". */
function splitOnSeparators(text: string): string[] {
  return text
    .split(/\s*(?:[,;\n]|\.(?!\d)|\bthen\b|\bphir\b|\balso\b|\bplus\b)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Splits on "and"/"aur" unless it joins a number ("two hundred and fifty"). */
function splitOnAnd(part: string): string[] {
  const words = part.split(/\s+/);
  const out: string[][] = [[]];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const isJoin = /^(and|aur|or|n|&)$/i.test(w);
    if (isJoin) {
      const prev = words[i - 1] || '';
      const next = words[i + 1] || '';
      const numberContinues = SCALE_BEFORE_AND.test(prev) && (NUMBER_WORD.test(next) || /^\d+$/.test(next));
      if (!numberContinues && out[out.length - 1].length > 0) {
        out.push([]);
        continue;
      }
    }
    out[out.length - 1].push(w);
  }
  return out.map((ws) => ws.join(' ').trim()).filter(Boolean);
}

/**
 * With no separators at all ("50 chai 20 auto 300 books"), cut wherever a
 * figure follows words, keeping the order the person used: amount-first or
 * item-first.
 */
function splitRun(part: string): string[] {
  const words = part.split(/\s+/).filter(Boolean);
  const isNum = (w: string) => /^₹?\d+(?:\.\d+)?$/.test(w);
  const numCount = words.filter(isNum).length;
  if (numCount < 2) return [part];

  const amountFirst = isNum(words[0]);
  const chunks: string[][] = [[]];
  let seenNum = false;
  let seenWord = false;
  for (const w of words) {
    const num = isNum(w);
    const cur = chunks[chunks.length - 1];
    if (amountFirst) {
      if (num && seenNum && seenWord) {
        chunks.push([w]);
        seenWord = false;
        continue;
      }
    } else if (!num && seenNum && seenWord) {
      chunks.push([w]);
      seenNum = false;
      seenWord = true;
      continue;
    }
    cur.push(w);
    if (num) seenNum = true;
    else seenWord = true;
  }
  return chunks.map((c) => c.join(' ')).filter(Boolean);
}

/**
 * Returns every expense found in the text. A single expense comes back as a
 * one-item list.
 */
export function parseMultipleVoiceExpenses(
  text: string,
  referenceDate: number = Date.now()
): ParsedVoiceExpense[] {
  const trimmed = (text || '').trim();
  if (!trimmed) return [];

  const pieces = splitOnSeparators(trimmed).flatMap(splitOnAnd).flatMap(splitRun);
  const parsed = pieces
    .map((p) => parseVoiceExpense(p, referenceDate))
    .filter((p) => p.amount !== null && p.amount > 0);

  // A lone number piece ("and 20") with no words belongs to nothing useful;
  // if splitting found fewer than two real items, treat it as one expense.
  if (parsed.length < 2) {
    const single = parseVoiceExpense(trimmed, referenceDate);
    return single.amount !== null && single.amount > 0 ? [single] : parsed;
  }
  return parsed;
}
