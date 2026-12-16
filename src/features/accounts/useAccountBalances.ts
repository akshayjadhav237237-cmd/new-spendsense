/**
 * SpendSense v2 - useAccountBalances Hook
 * Reactive hook providing live balances, transfers, and metadata for all accounts.
 * Listens to 'accounts:changed' and 'expenses:changed' events.
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import { subscribeDataChange } from '../../core/data/dataEvents';
import { getCachedData, coalesceQuery, isCacheFresh } from '../../core/data/queryCache';
import type {
  Account,
  AccountWithBalance,
  AccountTransferRecord,
  TransferFundsInput,
  ReverseTransferInput,
  AccountMetadata,
} from './types';
import {
  getAccountsWithLiveBalances,
  getAllTransfers,
  executeTransfer,
  reverseTransfer,
  setAccountMetadata,
  roundCurrency,
} from './accountsEngine';
import { accountsRepo } from '../../db/repositories/accounts';

export interface UseAccountBalancesResult {
  accounts: AccountWithBalance[];
  rawAccounts: Account[];
  transfers: AccountTransferRecord[];
  defaultAccount: AccountWithBalance | null;
  totalNetWorth: number;
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
  getBalance: (accountId: string) => number;
  getAccount: (accountId: string) => AccountWithBalance | undefined;
  transferFunds: (input: TransferFundsInput) => Promise<AccountTransferRecord>;
  reverseTransferFunds: (input: ReverseTransferInput) => Promise<AccountTransferRecord>;
  updateAccountVisuals: (
    accountId: string,
    meta: Partial<AccountMetadata>
  ) => Promise<AccountMetadata>;
  setDefaultAccount: (accountId: string) => Promise<void>;
  createAccount: (
    name: string,
    type: string,
    openingBalance: number,
    color?: string,
    icon?: string
  ) => Promise<AccountWithBalance>;
  updateAccountDetails: (
    accountId: string,
    name: string,
    type: string,
    color?: string,
    icon?: string
  ) => Promise<void>;
  deleteAccount: (accountId: string) => Promise<void>;
}

export function useAccountBalances(): UseAccountBalancesResult {
  const cacheKey = 'balances:all';
  const initialCached = getCachedData<{ accounts: AccountWithBalance[]; transfers: AccountTransferRecord[] }>(cacheKey);

  const [accounts, setAccounts] = useState<AccountWithBalance[]>(() => initialCached?.accounts ?? []);
  const [transfers, setTransfers] = useState<AccountTransferRecord[]>(() => initialCached?.transfers ?? []);
  const [loading, setLoading] = useState<boolean>(() => initialCached === undefined);
  const [error, setError] = useState<Error | null>(null);

  const refresh = useCallback(async () => {
    try {
      if (getCachedData(cacheKey) === undefined) {
        setLoading(true);
      }
      setError(null);

      const res = await coalesceQuery(cacheKey, async () => {
        const [accountsWithBalances, loadedTransfers] = await Promise.all([
          getAccountsWithLiveBalances(),
          getAllTransfers(),
        ]);
        return { accounts: accountsWithBalances, transfers: loadedTransfers };
      });

      setAccounts(res.accounts);
      setTransfers(res.transfers);
    } catch (err) {
      console.error('[useAccountBalances] Failed to load account balances:', err);
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const cached = getCachedData<{ accounts: AccountWithBalance[]; transfers: AccountTransferRecord[] }>(cacheKey);
    let bgTimer: ReturnType<typeof setTimeout> | null = null;

    if (cached !== undefined) {
      setAccounts(cached.accounts);
      setTransfers(cached.transfers);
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
    const scheduleRefresh = () => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (active) void refresh();
      });
    };

    const unsubAccounts = subscribeDataChange('accounts:changed', scheduleRefresh);
    const unsubExpenses = subscribeDataChange('expenses:changed', scheduleRefresh);

    return () => {
      active = false;
      if (bgTimer) clearTimeout(bgTimer);
      unsubAccounts();
      unsubExpenses();
    };
  }, [refresh]);

  const defaultAccount = useMemo(() => {
    return accounts.find((a) => a.is_default === 1) || accounts[0] || null;
  }, [accounts]);

  const totalNetWorth = useMemo(() => {
    return roundCurrency(
      accounts.reduce((sum, acc) => sum + (acc.live_balance || 0), 0)
    );
  }, [accounts]);

  const getBalance = useCallback(
    (accountId: string): number => {
      const match = accounts.find((a) => a.id === accountId);
      return match ? match.live_balance : 0;
    },
    [accounts]
  );

  const getAccount = useCallback(
    (accountId: string): AccountWithBalance | undefined => {
      return accounts.find((a) => a.id === accountId);
    },
    [accounts]
  );

  const handleTransfer = useCallback(
    async (input: TransferFundsInput): Promise<AccountTransferRecord> => {
      const res = await executeTransfer(input);
      await refresh();
      return res;
    },
    [refresh]
  );

  const handleReverse = useCallback(
    async (input: ReverseTransferInput): Promise<AccountTransferRecord> => {
      const res = await reverseTransfer(input);
      await refresh();
      return res;
    },
    [refresh]
  );

  const updateVisuals = useCallback(
    async (
      accountId: string,
      meta: Partial<AccountMetadata>
    ): Promise<AccountMetadata> => {
      const res = await setAccountMetadata(accountId, meta);
      await refresh();
      return res;
    },
    [refresh]
  );

  const setDefault = useCallback(
    async (accountId: string): Promise<void> => {
      await accountsRepo.update({ id: accountId, is_default: 1 });
      await refresh();
    },
    [refresh]
  );

  const handleCreateAccount = useCallback(
    async (
      name: string,
      type: string,
      openingBalance: number,
      color?: string,
      icon?: string
    ): Promise<AccountWithBalance> => {
      const created = await accountsRepo.create({
        name,
        type,
        balance: openingBalance,
        is_default: accounts.length === 0 ? 1 : 0,
      });

      if (color || icon || openingBalance !== undefined) {
        await setAccountMetadata(created.id, {
          color,
          icon,
          opening_balance: openingBalance,
        });
      }

      await refresh();
      const updatedList = await getAccountsWithLiveBalances();
      return (
        updatedList.find((a) => a.id === created.id) ||
        ({
          ...created,
          opening_balance: openingBalance,
          total_income: 0,
          total_expenses: 0,
          total_transfers_out: 0,
          total_transfers_in: 0,
          live_balance: openingBalance,
          color: color || 'var(--accent)',
          icon: icon || 'Bank',
        } as AccountWithBalance)
      );
    },
    [accounts.length, refresh]
  );

  const handleUpdateAccount = useCallback(
    async (
      accountId: string,
      name: string,
      type: string,
      color?: string,
      icon?: string
    ): Promise<void> => {
      await accountsRepo.update({
        id: accountId,
        name,
        type,
      });

      if (color !== undefined || icon !== undefined) {
        await setAccountMetadata(accountId, { color, icon });
      }

      await refresh();
    },
    [refresh]
  );

  const handleDeleteAccount = useCallback(
    async (accountId: string): Promise<void> => {
      await accountsRepo.delete(accountId);
      await refresh();
    },
    [refresh]
  );

  return {
    accounts,
    rawAccounts: accounts,
    transfers,
    defaultAccount,
    totalNetWorth,
    loading,
    error,
    refresh,
    getBalance,
    getAccount,
    transferFunds: handleTransfer,
    reverseTransferFunds: handleReverse,
    updateAccountVisuals: updateVisuals,
    setDefaultAccount: setDefault,
    createAccount: handleCreateAccount,
    updateAccountDetails: handleUpdateAccount,
    deleteAccount: handleDeleteAccount,
  };
}
