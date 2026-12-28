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
import { roundMoney } from '../format/currency';
import { getCachedData, coalesceQuery, isCacheFresh } from './queryCache';
import { logError } from '@/core/logging';

export interface UsePaymentsResult {
  payments: Payment[];
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
  addPayment: (input: CreatePaymentInput) => Promise<Payment>;
  /** Records several payments together: all of them, or none if one fails. */
  addPayments: (inputs: CreatePaymentInput[]) => Promise<Payment[]>;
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
  return (await addPaymentsWithTx([input], deps))[0];
}

/** Records one payment that covers several loans in a single transaction, so it's never half saved. */
export async function addPaymentsWithTx(
  inputs: CreatePaymentInput[],
  deps: PaymentTxDeps = defaultPaymentTxDeps
): Promise<Payment[]> {
  const created = await deps.runInTransaction(async (txDb) => {
    const saved: Payment[] = [];
    for (const input of inputs) {
      const lending = await deps.lendingsRepo.getById(input.lending_id, txDb);
      if (!lending) {
        throw new Error(`Lending record with id ${input.lending_id} not found.`);
      }
      const existingPayments = await deps.paymentsRepo.getByLendingId(input.lending_id, txDb);
      const paid = existingPayments.reduce((acc, p) => acc + p.amount, 0);
      if (roundMoney(input.amount) > Math.max(0, roundMoney(lending.amount - paid))) {
        throw new Error("Payment exceeds remaining balance. You can't pay back more than is left.");
      }
      // Creating the payment also settles the loan when nothing is left.
      saved.push(await deps.paymentsRepo.create(input, txDb));
    }
    return saved;
  });

  // Emit strictly after commit so native SQLite listeners do not interfere with tx commit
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
        const { getDb } = await import('../../db');
        const conn = await getDb();
        const res = await conn.query(
          'SELECT * FROM payments ORDER BY payment_date DESC, created_at DESC;'
        );
        return (res.values || []) as Payment[];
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

  const addPayments = useCallback(async (inputs: CreatePaymentInput[]): Promise<Payment[]> => {
    return await addPaymentsWithTx(inputs);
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
    addPayments,
    deletePayment,
  };
}
