/**
 * SpendSense v2 - Recurring Expenses Engine
 * Automatically checks and processes due recurring transactions on startup/mount.
 * Idempotent, atomic transaction support with toast notifications.
 */

import { calculateMissedOccurrences, stepNextDueDate } from '../recurring/recurringCatchUp';
import {
  settingsRepo,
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

/**
 * Calculates the next due date based on frequency, advancing until next_due_date > now.
 * Handles month and year rollover correctly.
 */
export function calculateNextDueDate(
  currentDueDate: number,
  frequency: RecurringFrequency
): number {
  const anchor = new Date(currentDueDate).getDate();
  const now = Date.now();
  let next = currentDueDate;
  do {
    next = stepNextDueDate(next, frequency, anchor);
  } while (next <= now);
  return next;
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

  try {
    const result = await runInTransaction(async (txDb) => {
      const now = Date.now();
      const dueItems: RecurringTransaction[] = await recurringRepo.getDue(now, txDb);

      if (!dueItems || dueItems.length === 0) {
        return { processedCount: 0, processedItems: [], createdExpenses: [] };
      }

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

        let startDate = item.next_due_date;
        if (item.frequency === 'monthly') {
          // Keep the original day when February clamps a Jan 29/30/31 rule.
          const key = 'recurring_anchor_' + item.id;
          const saved = Number(await settingsRepo.get(key, txDb));
          const due = new Date(item.next_due_date);
          if (saved && Math.min(new Date(saved).getDate(),
              new Date(due.getFullYear(), due.getMonth() + 1, 0).getDate()) === due.getDate()) {
            startDate = saved;
          } else {
            await settingsRepo.set(key, String(startDate), txDb);
          }
        }
        const { missedDates, nextDueDate } = calculateMissedOccurrences(
          { ...item, start_date: startDate }, now
        );
        for (const due of missedDates) {
          const expense = await expensesRepo.create(
            {
              account_id: item.account_id,
              category_id: item.category_id,
              amount: item.amount,
              note: item.note ? `[Recurring] ${item.note}` : '[Recurring] Scheduled transaction',
              date: due,
              payment_mode: 'upi',
              is_recurring: true,
            },
            txDb
          );
          createdExpenses.push(expense);
          processedItems.push({
            id: item.id, name: itemName, amount: item.amount, frequency: item.frequency, expenseId: expense.id,
          });
        }
        await recurringRepo.update({ id: item.id, next_due_date: nextDueDate }, txDb);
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
      const names = Array.from(new Set(result.processedItems.map((i) => i.name))).join(', ');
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
