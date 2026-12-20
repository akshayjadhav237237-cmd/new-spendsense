/**
 * SpendSense v2 - Payments Repository
 */

import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { getDb, saveStoreIfWeb } from '../connection';
import type { Payment, CreatePaymentInput } from '../types';
import { LENDING_DB_STATUS } from '../types';
import { generateId } from '../utils';
import { formatINR } from '../../core/format/currency';

export const paymentsRepo = {
  async getByLendingId(lendingId: string, db?: SQLiteDBConnection): Promise<Payment[]> {
    const conn = db || (await getDb());
    const res = await conn.query(
      'SELECT * FROM payments WHERE lending_id = ? ORDER BY payment_date DESC, created_at DESC;',
      [lendingId]
    );
    return (res.values || []) as Payment[];
  },

  async getById(id: string, db?: SQLiteDBConnection): Promise<Payment | null> {
    const conn = db || (await getDb());
    const res = await conn.query('SELECT * FROM payments WHERE id = ?;', [id]);
    if (res.values && res.values.length > 0) {
      return res.values[0] as Payment;
    }
    return null;
  },

  async create(input: CreatePaymentInput, db?: SQLiteDBConnection): Promise<Payment> {
    const conn = db || (await getDb());
    const now = Date.now();
    const id = input.id || generateId('pmt');

    if (input.amount <= 0) {
      throw new Error(`Payment amount must be greater than zero, received: ${input.amount}`);
    }

    // Verify lending exists and enforce overpayment guard
    const lendingRes = await conn.query('SELECT amount, status FROM lendings WHERE id = ?;', [
      input.lending_id,
    ]);
    if (!lendingRes.values || lendingRes.values.length === 0) {
      throw new Error(`Lending with id ${input.lending_id} not found`);
    }

    const lendingAmount = Number(lendingRes.values[0].amount);
    const paidRes = await conn.query(
      'SELECT COALESCE(SUM(amount), 0) as total_paid FROM payments WHERE lending_id = ?;',
      [input.lending_id]
    );
    const totalPaidBefore = Number(paidRes.values?.[0]?.total_paid ?? 0);
    const remaining = Math.max(0, lendingAmount - totalPaidBefore);

    if (input.amount > remaining + 0.0001) {
      throw new Error(
        `Payment amount (${formatINR(input.amount, { showDecimals: !Number.isInteger(input.amount) })}) exceeds remaining balance of ${formatINR(remaining, { showDecimals: !Number.isInteger(remaining) })}`
      );
    }

    const payment: Payment = {
      id,
      lending_id: input.lending_id,
      amount: input.amount,
      payment_date: input.payment_date ?? now,
      note: input.note ?? null,
      created_at: input.created_at || now,
    };

    await conn.run(
      `INSERT INTO payments (id, lending_id, amount, payment_date, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?);`,
      [
        payment.id,
        payment.lending_id,
        payment.amount,
        payment.payment_date,
        payment.note,
        payment.created_at,
      ]
    );

    // Auto-update lending status to 'settled' if fully paid
    const totalPaidAfter = totalPaidBefore + input.amount;
    if (totalPaidAfter >= lendingAmount - 0.0001) {
      await conn.run(
        `UPDATE lendings SET status = '${LENDING_DB_STATUS.SETTLED}', updated_at = ? WHERE id = ?;`,
        [now, payment.lending_id]
      );
    }

    if (!db) await saveStoreIfWeb();
    return payment;
  },

  async delete(id: string, db?: SQLiteDBConnection): Promise<void> {
    const conn = db || (await getDb());
    const existing = await this.getById(id, conn);
    await conn.run('DELETE FROM payments WHERE id = ?;', [id]);

    if (existing) {
      // Re-evaluate lending status
      const now = Date.now();
      const lendingRes = await conn.query('SELECT amount, status FROM lendings WHERE id = ?;', [
        existing.lending_id,
      ]);
      if (lendingRes.values && lendingRes.values.length > 0) {
        const lendingAmount = Number(lendingRes.values[0].amount);
        const paidRes = await conn.query(
          'SELECT COALESCE(SUM(amount), 0) as total_paid FROM payments WHERE lending_id = ?;',
          [existing.lending_id]
        );
        const totalPaid = Number(paidRes.values?.[0]?.total_paid ?? 0);

        if (totalPaid < lendingAmount && lendingRes.values[0].status === LENDING_DB_STATUS.SETTLED) {
          await conn.run(
            `UPDATE lendings SET status = '${LENDING_DB_STATUS.PENDING}', updated_at = ? WHERE id = ?;`,
            [now, existing.lending_id]
          );
        }
      }
    }

    if (!db) await saveStoreIfWeb();
  },
};
