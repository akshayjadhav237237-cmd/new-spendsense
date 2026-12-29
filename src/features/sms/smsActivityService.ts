/**
 * Sovane - Atomic SMS activity actions (move, undo)
 *
 * Keeps `sms_inbox` linked to the exact expense, loan, or repayment it created
 * so moving an entry between Expenses and Lend never counts money twice.
 */

import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import type { LendingType, SmsInboxItem, SmsLinkedType } from '../../db/types';
import { SMS_PAYMENT_NOTE } from '../statement/ledgerCalculator';
import { foreignCurrencyOf } from './foreignCurrency';

const AUTO_SMS_EXPENSE_NOTE = /^(?:Auto-added SMS\b|Auto-added from SMS)/;
const MINUTE_MS = 60 * 1000;

/** A refusal the user can act on. Its message is shown as it is. */
export class SmsActionError extends Error {}

export type ResolvedLink =
  | { kind: 'linked'; type: SmsLinkedType; id: string }
  | { kind: 'legacy'; type: 'expense'; id: string }
  | { kind: 'ambiguous' }
  /** The app added something for this SMS, but it can't tell what. */
  | { kind: 'unknown' }
  | { kind: 'none' };

export interface SmsActivityDeps {
  smsInboxRepo: {
    getById(id: string, txDb?: SQLiteDBConnection): Promise<SmsInboxItem | null>;
    setLink(
      id: string,
      status: SmsInboxItem['status'],
      linkedType: SmsLinkedType | null,
      linkedId: string | null,
      txDb?: SQLiteDBConnection
    ): Promise<void>;
    findSameAmountExpenses(
      amount: number,
      from: number,
      to: number,
      txDb?: SQLiteDBConnection
    ): Promise<Array<{ id: string; date: number; note: string | null; is_recurring: number }>>;
  };
  expensesRepo: {
    create(
      input: {
        account_id: string;
        category_id: string;
        amount: number;
        note: string;
        date: number;
        payment_mode: string;
      },
      txDb?: SQLiteDBConnection
    ): Promise<{ id: string }>;
    delete(id: string, txDb?: SQLiteDBConnection): Promise<void>;
  };
  borrowersRepo: {
    getAll(txDb?: SQLiteDBConnection): Promise<Array<{ id: string; name: string }>>;
    create(input: { name: string }, txDb?: SQLiteDBConnection): Promise<{ id: string; name: string }>;
  };
  lendingsRepo: {
    create(
      input: {
        borrower_id: string;
        amount: number;
        type: LendingType;
        due_date?: number | null;
        note?: string | null;
        created_at?: number;
      },
      txDb?: SQLiteDBConnection
    ): Promise<{ id: string }>;
    getById(id: string, txDb?: SQLiteDBConnection): Promise<{ id: string; type: LendingType } | null>;
    delete(id: string, txDb?: SQLiteDBConnection): Promise<void>;
  };
  paymentsRepo: {
    getByLendingId(lendingId: string, txDb?: SQLiteDBConnection): Promise<Array<{ id: string }>>;
    create(
      input: { lending_id: string; amount: number; payment_date: number; note?: string | null },
      txDb?: SQLiteDBConnection
    ): Promise<{ id: string }>;
    delete(id: string, txDb?: SQLiteDBConnection): Promise<void>;
  };
  runInTransaction<T>(fn: (txDb: SQLiteDBConnection) => Promise<T>): Promise<T>;
  emitDataChange(
    event: 'expenses:changed' | 'accounts:changed' | 'lendings:changed' | 'payments:changed' | 'sms:changed'
  ): void;
}

function isSameLocalDay(a: number, b: number): boolean {
  return new Date(a).toDateString() === new Date(b).toDateString();
}

/**
 * Finds the ledger row linked to an SMS item.
 * Rows saved before links existed match only when amount, date, and the
 * "Auto-added SMS" note agree on exactly one expense. Otherwise asks the user.
 */
export async function resolveLinkedRecord(
  item: SmsInboxItem,
  deps: Pick<SmsActivityDeps, 'smsInboxRepo'>,
  txDb?: SQLiteDBConnection
): Promise<ResolvedLink> {
  if (item.linked_type && item.linked_id) {
    return { kind: 'linked', type: item.linked_type, id: item.linked_id };
  }
  if (item.status !== 'auto_added' && item.status !== 'approved') return { kind: 'none' };
  if (item.direction !== 'debit') return { kind: 'unknown' };
  const expenses = await deps.smsInboxRepo.findSameAmountExpenses(
    item.amount,
    item.parsed_at - 24 * 60 * MINUTE_MS,
    item.parsed_at + 24 * 60 * MINUTE_MS,
    txDb
  );
  const matches = expenses.filter((e) => {
    const note = e.note || '';
    if (!AUTO_SMS_EXPENSE_NOTE.test(note)) return false;
    return isSameLocalDay(e.date, item.parsed_at) || Math.abs(e.date - item.parsed_at) <= 2 * MINUTE_MS;
  });
  if (matches.length === 1) {
    return { kind: 'legacy', type: 'expense', id: matches[0].id };
  }
  return { kind: matches.length > 1 ? 'ambiguous' : 'unknown' };
}

async function deleteResolvedLink(
  link: ResolvedLink,
  deps: SmsActivityDeps,
  txDb: SQLiteDBConnection
): Promise<'expense' | 'lending' | 'payment' | null> {
  if (link.kind === 'none') return null;
  if (link.kind === 'ambiguous') {
    throw new SmsActionError('Two expenses match this SMS. Delete the wrong one in Expenses first.');
  }
  if (link.kind === 'unknown') {
    throw new SmsActionError('Sovane can\u2019t find what this SMS added. Change it in Expenses or Lend.');
  }
  if (link.type === 'expense') {
    await deps.expensesRepo.delete(link.id, txDb);
    return 'expense';
  }
  if (link.type === 'lending') {
    // Deleting a loan deletes its repayments too, and those are the user's own records.
    if ((await deps.paymentsRepo.getByLendingId(link.id, txDb)).length > 0) {
      throw new SmsActionError('This loan has repayments. Change it in Lend.');
    }
    await deps.lendingsRepo.delete(link.id, txDb);
    return 'lending';
  }
  if (link.type === 'payment') {
    await deps.paymentsRepo.delete(link.id, txDb);
    return 'payment';
  }
  return null;
}

function emitFor(
  deps: SmsActivityDeps,
  events: ReadonlySet<'expense' | 'lending' | 'payment' | 'borrower'>
): void {
  deps.emitDataChange('sms:changed');
  if (events.has('expense')) {
    deps.emitDataChange('expenses:changed');
    deps.emitDataChange('accounts:changed');
  }
  if (events.has('lending') || events.has('borrower')) deps.emitDataChange('lendings:changed');
  if (events.has('payment')) {
    deps.emitDataChange('payments:changed');
    deps.emitDataChange('lendings:changed');
  }
}

/** 45 dollars is not 45 rupees: a foreign payment needs the amount that was charged. */
function amountFor(item: SmsInboxItem, typed: number | undefined): number {
  if (typed !== undefined) return typed;
  if (foreignCurrencyOf(item)) throw new SmsActionError('Enter the amount you were charged first.');
  return item.amount;
}

function payeeOf(item: SmsInboxItem): string | null {
  return foreignCurrencyOf(item)?.payee ?? item.merchant;
}

export async function undoSmsEntry(smsId: string, deps: SmsActivityDeps): Promise<ResolvedLink> {
  const touched = new Set<'expense' | 'lending' | 'payment' | 'borrower'>();
  const link = await deps.runInTransaction(async (txDb) => {
    const item = await deps.smsInboxRepo.getById(smsId, txDb);
    if (!item) throw new SmsActionError('This SMS is no longer in the list.');
    const resolved = await resolveLinkedRecord(item, deps, txDb);
    const removed = await deleteResolvedLink(resolved, deps, txDb);
    if (removed) touched.add(removed);
    await deps.smsInboxRepo.setLink(smsId, 'pending', null, null, txDb);
    return resolved;
  });
  emitFor(deps, touched);
  return link;
}

export interface MoveToLendingInput {
  type: LendingType;
  borrowerId?: string;
  borrowerName?: string;
  /** Needed for a payment in another currency. */
  amount?: number;
  dueDate?: number | null;
  note?: string | null;
}

export async function moveSmsEntryToLending(
  smsId: string,
  input: MoveToLendingInput,
  deps: SmsActivityDeps
): Promise<{ lendingId: string; borrowerId: string }> {
  const touched = new Set<'expense' | 'lending' | 'payment' | 'borrower'>();
  const result = await deps.runInTransaction(async (txDb) => {
    const item = await deps.smsInboxRepo.getById(smsId, txDb);
    if (!item) throw new SmsActionError('This SMS is no longer in the list.');
    // Money that went out can't be borrowed, and money that came in can't be lent.
    if ((input.type === 'lent') !== (item.direction === 'debit')) {
      throw new SmsActionError(
        item.direction === 'debit' ? 'This money went out, so it can\u2019t be borrowed.' : 'This money came in, so it can\u2019t be lent.'
      );
    }
    const amount = amountFor(item, input.amount);

    let borrowerId = input.borrowerId?.trim() || '';
    if (!borrowerId) {
      const cleanName = (input.borrowerName || '').trim();
      if (!cleanName) throw new SmsActionError('Pick a person or enter a name.');
      const existing = (await deps.borrowersRepo.getAll(txDb)).find(
        (b) => b.name.trim().toLowerCase() === cleanName.toLowerCase()
      );
      if (existing) {
        borrowerId = existing.id;
      } else {
        const created = await deps.borrowersRepo.create({ name: cleanName }, txDb);
        borrowerId = created.id;
        touched.add('borrower');
      }
    }

    const resolved = await resolveLinkedRecord(item, deps, txDb);
    const removed = await deleteResolvedLink(resolved, deps, txDb);
    if (removed) touched.add(removed);

    const lending = await deps.lendingsRepo.create(
      {
        borrower_id: borrowerId,
        amount,
        type: input.type,
        due_date: input.dueDate ?? null,
        note: input.note ?? (payeeOf(item) ? `From SMS: ${payeeOf(item)}` : 'From SMS'),
        created_at: item.parsed_at,
      },
      txDb
    );
    touched.add('lending');
    await deps.smsInboxRepo.setLink(smsId, 'approved', 'lending', lending.id, txDb);
    return { lendingId: lending.id, borrowerId };
  });
  emitFor(deps, touched);
  return result;
}

export interface MoveToExpenseInput {
  accountId: string;
  categoryId: string;
  amount?: number;
  note?: string;
}

export async function moveSmsEntryToExpense(
  smsId: string,
  input: MoveToExpenseInput,
  deps: SmsActivityDeps
): Promise<{ expenseId: string }> {
  const touched = new Set<'expense' | 'lending' | 'payment' | 'borrower'>();
  const result = await deps.runInTransaction(async (txDb) => {
    const item = await deps.smsInboxRepo.getById(smsId, txDb);
    if (!item) throw new SmsActionError('This SMS is no longer in the list.');
    if (item.direction !== 'debit') throw new SmsActionError('Money you received isn\u2019t an expense.');
    const amount = amountFor(item, input.amount);

    const resolved = await resolveLinkedRecord(item, deps, txDb);
    const removed = await deleteResolvedLink(resolved, deps, txDb);
    if (removed) touched.add(removed);

    const expense = await deps.expensesRepo.create(
      {
        account_id: input.accountId,
        category_id: input.categoryId,
        amount,
        note: input.note ?? (payeeOf(item) ? `SMS: ${payeeOf(item)}` : 'Auto-parsed from SMS alert'),
        date: item.parsed_at,
        payment_mode: 'upi',
      },
      txDb
    );
    touched.add('expense');
    await deps.smsInboxRepo.setLink(smsId, 'approved', 'expense', expense.id, txDb);
    return { expenseId: expense.id };
  });
  emitFor(deps, touched);
  return result;
}

export async function moveSmsEntryToRepayment(
  smsId: string,
  lendingId: string,
  deps: SmsActivityDeps
): Promise<{ paymentId: string }> {
  const touched = new Set<'expense' | 'lending' | 'payment' | 'borrower'>();
  const result = await deps.runInTransaction(async (txDb) => {
    const item = await deps.smsInboxRepo.getById(smsId, txDb);
    if (!item) throw new SmsActionError('This SMS is no longer in the list.');
    const lending = await deps.lendingsRepo.getById(lendingId, txDb);
    if (!lending) throw new SmsActionError('That loan is no longer there.');
    // Money in pays back a loan you gave; money out pays back one you took.
    if ((lending.type === 'lent') !== (item.direction === 'credit')) {
      throw new SmsActionError('That loan goes the other way.');
    }
    const amount = amountFor(item, undefined);

    const resolved = await resolveLinkedRecord(item, deps, txDb);
    const removed = await deleteResolvedLink(resolved, deps, txDb);
    if (removed) touched.add(removed);

    const payment = await deps.paymentsRepo.create(
      {
        lending_id: lendingId,
        amount,
        payment_date: item.parsed_at,
        note: SMS_PAYMENT_NOTE,
      },
      txDb
    );
    touched.add('payment');
    await deps.smsInboxRepo.setLink(smsId, 'approved', 'payment', payment.id, txDb);
    return { paymentId: payment.id };
  });
  emitFor(deps, touched);
  return result;
}
