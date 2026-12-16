/**
 * SpendSense - Full-Screen Settings Page
 * Single vertical scroll container (no drag-to-dismiss gesture interfering with scroll),
 * at most 6 compact sections, 320dp @ 1.5x text-scale safe.
 */

import React, { useState, useEffect } from 'react';
import {
  User,
  CreditCard,
  Bank,
  Wallet,
  Plus,
  Trash,
  PencilSimple,
  ArrowLeft,
  Clock,
  Repeat,
  SlidersHorizontal,
  FileText,
  ArrowCounterClockwise,
  Lock,
  EyeSlash,
  Database,
  ChatCircleDots,
  BookOpen,
} from '@/ui/icons';
import {
  Button,
  Input,
  BottomSheet,
  ConfirmDialog,
  SegmentedControl,
  GroupedList,
  GroupedRow,
  Switch,
} from '../../ui';
import { usePrivacy } from '../../core/privacy';
import { useSettings } from '../../core/data/useSettings';
import { useAccounts } from '../../core/data/useAccounts';
import { formatINR } from '../../core/format/currency';
import { useTheme } from '../../theme';
import { RecurringSection } from './RecurringSection';
import { AccountFormSheet } from './AccountFormSheet';
import { DataManagerScreen } from '../data/DataManagerScreen';
import { toast } from '../../ui/useToast';
import { SmsInboxSheet } from '../sms';
import { RemindersSettingsSection, ReminderLogModal } from '../reminders';
import { QuickAddNotificationToggle } from '../quickadd';
import { BudgetsSettingsSection } from '../budgets';
import { LearnedRulesSheet } from '../categorize';
import { useErrorInjection } from '../../core/test/errorInjection';
import { exportLogs } from '../../core/logging';
import type { Account, CreateAccountInput, UpdateAccountInput } from '../../db';

const CURRENCY_OPTIONS = [
  { symbol: '₹', code: 'INR', name: 'Indian Rupee' },
  { symbol: '$', code: 'USD', name: 'US Dollar' },
  { symbol: '€', code: 'EUR', name: 'Euro' },
  { symbol: '£', code: 'GBP', name: 'British Pound' },
  { symbol: '¥', code: 'JPY', name: 'Japanese Yen' },
  { symbol: 'د.إ', code: 'AED', name: 'UAE Dirham' },
];

export interface SettingsScreenProps {
  className?: string;
  onBack?: () => void;
  onOpenThemeStudio?: () => void;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  className = '',
  onBack,
}) => {
  useErrorInjection('SettingsScreen');
  const { getSetting, setSetting, clearAllData } = useSettings();
  const {
    accounts,
    refresh: refreshAccounts,
    addAccount,
    updateAccount,
    deleteAccount,
    setDefaultAccount,
  } = useAccounts();
  const { theme, setMode } = useTheme();
  const {
    isScreenshotSafe,
    toggleScreenshotSafe,
    isAmountsHidden,
    toggleAmountsHidden,
  } = usePrivacy();

  const [name, setName] = useState<string>('');
  const [isNameSaving, setIsNameSaving] = useState<boolean>(false);
  const [currency, setCurrency] = useState<string>('₹');
  const [budget, setBudget] = useState<string>('30000');
  const [isBudgetSaving, setIsBudgetSaving] = useState<boolean>(false);

  const [isDataManagerOpen, setIsDataManagerOpen] = useState<boolean>(false);
  const [isAccountSheetOpen, setIsAccountSheetOpen] = useState<boolean>(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [accountToDelete, setAccountToDelete] = useState<Account | null>(null);
  const [isDeletingAccount, setIsDeletingAccount] = useState<boolean>(false);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState<boolean>(false);
  const [isResetting, setIsResetting] = useState<boolean>(false);

  const [isSmsSheetOpen, setIsSmsSheetOpen] = useState<boolean>(false);
  const [isLearnedRulesOpen, setIsLearnedRulesOpen] = useState<boolean>(false);
  const [isBudgetsSheetOpen, setIsBudgetsSheetOpen] = useState<boolean>(false);
  const [isRecurringSheetOpen, setIsRecurringSheetOpen] = useState<boolean>(false);
  const [isRemindersSheetOpen, setIsRemindersSheetOpen] = useState<boolean>(false);
  const [isReminderLogOpen, setIsReminderLogOpen] = useState<boolean>(false);
  const [isExportingLogs, setIsExportingLogs] = useState<boolean>(false);

  useEffect(() => {
    if (!onBack || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const openOverlays = document.querySelectorAll(
        '[data-sheet-root="true"] [role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="alertdialog"]'
      );
      if (openOverlays.length > 0) return;
      e.preventDefault();
      onBack();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onBack]);

  const triggerHaptic = (duration = 10) => {
    if (typeof window !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(duration);
      } catch {
        // Ignore haptic errors on unsupported platforms
      }
    }
  };

  useEffect(() => {
    const storedName = getSetting('user_name', '');
    if (storedName) setName(storedName);

    const storedCurrency = getSetting('currency_symbol', '₹');
    if (storedCurrency) setCurrency(storedCurrency);

    const storedBudget = getSetting('monthly_budget', '30000');
    if (storedBudget) setBudget(storedBudget);
  }, [getSetting]);

  const handleSaveName = async () => {
    if (!name.trim()) return;
    setIsNameSaving(true);
    triggerHaptic(15);
    try {
      await setSetting('user_name', name.trim());
      toast.success('Name updated');
    } catch {
      toast.error('Failed to update name');
    } finally {
      setIsNameSaving(false);
    }
  };

  const handleSelectCurrency = async (newSymbol: string) => {
    setCurrency(newSymbol);
    triggerHaptic(10);
    try {
      await setSetting('currency_symbol', newSymbol);
      toast.success(`Currency set to ${newSymbol}`);
    } catch {
      toast.error('Failed to update currency');
    }
  };

  const handleSaveBudget = async () => {
    const num = parseFloat(budget);
    if (isNaN(num) || num < 0) {
      toast.error('Enter a valid budget amount');
      return;
    }
    setIsBudgetSaving(true);
    triggerHaptic(15);
    try {
      await setSetting('monthly_budget', String(num));
      toast.success('Budget updated');
    } catch {
      toast.error('Failed to update budget');
    } finally {
      setIsBudgetSaving(false);
    }
  };

  const handleSetDefaultAccount = async (id: string) => {
    triggerHaptic(10);
    try {
      await setDefaultAccount(id);
      await refreshAccounts();
      toast.success('Default wallet updated');
    } catch {
      toast.error('Failed to update default wallet');
    }
  };

  const handleOpenAddAccount = () => {
    triggerHaptic(8);
    setEditingAccount(null);
    setIsAccountSheetOpen(true);
  };

  const handleOpenEditAccount = (acc: Account) => {
    triggerHaptic(8);
    setEditingAccount(acc);
    setIsAccountSheetOpen(true);
  };

  const handleSaveAccount = async (input: CreateAccountInput | UpdateAccountInput) => {
    try {
      if (editingAccount) {
        await updateAccount({
          id: editingAccount.id,
          name: input.name,
          type: input.type,
          currency: input.currency,
          balance: input.balance,
        });
        toast.success('Wallet updated');
      } else {
        await addAccount({
          name: input.name || 'Account',
          type: input.type,
          currency: input.currency,
          balance: input.balance,
          is_default: input.is_default ? 1 : 0,
        });
        toast.success('Wallet added');
      }
      await refreshAccounts();
      setIsAccountSheetOpen(false);
    } catch {
      toast.error('Failed to save wallet');
    }
  };

  const handleConfirmDeleteAccount = async () => {
    if (!accountToDelete) return;
    setIsDeletingAccount(true);
    triggerHaptic(20);
    try {
      await deleteAccount(accountToDelete.id);
      await refreshAccounts();
      toast.success(`Deleted ${accountToDelete.name}`);
      setAccountToDelete(null);
    } catch {
      toast.error('Failed to delete wallet');
    } finally {
      setIsDeletingAccount(false);
    }
  };

  const handleResetDatabase = async () => {
    setIsResetting(true);
    triggerHaptic(30);
    try {
      await clearAllData();
      await refreshAccounts();
      setName('');
      setCurrency('₹');
      setBudget('30000');
      toast.success('Database reset to defaults');
      setIsResetConfirmOpen(false);
    } catch {
      toast.error('Failed to reset database');
    } finally {
      setIsResetting(false);
    }
  };

  const handleExportLogs = async () => {
    if (isExportingLogs) return;
    setIsExportingLogs(true);
    try {
      const res = await exportLogs();
      if (res.success) {
        toast.success('Diagnostic logs exported');
      } else {
        toast.error('Could not export logs');
      }
    } catch {
      toast.error('Could not export logs');
    } finally {
      setIsExportingLogs(false);
    }
  };

  const getAccountIcon = (type: string) => {
    switch (type) {
      case 'bank':
        return <Bank className="w-5 h-5" />;
      case 'card':
        return <CreditCard className="w-5 h-5" />;
      default:
        return <Wallet className="w-5 h-5" />;
    }
  };

  const parsedBudget = parseFloat(budget) || 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      data-settings-page="true"
      data-state="open"
      className={`fixed inset-0 z-[55] flex justify-center bg-[var(--bg-base)] text-[var(--text-primary)] overflow-hidden ${className}`}
    >
      <div className="w-full max-w-[430px] h-full flex flex-col bg-[var(--bg-base)] border-x border-[var(--border-hairline)] overflow-hidden">
        {/* Sticky Settings Header */}
        <header className="pt-[max(0.75rem,var(--ss-inset-top,0px))] px-3 pb-3 border-b border-[var(--border-hairline)] bg-[var(--bg-base)] flex items-center gap-2 shrink-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              data-ss-close="true"
              aria-label="Back"
              className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-surface-elevated)] active:scale-95 transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <div className="min-w-0 flex-1">
            <h1 className="type-title font-bold text-[var(--text-primary)] truncate">
              Settings
            </h1>
          </div>
        </header>

        {/* Single Vertical Scroll Container (no drag-to-dismiss interference) */}
        <div
          data-settings-scroll="true"
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y px-4 pt-4 pb-[max(2rem,calc(var(--ss-inset-bottom,0px)+1.5rem))] space-y-5"
        >
          {/* 1. Profile */}
          <GroupedList title="Profile">
            <div className="p-3.5 space-y-3">
              <div className="flex flex-wrap items-end gap-2 min-w-0">
                <div className="flex-1 min-w-[160px]">
                  <Input
                    label="Display Name"
                    placeholder="Your name"
                    value={name}
                    aria-label="Display Name"
                    prefixIcon={<User className="w-4 h-4" />}
                    onChange={(e) => setName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveName();
                    }}
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  isLoading={isNameSaving}
                  onClick={handleSaveName}
                  className="min-h-[44px] min-w-[64px] shrink-0"
                >
                  Save
                </Button>
              </div>

              <div
                role="radiogroup"
                aria-label="Currency Selector"
                className="grid grid-cols-3 gap-2 pt-1"
              >
                {CURRENCY_OPTIONS.map((curr) => {
                  const isSelected = currency === curr.symbol;
                  return (
                    <button
                      key={curr.code}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      aria-label={`${curr.name} (${curr.symbol})`}
                      onClick={() => handleSelectCurrency(curr.symbol)}
                      className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-left flex items-center justify-between gap-1 min-w-0 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                        isSelected
                          ? 'bg-[var(--accent-subtle)] border-[var(--accent)] text-[var(--accent)] font-semibold'
                          : 'bg-[var(--bg-glass-card)] border-[var(--border-hairline)] text-[var(--text-primary)]'
                      }`}
                    >
                      <span className="type-subhead font-semibold shrink-0">{curr.symbol}</span>
                      <span className="type-caption text-[var(--text-secondary)] truncate">{curr.code}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </GroupedList>

          {/* 2. Appearance & Display */}
          <GroupedList title="Appearance & Display">
            <div className="p-3">
              <SegmentedControl
                options={[
                  { value: 'light', label: 'Light' },
                  { value: 'dark', label: 'Dark' },
                ]}
                value={theme.mode}
                onChange={(val) => {
                  triggerHaptic(10);
                  setMode(val as 'light' | 'dark');
                }}
              />
            </div>

            <GroupedRow
              icon={<Lock size={20} />}
              title="Block Screenshots"
              rightElement={
                <Switch
                  checked={isScreenshotSafe}
                  onChange={toggleScreenshotSafe}
                  ariaLabel="Toggle Screenshot & App Switcher Masking"
                />
              }
            />

            <GroupedRow
              icon={<EyeSlash className="w-5 h-5" />}
              title="Hide Amounts"
              rightElement={
                <Switch
                  checked={isAmountsHidden}
                  onChange={toggleAmountsHidden}
                  ariaLabel="Toggle Hide Balance and Sensitive Amounts"
                />
              }
            />
          </GroupedList>

          {/* 3. Money & Wallets */}
          <GroupedList title="Money & Wallets">
            <div className="p-3.5">
              <div className="flex flex-wrap items-end gap-2 min-w-0">
                <div className="flex-1 min-w-[160px]">
                  <Input
                    label={`Monthly Budget (${currency})`}
                    type="number"
                    placeholder="30000"
                    value={budget}
                    aria-label="Monthly Budget Target"
                    onChange={(e) => setBudget(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveBudget();
                    }}
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  isLoading={isBudgetSaving}
                  onClick={handleSaveBudget}
                  className="min-h-[44px] min-w-[64px] shrink-0"
                >
                  Save
                </Button>
              </div>
            </div>

            <GroupedRow
              icon={<SlidersHorizontal className="w-5 h-5" />}
              title="Category Budgets"
              rightElement={
                <span className="type-footnote text-[var(--text-secondary)] font-tabular truncate">
                  {formatINR(parsedBudget, { showDecimals: false })}
                </span>
              }
              onClick={() => {
                triggerHaptic(8);
                setIsBudgetsSheetOpen(true);
              }}
            />

            {accounts.map((acc) => (
              <div
                key={acc.id}
                className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 select-none min-w-0"
              >
                <div className="flex items-center gap-3 flex-1 min-w-[140px]">
                  <div className="w-9 h-9 rounded-xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] flex items-center justify-center text-[var(--accent)] shrink-0">
                    {getAccountIcon(acc.type)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="type-subhead font-medium text-[var(--text-primary)] break-words leading-snug">
                      {acc.name}
                    </div>
                    <div className="type-footnote text-[var(--text-secondary)] font-tabular">
                      {acc.currency}{acc.balance.toLocaleString('en-IN')}
                      {acc.is_default === 1 ? ' · Default' : ''}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {acc.is_default !== 1 && (
                    <button
                      type="button"
                      onClick={() => handleSetDefaultAccount(acc.id)}
                      className="min-h-[44px] px-2.5 rounded-lg type-caption font-medium text-[var(--accent)] hover:bg-[var(--accent-subtle)] cursor-pointer"
                    >
                      Set Default
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`Edit ${acc.name} account`}
                    onClick={() => handleOpenEditAccount(acc)}
                    className="min-w-[44px] min-h-[44px] rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-elevated)] flex items-center justify-center cursor-pointer"
                  >
                    <PencilSimple className="w-4 h-4" />
                  </button>
                  {acc.is_default !== 1 && (
                    <button
                      type="button"
                      aria-label={`Delete ${acc.name} account`}
                      onClick={() => {
                        triggerHaptic(12);
                        setAccountToDelete(acc);
                      }}
                      className="min-w-[44px] min-h-[44px] rounded-xl text-[var(--semantic-expense)] hover:bg-[var(--semantic-expense-subtle)] flex items-center justify-center cursor-pointer"
                    >
                      <Trash className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}

            <div className="px-4 py-2.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                leftIcon={<Plus className="w-4 h-4" />}
                onClick={handleOpenAddAccount}
                className="w-full min-h-[44px]"
              >
                Add Wallet
              </Button>
            </div>
          </GroupedList>

          {/* 4. Automation */}
          <GroupedList title="Automation">
            <div className="p-2">
              <QuickAddNotificationToggle />
            </div>

            <GroupedRow
              icon={<ChatCircleDots className="w-5 h-5" />}
              title="Detected SMS Inbox"
              onClick={() => {
                triggerHaptic(8);
                setIsSmsSheetOpen(true);
              }}
            />

            <GroupedRow
              icon={<Repeat className="w-5 h-5" />}
              title="Recurring Expenses"
              onClick={() => {
                triggerHaptic(8);
                setIsRecurringSheetOpen(true);
              }}
            />

            <GroupedRow
              icon={<Clock className="w-5 h-5" />}
              title="Lending Reminders"
              onClick={() => {
                triggerHaptic(8);
                setIsRemindersSheetOpen(true);
              }}
            />
          </GroupedList>

          {/* 5. Backup & Restore */}
          <GroupedList title="Backup & Restore">
            <GroupedRow
              icon={<Database className="w-5 h-5" />}
              title="Backups, Export & Restore"
              onClick={() => {
                triggerHaptic(10);
                setIsDataManagerOpen(true);
              }}
            />
          </GroupedList>

          {/* 6. Advanced */}
          <GroupedList title="Advanced">
            <GroupedRow
              icon={<BookOpen className="w-5 h-5" />}
              title="Categorizer Rules"
              onClick={() => {
                triggerHaptic(8);
                setIsLearnedRulesOpen(true);
              }}
            />

            <GroupedRow
              icon={<Clock className="w-5 h-5" />}
              title="Reminder History"
              rightElement={
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setIsReminderLogOpen(true)}
                  className="min-h-[44px] px-3"
                >
                  History
                </Button>
              }
            />

            <GroupedRow
              icon={<FileText className="w-5 h-5" />}
              title="Export Diagnostic Logs"
              rightElement={
                isExportingLogs ? (
                  <span className="type-caption text-[var(--text-secondary)]">Exporting...</span>
                ) : undefined
              }
              onClick={handleExportLogs}
            />

            <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
              <div className="type-subhead font-medium text-[var(--semantic-expense)] min-w-0">
                Reset All App Data
              </div>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                leftIcon={<ArrowCounterClockwise className="w-4 h-4" />}
                className="min-h-[44px] shrink-0"
                onClick={() => {
                  triggerHaptic(15);
                  setIsResetConfirmOpen(true);
                }}
              >
                Reset All Data
              </Button>
            </div>
          </GroupedList>
        </div>
      </div>

      {/* Add/Edit Wallet BottomSheet */}
      <AccountFormSheet
        isOpen={isAccountSheetOpen}
        onClose={() => setIsAccountSheetOpen(false)}
        initialData={editingAccount}
        onSave={handleSaveAccount}
        defaultCurrency={currency}
      />

      {/* Delete Wallet Confirm Dialog */}
      <ConfirmDialog
        isOpen={Boolean(accountToDelete)}
        onClose={() => setAccountToDelete(null)}
        onConfirm={handleConfirmDeleteAccount}
        title="Delete Account?"
        description={
          accountToDelete ? (
            <span>
              Delete <strong>{accountToDelete.name}</strong>?
            </span>
          ) : undefined
        }
        confirmText="Delete"
        cancelText="Cancel"
        isDestructive={true}
        isLoading={isDeletingAccount}
      />

      {/* Reset All Data Confirm Dialog */}
      <ConfirmDialog
        isOpen={isResetConfirmOpen}
        onClose={() => setIsResetConfirmOpen(false)}
        onConfirm={handleResetDatabase}
        title="Reset All Data?"
        description="Permanently delete all records and restore defaults."
        confirmText="Reset"
        cancelText="Cancel"
        isDestructive={true}
        isLoading={isResetting}
      />

      {/* Sub-pages / Sheets */}
      <BottomSheet
        isOpen={isDataManagerOpen}
        onClose={() => setIsDataManagerOpen(false)}
        title="Data & Backups"
        maxHeight="95vh"
      >
        <DataManagerScreen onBack={() => setIsDataManagerOpen(false)} />
      </BottomSheet>

      <BottomSheet
        isOpen={isBudgetsSheetOpen}
        onClose={() => setIsBudgetsSheetOpen(false)}
        title="Category Budgets"
        maxHeight="92vh"
      >
        <BudgetsSettingsSection />
      </BottomSheet>

      <BottomSheet
        isOpen={isRecurringSheetOpen}
        onClose={() => setIsRecurringSheetOpen(false)}
        title="Recurring Expenses"
        maxHeight="92vh"
      >
        <RecurringSection currencySymbol={currency} />
      </BottomSheet>

      <BottomSheet
        isOpen={isRemindersSheetOpen}
        onClose={() => setIsRemindersSheetOpen(false)}
        title="Lending Reminders"
        maxHeight="92vh"
      >
        <RemindersSettingsSection />
      </BottomSheet>

      <ReminderLogModal
        isOpen={isReminderLogOpen}
        onClose={() => setIsReminderLogOpen(false)}
      />

      <SmsInboxSheet
        isOpen={isSmsSheetOpen}
        onClose={() => setIsSmsSheetOpen(false)}
      />

      <LearnedRulesSheet
        isOpen={isLearnedRulesOpen}
        onClose={() => setIsLearnedRulesOpen(false)}
      />
    </div>
  );
};

export default SettingsScreen;
