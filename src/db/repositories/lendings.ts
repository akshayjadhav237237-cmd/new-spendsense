/**
 * SpendSense v2 - Lendings Repository
 */

import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { getDb, saveStoreIfWeb } from '../connection';
import type {
  Lending,
  LendingWithDetails,
  CreateLendingInput,
  UpdateLendingInput,
  LendingSummary,
  LendingStatus,
} from '../types';
import { LENDING_DB_STATUS } from '../types';
import { generateId } from '../utils';
import { formatINR } from '../../core/format/currency';

export const lendingsRepo = {
  async getAll(
    status?: LendingStatus,
    db?: SQLiteDBConnection
  ): Promise<LendingWithDetails[]> {
    const conn = db || (await getDb());

    let sql = `
      SELECT l.*,
             b.name as borrower_name, b.phone as borrower_phone, b.email as borrower_email,
             COALESCE(SUM(p.amount), 0) as total_paid,
             (l.amount - COALESCE(SUM(p.amount), 0)) as remaining_amount
      FROM lendings l
      LEFT JOIN borrowers b ON l.borrower_id = b.id
      LEFT JOIN payments p ON l.id = p.lending_id
    `;
    const params: any[] = [];

    if (status) {
      sql += ' WHERE l.status = ?';
      params.push(status);
    }

    sql += ' GROUP BY l.id ORDER BY l.created_at DESC;';

    const res = await conn.query(sql, params);
    return (res.values || []).map((row: any) => ({
      ...row,
      amount: Number(row.amount),
      total_paid: Number(row.total_paid || 0),
      remaining_amount: Math.max(0, Number(row.remaining_amount || 0)),
    })) as LendingWithDetails[];
  },

  async getById(id: string, db?: SQLiteDBConnection): Promise<Lending | null> {
    const conn = db || (await getDb());
    const res = await conn.query('SELECT * FROM lendings WHERE id = ?;', [id]);
    if (res.values && res.values.length > 0) {
      return res.values[0] as Lending;
    }
    return null;
  },

  async create(input: CreateLendingInput, db?: SQLiteDBConnection): Promise<Lending> {
    const conn = db || (await getDb());
    const now = Date.now();
    const id = input.id || generateId('len');

    if (input.amount <= 0) {
      throw new Error(`Lending amount must be greater than zero, received: ${input.amount}`);
    }

    const lending: Lending = {
      id,
      borrower_id: input.borrower_id,
      amount: input.amount,
      type: input.type,
      due_date: input.due_date ?? null,
      status: input.status || 'pending',
      note: input.note ?? null,
      created_at: input.created_at || now,
      updated_at: input.updated_at || now,
    };

    await conn.run(
      `INSERT INTO lendings (id, borrower_id, amount, type, due_date, status, note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        lending.id,
        lending.borrower_id,
        lending.amount,
        lending.type,
        lending.due_date,
        lending.status,
        lending.note,
        lending.created_at,
        lending.updated_at,
      ]
    );

    if (!db) await saveStoreIfWeb();
    return lending;
  },

  async update(input: UpdateLendingInput, db?: SQLiteDBConnection): Promise<Lending> {
    const conn = db || (await getDb());
    const existing = await this.getById(input.id, conn);
    if (!existing) {
      throw new Error(`Lending with id ${input.id} not found`);
    }

    const now = Date.now();
    let newAmount = input.amount !== undefined ? input.amount : existing.amount;
    let newStatus = input.status ?? existing.status;

    if (input.amount !== undefined) {
      if (input.amount <= 0) {
        throw new Error(`Lending amount must be greater than zero, received: ${input.amount}`);
      }
      const paidRes = await conn.query(
        'SELECT COALESCE(SUM(amount), 0) as total_paid FROM payments WHERE lending_id = ?;',
        [input.id]
      );
      const totalPaid = Number(paidRes.values?.[0]?.total_paid ?? 0);
      if (input.amount < totalPaid - 0.0001) {
        throw new Error(
          `Cannot reduce lending amount to ${formatINR(input.amount, { showDecimals: !Number.isInteger(input.amount) })} below already paid amount ${formatINR(totalPaid, { showDecimals: !Number.isInteger(totalPaid) })}`
        );
      }
      newAmount = input.amount;

      if (totalPaid >= newAmount - 0.0001 && newAmount > 0) {
        newStatus = LENDING_DB_STATUS.SETTLED;
      } else if (newStatus === LENDING_DB_STATUS.SETTLED && totalPaid < newAmount - 0.0001) {
        newStatus = LENDING_DB_STATUS.PENDING;
      }
    }

    const updated: Lending = {
      ...existing,
      borrower_id: input.borrower_id ?? existing.borrower_id,
      amount: newAmount,
      type: input.type ?? existing.type,
      due_date: input.due_date !== undefined ? input.due_date : existing.due_date,
      status: newStatus,
      note: input.note !== undefined ? input.note : existing.note,
      updated_at: input.updated_at || now,
    };

    await conn.run(
      `UPDATE lendings
       SET borrower_id = ?, amount = ?, type = ?, due_date = ?, status = ?, note = ?, updated_at = ?
       WHERE id = ?;`,
      [
        updated.borrower_id,
        updated.amount,
        updated.type,
        updated.due_date,
        updated.status,
        updated.note,
        updated.updated_at,
        updated.id,
      ]
    );

    if (!db) await saveStoreIfWeb();
    return updated;
  },

  async delete(id: string, db?: SQLiteDBConnection): Promise<void> {
    const conn = db || (await getDb());
    await conn.run('DELETE FROM lendings WHERE id = ?;', [id]);
    if (!db) await saveStoreIfWeb();
  },

  async getSummary(db?: SQLiteDBConnection): Promise<LendingSummary> {
    const conn = db || (await getDb());

    // Query all lendings with their total paid amounts to calculate true pending balances
    const res = await conn.query(`
      SELECT 
        l.id, l.type, l.amount, l.status,
        COALESCE(SUM(p.amount), 0) as paid
      FROM lendings l
      LEFT JOIN payments p ON l.id = p.lending_id
      GROUP BY l.id;
    `);

    let totalLent = 0;
    let totalBorrowed = 0;
    let pendingLent = 0;
    let pendingBorrowed = 0;

    for (const row of res.values || []) {
      const amount = Number(row.amount) || 0;
      const paid = Number(row.paid) || 0;
      const remaining = Math.max(0, amount - paid);

      if (row.type === 'lent') {
        totalLent += amount;
        if (row.status !== LENDING_DB_STATUS.SETTLED && remaining > 0) {
          pendingLent += remaining;
        }
      } else if (row.type === 'borrowed') {
        totalBorrowed += amount;
        if (row.status !== LENDING_DB_STATUS.SETTLED && remaining > 0) {
          pendingBorrowed += remaining;
        }
      }
    }

    return {
      totalLent,
      totalBorrowed,
      pendingLent,
      pendingBorrowed,
    };
  },
};
