/**
 * SpendSense - Full-Screen Settings Page
 * Single vertical scroll container (no drag-to-dismiss gesture interfering with scroll),
 * at most 6 compact sections, 320dp @ 1.5x text-scale safe.
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useCategoryStyle, setCategoryStyle } from '../expenses/categoryStyle';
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
  Sun,
  Moon,
  CaretDown,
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
import { useTheme } from '../../theme';
import { Money } from '../../ui/Money';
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
import { formatSignedBalance } from './walletBalance';
import { takeSettingsFocus } from './settingsFocus';
import { PrivacyPolicySheet } from './PrivacyPolicySheet';
import type { Account, CreateAccountInput, UpdateAccountInput } from '../../db';

const CURRENCY_OPTIONS = [
  { symbol: '₹', code: 'INR', name: 'Indian rupee' },
  { symbol: '$', code: 'USD', name: 'US dollar' },
  { symbol: '€', code: 'EUR', name: 'Euro' },
  { symbol: '£', code: 'GBP', name: 'British pound' },
  { symbol: '¥', code: 'JPY', name: 'Japanese yen' },
  { symbol: 'د.إ', code: 'AED', name: 'UAE dirham' },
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
  const { getSetting, setSetting, clearAllData, loading: settingsLoading } = useSettings();
  const {
    accounts,
    refresh: refreshAccounts,
    addAccount,
    updateAccount,
    deleteAccount,
    setDefaultAccount,
  } = useAccounts();
  const { theme, setMode } = useTheme();
  const categoryStyle = useCategoryStyle();
  const {
    isScreenshotSafe,
    toggleScreenshotSafe,
    isAmountsHidden,
    toggleAmountsHidden,
  } = usePrivacy();

  const [name, setName] = useState<string>('');
  const [currency, setCurrency] = useState<string>('₹');
  const [budget, setBudget] = useState<string>('');
  const [budgetError, setBudgetError] = useState<string | undefined>(undefined);
  // Settings apply on their own: no Save buttons, no toasts. A field says "Saved" for a moment.
  const [savedField, setSavedField] = useState<'name' | 'budget' | null>(null);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const storedRef = useRef<{ name: string; budget: string }>({ name: '', budget: '' });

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
  const [isPrivacyPolicyOpen, setIsPrivacyPolicyOpen] = useState<boolean>(false);
  const [focusTarget] = useState(takeSettingsFocus);
  const [isAdvancedOpen, setIsAdvancedOpen] = useState<boolean>(focusTarget === 'budget');
  const budgetRowRef = useRef<HTMLDivElement>(null);
  const prefersReducedMotion = useReducedMotion();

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

  // Opened from Home's "Set a budget": go straight to the field.
  useEffect(() => {
    if (focusTarget !== 'budget') return;
    const row = budgetRowRef.current;
    row?.scrollIntoView?.({ block: 'center' });
    row?.querySelector('input')?.focus({ preventScroll: true });
  }, [focusTarget]);

  const triggerHaptic = (duration = 10) => {
    if (typeof window !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(duration);
      } catch {
        // Ignore haptic errors on unsupported platforms
      }
    }
  };

  // Load stored values once; later settings refreshes must not overwrite what you're typing.
  const loadedRef = useRef(false);
  useEffect(() => {
    const storedName = getSetting('user_name', '') || '';
    const storedCurrency = getSetting('currency_symbol', '₹') || '₹';
    const storedBudget = getSetting('monthly_budget') || getSetting('budget') || '';
    storedRef.current = { name: storedName, budget: storedBudget };
    setCurrency(storedCurrency);
    if (!loadedRef.current && !settingsLoading) {
      loadedRef.current = true;
      setName(storedName);
      setBudget(storedBudget);
    }
  }, [getSetting, settingsLoading]);

  const flashSaved = useCallback((field: 'name' | 'budget') => {
    setSavedField(field);
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    savedTimerRef.current = setTimeout(() => setSavedField(null), 1600);
  }, []);
  useEffect(() => () => {
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
  }, []);

  const commitName = useCallback(async (value: string) => {
    const next = value.trim();
    // Nothing to save: empty, or the same as what's stored.
    if (!next || next === storedRef.current.name) return;
    storedRef.current.name = next;
    try {
      await setSetting('user_name', next);
      flashSaved('name');
    } catch {
      toast.error("Couldn't save your name");
    }
  }, [setSetting, flashSaved]);

  const commitBudget = useCallback(async (value: string, showError: boolean) => {
    const isEmpty = !value.trim();
    // Clearing the field removes the budget, but only once you leave it: you may be about to retype.
    if (isEmpty && !showError) return;
    const num = isEmpty ? 0 : parseFloat(value);
    if (isNaN(num) || num < 0) {
      if (showError) setBudgetError('Enter an amount, or leave it empty');
      return;
    }
    setBudgetError(undefined);
    const next = num > 0 ? String(num) : '';
    if (next === storedRef.current.budget) return;
    storedRef.current.budget = next;
    try {
      await setSetting('monthly_budget', next);
      // The old key is only a fallback; drop it so a cleared budget stays cleared.
      if (!next && getSetting('budget')) await setSetting('budget', '');
      flashSaved('budget');
    } catch {
      toast.error("Couldn't save the budget");
    }
  }, [setSetting, getSetting, flashSaved]);

  // Save shortly after you stop typing.
  useEffect(() => {
    if (!loadedRef.current) return;
    const t = setTimeout(() => void commitName(name), 900);
    return () => clearTimeout(t);
  }, [name, commitName]);
  useEffect(() => {
    if (!loadedRef.current) return;
    const t = setTimeout(() => void commitBudget(budget, false), 900);
    return () => clearTimeout(t);
  }, [budget, commitBudget]);

  const handleSelectCurrency = async (newSymbol: string) => {
    if (newSymbol === currency) return;
    setCurrency(newSymbol);
    triggerHaptic(10);
    try {
      await setSetting('currency_symbol', newSymbol);
    } catch {
      toast.error("Couldn't change the currency");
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
          name: input.name || 'Wallet',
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
      storedRef.current = { name: '', budget: '' };
      setName('');
      setCurrency('₹');
      setBudget('');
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
              <Input
                label="Display name"
                placeholder="Your name"
                value={name}
                aria-label="Display name"
                prefixIcon={<User className="w-4 h-4" />}
                suffixText={savedField === 'name' ? 'Saved' : undefined}
                autoComplete="off"
                enterKeyHint="done"
                className="border-[var(--border-subtle)]"
                onChange={(e) => setName(e.target.value)}
                onBlur={() => void commitName(name)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                }}
              />

              <div
                role="radiogroup"
                aria-label="Currency"
                className="grid grid-cols-3 gap-1.5 pt-1 min-[360px]:grid-cols-6"
              >
                {CURRENCY_OPTIONS.map((curr) => {
                  const isSelected = currency === curr.symbol;
                  return (
                    <button
                      key={curr.code}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      aria-label={curr.name}
                      onClick={() => handleSelectCurrency(curr.symbol)}
                      className={`min-w-0 min-h-[44px] px-1 rounded-[16px] border flex items-center justify-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                        isSelected
                          ? 'bg-[var(--accent)] text-[var(--accent-foreground)] border-transparent font-semibold'
                          : 'bg-[var(--bg-glass)] border-[var(--border-subtle)] text-[var(--text-primary)]'
                      }`}
                    >
                      <span className="type-subhead font-semibold">{curr.symbol}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </GroupedList>

          {/* 2. Appearance */}
          <GroupedList title="Appearance">
            <div className="min-h-[56px] px-4 py-2 flex items-center justify-between gap-3">
              <span className="type-subhead font-medium text-[var(--text-primary)]">Dark mode</span>
              <button
                type="button"
                role="switch"
                aria-checked={theme.resolvedMode === 'dark'}
                aria-label="Dark mode"
                onClick={() => {
                  triggerHaptic(10);
                  setMode(theme.resolvedMode === 'dark' ? 'light' : 'dark');
                }}
                className="relative inline-flex min-h-[44px] min-w-[64px] shrink-0 items-center justify-center rounded-full cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <span className="relative flex h-8 w-16 items-center justify-between rounded-full bg-[var(--accent-subtle)] px-1.5">
                  <motion.span
                    aria-hidden="true"
                    initial={false}
                    animate={{ x: theme.resolvedMode === 'dark' ? 32 : 0 }}
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : { type: 'spring', stiffness: 500, damping: 40 }
                    }
                    className="pointer-events-none absolute left-1 top-1 h-6 w-6 rounded-full bg-[var(--accent)] shadow-sm"
                  />
                  <Sun
                    size={14}
                    weight="bold"
                    aria-hidden="true"
                    className={`relative z-10 ml-0.5 transition-colors duration-150 ${
                      theme.resolvedMode === 'light'
                        ? 'text-[var(--accent-foreground)]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  />
                  <Moon
                    size={14}
                    weight="bold"
                    aria-hidden="true"
                    className={`relative z-10 mr-0.5 transition-colors duration-150 ${
                      theme.resolvedMode === 'dark'
                        ? 'text-[var(--accent-foreground)]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  />
                </span>
              </button>
            </div>

            <div className="min-h-[56px] px-4 py-2 flex flex-wrap min-[360px]:flex-nowrap items-center justify-between gap-x-3 gap-y-1">
              <span className="type-subhead font-medium text-[var(--text-primary)]">Category buttons</span>
              <div className="w-full shrink-0 min-[360px]:w-[196px]">
                <SegmentedControl
                  ariaLabel="Category buttons"
                  options={[
                    { value: 'compact', label: 'With names' },
                    { value: 'icons', label: 'Icons' },
                  ]}
                  value={categoryStyle}
                  onChange={(val) => {
                    triggerHaptic(10);
                    setCategoryStyle(val as 'compact' | 'icons');
                  }}
                />
              </div>
            </div>
          </GroupedList>

          {/* 3. Privacy */}
          <GroupedList title="Privacy">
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

            <GroupedRow
              icon={<FileText className="w-5 h-5" />}
              title="Privacy policy"
              onClick={() => {
                triggerHaptic(8);
                setIsPrivacyPolicyOpen(true);
              }}
            />
          </GroupedList>

          {/* 4. Automation */}
          <GroupedList title="Automation">
            <QuickAddNotificationToggle embedded />

            <GroupedRow
              icon={<ChatCircleDots className="w-5 h-5" />}
              title="Bank SMS"
              subtitle={
                getSetting('sms_auto_add') === '1'
                  ? 'Auto-add is on: payments to shops are added for you'
                  : 'Turn bank messages into expenses. You check each one first.'
              }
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

          {/* 5. Advanced (collapsed by default) */}
          <GroupedList>
            <button
              type="button"
              aria-expanded={isAdvancedOpen}
              aria-controls="settings-advanced-panel"
              onClick={() => {
                triggerHaptic(8);
                setIsAdvancedOpen((open) => !open);
              }}
              className="w-full px-4 min-h-[56px] flex items-center justify-between gap-3 transition-colors select-none hover:bg-[color-mix(in_oklab,var(--text-primary)_3%,transparent)] active:bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] cursor-pointer focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:outline-none"
            >
              <span className="flex items-center gap-3 flex-1 min-w-0 py-2">
                <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 bg-[var(--accent-subtle)] text-[var(--accent)]">
                  <SlidersHorizontal className="w-5 h-5" />
                </span>
                <span className="type-subhead font-medium text-[var(--text-primary)] break-words leading-snug">
                  Advanced
                </span>
              </span>
              <CaretDown
                className={`w-4 h-4 text-[var(--text-tertiary)] shrink-0 ${
                  prefersReducedMotion ? '' : 'transition-transform duration-200'
                } ${isAdvancedOpen ? 'rotate-180' : ''}`}
                weight="bold"
                aria-hidden="true"
              />
            </button>

            <AnimatePresence initial={false}>
              {isAdvancedOpen && (
                <motion.div
                  key="advanced-panel"
                  id="settings-advanced-panel"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: prefersReducedMotion ? 0.12 : 0.18 }}
                  className="divide-y divide-[var(--border-subtle)]"
                >
                  <GroupedRow
                    icon={<SlidersHorizontal className="w-5 h-5" />}
                    title="Category budgets"
                    onClick={() => {
                      triggerHaptic(8);
                      setIsBudgetsSheetOpen(true);
                    }}
                  />

                  <div ref={budgetRowRef} className="p-3.5">
                    <Input
                      label={`Monthly budget (${currency})`}
                      type="number"
                      inputMode="decimal"
                      enterKeyHint="done"
                      placeholder="Not set"
                      value={budget}
                      aria-label="Monthly budget"
                      error={budgetError}
                      suffixText={savedField === 'budget' ? 'Saved' : undefined}
                      className="border-[var(--border-subtle)]"
                      onChange={(e) => setBudget(e.target.value)}
                      onBlur={() => void commitBudget(budget, true)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      }}
                    />
                  </div>

                  {/* Cash / wallets */}
                  <div className="px-4 pt-3 pb-1">
                    <div className="type-caption font-semibold text-[var(--text-tertiary)] select-none">
                      Cash / wallets
                    </div>
                  </div>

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
                            <Money formatted={formatSignedBalance(acc.balance, acc.currency)} />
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
                          aria-label={`Edit ${acc.name} wallet`}
                          onClick={() => handleOpenEditAccount(acc)}
                          className="min-w-[44px] min-h-[44px] rounded-[16px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-elevated)] flex items-center justify-center cursor-pointer"
                        >
                          <PencilSimple className="w-4 h-4" />
                        </button>
                        {acc.is_default !== 1 && (
                          <button
                            type="button"
                            aria-label={`Delete ${acc.name} wallet`}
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

                  <GroupedRow
                    icon={<Database className="w-5 h-5" />}
                    title="Backups"
                    onClick={() => {
                      triggerHaptic(10);
                      setIsDataManagerOpen(true);
                    }}
                  />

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
                </motion.div>
              )}
            </AnimatePresence>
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
        title="Delete wallet?"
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
        confirmText="Erase"
        cancelText="Cancel"
        isDestructive={true}
        isLoading={isResetting}
      />

      {/* Sub-pages / Sheets */}
      <PrivacyPolicySheet isOpen={isPrivacyPolicyOpen} onClose={() => setIsPrivacyPolicyOpen(false)} />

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
