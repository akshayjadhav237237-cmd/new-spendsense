/**
 * SpendSense v2 - useSmsInbox Reactive Hook
 * Manages detected SMS messages, review queue, auto-add toggle,
 * permission checks, native SharedPreferences queue drain on open/resume,
 * Telephony inbox scan, and intelligent loan repayment matching.
 */

import { Capacitor } from '@capacitor/core';
import { useState, useEffect, useCallback, useRef } from 'react';
import {
  expensesRepo,
  accountsRepo,
  categoriesRepo,
  lendingsRepo,
  paymentsRepo,
  settingsRepo,
  runInTransaction,
  type Account,
  type Category,
  type LendingWithDetails,
  type SmsInboxItem,
} from '../../db';
import { emitDataChange } from '../../core/data/dataEvents';
import { checkPermission } from '../../core/permissions/permissionHelper';
import { smsInboxRepo } from './smsInboxRepo';
import { parseSms, parseSmsBatch } from './parser/smsParser';
import { inferCategory } from './parser/patterns';
import {
  capacitorSmsBridge,
  requestSmsReadAccess,
  syncNativeSms,
  syncNativeSmsAfterResume,
  type SmsSyncDependencies,
} from './smsQueueSync';
import { logPluginError, logError } from '@/core/logging';
import type { RawSmsMessage } from './parser/types';

export interface RepaymentSuggestion {
  smsItem: SmsInboxItem;
  lending: LendingWithDetails;
  borrowerName: string;
  matchedReason: string;
}

export interface ApproveItemOverrides {
  categoryId?: string;
  accountId?: string;
  note?: string;
  amount?: number;
  merchant?: string;
}

export interface UseSmsInboxResult {
  items: SmsInboxItem[];
  repaymentSuggestions: RepaymentSuggestion[];
  accounts: Account[];
  categories: Category[];
  autoAddEnabled: boolean;
  loading: boolean;
  scanning: boolean;
  permissionStatus: 'granted' | 'denied' | 'prompt';
  showPermissionModal: boolean;
  setShowPermissionModal: (show: boolean) => void;
  /** True when Android won't show the SMS prompt again. */
  smsAccessBlocked: boolean;
  /** Asks Android for SMS access, then scans. Call after the disclosure. */
  requestSmsAccessAndScan: () => Promise<boolean>;
  refresh: () => Promise<void>;
  approveItem: (item: SmsInboxItem, overrides?: ApproveItemOverrides) => Promise<void>;
  rejectItem: (id: string) => Promise<void>;
  bulkApprove: (itemsToApprove?: SmsInboxItem[]) => Promise<number>;
  recordRepayment: (smsItem: SmsInboxItem, lendingId: string) => Promise<void>;
  rescanInbox: (customMessages?: RawSmsMessage[]) => Promise<{ scanned: number; newItems: number }>;
  toggleAutoAdd: (enabled: boolean) => Promise<void>;
}

async function checkSmsStatus(): Promise<'granted' | 'denied' | 'prompt'> {
  if (capacitorSmsBridge.isNativeAvailable()) {
    return (await capacitorSmsBridge.checkReadPermission()) ? 'granted' : 'prompt';
  }
  return checkPermission('sms');
}

export const DEFAULT_SYNC_DEPS: SmsSyncDependencies = {
  bridge: capacitorSmsBridge,
  smsInboxRepo,
  expensesRepo,
  accountsRepo,
  categoriesRepo,
  settingsRepo,
  runInTransaction,
  emitDataChange,
};

// Sample fallback messages for demo / rescan preview when on web or no native SMS plugin
export const SAMPLE_SCAN_MESSAGES: RawSmsMessage[] = [
  {
    sender: 'VM-HDFCBK',
    body: 'Rs. 450.00 debited from HDFC Bank A/c **1234 on 21-Nov-26 to SWIGGY via UPI/321456987123. Avl bal: Rs 15,240.00.',
    date: Date.now() - 3600000,
  },
  {
    sender: 'VK-SBIINB',
    body: 'Dear SBI User, your A/c ending 4567 debited by Rs 320.00 on 21-Nov-26 by UPI to ZOMATO ref no 321987654321.',
    date: Date.now() - 7200000,
  },
  {
    sender: 'AD-ICICIB',
    body: 'INR 1,250.00 spent on ICICI Bank Card XX3344 at RELIANCE DIGITAL on 21-Nov-26. Avl Limit: INR 85,000.',
    date: Date.now() - 10800000,
  },
  {
    sender: 'VM-HDFCBK',
    body: 'Rs 500.00 credited to HDFC Bank A/c **1234 on 21-Nov-26 by UPI/321456987123/Ravi/ravi@okaxis. Bal: Rs 24,500.',
    date: Date.now() - 1800000,
  },
  {
    sender: 'AX-AXISBK',
    body: 'Rs. 240.00 debited from Axis Bank A/c no. XX6543 on 21-Nov-26 to UBER INDIA via UPI. Avl Bal: INR 9,450.00.',
    date: Date.now() - 86400000,
  },
];

export function useSmsInbox(): UseSmsInboxResult {
  const [items, setItems] = useState<SmsInboxItem[]>([]);
  const [repaymentSuggestions, setRepaymentSuggestions] = useState<RepaymentSuggestion[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [autoAddEnabled, setAutoAddEnabled] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [scanning, setScanning] = useState<boolean>(false);
  const [permissionStatus, setPermissionStatus] = useState<'granted' | 'denied' | 'prompt'>('prompt');
  const [showPermissionModal, setShowPermissionModal] = useState<boolean>(false);
  const [smsAccessBlocked, setSmsAccessBlocked] = useState<boolean>(false);

  // Keep references to avoid race conditions
  const autoAddRef = useRef(autoAddEnabled);
  autoAddRef.current = autoAddEnabled;

  const refresh = useCallback(async () => {
    try {
      setLoading(true);

      // Load settings, pending items, accounts, categories, and lendings concurrently
      const [pendingList, settingVal, accList, catList, lendingsList] = await Promise.all([
        smsInboxRepo.getPending(),
        settingsRepo.get('sms_auto_add'),
        accountsRepo.getAll(),
        categoriesRepo.getAll(),
        lendingsRepo.getAll('pending'),
      ]);

      const isAutoAdd = settingVal === '1' || settingVal === 'true';
      setAutoAddEnabled(isAutoAdd);
      setItems(pendingList);
      setAccounts(accList);
      setCategories(catList);

      // Compute repayment suggestions for credit messages
      const suggestions: RepaymentSuggestion[] = [];
      const creditItems = pendingList.filter((item) => item.direction === 'credit');

      for (const smsItem of creditItems) {
        for (const lending of lendingsList) {
          if (lending.type !== 'lent') continue; // only where we lent money

          const borrowerName = (lending.borrower_name || '').toLowerCase();
          const merchant = (smsItem.merchant || '').toLowerCase();
          const raw = (smsItem.raw_body || '').toLowerCase();

          const nameMatches =
            borrowerName.length > 2 &&
            (merchant.includes(borrowerName) || raw.includes(borrowerName));
          const amountMatches = Math.abs(lending.amount - smsItem.amount) < 0.01;

          const safeBorrowerName = lending.borrower_name || 'Someone';

          if (nameMatches && amountMatches) {
            suggestions.push({
              smsItem,
              lending,
              borrowerName: safeBorrowerName,
              matchedReason: `Exact match: ₹${smsItem.amount} from ${safeBorrowerName}`,
            });
            break;
          } else if (nameMatches) {
            suggestions.push({
              smsItem,
              lending,
              borrowerName: safeBorrowerName,
              matchedReason: `Borrower name match (${safeBorrowerName})`,
            });
            break;
          } else if (amountMatches && lending.amount >= 200) {
            suggestions.push({
              smsItem,
              lending,
              borrowerName: safeBorrowerName,
              matchedReason: `Exact amount match (₹${smsItem.amount})`,
            });
            break;
          }
        }
      }

      setRepaymentSuggestions(suggestions);
    } catch (err) {
      logPluginError('SMS', err, { context: 'refreshInbox' });
      void logError('PLUGIN_SMS', err, { where: 'useSmsInbox.useSmsInbox' });
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial load, permission check, queued SMS drain, and foreground/resume sync
  useEffect(() => {
    let active = true;

    const runSyncAndRefresh = async (alwaysRefresh: boolean) => {
      try {
        const res = await syncNativeSms(DEFAULT_SYNC_DEPS, { forceFullWindow: false });
        if (active && (alwaysRefresh || res.inserted > 0)) {
          await refresh();
        }
      } catch (err) {
        logPluginError('SMS', err, { context: 'syncOnOpenOrResume' });
        if (active && alwaysRefresh) {
          await refresh();
        }
      }
    };

    checkSmsStatus()
      .then((status) => {
        if (active) setPermissionStatus(status);
      })
      .catch(() => {
        if (active) setPermissionStatus('prompt');
      });

    void runSyncAndRefresh(true);

    const handleResume = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      checkSmsStatus()
        .then((status) => {
          if (active) setPermissionStatus(status);
        })
        .catch(() => {});
      syncNativeSmsAfterResume(DEFAULT_SYNC_DEPS)
        .then((res) => {
          if (active && res && res.inserted > 0) void refresh();
        })
        .catch((err) => logPluginError('SMS', err, { context: 'syncOnResume' }));
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleResume);
      document.addEventListener('resume', handleResume);
    }

    let appStateListenerHandle: { remove?: () => Promise<void> | void } | null = null;
    const capApp = (globalThis as any)?.Capacitor?.Plugins?.App;
    if (capApp && typeof capApp.addListener === 'function') {
      Promise.resolve(
        capApp.addListener('appStateChange', (state: { isActive?: boolean }) => {
          if (state?.isActive) {
            handleResume();
          }
        })
      )
        .then((handle) => {
          if (!active && handle?.remove) {
            void handle.remove();
          } else {
            appStateListenerHandle = handle;
          }
        })
        .catch(() => {});
    }

    return () => {
      active = false;
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleResume);
        document.removeEventListener('resume', handleResume);
      }
      if (appStateListenerHandle?.remove) {
        void appStateListenerHandle.remove();
      }
    };
  }, [refresh]);

  /**
   * Approves a detected transaction and creates an expense record.
   */
  const approveItem = useCallback(
    async (item: SmsInboxItem, overrides?: ApproveItemOverrides): Promise<void> => {
      await runInTransaction(async (txDb) => {
        // Resolve target account
        let targetAccountId = overrides?.accountId;
        if (!targetAccountId) {
          if (item.account_last4) {
            const matchedAcc = accounts.find((a) => a.name.includes(item.account_last4!));
            if (matchedAcc) targetAccountId = matchedAcc.id;
          }
          if (!targetAccountId) {
            const defaultAcc = accounts.find((a) => a.is_default === 1) || accounts[0];
            targetAccountId = defaultAcc?.id || 'acc_default_cash';
          }
        }

        // Resolve category (works both with raw_body and PII-free queued items where raw_body is null)
        let targetCategoryId = overrides?.categoryId;
        if (!targetCategoryId) {
          const inferredCatId = item.raw_body
            ? parseSms(item.raw_body).categoryHint
            : inferCategory(item.merchant, '');
          if (inferredCatId) {
            const matchedCat = categories.find((c) => c.id === inferredCatId);
            if (matchedCat) targetCategoryId = matchedCat.id;
          }
          if (!targetCategoryId) {
            targetCategoryId = categories[0]?.id || 'cat_other';
          }
        }

        const finalAmount = overrides?.amount ?? item.amount;
        const effectiveMerchant = overrides?.merchant ?? item.merchant;
        const note =
          overrides?.note !== undefined
            ? overrides.note
            : effectiveMerchant
            ? `SMS: ${effectiveMerchant}`
            : 'Auto-parsed from SMS alert';

        // 1. Insert expense
        await expensesRepo.create(
          {
            account_id: targetAccountId,
            category_id: targetCategoryId,
            amount: finalAmount,
            note,
            date: item.parsed_at,
            payment_mode: 'upi',
          },
          txDb
        );

        // 2. Mark item as approved in sms_inbox
        await smsInboxRepo.updateStatus(item.id, 'approved', txDb);
      });

      emitDataChange('expenses:changed');
      emitDataChange('accounts:changed');
      await refresh();
    },
    [accounts, categories, refresh]
  );

  /**
   * Rejects/dismisses an item from the review queue.
   */
  const rejectItem = useCallback(
    async (id: string): Promise<void> => {
      await smsInboxRepo.updateStatus(id, 'rejected');
      await refresh();
    },
    [refresh]
  );

  /**
   * Bulk approves all pending debit transactions in a single transaction.
   */
  const bulkApprove = useCallback(
    async (itemsToApprove?: SmsInboxItem[]): Promise<number> => {
      const candidates = (itemsToApprove || items).filter((i) => i.direction === 'debit');
      if (candidates.length === 0) return 0;

      const defaultAcc = accounts.find((a) => a.is_default === 1) || accounts[0];
      const defaultAccId = defaultAcc?.id || 'acc_default_cash';

      let count = 0;
      await runInTransaction(async (txDb) => {
        for (const item of candidates) {
          let catId = categories[0]?.id || 'cat_other';
          const inferredCatId = item.raw_body
            ? parseSms(item.raw_body).categoryHint
            : inferCategory(item.merchant, '');
          if (inferredCatId) {
            const foundCat = categories.find((c) => c.id === inferredCatId);
            if (foundCat) catId = foundCat.id;
          }

          let accId = defaultAccId;
          if (item.account_last4) {
            const foundAcc = accounts.find((a) => a.name.includes(item.account_last4!));
            if (foundAcc) accId = foundAcc.id;
          }

          await expensesRepo.create(
            {
              account_id: accId,
              category_id: catId,
              amount: item.amount,
              note: item.merchant ? `SMS: ${item.merchant}` : 'Bulk approved from SMS',
              date: item.parsed_at,
              payment_mode: 'upi',
            },
            txDb
          );

          await smsInboxRepo.updateStatus(item.id, 'approved', txDb);
          count++;
        }
      });

      emitDataChange('expenses:changed');
      emitDataChange('accounts:changed');
      await refresh();
      return count;
    },
    [accounts, categories, items, refresh]
  );

  /**
   * Records a loan repayment matched from a credit SMS alert.
   */
  const recordRepayment = useCallback(
    async (smsItem: SmsInboxItem, lendingId: string): Promise<void> => {
      await runInTransaction(async (txDb) => {
        // Record payment in payments table
        await paymentsRepo.create(
          {
            lending_id: lendingId,
            amount: smsItem.amount,
            payment_date: smsItem.parsed_at,
            note: `Auto-recorded repayment from SMS (${smsItem.sender})`,
          },
          txDb
        );

        // Mark SMS item as approved
        await smsInboxRepo.updateStatus(smsItem.id, 'approved', txDb);
      });

      emitDataChange('lendings:changed', { id: lendingId });
      emitDataChange('payments:changed', { lending_id: lendingId });
      await refresh();
    },
    [refresh]
  );

  /**
   * Rescans inbox for new SMS alerts (native queue + Telephony inbox on Android,
   * or custom/sample messages on web/tests).
   */
  const rescanInbox = useCallback(
    async (customMessages?: RawSmsMessage[]): Promise<{ scanned: number; newItems: number }> => {
      setScanning(true);
      try {
        if ((!customMessages || customMessages.length === 0) && capacitorSmsBridge.isNativeAvailable()) {
          const syncRes = await syncNativeSms(DEFAULT_SYNC_DEPS, { forceFullWindow: true });
          await refresh();
          return {
            scanned: syncRes.drained + syncRes.scanned,
            newItems: syncRes.inserted,
          };
        }

        // Sample messages are for the browser build and tests only; never put them into a phone's data.
        const rawMessages =
          customMessages && customMessages.length > 0
            ? customMessages
            : Capacitor.isNativePlatform()
              ? []
              : SAMPLE_SCAN_MESSAGES;
        const parsed = parseSmsBatch(rawMessages);
        const valid = parsed.filter((p) => !p.isIgnored);

        let newInsertedCount = 0;
        let autoAddedCount = 0;

        await runInTransaction(async (txDb) => {
          const [autoAddSetting, dbAccounts, dbCategories] = await Promise.all([
            settingsRepo.get('sms_auto_add', txDb),
            accountsRepo.getAll(txDb),
            categoriesRepo.getAll(txDb),
          ]);
          const isAutoAdd =
            autoAddSetting !== null
              ? autoAddSetting === '1' || autoAddSetting === 'true'
              : autoAddRef.current;

          for (const item of valid) {
            const existing = await smsInboxRepo.findDuplicate(
              {
                id: item.id,
                hash: item.hash,
                sender: item.sender,
                amount: item.amount,
                direction: item.direction,
                accountLast4: item.accountLast4,
                merchant: item.merchant,
                date: item.date,
                referenceNumber: item.referenceNumber,
                hasRawBody: Boolean(item.body),
              },
              txDb
            );

            if (!existing) {
              const status = isAutoAdd && item.direction === 'debit' ? 'auto_added' : 'pending';
              const didInsert = await smsInboxRepo.insert(item, status, txDb);
              if (didInsert) {
                newInsertedCount++;

                if (status === 'auto_added') {
                  const matchedAcc = item.accountLast4
                    ? dbAccounts.find((a) => a.name.includes(item.accountLast4!))
                    : undefined;
                  const defaultAcc = dbAccounts.find((a) => a.is_default === 1) || dbAccounts[0];
                  const accId = matchedAcc?.id || defaultAcc?.id || 'acc_default_cash';
                  const catId =
                    dbCategories.find((c) => c.id === item.categoryHint)?.id ||
                    item.categoryHint ||
                    dbCategories[0]?.id ||
                    'cat_other';

                  await expensesRepo.create(
                    {
                      account_id: accId,
                      category_id: catId,
                      amount: item.amount,
                      note: item.merchant ? `Auto-added SMS: ${item.merchant}` : 'Auto-added from SMS',
                      date: item.date,
                      payment_mode: 'upi',
                    },
                    txDb
                  );
                  autoAddedCount++;
                }
              }
            }
          }
        });

        if (autoAddedCount > 0) {
          emitDataChange('expenses:changed');
          emitDataChange('accounts:changed');
        }

        await refresh();
        return { scanned: rawMessages.length, newItems: newInsertedCount };
      } catch (scanErr) {
        logPluginError('SMS', scanErr, { context: 'rescanInbox' });
        throw scanErr;
      } finally {
        setScanning(false);
      }
    },
    [refresh]
  );

  /**
   * Toggles the auto-add setting and persists to database settings.
   */
  const toggleAutoAdd = useCallback(
    async (enabled: boolean): Promise<void> => {
      await runInTransaction(async (txDb) => {
        await settingsRepo.set('sms_auto_add', enabled ? '1' : '0', txDb);
      });
      emitDataChange('settings:changed', { sms_auto_add: enabled ? '1' : '0' });
      setAutoAddEnabled(enabled);
    },
    []
  );

  const requestSmsAccessAndScan = useCallback(async (): Promise<boolean> => {
    const result = await requestSmsReadAccess();
    if (result !== 'granted') {
      setSmsAccessBlocked(result === 'blocked');
      setPermissionStatus('denied');
      return false;
    }
    setSmsAccessBlocked(false);
    setPermissionStatus('granted');
    await rescanInbox();
    return true;
  }, [rescanInbox]);

  return {
    items,
    repaymentSuggestions,
    accounts,
    categories,
    autoAddEnabled,
    loading,
    scanning,
    permissionStatus,
    showPermissionModal,
    setShowPermissionModal,
    smsAccessBlocked,
    requestSmsAccessAndScan,
    refresh,
    approveItem,
    rejectItem,
    bulkApprove,
    recordRepayment,
    rescanInbox,
    toggleAutoAdd,
  };
}
