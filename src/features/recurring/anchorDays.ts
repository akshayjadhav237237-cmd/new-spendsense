/**
 * Remembers the day of month a rule was set for. A rule for the 31st moves to
 * 28 Feb, and without this it would stay on the 28th for good. Kept as one
 * setting (rule id -> day), only for days that some months don't have.
 */

import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { settingsRepo } from '../../db/repositories/settings';
import { getDaysInMonth } from '../../core/formatters/dateFormatter';

const KEY = 'recurring_anchor_days';

export type AnchorDays = Record<string, number>;

export async function loadAnchorDays(db?: SQLiteDBConnection): Promise<AnchorDays> {
  try {
    const parsed = JSON.parse((await settingsRepo.get(KEY, db)) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export async function saveAnchorDays(days: AnchorDays, db?: SQLiteDBConnection): Promise<void> {
  await settingsRepo.set(KEY, JSON.stringify(days), db);
}

/**
 * The day a rule should aim for. The remembered day only counts while the due
 * date sits on the last day of a shorter month, so a date the user picked wins.
 */
export function anchorDayFor(dueDate: number, remembered?: number): number {
  const due = new Date(dueDate);
  const day = due.getDate();
  const onLastDay = day === getDaysInMonth(due.getFullYear(), due.getMonth());
  return onLastDay && Number.isInteger(remembered) && remembered! > day && remembered! <= 31 ? remembered! : day;
}

/** Forgets the remembered day of a rule, after its date was changed or the rule was deleted. */
export async function forgetAnchorDay(ruleId: string, db?: SQLiteDBConnection): Promise<void> {
  const days = await loadAnchorDays(db);
  if (!(ruleId in days)) return;
  delete days[ruleId];
  await saveAnchorDays(days, db);
}
