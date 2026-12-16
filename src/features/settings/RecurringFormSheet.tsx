/**
 * SpendSense v2 - Recurring Expense Add/Edit BottomSheet
 * Fully tokenized UI with frequency picker, category chips, account selector, and date input.
 */

import React, { useState, useEffect } from 'react';
import { Calendar, Tag, Wallet, FileText, Check } from '../../ui/icons';
import { BottomSheet, Button, Input, CategoryIcon } from '../../ui';
import type {
  RecurringTransaction,
  CreateRecurringInput,
  UpdateRecurringInput,
  RecurringFrequency,
  Category,
  Account,
} from '../../db';

export interface RecurringFormSheetProps {
  isOpen: boolean;
  onClose: () => void;
  initialData?: RecurringTransaction | null;
  categories: Category[];
  accounts: Account[];
  onSave: (input: CreateRecurringInput | UpdateRecurringInput) => Promise<void>;
  currencySymbol?: string;
}

const FREQUENCY_OPTIONS: { id: RecurringFrequency; label: string; sub: string }[] = [
  { id: 'daily', label: 'Daily', sub: 'Every day' },
  { id: 'weekly', label: 'Weekly', sub: 'Every 7 days' },
  { id: 'monthly', label: 'Monthly', sub: 'Every month' },
  { id: 'yearly', label: 'Yearly', sub: 'Every year' },
];

function timestampToDateInputString(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function dateInputStringToTimestamp(str: string): number {
  if (!str) return Date.now();
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, m - 1, d, 9, 0, 0, 0).getTime();
}

export const RecurringFormSheet: React.FC<RecurringFormSheetProps> = ({
  isOpen,
  onClose,
  initialData,
  categories,
  accounts,
  onSave,
  currencySymbol = '₹',
}) => {
  const isEditing = Boolean(initialData);

  const [amount, setAmount] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [frequency, setFrequency] = useState<RecurringFrequency>('monthly');
  const [categoryId, setCategoryId] = useState<string>('');
  const [accountId, setAccountId] = useState<string>('');
  const [dueDateStr, setDueDateStr] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setError(null);
      if (initialData) {
        setAmount(String(initialData.amount));
        setNote(initialData.note || '');
        setFrequency(initialData.frequency);
        setCategoryId(initialData.category_id);
        setAccountId(initialData.account_id);
        setDueDateStr(timestampToDateInputString(initialData.next_due_date));
      } else {
        setAmount('');
        setNote('');
        setFrequency('monthly');
        // Default to first category and default account
        if (categories.length > 0) {
          setCategoryId(categories[0].id);
        }
        const defAcc = accounts.find((a) => a.is_default === 1) || accounts[0];
        if (defAcc) {
          setAccountId(defAcc.id);
        }
        // Next due date defaults to tomorrow
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        setDueDateStr(timestampToDateInputString(tomorrow.getTime()));
      }
    }
  }, [isOpen, initialData, categories, accounts]);

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);

    const parsedAmount = parseFloat(amount.trim());
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      setError('Please enter a valid amount greater than 0.');
      return;
    }

    if (!categoryId) {
      setError('Please select a category.');
      return;
    }

    if (!accountId) {
      setError('Please select an account or wallet.');
      return;
    }

    if (!dueDateStr) {
      setError('Please select a valid next due date.');
      return;
    }

    const nextDueDateTs = dateInputStringToTimestamp(dueDateStr);

    setIsSubmitting(true);
    try {
      if (isEditing && initialData) {
        await onSave({
          id: initialData.id,
          amount: parsedAmount,
          note: note.trim() || null,
          frequency,
          category_id: categoryId,
          account_id: accountId,
          next_due_date: nextDueDateTs,
        });
      } else {
        await onSave({
          amount: parsedAmount,
          note: note.trim() || null,
          frequency,
          category_id: categoryId,
          account_id: accountId,
          next_due_date: nextDueDateTs,
          is_active: 1,
        });
      }
      onClose();
    } catch (err) {
      console.error('[RecurringFormSheet] Save failed:', err);
      setError(err instanceof Error ? err.message : 'Failed to save recurring rule.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={isEditing ? 'Edit Recurring Expense' : 'Add Recurring Expense'}
      description="Automate repetitive expenses with instant balance deduction on due date."
      maxHeight="92vh"
      footer={
        <div className="flex items-center gap-3 w-full">
          <Button
            type="button"
            variant="outline"
            className="flex-1"
            onClick={onClose}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            className="flex-1"
            isLoading={isSubmitting}
            onClick={handleSubmit}
          >
            {isEditing ? 'Save Changes' : 'Create Recurring'}
          </Button>
        </div>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {error && (
          <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-xs font-medium">
            {error}
          </div>
        )}

        {/* 1. Amount */}
        <Input
          label="Recurring Amount"
          type="number"
          step="any"
          min="1"
          required
          placeholder="0.00"
          prefixText={currencySymbol}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />

        {/* 2. Frequency Selector */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground select-none">
            Frequency
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {FREQUENCY_OPTIONS.map((f) => {
              const isSelected = frequency === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFrequency(f.id)}
                  className={`p-2.5 rounded-xl border text-left transition-all ${
                    isSelected
                      ? 'border-primary bg-primary/10 text-primary ring-1 ring-primary'
                      : 'border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground'
                  }`}
                >
                  <div className="text-xs font-semibold">{f.label}</div>
                  <div className="text-[12px] opacity-75 mt-0.5">{f.sub}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 3. Next Due Date */}
        <div className="space-y-1.5">
          <label
            htmlFor="rec-next-due-date"
            className="text-xs font-semibold uppercase tracking-wider text-muted-foreground select-none flex items-center gap-1.5"
          >
            <Calendar className="w-3.5 h-3.5 stroke-[2]" />
            <span>Next Due Date</span>
          </label>
          <input
            id="rec-next-due-date"
            type="date"
            required
            value={dueDateStr}
            onChange={(e) => setDueDateStr(e.target.value)}
            className="w-full min-h-[44px] h-11 px-3.5 py-2 text-sm rounded-xl transition-all duration-150 bg-card text-foreground border border-input shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-ring"
          />
        </div>

        {/* 4. Category Selector */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground select-none flex items-center gap-1.5">
            <Tag className="w-3.5 h-3.5 stroke-[2]" />
            <span>Category</span>
          </label>
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 max-h-36 overflow-y-auto pr-1">
            {categories.map((cat) => {
              const isSelected = categoryId === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryId(cat.id)}
                  className={`p-2 rounded-xl border text-center flex flex-col items-center justify-center gap-1 transition-all ${
                    isSelected
                      ? 'border-primary bg-primary/10 text-primary ring-1 ring-primary'
                      : 'border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground'
                  }`}
                >
                  <CategoryIcon category={cat.name || cat.icon || 'Coins'} size={20} />
                  <span className="text-[12px] font-medium truncate max-w-full">
                    {cat.name}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 5. Account / Wallet Selector */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground select-none flex items-center gap-1.5">
            <Wallet className="w-3.5 h-3.5 stroke-[2]" />
            <span>Deduct From Wallet / Account</span>
          </label>
          <div className="grid grid-cols-2 gap-2">
            {accounts.map((acc) => {
              const isSelected = accountId === acc.id;
              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => setAccountId(acc.id)}
                  className={`p-2.5 rounded-xl border text-left flex items-center justify-between transition-all ${
                    isSelected
                      ? 'border-primary bg-primary/10 text-primary ring-1 ring-primary'
                      : 'border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground'
                  }`}
                >
                  <div className="min-w-0 pr-1">
                    <div className="text-xs font-semibold truncate">{acc.name}</div>
                    <div className="text-[12px] opacity-75 capitalize">
                      {acc.type} • {acc.currency}
                      {acc.balance.toLocaleString('en-IN')}
                    </div>
                  </div>
                  {isSelected && <Check className="w-4 h-4 stroke-[2.5] shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* 6. Note / Description */}
        <Input
          label="Label / Note (e.g. Rent, Netflix)"
          type="text"
          placeholder="e.g. Flat Rent, Spotify Premium, Internet Bill"
          prefixIcon={<FileText className="w-4 h-4 stroke-[2]" />}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </form>
    </BottomSheet>
  );
};
