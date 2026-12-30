/**
 * SpendSense v2 - useSmsInbox Reactive Hook
 * Manages detected SMS messages, review queue, auto-add toggle,
 * permission checks, native SharedPreferences queue drain on open/resume,
 * Telephony inbox scan, and intelligent loan repayment matching.
 */

import { Capacitor } from '@capacitor/core';
import { useState, useEffect, useCallback } from 'react';
import {
  expensesRepo,
  accountsRepo,
  borrowersRepo,
  categoriesRepo,
  lendingsRepo,
  paymentsRepo,
  settingsRepo,
  runInTransaction,
  type Account,
  type Borrower,
  type Category,
  type LendingWithDetails,
  type SmsInboxItem,
} from '../../db';
import { emitDataChange, subscribeDataChange } from '../../core/data/dataEvents';
import { checkPermission } from '../../core/permissions/permissionHelper';
import { smsInboxRepo } from './smsInboxRepo';
import { foreignCurrencyOf } from './foreignCurrency';
import { inferCategory } from './parser/patterns';
import {
  capacitorSmsBridge,
  importPastedSms,
  importRawMessages,
  requestSmsReadAccess,
  syncNativeSms,
  syncNativeSmsAfterResume,
  SMS_AUTO_ADD_SINCE_SETTING_KEY,
  SMS_ENABLED_AT_SETTING_KEY,
  SMS_LAST_SCAN_SETTING_KEY,
  type PasteResult,
  type SmsSyncDependencies,
} from './smsQueueSync';
import { logPluginError, logError } from '@/core/logging';
import type { RawSmsMessage } from './parser/types';
import { looksLikePersonTransfer, suggestRepayment } from './repaymentMatch';
import {
  moveSmsEntryToExpense,
  moveSmsEntryToLending,
  moveSmsEntryToRepayment,
  undoSmsEntry,
  type MoveToLendingInput,
  type SmsActivityDeps,
} from './smsActivityService';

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
  /** What the app already added from messages, newest first. */
  addedItems: SmsInboxItem[];
  borrowers: Borrower[];
  /** Open loans, both ways: money in pays back one you gave, money out one you took. */
  openLoans: LendingWithDetails[];
  accounts: Account[];
  categories: Category[];
  autoAddEnabled: boolean;
  /** Pending payments that may already be in the app; Approve all leaves them out. */
  possibleDuplicateIds: ReadonlySet<string>;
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
  bulkReject: (ids?: string[]) => Promise<number>;
  recordRepayment: (smsItem: SmsInboxItem, lendingId: string) => Promise<void>;
  /** Saves a message as a loan, replacing whatever it had added before. */
  saveAsLoan: (item: SmsInboxItem, input: MoveToLendingInput) => Promise<void>;
  /** Takes back what a message added and puts it in the review list again. */
  undoItem: (item: SmsInboxItem) => Promise<void>;
  rescanInbox: (customMessages?: RawSmsMessage[]) => Promise<{ scanned: number; newItems: number }>;
  /** Checks one pasted message. Works without SMS access; the text isn't kept. */
  addPastedMessage: (text: string) => Promise<PasteResult>;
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
  borrowersRepo,
  categoriesRepo,
  settingsRepo,
  lendingsRepo,
  paymentsRepo,
  runInTransaction,
  emitDataChange,
};

const ACTIVITY_DEPS: SmsActivityDeps = {
  smsInboxRepo,
  expensesRepo,
  borrowersRepo,
  lendingsRepo,
  paymentsRepo,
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
  const [addedItems, setAddedItems] = useState<SmsInboxItem[]>([]);
  const [borrowers, setBorrowers] = useState<Borrower[]>([]);
  const [openLoans, setOpenLoans] = useState<LendingWithDetails[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [autoAddEnabled, setAutoAddEnabled] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [scanning, setScanning] = useState<boolean>(false);
  const [permissionStatus, setPermissionStatus] = useState<'granted' | 'denied' | 'prompt'>('prompt');
  const [showPermissionModal, setShowPermissionModal] = useState<boolean>(false);
  const [smsAccessBlocked, setSmsAccessBlocked] = useState<boolean>(false);

  const [possibleDuplicateIds, setPossibleDuplicateIds] = useState<ReadonlySet<string>>(new Set());

  const refresh = useCallback(async () => {
    try {
      setLoading(true);

      // Load settings, pending items, accounts, categories, and lendings concurrently
      const [pendingList, settingVal, accList, catList, lendingsList, duplicateIds, added, people] = await Promise.all([
        smsInboxRepo.getPending(),
        settingsRepo.get('sms_auto_add'),
        accountsRepo.getAll(),
        categoriesRepo.getAll(),
        lendingsRepo.getAll('pending'),
        smsInboxRepo.getPossibleDuplicateIds(),
        smsInboxRepo.getAdded(),
        borrowersRepo.getAll(),
      ]);

      const isAutoAdd = settingVal === '1' || settingVal === 'true';
      setAutoAddEnabled(isAutoAdd);
      setItems(pendingList);
      setAddedItems(added);
      setBorrowers(people);
      setPossibleDuplicateIds(new Set(duplicateIds));
      setAccounts(accList);
      setCategories(catList);

      // Suggest a loan for each credit message (money received)
      const open = lendingsList.filter((l) => (l.remaining_amount ?? l.amount) > 0.009);
      const lentOpen = open.filter((l) => l.type === 'lent');
      setOpenLoans(open);
      const suggestions: RepaymentSuggestion[] = [];
      for (const smsItem of pendingList) {
        if (smsItem.direction !== 'credit') continue;
        const match = suggestRepayment(smsItem, lentOpen);
        if (!match) continue;
        // A suggestion must be recordable: it can't be more than what's still owed.
        if (smsItem.amount > (match.lending.remaining_amount ?? match.lending.amount) + 0.0001) continue;
        const name = match.lending.borrower_name || 'Someone';
        suggestions.push({
          smsItem,
          lending: match.lending,
          borrowerName: name,
          matchedReason:
            match.strength === 'exact'
              ? `Name and amount match ${name}`
              : match.strength === 'name'
                ? `Name matches ${name}`
                : `Same amount as ${name}'s loan`,
        });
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

  // Another screen, or a message that just arrived, changed the list.
  useEffect(() => subscribeDataChange('sms:changed', () => void refresh()), [refresh]);

  /**
   * Approves a detected transaction and creates an expense record.
   */
  const approveItem = useCallback(
    async (item: SmsInboxItem, overrides?: ApproveItemOverrides): Promise<void> => {
      // Money received is never an expense; it's recorded against a loan or dismissed.
      if (item.direction === 'credit') return;
      const foreign = foreignCurrencyOf(item);
      if (foreign && overrides?.amount === undefined) {
        throw new Error('A foreign-currency payment needs the amount charged');
      }
      let accountId = overrides?.accountId;
      if (!accountId) {
        const byCard = item.account_last4 ? accounts.find((a) => a.name.includes(item.account_last4!)) : undefined;
        accountId = (byCard ?? accounts.find((a) => a.is_default === 1) ?? accounts[0])?.id || 'acc_default_cash';
      }
      let categoryId = overrides?.categoryId;
      if (!categoryId) {
        const guess = inferCategory(foreign?.payee ?? item.merchant, '');
        categoryId = (categories.find((c) => c.id === guess) ?? categories[0])?.id || 'cat_other';
      }
      const payee = overrides?.merchant ?? foreign?.payee ?? item.merchant;
      const note = overrides?.note ?? (payee ? `SMS: ${payee}` : 'Auto-parsed from SMS alert');

      await moveSmsEntryToExpense(item.id, { accountId, categoryId, amount: overrides?.amount, note }, ACTIVITY_DEPS);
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
      emitDataChange('sms:changed');
      await refresh();
    },
    [refresh]
  );

  /**
   * Dismisses all pending items (or the provided IDs) from the review queue atomically.
   */
  const bulkReject = useCallback(
    async (ids?: string[]): Promise<number> => {
      const targetIds = ids ?? items.map((i) => i.id);
      if (targetIds.length === 0) return 0;
      const count = await runInTransaction((txDb) => smsInboxRepo.rejectPending(targetIds, txDb));
      if (count > 0) {
        emitDataChange('sms:changed');
      }
      await refresh();
      return count;
    },
    [items, refresh]
  );

  /**
   * Bulk approves pending debits in a single transaction. Leaves out the ones that need a
   * decision: foreign currency, payments that may already be in the app, and money that
   * may have gone to a person.
   */
  const bulkApprove = useCallback(
    async (itemsToApprove?: SmsInboxItem[]): Promise<number> => {
      const candidates = (itemsToApprove || items).filter(
        (i) =>
          i.direction === 'debit' &&
          !foreignCurrencyOf(i) &&
          !possibleDuplicateIds.has(i.id) &&
          !looksLikePersonTransfer(i.merchant, borrowers).isPerson
      );
      if (candidates.length === 0) return 0;

      const defaultAcc = accounts.find((a) => a.is_default === 1) || accounts[0];
      const defaultAccId = defaultAcc?.id || 'acc_default_cash';

      let count = 0;
      await runInTransaction(async (txDb) => {
        for (const item of candidates) {
          let catId = categories[0]?.id || 'cat_other';
          const inferredCatId = inferCategory(item.merchant, '');
          if (inferredCatId) {
            const foundCat = categories.find((c) => c.id === inferredCatId);
            if (foundCat) catId = foundCat.id;
          }

          let accId = defaultAccId;
          if (item.account_last4) {
            const foundAcc = accounts.find((a) => a.name.includes(item.account_last4!));
            if (foundAcc) accId = foundAcc.id;
          }

          const expense = await expensesRepo.create(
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

          await smsInboxRepo.setLink(item.id, 'approved', 'expense', expense.id, txDb);
          count++;
        }
      });

      emitDataChange('expenses:changed');
      emitDataChange('accounts:changed');
      emitDataChange('sms:changed');
      await refresh();
      return count;
    },
    [accounts, borrowers, categories, items, possibleDuplicateIds, refresh]
  );

  /** Records a message as a repayment on a loan. */
  const recordRepayment = useCallback(
    async (smsItem: SmsInboxItem, lendingId: string): Promise<void> => {
      await moveSmsEntryToRepayment(smsItem.id, lendingId, ACTIVITY_DEPS);
      await refresh();
    },
    [refresh]
  );

  const saveAsLoan = useCallback(
    async (item: SmsInboxItem, input: MoveToLendingInput): Promise<void> => {
      await moveSmsEntryToLending(item.id, input, ACTIVITY_DEPS);
      await refresh();
    },
    [refresh]
  );

  const undoItem = useCallback(
    async (item: SmsInboxItem): Promise<void> => {
      await undoSmsEntry(item.id, ACTIVITY_DEPS);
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
        const { inserted } = await importRawMessages(DEFAULT_SYNC_DEPS, rawMessages);
        await refresh();
        return { scanned: rawMessages.length, newItems: inserted };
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
      const now = String(Date.now());
      await runInTransaction(async (txDb) => {
        const prev = await settingsRepo.get('sms_auto_add', txDb);
        const wasEnabled = prev === '1' || prev === 'true';
        await settingsRepo.set('sms_auto_add', enabled ? '1' : '0', txDb);
        if (enabled) {
          const [sinceRaw, enabledAtRaw, lastScanRaw] = await Promise.all([
            settingsRepo.get(SMS_AUTO_ADD_SINCE_SETTING_KEY, txDb),
            settingsRepo.get(SMS_ENABLED_AT_SETTING_KEY, txDb),
            settingsRepo.get(SMS_LAST_SCAN_SETTING_KEY, txDb),
          ]);
          const since = Number(sinceRaw);
          // Only messages that arrive from now on; earlier ones are never backfilled or auto-added.
          if (!wasEnabled || !(since > 0)) {
            await settingsRepo.set(SMS_AUTO_ADD_SINCE_SETTING_KEY, now, txDb);
          }
          if (!(Number(enabledAtRaw) > 0) && !(Number(lastScanRaw) > 0)) {
            await settingsRepo.set(SMS_ENABLED_AT_SETTING_KEY, now, txDb);
          }
          if (!(Number(lastScanRaw) > 0)) {
            await settingsRepo.set(SMS_LAST_SCAN_SETTING_KEY, now, txDb);
          }
        }
      });
      emitDataChange('settings:changed', { sms_auto_add: enabled ? '1' : '0' });
      setAutoAddEnabled(enabled);
    },
    []
  );

  const addPastedMessage = useCallback(
    async (text: string): Promise<PasteResult> => {
      const result = await importPastedSms(DEFAULT_SYNC_DEPS, text);
      if (result.status === 'added') await refresh();
      return result;
    },
    [refresh]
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
    const [lastScanRaw, enabledAtRaw] = await Promise.all([
      settingsRepo.get(SMS_LAST_SCAN_SETTING_KEY),
      settingsRepo.get(SMS_ENABLED_AT_SETTING_KEY),
    ]);
    const isFirstEnable = !(Number(lastScanRaw) > 0) && !(Number(enabledAtRaw) > 0);
    if (isFirstEnable) {
      const now = String(Date.now());
      await runInTransaction(async (txDb) => {
        await settingsRepo.set(SMS_ENABLED_AT_SETTING_KEY, now, txDb);
        await settingsRepo.set(SMS_LAST_SCAN_SETTING_KEY, now, txDb);
      });
      await refresh();
      return true;
    }
    await rescanInbox();
    return true;
  }, [refresh, rescanInbox]);

  return {
    items,
    repaymentSuggestions,
    addedItems,
    borrowers,
    openLoans,
    accounts,
    categories,
    autoAddEnabled,
    possibleDuplicateIds,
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
    bulkReject,
    recordRepayment,
    saveAsLoan,
    undoItem,
    rescanInbox,
    addPastedMessage,
    toggleAutoAdd,
  };
}
