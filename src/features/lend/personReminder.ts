/**
 * Reminders for a person, not a single loan.
 *
 * Someone who borrowed five times gets one message with the total they still
 * owe, in the tone the user picks. "Short" is just the total; "Detailed" adds
 * each open loan with its date, what it was for and what's been paid.
 */

import { formatINR } from '../../core/format/currency';
import type { LendingWithDetails } from '../../db/types';
import { isLendingSettled } from './types';

export type ReminderTone = 'gentle' | 'polite' | 'firm';
export type ReminderLength = 'short' | 'detailed';

export const REMINDER_TONES: Array<{ value: ReminderTone; label: string; hint: string }> = [
  { value: 'gentle', label: 'Reminder', hint: 'A friendly heads-up' },
  { value: 'polite', label: 'Ask when', hint: 'Politely asks when they can pay' },
  { value: 'firm', label: 'Firm', hint: 'Asks for the money back' },
];

export const REMINDER_LENGTHS: Array<{ value: ReminderLength; label: string }> = [
  { value: 'short', label: 'Short' },
  { value: 'detailed', label: 'Detailed' },
];

const PREFS_KEY = 'spendsense:reminder-style';
const MAX_ITEMS = 12;

export function loadReminderStyle(): { tone: ReminderTone; length: ReminderLength } {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      const tone = REMINDER_TONES.some((t) => t.value === p?.tone) ? p.tone : 'gentle';
      const length = p?.length === 'detailed' ? 'detailed' : 'short';
      return { tone, length };
    }
  } catch {
    // ignore
  }
  return { tone: 'gentle', length: 'short' };
}

export function saveReminderStyle(tone: ReminderTone, length: ReminderLength): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ tone, length }));
  } catch {
    // ignore
  }
}

export function remainingOf(l: LendingWithDetails): number {
  const r = l.remaining_amount !== undefined ? l.remaining_amount : l.amount || 0;
  return Math.max(0, r);
}

/** Open money-lent loans for one person, oldest first. */
export function openLentLoans(loans: LendingWithDetails[]): LendingWithDetails[] {
  return loans
    .filter((l) => l.type === 'lent' && !isLendingSettled(l) && remainingOf(l) > 0)
    .sort((a, b) => a.created_at - b.created_at);
}

function rupees(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  return formatINR(rounded, { showDecimals: !Number.isInteger(rounded) });
}

function shortDate(ts: number, now: Date): string {
  const d = new Date(ts);
  const opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };
  if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
  return d.toLocaleDateString('en-IN', opts);
}

function firstName(name?: string | null): string {
  return name?.trim().split(/\s+/)[0] || 'there';
}

function itemLine(l: LendingWithDetails, now: Date): string {
  const what = l.note?.trim();
  const paid = l.total_paid || 0;
  let line = `• ${shortDate(l.created_at, now)}: ${rupees(l.amount || 0)}`;
  if (what) line += ` for ${what}`;
  if (paid > 0) line += ` (${rupees(paid)} paid, ${rupees(remainingOf(l))} left)`;
  return line;
}

export function buildPersonReminder(
  name: string | null | undefined,
  loans: LendingWithDetails[],
  tone: ReminderTone,
  length: ReminderLength,
  now: Date = new Date()
): string {
  const open = openLentLoans(loans);
  const total = open.reduce((s, l) => s + remainingOf(l), 0);
  const who = firstName(name);
  const amount = rupees(total);
  const count = open.length;

  const opener = {
    gentle: `Hi ${who}, just a reminder that ${amount} is still pending from your side.`,
    polite: `Hello ${who}, hope you're doing well. ${amount} is still due from the money I lent you.`,
    firm: `Hi ${who}, ${amount} is still pending and it's been a while now.`,
  }[tone];

  const closer = {
    gentle: 'Send it whenever you can. Thanks.',
    polite: 'Could you let me know when you will be able to return it? Thank you.',
    firm: 'Please return it this week. I need it back.',
  }[tone];

  if (length === 'short' || count === 0) {
    return `${opener} ${closer}`;
  }

  const shown = open.slice(-MAX_ITEMS);
  const hidden = open.slice(0, open.length - shown.length);
  const lines: string[] = [];
  if (hidden.length > 0) {
    const hiddenTotal = hidden.reduce((s, l) => s + remainingOf(l), 0);
    lines.push(
      `• ${hidden.length} older ${hidden.length === 1 ? 'one' : 'ones'} before ${shortDate(shown[0].created_at, now)}: ${rupees(hiddenTotal)}`
    );
  }
  for (const l of shown) lines.push(itemLine(l, now));

  return [
    opener,
    '',
    count === 1 ? 'Details:' : `Here's the breakdown (${count}):`,
    ...lines,
    '',
    `Total pending: ${amount}`,
    '',
    closer,
  ].join('\n');
}
