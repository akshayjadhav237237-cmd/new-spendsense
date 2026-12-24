/**
 * SpendSense v2 - Recurring Catch-up Engine
 * Calculates all missed occurrences during multi-day absence (e.g. 14 days)
 * across daily, weekly, monthly, and yearly rules.
 * Strictly idempotent: subsequent invocations add zero duplicate records.
 */

import { getDaysInMonth, isLeapYear } from '../../core/formatters/dateFormatter';
import { getNextMonthlyOccurrence } from './monthEndRules';
import type { RecurringRule, MissedOccurrence, CatchUpResult, RecurringFrequency } from './types';

/**
 * Calculates the next due date for a single step according to the given frequency and anchor day.
 */
export function stepNextDueDate(
  currentDueDate: number,
  frequency: RecurringFrequency,
  anchorDayOfMonth?: number
): number {
  const date = new Date(currentDueDate);

  switch (frequency) {
    case 'daily': {
      date.setDate(date.getDate() + 1);
      return date.getTime();
    }
    case 'weekly': {
      date.setDate(date.getDate() + 7);
      return date.getTime();
    }
    case 'monthly': {
      const anchor = anchorDayOfMonth ?? date.getDate();
      return getNextMonthlyOccurrence(currentDueDate, anchor);
    }
    case 'yearly': {
      const curYear = date.getFullYear();
      const nextYear = curYear + 1;
      const month = date.getMonth();
      const day = date.getDate();

      // Handle leap year Feb 29 rollover
      let nextDay = day;
      if (month === 1 && day === 29) {
        nextDay = isLeapYear(nextYear) ? 29 : 28;
      } else {
        nextDay = Math.min(day, getDaysInMonth(nextYear, month));
      }

      const nextDate = new Date(
        nextYear,
        month,
        nextDay,
        date.getHours(),
        date.getMinutes(),
        date.getSeconds(),
        date.getMilliseconds()
      );
      return nextDate.getTime();
    }
    default:
      date.setDate(date.getDate() + 1);
      return date.getTime();
  }
}

/**
 * Finds all missed occurrences for a recurring rule up to the given reference timestamp.
 * Returns an array of missed timestamps, and the final next_due_date (> referenceTimestamp).
 */
export function calculateMissedOccurrences(
  rule: RecurringRule,
  referenceTimestamp: number = Date.now()
): { missedDates: number[]; nextDueDate: number } {
  if (rule.is_active !== 1) {
    return { missedDates: [], nextDueDate: rule.next_due_date };
  }

  // If the next due date is in the future, nothing is missed
  if (rule.next_due_date > referenceTimestamp) {
    return { missedDates: [], nextDueDate: rule.next_due_date };
  }

  const startDate = new Date(rule.start_date || rule.next_due_date);
  const anchorDay = startDate.getDate();

  const missedDates: number[] = [];
  let runner = rule.next_due_date;

  // Maximum loop guard to prevent infinite loops (up to 500 occurrences)
  const MAX_CATCHUP_ITEMS = 500;
  let count = 0;

  while (runner <= referenceTimestamp && count < MAX_CATCHUP_ITEMS) {
    missedDates.push(runner);
    runner = stepNextDueDate(runner, rule.frequency, anchorDay);
    count++;
  }

  return {
    missedDates,
    nextDueDate: runner,
  };
}

/**
 * Pure Catch-up Runner for an array of recurring rules.
 * Computes all missed occurrences and returns updated rules with advanced next_due_dates.
 * Calling this runner twice in a row with the same referenceTimestamp will produce 0 occurrences on the second call.
 */
export function runRecurringCatchUp(
  rules: RecurringRule[],
  referenceTimestamp: number = Date.now()
): {
  result: CatchUpResult;
  updatedRules: RecurringRule[];
} {
  const occurrences: MissedOccurrence[] = [];
  const updatedNextDueDates: Record<string, number> = {};
  const updatedRules: RecurringRule[] = [];
  let processedRulesCount = 0;

  for (const rule of rules) {
    if (rule.is_active !== 1 || rule.next_due_date > referenceTimestamp) {
      updatedRules.push({ ...rule });
      continue;
    }

    const { missedDates, nextDueDate } = calculateMissedOccurrences(rule, referenceTimestamp);

    if (missedDates.length > 0) {
      processedRulesCount++;
      for (const due of missedDates) {
        occurrences.push({
          ruleId: rule.id,
          dueDate: due,
          amount: rule.amount,
          accountId: rule.account_id,
          categoryId: rule.category_id,
          note: rule.note ? `[Recurring] ${rule.note}` : '[Recurring] Scheduled transaction',
        });
      }
    }

    updatedNextDueDates[rule.id] = nextDueDate;
    updatedRules.push({
      ...rule,
      next_due_date: nextDueDate,
    });
  }

  return {
    result: {
      processedRulesCount,
      missedOccurrencesCreated: occurrences.length,
      occurrences,
      updatedNextDueDates,
    },
    updatedRules,
  };
}

// Count every remaining occurrence in local calendar time, including DST changes.
export function pendingRecurringTotal(
  rules: Array<Omit<RecurringRule, 'start_date'>>,
  now: number,
  end: number
): number {
  let total = 0;
  for (const rule of rules) {
    if (!rule.is_active) continue;
    const dates = calculateMissedOccurrences({ ...rule, start_date: rule.next_due_date }, end).missedDates;
    total += dates.filter((date) => date >= now).length * Math.round(rule.amount * 100);
  }
  return total / 100;
}
