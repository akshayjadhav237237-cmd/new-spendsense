/**
 * SpendSense v2 - Recurring Transactions Repository
 */

import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { getDb, saveStoreIfWeb } from '../connection';
import type {
  RecurringTransaction,
  CreateRecurringInput,
  UpdateRecurringInput,
} from '../types';
import { generateId, toSqliteBool } from '../utils';

export const recurringRepo = {
  async getActive(db?: SQLiteDBConnection): Promise<RecurringTransaction[]> {
    const conn = db || (await getDb());
    const res = await conn.query(
      'SELECT * FROM recurring WHERE is_active = 1 ORDER BY next_due_date ASC;'
    );
    return (res.values || []) as RecurringTransaction[];
  },

  async getDue(beforeTimestamp?: number, db?: SQLiteDBConnection): Promise<RecurringTransaction[]> {
    const conn = db || (await getDb());
    const limitTimestamp = beforeTimestamp ?? Date.now();
    const res = await conn.query(
      'SELECT * FROM recurring WHERE is_active = 1 AND next_due_date <= ? ORDER BY next_due_date ASC;',
      [limitTimestamp]
    );
    return (res.values || []) as RecurringTransaction[];
  },

  async getById(id: string, db?: SQLiteDBConnection): Promise<RecurringTransaction | null> {
    const conn = db || (await getDb());
    const res = await conn.query('SELECT * FROM recurring WHERE id = ?;', [id]);
    if (res.values && res.values.length > 0) {
      return res.values[0] as RecurringTransaction;
    }
    return null;
  },

  async create(
    input: CreateRecurringInput,
    db?: SQLiteDBConnection
  ): Promise<RecurringTransaction> {
    const conn = db || (await getDb());
    const now = Date.now();
    const id = input.id || generateId('rec');

    const item: RecurringTransaction = {
      id,
      account_id: input.account_id,
      category_id: input.category_id,
      amount: input.amount,
      frequency: input.frequency,
      next_due_date: input.next_due_date,
      is_active: input.is_active !== undefined ? toSqliteBool(input.is_active) : 1,
      note: input.note ?? null,
      created_at: input.created_at || now,
    };

    await conn.run(
      `INSERT INTO recurring (id, account_id, category_id, amount, frequency, next_due_date, is_active, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        item.id,
        item.account_id,
        item.category_id,
        item.amount,
        item.frequency,
        item.next_due_date,
        item.is_active,
        item.note,
        item.created_at,
      ]
    );

    if (!db) await saveStoreIfWeb();
    return item;
  },

  async update(
    input: UpdateRecurringInput,
    db?: SQLiteDBConnection
  ): Promise<RecurringTransaction> {
    const conn = db || (await getDb());
    const existing = await this.getById(input.id, conn);
    if (!existing) {
      throw new Error(`Recurring transaction with id ${input.id} not found`);
    }

    const updated: RecurringTransaction = {
      ...existing,
      account_id: input.account_id ?? existing.account_id,
      category_id: input.category_id ?? existing.category_id,
      amount: input.amount !== undefined ? input.amount : existing.amount,
      frequency: input.frequency ?? existing.frequency,
      next_due_date: input.next_due_date ?? existing.next_due_date,
      is_active:
        input.is_active !== undefined ? toSqliteBool(input.is_active) : existing.is_active,
      note: input.note !== undefined ? input.note : existing.note,
    };

    await conn.run(
      `UPDATE recurring
       SET account_id = ?, category_id = ?, amount = ?, frequency = ?, next_due_date = ?, is_active = ?, note = ?
       WHERE id = ?;`,
      [
        updated.account_id,
        updated.category_id,
        updated.amount,
        updated.frequency,
        updated.next_due_date,
        updated.is_active,
        updated.note,
        updated.id,
      ]
    );

    if (!db) await saveStoreIfWeb();
    return updated;
  },

  async delete(id: string, db?: SQLiteDBConnection): Promise<void> {
    const conn = db || (await getDb());
    await conn.run('DELETE FROM recurring WHERE id = ?;', [id]);
    if (!db) await saveStoreIfWeb();
  },
};
