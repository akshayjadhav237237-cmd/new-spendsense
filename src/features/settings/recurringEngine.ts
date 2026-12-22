/**
 * SpendSense v2 - Recurring Expenses Engine
 * Automatically checks and processes due recurring transactions on startup/mount.
 * Idempotent, atomic transaction support with toast notifications.
 */

import {
  recurringRepo,
  expensesRepo,
  categoriesRepo,
  runInTransaction,
  type RecurringTransaction,
  type RecurringFrequency,
  type Expense,
} from '../../db';
import { emitDataChange } from '../../core/data/dataEvents';
import { toast } from '../../ui/useToast';
import { logError } from '@/core/logging';
import {
  anchorDayFor,
  calculateMissedOccurrences,
  loadAnchorDays,
  nextDueDateAfter,
  saveAnchorDays,
} from '../recurring';

export interface ProcessedRecurringItem {
  id: string;
  name: string;
  amount: number;
  frequency: RecurringFrequency;
  expenseId: string;
}

export interface CheckAndProcessResult {
  processedCount: number;
  processedItems: ProcessedRecurringItem[];
  createdExpenses: Expense[];
}

/** The next due date after now. */
export function calculateNextDueDate(
  currentDueDate: number,
  frequency: RecurringFrequency
): number {
  return nextDueDateAfter(currentDueDate, frequency, Math.max(currentDueDate, Date.now()));
}

let isWatchingResume = false;

/** Android keeps the app alive for days, so rules are also checked each time it comes back to the front. */
function watchResume(): void {
  if (isWatchingResume || typeof document === 'undefined') return;
  isWatchingResume = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void checkAndProcessRecurring();
  });
}

/**
 * Concurrency guard to prevent parallel runs of the recurring engine.
 */
let isProcessingRecurring = false;

/**
 * Checks for due recurring transactions and creates corresponding expenses atomically.
 * Updates next_due_date so that subsequent checks are strictly idempotent.
 * Emits a user-facing toast notification when items are auto-added.
 */
export async function checkAndProcessRecurring(): Promise<CheckAndProcessResult> {
  if (isProcessingRecurring) {
    return { processedCount: 0, processedItems: [], createdExpenses: [] };
  }

  isProcessingRecurring = true;
  watchResume();

  try {
    // Most checks find nothing due; don't open a write transaction for those.
    if ((await recurringRepo.getDue(Date.now())).length === 0) {
      return { processedCount: 0, processedItems: [], createdExpenses: [] };
    }

    const result = await runInTransaction(async (txDb) => {
      const now = Date.now();
      const dueItems: RecurringTransaction[] = await recurringRepo.getDue(now, txDb);

      if (!dueItems || dueItems.length === 0) {
        return { processedCount: 0, processedItems: [], createdExpenses: [] };
      }

      const anchorDays = await loadAnchorDays(txDb);
      const createdExpenses: Expense[] = [];
      const processedItems: ProcessedRecurringItem[] = [];

      for (const item of dueItems) {
        // Double check active status
        if (item.is_active !== 1) continue;

        // Resolve item display label
        let itemName = item.note?.trim();
        if (!itemName) {
          try {
            const cat = await categoriesRepo.getById(item.category_id, txDb);
            itemName = cat?.name || 'Recurring Item';
          } catch {
            itemName = 'Recurring Item';
          }
        }

        // One expense for each period that came due, on the day it was due.
        const anchorDay = anchorDayFor(item.next_due_date, anchorDays[item.id]);
        const { missedDates, nextDueDate } = calculateMissedOccurrences(
          { ...item, start_date: item.next_due_date, anchor_day: anchorDay },
          now
        );

        for (const date of missedDates) {
          const expense = await expensesRepo.create(
            {
              account_id: item.account_id,
              category_id: item.category_id,
              amount: item.amount,
              note: item.note ? `[Recurring] ${item.note}` : '[Recurring] Scheduled transaction',
              date,
              payment_mode: 'upi',
              is_recurring: true,
            },
            txDb
          );
          createdExpenses.push(expense);
          processedItems.push({
            id: item.id,
            name: itemName,
            amount: item.amount,
            frequency: item.frequency,
            expenseId: expense.id,
          });
        }

        // Advancing the due date in the same transaction keeps a second check from adding anything.
        if (anchorDay > 28 && (item.frequency === 'monthly' || item.frequency === 'yearly')) {
          if (anchorDays[item.id] !== anchorDay) {
            anchorDays[item.id] = anchorDay;
            await saveAnchorDays(anchorDays, txDb);
          }
        }

        await recurringRepo.update(
          {
            id: item.id,
            next_due_date: nextDueDate,
          },
          txDb
        );
      }

      return {
        processedCount: createdExpenses.length,
        processedItems,
        createdExpenses,
      };
    });

    if (result.processedCount > 0) {
      // Notify application of database mutations
      emitDataChange('recurring:changed');
      emitDataChange('expenses:changed', result.createdExpenses);
      emitDataChange('accounts:changed');

      // Emit friendly toast notification
      const names = [...new Set(result.processedItems.map((i) => i.name))].join(', ');
      toast.success(
        `Auto-added ${result.processedCount} recurring expense${
          result.processedCount > 1 ? 's' : ''
        }: ${names}`,
        {
          title: 'Recurring',
          duration: 4000,
        }
      );
    }

    return result;
  } catch (err) {
    void logError('APP', err, { where: 'recurringEngine.checkAndProcessRecurring' });
    return { processedCount: 0, processedItems: [], createdExpenses: [] };
  } finally {
    isProcessingRecurring = false;
  }
}
