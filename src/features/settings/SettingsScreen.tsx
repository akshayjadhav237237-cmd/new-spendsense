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
import { useTheme, applyThemeTokens, loadAccentPalette, saveAccentPalette, type AccentPalette } from '../../theme';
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
  const [accentPalette, setAccentPalette] = useState<AccentPalette>(() => loadAccentPalette());
  const changeAccent = (next: AccentPalette) => {
    saveAccentPalette(next);
    setAccentPalette(next);
    applyThemeTokens(theme);
  };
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
      toast.error("Couldn't update name");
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
      toast.error("Couldn't update currency");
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
      toast.error("Couldn't update budget");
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
      toast.error("Couldn't update default wallet");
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
        if (input.is_default && !editingAccount.is_default) {
          await setDefaultAccount(editingAccount.id);
        }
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
    } catch (err) {
      toast.error("Couldn't save wallet");
      // Let the form stay open with what was typed
      throw err;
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
      toast.error("Couldn't delete wallet");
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
      toast.success('All data erased');
      setIsResetConfirmOpen(false);
    } catch {
      toast.error("Couldn't erase data");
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
        toast.success('Error log exported');
      } else {
        toast.error("Couldn't export logs");
      }
    } catch {
      toast.error("Couldn't export logs");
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
      className={`fixed inset-0 z-[55] flex justify-center ss-ambient text-[var(--text-primary)] overflow-hidden ${className}`}
    >
      <div className="w-full max-w-[430px] h-full flex flex-col overflow-hidden">
        {/* Sticky Settings Header */}
        <header className="pt-[max(0.75rem,var(--ss-inset-top,0px))] px-3 pb-2 flex items-center gap-2 shrink-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              data-ss-close="true"
              aria-label="Back"
              className="min-w-[44px] min-h-[44px] rounded-full glass-flat flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <div className="min-w-0 flex-1">
            <h1 className="type-title text-[var(--text-primary)] truncate">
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
                    label="Display name"
                    placeholder="Your name"
                    value={name}
                    aria-label="Display name"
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
                aria-label="Currency"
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
                      className={`min-h-[44px] px-2.5 py-2 rounded-[16px] border text-left flex items-center justify-between gap-1 min-w-0 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                        isSelected
                          ? 'bg-[var(--accent)] text-[var(--accent-foreground)] border-transparent font-semibold'
                          : 'bg-[var(--bg-glass)] border-[var(--glass-border)] text-[var(--text-primary)]'
                      }`}
                    >
                      <span className="type-subhead font-semibold shrink-0">{curr.symbol}</span>
                      <span className={`type-caption truncate ${isSelected ? 'opacity-80' : 'text-[var(--text-secondary)]'}`}>{curr.code}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </GroupedList>

          {/* 2. Appearance */}
          <GroupedList title="Appearance">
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
            <div className="flex items-center justify-between gap-3 px-4 pb-3">
              <span className="type-subhead text-[var(--text-primary)]">Colour</span>
              <div role="radiogroup" aria-label="Colour" className="flex gap-2">
                {([
                  { id: 'indigo', label: 'Purple', swatch: 'oklch(0.48 0.13 277)' },
                  { id: 'black', label: 'Black', swatch: 'oklch(0.21 0.006 285)' },
                ] as const).map((opt) => {
                  const on = accentPalette === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => {
                        triggerHaptic(10);
                        changeAccent(opt.id);
                      }}
                      className={`flex min-h-[44px] items-center gap-2 rounded-full border px-3 type-footnote font-medium transition-colors ${
                        on
                          ? 'border-[var(--accent)] text-[var(--text-primary)] font-semibold'
                          : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="h-5 w-5 rounded-full ring-2 ring-[var(--bg-surface)]"
                        style={{ background: opt.swatch }}
                      />
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <GroupedRow
              icon={<Lock size={20} />}
              title="Block screenshots"
              rightElement={
                <Switch
                  checked={isScreenshotSafe}
                  onChange={toggleScreenshotSafe}
                  ariaLabel="Block screenshots"
                />
              }
            />

            <GroupedRow
              icon={<EyeSlash className="w-5 h-5" />}
              title="Hide amounts"
              rightElement={
                <Switch
                  checked={isAmountsHidden}
                  onChange={toggleAmountsHidden}
                  ariaLabel="Hide amounts"
                />
              }
            />
          </GroupedList>

          {/* 3. Money & Wallets */}
          <GroupedList title="Money & wallets">
            <div className="p-3.5">
              <div className="flex flex-wrap items-end gap-2 min-w-0">
                <div className="flex-1 min-w-[160px]">
                  <Input
                    label={`Monthly budget (${currency})`}
                    type="number"
                    placeholder="30000"
                    value={budget}
                    aria-label="Monthly budget"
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
              title="Category budgets"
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
                  <div className="w-9 h-9 rounded-full bg-[var(--accent-subtle)] flex items-center justify-center text-[var(--accent)] shrink-0">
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
                      Set default
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`Edit ${acc.name} account`}
                    onClick={() => handleOpenEditAccount(acc)}
                    className="min-w-[44px] min-h-[44px] rounded-[16px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-elevated)] flex items-center justify-center cursor-pointer"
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
                      className="min-w-[44px] min-h-[44px] rounded-[16px] text-[var(--semantic-expense)] hover:bg-[var(--semantic-expense-subtle)] flex items-center justify-center cursor-pointer"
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
                Add wallet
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
              title="Bank SMS"
              onClick={() => {
                triggerHaptic(8);
                setIsSmsSheetOpen(true);
              }}
            />

            <GroupedRow
              icon={<Repeat className="w-5 h-5" />}
              title="Recurring expenses"
              onClick={() => {
                triggerHaptic(8);
                setIsRecurringSheetOpen(true);
              }}
            />

            <GroupedRow
              icon={<Clock className="w-5 h-5" />}
              title="Lending reminders"
              onClick={() => {
                triggerHaptic(8);
                setIsRemindersSheetOpen(true);
              }}
            />
          </GroupedList>

          {/* 5. Backup & Restore */}
          <GroupedList title="Backup & restore">
            <GroupedRow
              icon={<Database className="w-5 h-5" />}
              title="Backups"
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
              title="Category rules"
              onClick={() => {
                triggerHaptic(8);
                setIsLearnedRulesOpen(true);
              }}
            />

            <GroupedRow
              icon={<Clock className="w-5 h-5" />}
              title="Reminder history"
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
              title="Export error log"
              rightElement={
                isExportingLogs ? (
                  <span className="type-caption text-[var(--text-secondary)]">Exporting...</span>
                ) : undefined
              }
              onClick={handleExportLogs}
            />

            <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
              <div className="type-subhead font-medium text-[var(--semantic-expense)] min-w-0">
                Erase all data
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
                Erase all data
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
        title="Delete account?"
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

      {/* Erase all data Confirm Dialog */}
      <ConfirmDialog
        isOpen={isResetConfirmOpen}
        onClose={() => setIsResetConfirmOpen(false)}
        onConfirm={handleResetDatabase}
        title="Erase all data?"
        description="Everything on this phone will be deleted. This can't be undone."
        confirmText="Reset"
        cancelText="Cancel"
        isDestructive={true}
        isLoading={isResetting}
      />

      {/* Sub-pages / Sheets */}
      <BottomSheet
        isOpen={isDataManagerOpen}
        onClose={() => setIsDataManagerOpen(false)}
        title="Data & backups"
        maxHeight="95vh"
      >
        <DataManagerScreen onBack={() => setIsDataManagerOpen(false)} />
      </BottomSheet>

      <BottomSheet
        isOpen={isBudgetsSheetOpen}
        onClose={() => setIsBudgetsSheetOpen(false)}
        title="Category budgets"
        maxHeight="92vh"
      >
        <BudgetsSettingsSection />
      </BottomSheet>

      <BottomSheet
        isOpen={isRecurringSheetOpen}
        onClose={() => setIsRecurringSheetOpen(false)}
        title="Recurring expenses"
        maxHeight="92vh"
      >
        <RecurringSection currencySymbol={currency} />
      </BottomSheet>

      <BottomSheet
        isOpen={isRemindersSheetOpen}
        onClose={() => setIsRemindersSheetOpen(false)}
        title="Lending reminders"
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
