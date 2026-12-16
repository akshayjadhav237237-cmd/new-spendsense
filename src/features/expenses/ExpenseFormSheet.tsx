import React, { useState, useEffect, useMemo } from 'react';
import {
  Camera,
  UploadSimple,
  X,
  Receipt as ReceiptIcon,
  Microphone,
  Scan,
} from '@/ui/icons';
import { BottomSheet, Button, Input, toast, CategoryIcon } from '@/ui';
import { formatINR } from '@/core/format';
import { hapticImpact, hapticNotification, hapticSelection } from '@/core/haptics';
import { useExpenses, useAccounts } from '@/core/data';
import { VoiceEntryModal } from '@/features/voice';
import { ScanReceiptModal } from '@/features/ocr';
import { CategorySuggestionChips, useSuggestCategory } from '@/features/categorize';
import { AccountSelector } from '@/features/accounts';
import type { ExpenseWithDetails, Expense, Receipt } from '@/db';
import { EXPENSE_CATEGORIES, PAYMENT_MODES } from './types';
import {
  captureReceipt,
  pickFileFallback,
  saveExpenseReceipt,
  deleteExpenseReceipts,
  getExpenseReceipt,
} from './receiptHelper';
import { useErrorInjection } from '@/core/test/errorInjection';

export interface ExpenseFormSheetProps {
  isOpen: boolean;
  onClose: () => void;
  initialExpense?: ExpenseWithDetails | null;
  initialQuickAction?: 'add_expense' | 'voice' | 'scan' | null;
  onExpenseSaved?: (expense: Expense) => void;
}

const getTodayString = (): string => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const ExpenseFormSheet: React.FC<ExpenseFormSheetProps> = ({
  isOpen,
  onClose,
  initialExpense,
  initialQuickAction,
  onExpenseSaved,
}) => {
  useErrorInjection('ExpenseFormSheet', isOpen);
  const { addExpense, updateExpense } = useExpenses();
  const { accounts, defaultAccount } = useAccounts();

  const isEditMode = Boolean(initialExpense?.id);

  // Form State
  const [amount, setAmount] = useState<string>('');
  const [categoryId, setCategoryId] = useState<string>('cat_food');
  const [note, setNote] = useState<string>('');
  const [dateString, setDateString] = useState<string>(getTodayString());
  const [paymentMode, setPaymentMode] = useState<string>('upi');
  const [accountId, setAccountId] = useState<string>('');

  // Receipt state
  const [receiptFileOrUri, setReceiptFileOrUri] = useState<Blob | File | string | null>(null);
  const [existingReceipt, setExistingReceipt] = useState<Receipt | null>(null);
  const [removeExistingReceipt, setRemoveExistingReceipt] = useState<boolean>(false);
  const [receiptPreviewName, setReceiptPreviewName] = useState<string>('');

  // Validation & status
  const [errors, setErrors] = useState<{ amount?: string; category?: string; account?: string }>({});
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Quick Input Modals
  const [isVoiceModalOpen, setIsVoiceModalOpen] = useState<boolean>(false);
  const [isOcrModalOpen, setIsOcrModalOpen] = useState<boolean>(false);
  const { suggestions: categorySuggestions, isLoading: isSuggestingCategory } = useSuggestCategory(note);

  useEffect(() => {
    if (!isOpen) {
      setIsVoiceModalOpen(false);
      setIsOcrModalOpen(false);
      return;
    }
    if (initialQuickAction === 'voice') {
      setIsVoiceModalOpen(true);
    } else if (initialQuickAction === 'scan') {
      setIsOcrModalOpen(true);
    }
  }, [isOpen, initialQuickAction]);

  const todayString = useMemo(() => getTodayString(), []);

  // Initialize or reset form when sheet opens or initialExpense changes
  useEffect(() => {
    if (!isOpen) return;

    if (initialExpense) {
      setAmount(String(initialExpense.amount));
      setCategoryId(initialExpense.category_id || 'cat_food');
      setNote(initialExpense.note || '');

      const expDate = new Date(initialExpense.date);
      const y = expDate.getFullYear();
      const m = String(expDate.getMonth() + 1).padStart(2, '0');
      const d = String(expDate.getDate()).padStart(2, '0');
      setDateString(`${y}-${m}-${d}`);

      setPaymentMode(initialExpense.payment_mode || 'upi');
      setAccountId(initialExpense.account_id || defaultAccount?.id || accounts[0]?.id || '');
      setReceiptFileOrUri(null);
      setRemoveExistingReceipt(false);
      setErrors({});

      // Check for existing receipt
      getExpenseReceipt(initialExpense.id).then((rcpt) => {
        setExistingReceipt(rcpt);
        if (rcpt) {
          setReceiptPreviewName(`receipt_${rcpt.id.slice(-6)}.jpg`);
        } else {
          setReceiptPreviewName('');
        }
      });
    } else {
      // Add mode defaults
      setAmount('');
      setCategoryId('cat_food');
      setNote('');
      setDateString(getTodayString());
      setPaymentMode('upi');
      setAccountId(defaultAccount?.id || accounts[0]?.id || '');
      setReceiptFileOrUri(null);
      setExistingReceipt(null);
      setRemoveExistingReceipt(false);
      setReceiptPreviewName('');
      setErrors({});
    }
  }, [isOpen, initialExpense, defaultAccount, accounts]);

  // Ensure an account is selected if accounts finish loading later
  useEffect(() => {
    if (!accountId && accounts.length > 0) {
      setAccountId(defaultAccount?.id || accounts[0].id);
    }
  }, [accountId, accounts, defaultAccount]);

  const parsedAmount = parseFloat(amount) || 0;

  // Receipt Pickers
  const handlePickReceipt = async (source: 'camera' | 'photos') => {
    try {
      hapticImpact('light');
      const res = await captureReceipt(source);
      if (res) {
        setReceiptFileOrUri(res);
        setRemoveExistingReceipt(false);
        if (res instanceof File) {
          setReceiptPreviewName(res.name);
        } else {
          setReceiptPreviewName('Attached Photo');
        }
      }
    } catch (err) {
      console.error('[ExpenseFormSheet] Receipt capture failed:', err);
      toast.error('Could not capture receipt photo');
    }
  };

  const handlePickFile = async () => {
    try {
      hapticImpact('light');
      const file = await pickFileFallback();
      if (file) {
        setReceiptFileOrUri(file);
        setRemoveExistingReceipt(false);
        setReceiptPreviewName(file.name);
      }
    } catch (err) {
      console.error('[ExpenseFormSheet] File pick failed:', err);
      toast.error('Could not attach file');
    }
  };

  const handleRemoveReceipt = () => {
    hapticImpact('light');
    setReceiptFileOrUri(null);
    setReceiptPreviewName('');
    if (existingReceipt) {
      setRemoveExistingReceipt(true);
    }
  };

  // Form Submit Handler
  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    const newErrors: { amount?: string; category?: string; account?: string } = {};

    if (!amount || parsedAmount <= 0) {
      newErrors.amount = 'Please enter an amount greater than ₹0';
    }
    if (!categoryId) {
      newErrors.category = 'Please select a category';
    }
    if (!accountId) {
      newErrors.account = 'Please select an account';
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      hapticNotification('error');
      return;
    }

    try {
      setIsSubmitting(true);

      // Parse date string into noon timestamp
      const [year, month, day] = dateString.split('-').map(Number);
      const dateTimestamp = new Date(year, month - 1, day, 12, 0, 0).getTime();

      let savedExpense: Expense;

      if (isEditMode && initialExpense) {
        // Update Expense
        savedExpense = await updateExpense({
          id: initialExpense.id,
          amount: parsedAmount,
          category_id: categoryId,
          account_id: accountId,
          payment_mode: paymentMode,
          note: note.trim() || null,
          date: dateTimestamp,
        });

        // Handle receipt updates
        if (removeExistingReceipt && existingReceipt) {
          await deleteExpenseReceipts(initialExpense.id);
        } else if (receiptFileOrUri) {
          if (existingReceipt) {
            await deleteExpenseReceipts(initialExpense.id);
          }
          await saveExpenseReceipt(initialExpense.id, receiptFileOrUri);
        }

        toast.success('Expense updated');
      } else {
        // Create Expense
        savedExpense = await addExpense({
          amount: parsedAmount,
          category_id: categoryId,
          account_id: accountId,
          payment_mode: paymentMode,
          note: note.trim() || null,
          date: dateTimestamp,
        });

        // Save attached receipt if any
        if (receiptFileOrUri) {
          await saveExpenseReceipt(savedExpense.id, receiptFileOrUri);
        }

        toast.success('Expense added');
      }

      hapticNotification('success');
      onExpenseSaved?.(savedExpense);
      onClose();
    } catch (err) {
      console.error('[ExpenseFormSheet] Failed to save expense:', err);
      toast.error('Failed to save expense');
      hapticNotification('error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const hasAttachedReceipt = Boolean(
    receiptFileOrUri || (existingReceipt && !removeExistingReceipt)
  );

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={isEditMode ? 'Edit Expense Record' : 'Add New Expense'}
      maxHeight="92vh"
      footer={
        <div className="w-full">
          <Button
            type="button"
            variant="primary"
            size="lg"
            fullWidth
            isLoading={isSubmitting}
            onClick={() => handleSubmit()}
          >
            {isEditMode ? 'Save Expense Changes' : 'Record Expense'}
          </Button>
        </div>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Quick Voice & Scan Input Bar */}
        <div className="flex items-center gap-2 pb-1">
          <button
            type="button"
            onClick={() => setIsVoiceModalOpen(true)}
            className="flex-1 min-h-[44px] px-3 py-2 rounded-[12px] glass-card border border-[var(--border-hairline)] hover:border-[var(--accent)] text-[var(--text-primary)] type-caption font-medium flex items-center justify-center gap-2 active:scale-95 transition-all shadow-xs"
          >
            <Microphone size={16} weight="regular" className="text-[var(--accent)]" />
            <span>Voice Entry</span>
          </button>

          <button
            type="button"
            onClick={() => setIsOcrModalOpen(true)}
            aria-label="Scan receipt photo"
            className="flex-1 min-h-[44px] px-3 py-2 rounded-[12px] glass-card border border-[var(--border-hairline)] hover:border-[var(--accent)] text-[var(--text-primary)] type-caption font-medium flex items-center justify-center gap-2 active:scale-95 transition-all shadow-xs"
          >
            <Scan size={16} weight="regular" className="text-[var(--accent)]" />
            <span>Scan Receipt</span>
          </button>
        </div>

        {/* Form Section: Basic Details */}
        <div className="type-caption font-semibold uppercase tracking-wider text-[var(--text-tertiary)] select-none pt-1">
          Basic Details
        </div>

        {/* Amount Input */}
        <div>
          <Input
            label="Expense Amount (₹) *"
            type="number"
            step="any"
            min="0"
            placeholder="0.00"
            prefixText="₹"
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value);
              if (errors.amount) setErrors((prev) => ({ ...prev, amount: undefined }));
            }}
            error={errors.amount}
            helperText={
              parsedAmount > 0
                ? `${formatINR(parsedAmount)}`
                : 'Enter total expense amount in ₹'
            }
            autoFocus={!isEditMode}
            required
            className="font-tabular"
          />
        </div>

        {/* Category Selector (12 Categories Grid) */}
        <div className="space-y-1.5">
          <label className="type-caption font-semibold uppercase tracking-wider text-[var(--text-tertiary)] select-none flex items-center justify-between">
            <span>Expense Category *</span>
            {errors.category && (
              <span className="text-[var(--semantic-expense)] font-normal normal-case type-caption">
                {errors.category}
              </span>
            )}
          </label>

          <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Category">
            {EXPENSE_CATEGORIES.map((cat) => {
              const isSelected = categoryId === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  aria-label={cat.name}
                  onClick={() => {
                    hapticSelection();
                    setCategoryId(cat.id);
                    if (errors.category) {
                      setErrors((prev) => ({ ...prev, category: undefined }));
                    }
                  }}
                  className={`flex flex-col items-center justify-center px-1 py-2 rounded-[12px] border text-center min-h-[56px] min-w-[44px] active:scale-95 transition-all select-none ${
                    isSelected
                      ? 'bg-[var(--accent-subtle)] border-[var(--accent)] text-[var(--accent)] shadow-xs ring-1 ring-[var(--accent)]'
                      : 'glass-card border-[var(--border-hairline)] hover:border-[var(--border-glass)] text-[var(--text-primary)]'
                  }`}
                >
                  <CategoryIcon category={cat.id} size={20} weight="regular" showDot />
                  <span className="type-caption font-medium tracking-tighter mt-1 leading-tight truncate w-full">
                    {cat.name}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Description / Note (60 chars max with live counter) */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="type-caption font-semibold uppercase tracking-wider text-[var(--text-tertiary)] select-none">
              Note / Description
            </label>
            <span
              className={`type-caption font-tabular select-none ${
                note.length >= 60 ? 'text-[var(--semantic-expense)] font-semibold' : 'text-[var(--text-tertiary)]'
              }`}
            >
              {note.length}/60
            </span>
          </div>
          <Input
            placeholder="e.g. Groceries, Lunch, Uber cab"
            value={note}
            maxLength={60}
            onChange={(e) => setNote(e.target.value)}
          />

          {/* Category Suggestion Chips */}
          {categorySuggestions.length > 0 && (
            <div className="pt-2">
              <CategorySuggestionChips
                suggestions={categorySuggestions}
                selectedCategoryId={categoryId}
                onSelectCategory={(catId) => {
                  setCategoryId(catId);
                  if (errors.category) setErrors((prev) => ({ ...prev, category: undefined }));
                }}
                isLoading={isSuggestingCategory}
              />
            </div>
          )}
        </div>

        {/* Date Picker (No future dates allowed) */}
        <div>
          <label
            htmlFor="expense-tx-date"
            className="type-caption font-semibold uppercase tracking-wider text-[var(--text-tertiary)] select-none block mb-1.5"
          >
            Transaction Date *
          </label>
          <input
            id="expense-tx-date"
            type="date"
            max={todayString}
            value={dateString}
            onChange={(e) => setDateString(e.target.value)}
            className="w-full min-h-[44px] h-11 px-3.5 py-2 type-body rounded-[12px] bg-[var(--bg-glass)] text-[var(--text-primary)] border border-[var(--border-hairline)] shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] font-tabular"
            required
          />
        </div>

        {/* Form Section: Payment Details */}
        <div className="type-caption font-semibold uppercase tracking-wider text-[var(--text-tertiary)] select-none pt-2 border-t border-[var(--border-hairline)]">
          Payment Details
        </div>

        {/* Payment Mode Selector */}
        <div className="space-y-1.5">
          <label className="type-caption font-semibold uppercase tracking-wider text-[var(--text-tertiary)] select-none block">
            Payment Method *
          </label>
          <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Payment Mode">
            {PAYMENT_MODES.map((mode) => {
              const isSelected = paymentMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  aria-label={mode.label}
                  onClick={() => {
                    hapticSelection();
                    setPaymentMode(mode.id);
                  }}
                  className={`min-h-[44px] h-11 rounded-[12px] type-caption font-semibold border flex items-center justify-center active:scale-95 transition-all ${
                    isSelected
                      ? 'bg-[var(--accent)] text-[var(--accent-foreground)] border-[var(--accent)] shadow-xs'
                      : 'glass-card border-[var(--border-hairline)] text-[var(--text-primary)] hover:border-[var(--border-glass)]'
                  }`}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Account Selector */}
        <div className="space-y-1.5">
          <label className="type-caption font-semibold uppercase tracking-wider text-[var(--text-tertiary)] select-none block">
            Payment Account / Wallet
          </label>
          <AccountSelector
            value={accountId}
            onChange={(newId) => {
              setAccountId(newId);
              if (errors.account) setErrors((prev) => ({ ...prev, account: undefined }));
            }}
            error={errors.account}
            accounts={accounts}
          />
        </div>

        {/* Form Section: Receipt Attachment */}
        <div className="type-caption font-semibold uppercase tracking-wider text-[var(--text-tertiary)] select-none pt-2 border-t border-[var(--border-hairline)]">
          Receipt Attachment
        </div>

        {/* Receipt Slot */}
        <div className="space-y-1.5 pt-1">
          <label className="type-caption font-semibold uppercase tracking-wider text-[var(--text-tertiary)] select-none block">
            Receipt Photo (Optional)
          </label>

          {hasAttachedReceipt ? (
            <div className="p-3 rounded-[16px] glass-card border border-[var(--border-hairline)] flex items-center justify-between">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-[10px] bg-[var(--accent-subtle)] text-[var(--accent)] border border-[var(--border-hairline)] flex items-center justify-center shrink-0">
                  <ReceiptIcon size={18} weight="regular" />
                </div>
                <div className="min-w-0">
                  <p className="type-footnote font-semibold text-[var(--text-primary)] truncate">
                    {receiptPreviewName || 'Receipt Attached'}
                  </p>
                  <p className="type-caption text-[var(--accent)]">Saved to storage</p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handlePickReceipt('photos')}
                  className="px-2.5 py-1 type-caption font-medium text-[var(--text-primary)] hover:bg-[var(--color-surface-subtle,rgba(0,0,0,0.04))] rounded-[8px] transition-colors"
                >
                  Change
                </button>
                <button
                  type="button"
                  onClick={handleRemoveReceipt}
                  className="w-7 h-7 rounded-[8px] flex items-center justify-center text-[var(--text-tertiary)] hover:text-[var(--semantic-expense)] hover:bg-[var(--semantic-expense-subtle)] transition-colors"
                  aria-label="Remove receipt photo"
                >
                  <X size={16} weight="regular" />
                </button>
              </div>
            </div>
          ) : (
            <div className="p-3.5 rounded-[16px] border border-dashed border-[var(--border-hairline)] flex items-center justify-between gap-2 glass-card">
              <span className="type-caption text-[var(--text-secondary)] flex items-center gap-1.5">
                <ReceiptIcon size={16} weight="regular" />
                <span>No receipt attached</span>
              </span>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => handlePickReceipt('camera')}
                  leftIcon={<Camera size={14} weight="regular" />}
                  className="type-caption min-h-[36px]"
                >
                  Camera Photo
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handlePickFile}
                  leftIcon={<UploadSimple size={14} weight="regular" />}
                  className="type-caption min-h-[36px]"
                >
                  Upload File
                </Button>
              </div>
            </div>
          )}
        </div>
      </form>

      {/* Voice Entry Modal */}
      <VoiceEntryModal
        isOpen={isVoiceModalOpen}
        onClose={() => setIsVoiceModalOpen(false)}
        onSaveExpense={(data) => {
          if (data.amount) setAmount(String(data.amount));
          if (data.description) setNote(data.description);
          if (data.categoryId) setCategoryId(data.categoryId);
          if (data.date) {
            const d = new Date(data.date);
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');
            setDateString(`${y}-${m}-${day}`);
          }
          setIsVoiceModalOpen(false);
        }}
      />

      {/* Receipt OCR Scan Modal */}
      <ScanReceiptModal
        isOpen={isOcrModalOpen}
        onClose={() => setIsOcrModalOpen(false)}
        onSave={(data) => {
          if (data.amount) setAmount(String(data.amount));
          if (data.note) setNote(data.note);
          if (data.categoryId) setCategoryId(data.categoryId);
          if (data.date) {
            const d = new Date(data.date);
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');
            setDateString(`${y}-${m}-${day}`);
          }
          if (data.receiptPath) {
            setReceiptFileOrUri(data.receiptPath);
            setReceiptPreviewName('scanned_receipt.jpg');
          }
          setIsOcrModalOpen(false);
        }}
      />
    </BottomSheet>
  );
};
