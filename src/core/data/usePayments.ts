/**
 * SpendSense v2 - usePayments Reactive Hook
 * Listens to 'payments:changed' events, auto-refreshes, and enforces zero-overpayment rules in transactions.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  paymentsRepo,
  lendingsRepo,
  runInTransaction,
  type Payment,
  type CreatePaymentInput,
} from '../../db';
import { emitDataChange, subscribeDataChange } from './dataEvents';
import { formatINR } from '../format/currency';
import { getCachedData, coalesceQuery, isCacheFresh } from './queryCache';
import { logError } from '@/core/logging';

export interface UsePaymentsResult {
  payments: Payment[];
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
  addPayment: (input: CreatePaymentInput) => Promise<Payment>;
  deletePayment: (id: string) => Promise<void>;
}

export interface PaymentTxDeps {
  runInTransaction: typeof runInTransaction;
  lendingsRepo: Pick<typeof lendingsRepo, 'getById'>;
  paymentsRepo: Pick<typeof paymentsRepo, 'getByLendingId' | 'create' | 'getById' | 'delete'>;
  emitDataChange: typeof emitDataChange;
}

const defaultPaymentTxDeps: PaymentTxDeps = {
  runInTransaction,
  lendingsRepo,
  paymentsRepo,
  emitDataChange,
};

/**
 * Executes payment creation inside a transaction and emits reactive data events
 * strictly AFTER the transaction commits so listeners never query mid-transaction.
 */
export async function addPaymentWithTx(
  input: CreatePaymentInput,
  deps: PaymentTxDeps = defaultPaymentTxDeps
): Promise<Payment> {
  const [created] = await addPaymentsWithTx([input], deps);
  return created;
}

// The whole oldest-first allocation commits or rolls back together.
export async function addPaymentsWithTx(
  inputs: CreatePaymentInput[],
  deps: PaymentTxDeps = defaultPaymentTxDeps
): Promise<Payment[]> {
  const created = await deps.runInTransaction(async (txDb) => {
    const records: Payment[] = [];
    for (const input of inputs) {
      const amount = Math.round(input.amount * 100);
      if (!Number.isSafeInteger(amount) || amount <= 0 || amount / 100 !== input.amount) {
        throw new Error('Enter a positive payment with at most two decimal places.');
      }
      const lending = await deps.lendingsRepo.getById(input.lending_id, txDb);
      if (!lending) throw new Error('This loan no longer exists.');
      const previous = await deps.paymentsRepo.getByLendingId(input.lending_id, txDb);
      const paid = previous.reduce((acc, p) => acc + Math.round(p.amount * 100), 0);
      const remaining = Math.max(0, Math.round(lending.amount * 100) - paid);
      if (amount > remaining) {
        throw new Error(
          `Payment amount (${formatINR(input.amount)}) exceeds remaining balance of ${formatINR(remaining / 100)}. Overpayment is blocked.`
        );
      }
      records.push(await deps.paymentsRepo.create(input, txDb));
    }
    return records;
  });
  for (const payment of created) {
    deps.emitDataChange('payments:changed', payment);
    deps.emitDataChange('lendings:changed', { id: payment.lending_id });
  }
  return created;
}

/**
 * Executes payment deletion inside a transaction and emits reactive data events
 * strictly AFTER the transaction commits.
 */
export async function deletePaymentWithTx(
  id: string,
  deps: PaymentTxDeps = defaultPaymentTxDeps
): Promise<void> {
  const existing = await deps.runInTransaction(async (txDb) => {
    const record = await deps.paymentsRepo.getById(id, txDb);
    await deps.paymentsRepo.delete(id, txDb);
    return record;
  });

  // Emit strictly after commit so native SQLite listeners do not interfere with tx commit
  deps.emitDataChange('payments:changed', { id });
  if (existing) {
    deps.emitDataChange('lendings:changed', { id: existing.lending_id });
  }
}

export async function loadPaymentHistory(): Promise<Payment[]> {
  const { getDb } = await import('../../db');
  const conn = await getDb();
  const res = await conn.query('SELECT * FROM payments ORDER BY payment_date DESC, created_at DESC;');
  return (res.values || []) as Payment[];
}

export function usePayments(lendingId?: string): UsePaymentsResult {
  const cacheKey = `payments:${lendingId ?? 'all'}`;
  const initialCached = getCachedData<Payment[]>(cacheKey);

  const [payments, setPayments] = useState<Payment[]>(() => initialCached ?? []);
  const [loading, setLoading] = useState<boolean>(() => initialCached === undefined);
  const [error, setError] = useState<Error | null>(null);

  const lendingIdRef = useRef(lendingId);
  lendingIdRef.current = lendingId;
  const cacheKeyRef = useRef(cacheKey);
  cacheKeyRef.current = cacheKey;

  const refresh = useCallback(async () => {
    const activeKey = cacheKeyRef.current;
    try {
      if (getCachedData(activeKey) === undefined) {
        setLoading(true);
      }
      setError(null);
      const data = await coalesceQuery(activeKey, async () => {
        if (lendingIdRef.current) {
          return await paymentsRepo.getByLendingId(lendingIdRef.current);
        }
        return loadPaymentHistory();
      });
      if (cacheKeyRef.current === activeKey) {
        setPayments(data);
      }
    } catch (err) {
      void logError('APP', err, { where: 'usePayments.usePayments' });
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const cached = getCachedData<Payment[]>(cacheKey);
    let bgTimer: ReturnType<typeof setTimeout> | null = null;

    if (cached !== undefined) {
      setPayments(cached);
      setLoading(false);
      if (!isCacheFresh(cacheKey)) {
        bgTimer = setTimeout(() => {
          if (active) void refresh();
        }, 90);
      }
    } else {
      void refresh();
    }

    let queued = false;
    const unsubscribe = subscribeDataChange('payments:changed', () => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (active) void refresh();
      });
    });

    return () => {
      active = false;
      if (bgTimer) clearTimeout(bgTimer);
      unsubscribe();
    };
  }, [refresh, cacheKey]);

  const addPayment = useCallback(async (input: CreatePaymentInput): Promise<Payment> => {
    return await addPaymentWithTx(input);
  }, []);

  const deletePayment = useCallback(async (id: string): Promise<void> => {
    await deletePaymentWithTx(id);
  }, []);

  return {
    payments,
    loading,
    error,
    refresh,
    addPayment,
    deletePayment,
  };
}
