/**
 * SpendSense v2 - useBorrowerProfile Reactive Hook
 *
 * Loads borrower profile, associated lendings, payments, computed stats,
 * and chronological timeline with real-time subscriptions to SQLite data changes.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { borrowersRepo } from '../../db/repositories/borrowers';
import { lendingsRepo } from '../../db/repositories/lendings';
import { paymentsRepo } from '../../db/repositories/payments';
import { subscribeDataChange, emitDataChange } from '../../core/data/dataEvents';
import type { Borrower, LendingWithDetails, Payment } from '../../db/types';
import type { BorrowerStats, BorrowerTimelineEvent, BorrowerStatement } from './types';
import {
  calculateBorrowerStats,
  buildBorrowerTimeline,
  generateBorrowerStatement,
} from './borrowerAnalytics';
import { logError } from '@/core/logging';

export interface UseBorrowerProfileResult {
  borrower: Borrower | null;
  lendings: LendingWithDetails[];
  payments: Payment[];
  stats: BorrowerStats | null;
  timeline: BorrowerTimelineEvent[];
  statement: BorrowerStatement | null;
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
  updateBorrower: (input: {
    name?: string;
    phone?: string | null;
    email?: string | null;
    notes?: string | null;
  }) => Promise<Borrower | null>;
}

export function useBorrowerProfile(
  borrowerId?: string | null,
  borrowerName?: string | null
): UseBorrowerProfileResult {
  const [borrower, setBorrower] = useState<Borrower | null>(null);
  const [lendings, setLendings] = useState<LendingWithDetails[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [stats, setStats] = useState<BorrowerStats | null>(null);
  const [timeline, setTimeline] = useState<BorrowerTimelineEvent[]>([]);
  const [statement, setStatement] = useState<BorrowerStatement | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<Error | null>(null);

  const borrowerIdRef = useRef(borrowerId);
  borrowerIdRef.current = borrowerId;
  const borrowerNameRef = useRef(borrowerName);
  borrowerNameRef.current = borrowerName;

  const refresh = useCallback(async () => {
    const currentId = borrowerIdRef.current;
    const currentName = borrowerNameRef.current;

    if (!currentId && !currentName) {
      setBorrower(null);
      setLendings([]);
      setPayments([]);
      setStats(null);
      setTimeline([]);
      setStatement(null);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError(null);

      // 1. Resolve borrower entity
      let resolvedBorrower: Borrower | null = null;
      if (currentId) {
        resolvedBorrower = await borrowersRepo.getById(currentId);
      }

      if (!resolvedBorrower && currentName) {
        const allBorrowers = await borrowersRepo.getAll();
        resolvedBorrower =
          allBorrowers.find(
            (b) => b.name.toLowerCase() === currentName.trim().toLowerCase()
          ) || null;
      }

      // If still not found, create dummy borrower representation so loans can still be viewed
      const effectiveBorrower: Borrower = resolvedBorrower || {
        id: currentId || 'bor-temp',
        name: currentName || 'Someone',
        phone: null,
        email: null,
        notes: null,
        created_at: Date.now(),
        updated_at: Date.now(),
      };

      // 2. Fetch all lendings and filter for this borrower
      const allLendings = await lendingsRepo.getAll();
      const borrowerLendings = allLendings.filter((l) => {
        if (resolvedBorrower?.id && l.borrower_id === resolvedBorrower.id) {
          return true;
        }
        if (currentId && l.borrower_id === currentId) {
          return true;
        }
        if (
          effectiveBorrower.name &&
          l.borrower_name &&
          l.borrower_name.trim().toLowerCase() ===
            effectiveBorrower.name.trim().toLowerCase()
        ) {
          return true;
        }
        return false;
      });

      // 3. Fetch all payments for these lendings
      const paymentPromises = borrowerLendings.map((l) =>
        paymentsRepo.getByLendingId(l.id)
      );
      const paymentArrays = await Promise.all(paymentPromises);
      const borrowerPayments = paymentArrays.flat();

      // 4. Compute analytics, timeline, and statement
      const computedStats = calculateBorrowerStats(
        effectiveBorrower,
        borrowerLendings,
        borrowerPayments
      );
      const computedTimeline = buildBorrowerTimeline(
        borrowerLendings,
        borrowerPayments
      );
      const computedStatement = generateBorrowerStatement(
        effectiveBorrower,
        borrowerLendings,
        borrowerPayments
      );

      setBorrower(effectiveBorrower);
      setLendings(borrowerLendings);
      setPayments(borrowerPayments);
      setStats(computedStats);
      setTimeline(computedTimeline);
      setStatement(computedStatement);
    } catch (err) {
      void logError('APP', err, { where: 'useBorrowerProfile.useBorrowerProfile' });
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();

    // Subscribe to reactive database changes
    const unsubLendings = subscribeDataChange('lendings:changed', () => {
      refresh();
    });
    const unsubPayments = subscribeDataChange('payments:changed', () => {
      refresh();
    });

    return () => {
      unsubLendings();
      unsubPayments();
    };
  }, [refresh, borrowerId, borrowerName]);

  const updateBorrower = useCallback(
    async (input: {
      name?: string;
      phone?: string | null;
      email?: string | null;
      notes?: string | null;
    }): Promise<Borrower | null> => {
      if (!borrower || !borrower.id) {
        throw new Error('No borrower loaded to update');
      }

      const updated = await borrowersRepo.update({
        id: borrower.id,
        name: input.name,
        phone: input.phone,
        email: input.email,
        notes: input.notes,
      });

      setBorrower(updated);
      emitDataChange('lendings:changed', { borrowerId: borrower.id });
      await refresh();
      return updated;
    },
    [borrower, refresh]
  );

  return {
    borrower,
    lendings,
    payments,
    stats,
    timeline,
    statement,
    loading,
    error,
    refresh,
    updateBorrower,
  };
}
