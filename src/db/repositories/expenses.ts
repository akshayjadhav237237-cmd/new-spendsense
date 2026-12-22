/**
 * SpendSense v2 - Expenses Repository
 */

import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { getDb, saveStoreIfWeb } from '../connection';
import type {
  Expense,
  ExpenseWithDetails,
  CreateExpenseInput,
  UpdateExpenseInput,
  ExpenseFilters,
  MonthlyStats,
} from '../types';
import { generateId, toSqliteBool } from '../utils';
import { roundMoney } from '../../core/format/currency';
import { rescaleSplit, removeSplit } from './splits';

/** What an expense `e` cost the user: their share when it's split, else all of it. Same rule as spentAmount(). */
const SPENT_SQL = `COALESCE(
  (SELECT CASE WHEN ss.share >= 0 AND ss.share <= e.amount THEN ss.share ELSE e.amount END
     FROM split_shares ss JOIN split_groups sg ON ss.group_id = sg.id
    WHERE sg.expense_id = e.id AND ss.borrower_id = 'user' LIMIT 1),
  e.amount)`;

export const expensesRepo = {
  async getAll(
    filters?: ExpenseFilters,
    db?: SQLiteDBConnection
  ): Promise<ExpenseWithDetails[]> {
    const conn = db || (await getDb());

    let sql = `
      SELECT e.*,
             c.name as category_name, c.icon as category_icon, c.color as category_color, c.type as category_type,
             a.name as account_name, a.type as account_type,
             (SELECT COUNT(*) FROM receipts r WHERE r.expense_id = e.id) as receipt_count,
             (SELECT COUNT(*) FROM split_groups sg WHERE sg.expense_id = e.id) as split_count,
             (SELECT ss.share FROM split_shares ss JOIN split_groups sg2 ON ss.group_id = sg2.id
               WHERE sg2.expense_id = e.id AND ss.borrower_id = 'user' LIMIT 1) as my_share
      FROM expenses e
      LEFT JOIN categories c ON e.category_id = c.id
      LEFT JOIN accounts a ON e.account_id = a.id
      WHERE 1=1
    `;
    const params: any[] = [];

    if (filters?.startDate !== undefined) {
      sql += ' AND e.date >= ?';
      params.push(filters.startDate);
    }
    if (filters?.endDate !== undefined) {
      sql += ' AND e.date <= ?';
      params.push(filters.endDate);
    }
    if (filters?.categoryId) {
      sql += ' AND e.category_id = ?';
      params.push(filters.categoryId);
    }
    if (filters?.accountId) {
      sql += ' AND e.account_id = ?';
      params.push(filters.accountId);
    }
    if (filters?.paymentMode) {
      sql += ' AND e.payment_mode = ?';
      params.push(filters.paymentMode);
    }
    if (filters?.isRecurring !== undefined) {
      sql += ' AND e.is_recurring = ?';
      params.push(toSqliteBool(filters.isRecurring));
    }
    if (filters?.query) {
      sql += ' AND (e.note LIKE ? OR c.name LIKE ?)';
      params.push(`%${filters.query}%`, `%${filters.query}%`);
    }

    sql += ' ORDER BY e.date DESC, e.created_at DESC';

    if (filters?.limit !== undefined) {
      sql += ' LIMIT ?';
      params.push(filters.limit);
      if (filters?.offset !== undefined) {
        sql += ' OFFSET ?';
        params.push(filters.offset);
      }
    }

    const res = await conn.query(sql, params);
    return (res.values || []) as ExpenseWithDetails[];
  },

  async getById(id: string, db?: SQLiteDBConnection): Promise<Expense | null> {
    const conn = db || (await getDb());
    const res = await conn.query('SELECT * FROM expenses WHERE id = ?;', [id]);
    if (res.values && res.values.length > 0) {
      return res.values[0] as Expense;
    }
    return null;
  },

  async create(input: CreateExpenseInput, db?: SQLiteDBConnection): Promise<Expense> {
    const conn = db || (await getDb());
    const now = Date.now();
    const id = input.id || generateId('exp');

    if (input.amount <= 0) {
      throw new Error(`Expense amount must be greater than zero, received: ${input.amount}`);
    }

    const expense: Expense = {
      id,
      account_id: input.account_id,
      category_id: input.category_id,
      amount: input.amount,
      note: input.note ?? null,
      date: input.date ?? now,
      payment_mode: input.payment_mode || 'upi',
      is_recurring: toSqliteBool(input.is_recurring),
      created_at: input.created_at || now,
      updated_at: input.updated_at || now,
    };

    await conn.run(
      `INSERT INTO expenses (id, account_id, category_id, amount, note, date, payment_mode, is_recurring, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        expense.id,
        expense.account_id,
        expense.category_id,
        expense.amount,
        expense.note,
        expense.date,
        expense.payment_mode,
        expense.is_recurring,
        expense.created_at,
        expense.updated_at,
      ]
    );

    // Update account balance (deduct expense amount)
    await conn.run(
      'UPDATE accounts SET balance = balance - ?, updated_at = ? WHERE id = ?;',
      [expense.amount, now, expense.account_id]
    );

    if (!db) await saveStoreIfWeb();
    return expense;
  },

  async update(input: UpdateExpenseInput, db?: SQLiteDBConnection): Promise<Expense> {
    const conn = db || (await getDb());
    const existing = await this.getById(input.id, conn);
    if (!existing) {
      throw new Error(`Expense with id ${input.id} not found`);
    }

    const now = Date.now();
    const newAmount = input.amount !== undefined ? input.amount : existing.amount;
    if (newAmount <= 0) {
      throw new Error(`Expense amount must be greater than zero, received: ${newAmount}`);
    }
    const newAccountId = input.account_id ?? existing.account_id;

    // Adjust account balances if amount or account changed
    if (newAccountId === existing.account_id) {
      const diff = newAmount - existing.amount;
      if (diff !== 0) {
        await conn.run(
          'UPDATE accounts SET balance = balance - ?, updated_at = ? WHERE id = ?;',
          [diff, now, existing.account_id]
        );
      }
    } else {
      // Revert from old account, deduct from new account
      await conn.run(
        'UPDATE accounts SET balance = balance + ?, updated_at = ? WHERE id = ?;',
        [existing.amount, now, existing.account_id]
      );
      await conn.run(
        'UPDATE accounts SET balance = balance - ?, updated_at = ? WHERE id = ?;',
        [newAmount, now, newAccountId]
      );
    }

    const updated: Expense = {
      ...existing,
      account_id: newAccountId,
      category_id: input.category_id ?? existing.category_id,
      amount: newAmount,
      note: input.note !== undefined ? input.note : existing.note,
      date: input.date ?? existing.date,
      payment_mode: input.payment_mode ?? existing.payment_mode,
      is_recurring:
        input.is_recurring !== undefined
          ? toSqliteBool(input.is_recurring)
          : existing.is_recurring,
      updated_at: input.updated_at || now,
    };

    await conn.run(
      `UPDATE expenses
       SET account_id = ?, category_id = ?, amount = ?, note = ?, date = ?, payment_mode = ?, is_recurring = ?, updated_at = ?
       WHERE id = ?;`,
      [
        updated.account_id,
        updated.category_id,
        updated.amount,
        updated.note,
        updated.date,
        updated.payment_mode,
        updated.is_recurring,
        updated.updated_at,
        updated.id,
      ]
    );

    if (newAmount !== existing.amount) await rescaleSplit(updated.id, newAmount, conn);

    if (!db) await saveStoreIfWeb();
    return updated;
  },

  async delete(id: string, db?: SQLiteDBConnection): Promise<void> {
    const conn = db || (await getDb());
    const existing = await this.getById(id, conn);
    if (existing) {
      // Revert account balance
      await conn.run(
        'UPDATE accounts SET balance = balance + ?, updated_at = ? WHERE id = ?;',
        [existing.amount, Date.now(), existing.account_id]
      );
    }
    await removeSplit(id, conn);
    await conn.run('DELETE FROM expenses WHERE id = ?;', [id]);
    if (!db) await saveStoreIfWeb();
  },

  /** The user's own spending in a month (1-12), optionally only up to a day of it. */
  async getMonthlyStats(
    year: number,
    month: number,
    db?: SQLiteDBConnection,
    throughDay?: number
  ): Promise<MonthlyStats> {
    const conn = db || (await getDb());
    // month is 1-12
    const startDate = new Date(year, month - 1, 1, 0, 0, 0, 0).getTime();
    const daysInMonth = new Date(year, month, 0).getDate();
    const endDate = new Date(year, month - 1, Math.min(throughDay ?? daysInMonth, daysInMonth), 23, 59, 59, 999).getTime();

    // Overall total and count
    const totalRes = await conn.query(
      `SELECT COALESCE(SUM(${SPENT_SQL}), 0) as total, COUNT(*) as count
       FROM expenses e
       WHERE e.date >= ? AND e.date <= ?;`,
      [startDate, endDate]
    );

    const overallTotal = roundMoney(totalRes.values?.[0]?.total ?? 0);
    const overallCount = Number(totalRes.values?.[0]?.count ?? 0);

    // Group by category
    const catRes = await conn.query(
      `SELECT e.category_id as categoryId,
              COALESCE(c.name, 'Uncategorized') as categoryName,
              COALESCE(c.icon, 'Coins') as categoryIcon,
              COALESCE(c.color, 'oklch(0.65 0.02 260)') as categoryColor,
              COALESCE(SUM(${SPENT_SQL}), 0) as total,
              COUNT(e.id) as count
       FROM expenses e
       LEFT JOIN categories c ON e.category_id = c.id
       WHERE e.date >= ? AND e.date <= ?
       GROUP BY e.category_id, c.name, c.icon, c.color
       ORDER BY total DESC;`,
      [startDate, endDate]
    );

    const byCategory = (catRes.values || []).map((row: any) => ({
      categoryId: String(row.categoryId),
      categoryName: String(row.categoryName),
      categoryIcon: String(row.categoryIcon),
      categoryColor: String(row.categoryColor),
      total: roundMoney(row.total),
      count: Number(row.count),
    }));

    return {
      total: overallTotal,
      count: overallCount,
      byCategory,
    };
  },
};
