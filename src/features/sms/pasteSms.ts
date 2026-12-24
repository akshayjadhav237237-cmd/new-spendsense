import { parseSms } from './parser/smsParser';
import { hashSms } from './parser/hash';

export const MAX_PASTE_LENGTH = 2048;

export function parsePastedSms(text: string, now = Date.now()) {
  if (!text.trim() || text.length > MAX_PASTE_LENGTH) return null;
  const sender = 'Pasted';
  const parsed = parseSms({ sender, body: text, date: now });
  if (parsed.isIgnored || !Number.isFinite(parsed.amount) || parsed.amount <= 0) return null;
  // Two pastes of an undated alert must not become distinct just because the clock moved.
  const hash = hashSms(sender, text, 'manual');
  return { ...parsed, body: '', hash, id: hash };
}
