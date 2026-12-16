/**
 * SpendSense v2 - Receipts Repository
 * Stores local file paths for receipts (never base64).
 */

import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { getDb, saveStoreIfWeb } from '../connection';
import type { Receipt, CreateReceiptInput } from '../types';
import { generateId } from '../utils';

export const receiptsRepo = {
  async getByExpenseId(expenseId: string, db?: SQLiteDBConnection): Promise<Receipt[]> {
    const conn = db || (await getDb());
    const res = await conn.query(
      'SELECT * FROM receipts WHERE expense_id = ? ORDER BY created_at ASC;',
      [expenseId]
    );
    return (res.values || []) as Receipt[];
  },

  async getById(id: string, db?: SQLiteDBConnection): Promise<Receipt | null> {
    const conn = db || (await getDb());
    const res = await conn.query('SELECT * FROM receipts WHERE id = ?;', [id]);
    if (res.values && res.values.length > 0) {
      return res.values[0] as Receipt;
    }
    return null;
  },

  async create(input: CreateReceiptInput, db?: SQLiteDBConnection): Promise<Receipt> {
    const conn = db || (await getDb());
    const now = Date.now();
    const id = input.id || generateId('rcpt');

    const receipt: Receipt = {
      id,
      expense_id: input.expense_id,
      file_path: input.file_path,
      mime_type: input.mime_type,
      file_size: input.file_size,
      created_at: input.created_at || now,
    };

    await conn.run(
      `INSERT INTO receipts (id, expense_id, file_path, mime_type, file_size, created_at)
       VALUES (?, ?, ?, ?, ?, ?);`,
      [
        receipt.id,
        receipt.expense_id,
        receipt.file_path,
        receipt.mime_type,
        receipt.file_size,
        receipt.created_at,
      ]
    );

    if (!db) await saveStoreIfWeb();
    return receipt;
  },

  async delete(id: string, db?: SQLiteDBConnection): Promise<void> {
    const conn = db || (await getDb());
    await conn.run('DELETE FROM receipts WHERE id = ?;', [id]);
    if (!db) await saveStoreIfWeb();
  },
};
