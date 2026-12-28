import { getActiveCurrencySymbol } from '@/core/format/currency';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Camera,
  Image as ImageIcon,
  UploadSimple,
  X,
  Receipt as ReceiptIcon,
  Microphone,
  Scan,
} from '@/ui/icons';
import { BottomSheet, Button, Input, toast, CategoryIcon, SegmentedControl } from '@/ui';
import { toLocalDateInputValue } from '@/core/format';
import { useMoneyText } from '@/core/privacy';
import { SplitAlreadyPaidError } from '@/db/repositories/splits';
import { replaceExpenseReceipts } from './replaceReceipt';
import { hapticImpact, hapticNotification, hapticSelection } from '@/core/haptics';
import { useExpenses, useAccounts } from '@/core/data';
import { VoiceEntryModal } from '@/features/voice';
import { ScanReceiptModal } from '@/features/ocr';
import { CategorySuggestionChips, useSuggestCategory } from '@/features/categorize';
import type { ExpenseWithDetails, Expense, Receipt } from '@/db';
import { EXPENSE_CATEGORIES, PAYMENT_MODES } from './types';
import { useCategoryStyle } from './categoryStyle';
import { Capacitor } from '@capacitor/core';
import {
  captureReceiptDetailed,
  pickFileFallback,
  saveExpenseReceipt,
  deleteExpenseReceipts,
  getExpenseReceipt,
} from './receiptHelper';
import { useErrorInjection } from '@/core/test/errorInjection';
import { logError } from '@/core/logging';

export interface ExpenseFormSheetProps {
  isOpen: boolean;
  onClose: () => void;
  initialExpense?: ExpenseWithDetails | null;
  initialQuickAction?: 'add_expense' | 'voice' | 'scan' | null;
  onExpenseSaved?: (expense: Expense) => void;
}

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
  const categoryStyle = useCategoryStyle();
  const [note, setNote] = useState<string>('');
  const [dateString, setDateString] = useState<string>(toLocalDateInputValue());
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
  const savingRef = useRef(false);
  const money = useMoneyText();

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

  const todayString = useMemo(() => toLocalDateInputValue(), []);

  // Initialize or reset form when sheet opens or initialExpense changes
  useEffect(() => {
    if (!isOpen) return;
    savingRef.current = false;

    if (initialExpense) {
      setAmount(String(initialExpense.amount));
      setCategoryId(initialExpense.category_id || 'cat_food');
      setNote(initialExpense.note || '');

      setDateString(toLocalDateInputValue(initialExpense.date));

      setPaymentMode(initialExpense.payment_mode || 'upi');
      setAccountId(initialExpense.account_id || defaultAccount?.id || accounts[0]?.id || '');
      setReceiptFileOrUri(null);
      setRemoveExistingReceipt(false);
      setErrors({});

      // Check for existing receipt
      getExpenseReceipt(initialExpense.id).then((rcpt) => {
        setExistingReceipt(rcpt);
        if (rcpt) {
          setReceiptPreviewName(rcpt.mime_type === 'application/pdf' ? 'PDF receipt' : 'Receipt photo');
        } else {
          setReceiptPreviewName('');
        }
      });
    } else {
      // Add mode defaults
      setAmount('');
      setCategoryId('cat_food');
      setNote('');
      setDateString(toLocalDateInputValue());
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

  // "Paid with" decides which account the money comes from, so the form
  // doesn't ask twice. Cash goes to a cash account, card to a credit card,
  // UPI to the bank; anything else uses the default account.
  const accountForMode = (mode: string): string => {
    const fallback = defaultAccount?.id || accounts[0]?.id || '';
    const ofType = (...types: string[]) => accounts.find((a) => types.includes(String(a.type)))?.id;
    if (mode === 'cash') return ofType('cash') || fallback;
    if (mode === 'card') return ofType('credit', 'bank') || fallback;
    if (mode === 'upi') {
      if (defaultAccount && defaultAccount.type !== 'cash') return defaultAccount.id;
      return ofType('bank', 'wallet') || fallback;
    }
    return fallback;
  };

  // Receipt Pickers
  const handlePickReceipt = async (source: 'camera' | 'photos') => {
    try {
      hapticImpact('light');
      const result = await captureReceiptDetailed(source, {
        allowWebFallback: !Capacitor.isNativePlatform(),
      });
      const res = result.status === 'success' ? result.file : null;
      if (result.status === 'permission_denied') {
        toast.error(result.message || 'Permission needed');
        return;
      }
      if (result.status === 'error') {
        toast.error(source === 'camera' ? "Couldn't open the camera" : "Couldn't open your photos");
        return;
      }
      if (res) {
        setReceiptFileOrUri(res);
        setRemoveExistingReceipt(false);
        if (res instanceof File) {
          setReceiptPreviewName(res.name);
        } else {
          setReceiptPreviewName(source === 'camera' ? 'Photo from camera' : 'Photo from gallery');
        }
      }
    } catch (err) {
      void logError('APP', err, { where: 'ExpenseFormSheet.handlePickReceipt' });
      toast.error("Couldn't take the photo");
    }
  };

  const handlePickFile = async () => {
    try {
      hapticImpact('light');
      const file = await pickFileFallback({ accept: 'application/pdf,image/*' });
      if (file) {
        setReceiptFileOrUri(file);
        setRemoveExistingReceipt(false);
        setReceiptPreviewName(file.name);
      }
    } catch (err) {
      void logError('APP', err, { where: 'ExpenseFormSheet.handlePickFile' });
      toast.error("Couldn't attach that file");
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

  // The expense is already saved by now, so a receipt problem must not look like
  // a failed save (saving again would add the expense twice).
  const saveReceiptChanges = async (change: () => Promise<void>): Promise<boolean> => {
    try {
      await change();
      return true;
    } catch (err) {
      void logError('APP', err, { where: 'ExpenseFormSheet.saveReceiptChanges' });
      toast.error("Expense saved, but the receipt wasn't. Edit the expense to try again.");
      return false;
    }
  };

  // Form Submit Handler
  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    const newErrors: { amount?: string; category?: string; account?: string } = {};

    if (!amount || parsedAmount <= 0) {
      newErrors.amount = `Please enter an amount greater than ${getActiveCurrencySymbol()}0`;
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
      // The form has no wallet picker, so this error would otherwise be invisible
      if (newErrors.account) toast.error('No wallet to save this to. Add one in Settings, then try again.');
      return;
    }

    // Stays set after a save, so a second tap while the sheet closes adds nothing.
    if (savingRef.current) return;
    savingRef.current = true;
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
        const receiptSaved = await saveReceiptChanges(async () => {
          if (receiptFileOrUri) await replaceExpenseReceipts(initialExpense.id, receiptFileOrUri);
          else if (removeExistingReceipt && existingReceipt) await deleteExpenseReceipts(initialExpense.id);
        });

        if (receiptSaved) toast.success('Expense updated');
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
        const receiptSaved = await saveReceiptChanges(async () => {
          if (receiptFileOrUri) await saveExpenseReceipt(savedExpense.id, receiptFileOrUri);
        });

        if (receiptSaved) toast.success('Expense added');
      }

      hapticNotification('success');
      onExpenseSaved?.(savedExpense);
      onClose();
    } catch (err) {
      savingRef.current = false;
      void logError('APP', err, { where: 'ExpenseFormSheet.handleSubmit' });
      toast.error(err instanceof SplitAlreadyPaidError ? err.message : "Couldn't save expense");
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
      title={isEditMode ? 'Edit expense' : 'Add expense'}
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
            {isEditMode ? 'Save changes' : 'Add expense'}
          </Button>
        </div>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Quick Voice & Scan Input Bar */}
        <div className="flex items-center gap-2 pb-1">
          <button
            type="button"
            onClick={() => setIsVoiceModalOpen(true)}
            className="flex-1 min-h-[44px] px-3 py-2 rounded-[16px] glass-flat text-[var(--text-primary)] type-footnote font-medium flex items-center justify-center gap-2 active:scale-95 transition-all"
          >
            <Microphone size={16} weight="regular" className="text-[var(--accent)]" />
            <span>Voice entry</span>
          </button>

          <button
            type="button"
            onClick={() => setIsOcrModalOpen(true)}
            aria-label="Scan receipt photo"
            className="flex-1 min-h-[44px] px-3 py-2 rounded-[16px] glass-flat text-[var(--text-primary)] type-footnote font-medium flex items-center justify-center gap-2 active:scale-95 transition-all"
          >
            <Scan size={16} weight="regular" className="text-[var(--accent)]" />
            <span>Scan receipt</span>
          </button>
        </div>


        {/* Amount Input */}
        <div>
          <Input
            label="Amount"
            type="number"
            step="any"
            min="0"
            placeholder="0.00"
            prefixText={getActiveCurrencySymbol()}
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value);
              if (errors.amount) setErrors((prev) => ({ ...prev, amount: undefined }));
            }}
            error={errors.amount}
            helperText={
              parsedAmount > 0
                ? money(parsedAmount, { showDecimals: true })
                : undefined
            }
            autoFocus={!isEditMode}
            required
            className="font-tabular"
          />
        </div>

        {/* Category Selector (12 Categories Grid) */}
        <div className="space-y-1.5">
          <label className="type-footnote font-medium text-[var(--text-secondary)] select-none flex items-center justify-between">
            <span>
              Category
              {categoryStyle === 'icons' && (
                <span className="text-[var(--text-primary)] font-semibold">
                  {' · '}
                  {EXPENSE_CATEGORIES.find((c) => c.id === categoryId)?.name ?? ''}
                </span>
              )}
            </span>
            {errors.category && (
              <span className="text-[var(--semantic-expense)] font-normal normal-case type-caption">
                {errors.category}
              </span>
            )}
          </label>

          <div
            className={`grid gap-1.5 ${categoryStyle === 'icons' ? 'grid-cols-6' : 'grid-cols-3 min-[380px]:grid-cols-4'}`}
            role="radiogroup"
            aria-label="Category"
          >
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
                  className={`flex min-w-0 flex-col items-center justify-center active:scale-95 transition-colors select-none ${
                    categoryStyle === 'icons' ? 'aspect-square min-h-[44px] rounded-full' : 'min-h-[52px] gap-0.5 rounded-[14px] px-1 py-1.5'
                  } ${
                    isSelected
                      ? 'bg-[var(--accent)] text-[var(--accent-foreground)]'
                      : 'bg-[var(--bg-glass)] text-[var(--text-primary)]'
                  }`}
                >
                  <CategoryIcon category={cat.id} size={categoryStyle === 'icons' ? 20 : 18} weight="regular" />
                  {categoryStyle === 'compact' && (
                    <span className="w-full truncate text-center type-caption font-medium">{cat.name}</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Description / Note (60 chars max with live counter) */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="expense-note" className="type-footnote font-medium text-[var(--text-secondary)] select-none">
              Note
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
            id="expense-note"
            placeholder="What was it for?"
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
            className="type-footnote font-medium text-[var(--text-secondary)] select-none block mb-1.5"
          >
            Date
          </label>
          <input
            id="expense-tx-date"
            type="date"
            max={todayString}
            value={dateString}
            onChange={(e) => setDateString(e.target.value)}
            className="w-full min-h-[44px] h-11 px-3.5 py-2 type-body rounded-[16px] glass-flat text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] font-tabular"
            required
          />
        </div>


        {/* Payment Mode Selector */}
        <div className="space-y-1.5">
          <label className="type-footnote font-medium text-[var(--text-secondary)] select-none block">
            Paid with
          </label>
          <SegmentedControl
            ariaLabel="Payment mode"
            variant="glass"
            value={paymentMode}
            onChange={(nextMode) => {
              setPaymentMode(nextMode);
              const nextAccount = accountForMode(nextMode);
              if (nextAccount) setAccountId(nextAccount);
            }}
            options={PAYMENT_MODES.map((m) => ({ value: m.id, label: m.label }))}
          />
        </div>



        {/* Receipt Slot */}
        <div className="space-y-1.5 pt-1">

          {hasAttachedReceipt ? (
            <div className="p-3 rounded-[16px] glass-flat flex items-center justify-between">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-[10px] bg-[var(--accent-subtle)] text-[var(--accent)] border border-[var(--border-hairline)] flex items-center justify-center shrink-0">
                  <ReceiptIcon size={18} weight="regular" />
                </div>
                <div className="min-w-0">
                  <p className="type-footnote font-semibold text-[var(--text-primary)] truncate">
                    {receiptPreviewName || 'Receipt attached'}
                  </p>
                  <p className="type-caption text-[var(--accent)]">Saved</p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handlePickReceipt('photos')}
                  className="min-h-[44px] px-3 flex items-center type-caption font-medium text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] rounded-[8px] transition-colors"
                >
                  Change
                </button>
                <button
                  type="button"
                  onClick={handleRemoveReceipt}
                  className="min-w-[44px] min-h-[44px] rounded-[8px] flex items-center justify-center text-[var(--text-tertiary)] hover:text-[var(--semantic-expense)] hover:bg-[var(--semantic-expense-subtle)] transition-colors"
                  aria-label="Remove receipt"
                >
                  <X size={16} weight="regular" />
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2 rounded-[16px] border border-dashed border-[var(--border-subtle)] p-3">
              <span className="flex items-center gap-1.5 type-caption text-[var(--text-secondary)]">
                <ReceiptIcon size={16} weight="regular" />
                <span>Add a receipt (optional)</span>
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { id: 'camera', label: 'Camera', icon: <Camera size={16} weight="regular" />, onClick: () => handlePickReceipt('camera') },
                  { id: 'gallery', label: 'Gallery', icon: <ImageIcon size={16} weight="regular" />, onClick: () => handlePickReceipt('photos') },
                  { id: 'files', label: 'File', icon: <UploadSimple size={16} weight="regular" />, onClick: handlePickFile },
                ].map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={b.onClick}
                    className="flex min-h-[44px] items-center justify-center gap-1 rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-glass-elevated)] px-1 type-caption font-medium text-[var(--text-primary)] transition-transform active:scale-95"
                  >
                    <span className="shrink-0 text-[var(--accent)]">{b.icon}</span>
                    <span className="truncate">{b.label}</span>
                  </button>
                ))}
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
            setDateString(toLocalDateInputValue(data.date));
          }
          setIsVoiceModalOpen(false);
        }}
        onSaveMany={
          isEditMode
            ? undefined
            : async (items) => {
                let added = 0;
                for (const item of items) {
                  try {
                    const saved = await addExpense({
                      amount: item.amount,
                      category_id: item.categoryId,
                      account_id: accountForMode(item.paymentMode) || accountId,
                      payment_mode: item.paymentMode,
                      note: item.description.trim() || null,
                      date: item.date,
                    });
                    added += 1;
                    onExpenseSaved?.(saved);
                  } catch (err) {
                    void logError('APP', err, { where: 'ExpenseFormSheet.ExpenseFormSheet' });
                  }
                }
                setIsVoiceModalOpen(false);
                if (added === items.length) {
                  hapticNotification('success');
                  toast.success(`Added ${added} expenses`);
                } else {
                  toast.error(`Added ${added} of ${items.length}. Check the rest.`);
                }
                onClose();
              }
        }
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
            setDateString(toLocalDateInputValue(data.date));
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
