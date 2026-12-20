/**
 * SpendSense v2 - useSplit Reactive Hook
 * Listens to 'lendings:changed', 'expenses:changed', 'payments:changed'.
 * Provides real-time reactive access to split details, calculation, execution, and safe undo.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  calculateSplit,
  getSplitByExpenseId,
  getSplitByLendingId,
  executeSplit,
  undoSplit,
} from './splitEngine';
import { subscribeDataChange } from '../../core/data/dataEvents';
import type {
  SplitDetails,
  SplitCalculationResult,
  SplitMode,
  SplitParticipantInput,
  ExecuteSplitInput,
  UndoSplitResult,
} from './types';
import { logError } from '@/core/logging';

export interface UseSplitOptions {
  expenseId?: string;
  lendingId?: string;
}

export interface UseSplitResult {
  splitDetails: SplitDetails | null;
  isSplit: boolean;
  loading: boolean;
  error: Error | null;
  canUndo: boolean;
  undoReason?: string;
  refresh: () => Promise<void>;
  calculate: (
    total: number,
    mode: SplitMode,
    participants: SplitParticipantInput[]
  ) => SplitCalculationResult;
  execute: (
    input: Omit<ExecuteSplitInput, 'expenseId'> & { expenseId?: string }
  ) => Promise<SplitDetails | null>;
  undo: (customExpenseId?: string) => Promise<UndoSplitResult>;
}

export function useSplit(options: UseSplitOptions = {}): UseSplitResult {
  const { expenseId, lendingId } = options;

  const [splitDetails, setSplitDetails] = useState<SplitDetails | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(expenseId || lendingId));
  const [error, setError] = useState<Error | null>(null);

  const expenseIdRef = useRef(expenseId);
  const lendingIdRef = useRef(lendingId);
  expenseIdRef.current = expenseId;
  lendingIdRef.current = lendingId;

  const refresh = useCallback(async () => {
    const curExpId = expenseIdRef.current;
    const curLenId = lendingIdRef.current;

    if (!curExpId && !curLenId) {
      setSplitDetails(null);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError(null);

      let details: SplitDetails | null = null;
      if (curExpId) {
        details = await getSplitByExpenseId(curExpId);
      } else if (curLenId) {
        details = await getSplitByLendingId(curLenId);
      }

      setSplitDetails(details);
    } catch (err) {
      void logError('APP', err, { where: 'useSplit.useSplit' });
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();

    const unsubLendings = subscribeDataChange('lendings:changed', () => refresh());
    const unsubExpenses = subscribeDataChange('expenses:changed', () => refresh());
    const unsubPayments = subscribeDataChange('payments:changed', () => refresh());

    return () => {
      unsubLendings();
      unsubExpenses();
      unsubPayments();
    };
  }, [refresh, expenseId, lendingId]);

  const calculate = useCallback(
    (
      total: number,
      mode: SplitMode,
      participants: SplitParticipantInput[]
    ): SplitCalculationResult => {
      return calculateSplit(total, mode, participants);
    },
    []
  );

  const execute = useCallback(
    async (
      input: Omit<ExecuteSplitInput, 'expenseId'> & { expenseId?: string }
    ): Promise<SplitDetails | null> => {
      const targetExpenseId = input.expenseId || expenseIdRef.current;
      if (!targetExpenseId) {
        throw new Error('Expense ID is required to execute a split');
      }

      await executeSplit({
        ...input,
        expenseId: targetExpenseId,
      });

      const updated = await getSplitByExpenseId(targetExpenseId);
      setSplitDetails(updated);
      return updated;
    },
    []
  );

  const undo = useCallback(
    async (customExpenseId?: string): Promise<UndoSplitResult> => {
      const targetExpenseId = customExpenseId || expenseIdRef.current;
      if (!targetExpenseId) {
        throw new Error('Expense ID is required to undo a split');
      }

      const res = await undoSplit(targetExpenseId);
      setSplitDetails(null);
      return res;
    },
    []
  );

  return {
    splitDetails,
    isSplit: Boolean(splitDetails && splitDetails.shares.length > 0),
    loading,
    error,
    canUndo: splitDetails?.canUndo ?? true,
    undoReason: splitDetails?.undoReason,
    refresh,
    calculate,
    execute,
    undo,
  };
}
