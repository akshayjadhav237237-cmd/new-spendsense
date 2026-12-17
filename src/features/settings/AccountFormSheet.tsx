/**
 * SpendSense v2 - Account Add / Edit BottomSheet
 * Supports multi-wallet types: Cash, UPI / Wallet, Card, and Bank / Savings.
 */

import React, { useState, useEffect } from 'react';
import { Wallet, CreditCard, Money, Bank, Check } from '../../ui/icons';
import { BottomSheet, Button, Input } from '../../ui';
import type { Account, CreateAccountInput, UpdateAccountInput } from '../../db';

export interface AccountFormSheetProps {
  isOpen: boolean;
  onClose: () => void;
  initialData?: Account | null;
  onSave: (input: CreateAccountInput | UpdateAccountInput) => Promise<void>;
  defaultCurrency?: string;
}

const ACCOUNT_TYPES: { id: string; label: string; icon: React.FC<{ className?: string }>; desc: string }[] = [
  { id: 'cash', label: 'Cash', icon: Money, desc: 'Physical currency' },
  { id: 'wallet', label: 'UPI / Wallet', icon: Wallet, desc: 'GPay, PhonePe, Paytm' },
  { id: 'card', label: 'Card', icon: CreditCard, desc: 'Credit / Debit cards' },
  { id: 'bank', label: 'Savings', icon: Bank, desc: 'Bank account' },
];

export const AccountFormSheet: React.FC<AccountFormSheetProps> = ({
  isOpen,
  onClose,
  initialData,
  onSave,
  defaultCurrency = '₹',
}) => {
  const isEditing = Boolean(initialData);

  const [name, setName] = useState<string>('');
  const [type, setType] = useState<string>('cash');
  const [balance, setBalance] = useState<string>('0');
  const [isDefault, setIsDefault] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setError(null);
      if (initialData) {
        setName(initialData.name);
        setType(initialData.type || 'cash');
        setBalance(String(initialData.balance));
        setIsDefault(initialData.is_default === 1);
      } else {
        setName('');
        setType('cash');
        setBalance('0');
        setIsDefault(false);
      }
    }
  }, [isOpen, initialData]);

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Please provide an account name.');
      return;
    }

    const parsedBalance = parseFloat(balance.trim());
    if (isNaN(parsedBalance)) {
      setError('Please provide a valid balance number.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (isEditing && initialData) {
        await onSave({
          id: initialData.id,
          name: trimmedName,
          type,
          balance: parsedBalance,
          currency: defaultCurrency,
          is_default: isDefault ? 1 : 0,
        });
      } else {
        await onSave({
          name: trimmedName,
          type,
          balance: parsedBalance,
          currency: defaultCurrency,
          is_default: isDefault ? 1 : 0,
        });
      }
      onClose();
    } catch (err) {
      console.error('[AccountFormSheet] Failed to save account:', err);
      setError(err instanceof Error ? err.message : 'Failed to save account.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={isEditing ? 'Edit Account / Wallet' : 'Add Account / Wallet'}
      description="Manage cash, UPI wallets, bank savings, and credit accounts."
      maxHeight="90vh"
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
            {isEditing ? 'Save Changes' : 'Create Account'}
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

        {/* 1. Account Name */}
        <Input
          label="Account / Wallet Name"
          type="text"
          placeholder="e.g. HDFC Salary, Pocket Cash, Paytm UPI"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
        />

        {/* 2. Account Type Selector */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground select-none">
            Account Type
          </label>
          <div className="grid grid-cols-2 gap-2">
            {ACCOUNT_TYPES.map((t) => {
              const Icon = t.icon;
              const isSelected = type === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setType(t.id)}
                  className={`p-3 rounded-xl border text-left flex items-start gap-2.5 transition-all ${
                    isSelected
                      ? 'border-primary bg-primary/10 text-primary ring-1 ring-primary'
                      : 'border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground'
                  }`}
                >
                  <Icon className="w-5 h-5 stroke-[2] shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-foreground flex items-center justify-between">
                      <span>{t.label}</span>
                      {isSelected && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
                    </div>
                    <div className="text-[12px] text-muted-foreground truncate mt-0.5">
                      {t.desc}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 3. Balance */}
        <Input
          label={isEditing ? 'Current Balance' : 'Initial Balance'}
          type="number"
          step="any"
          placeholder="0.00"
          prefixText={defaultCurrency}
          value={balance}
          onChange={(e) => setBalance(e.target.value)}
          helperText="Balance is adjusted automatically with each transaction."
        />

        {/* 4. Set Default Account */}
        <div className="p-3 rounded-xl bg-card border border-border flex items-center justify-between gap-2">
          <div className="space-y-0.5 pr-2 min-w-0">
            <span className="text-xs font-semibold text-foreground">
              Make Default Wallet
            </span>
            <p className="text-[12px] text-muted-foreground">
              Used automatically when adding new transactions.
            </p>
          </div>
          <button
            type="button"
            role="checkbox"
            aria-checked={isDefault}
            aria-label="Make Default Wallet"
            onClick={() => setIsDefault(!isDefault)}
            className="min-w-[44px] min-h-[44px] shrink-0 flex items-center justify-center rounded-xl hover:bg-[var(--accent-subtle)] transition-colors cursor-pointer"
          >
            <span
              className={`w-5 h-5 rounded border flex items-center justify-center transition-colors ${
                isDefault
                  ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-foreground)]'
                  : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-transparent'
              }`}
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
          </button>
        </div>
      </form>
    </BottomSheet>
  );
};
