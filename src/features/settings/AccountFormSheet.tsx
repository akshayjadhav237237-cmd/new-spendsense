/**
 * SpendSense v2 - Account Add / Edit BottomSheet
 * Supports multi-wallet types: Cash, UPI / Wallet, Card, and Bank / Savings.
 */

import { getActiveCurrencySymbol } from '@/core/format/currency';
import React, { useState, useEffect, useRef } from 'react';
import { Wallet, CreditCard, Money, Bank, Check } from '../../ui/icons';
import { BottomSheet, Button, Input } from '../../ui';
import type { Account, CreateAccountInput, UpdateAccountInput } from '../../db';
import { logError } from '@/core/logging';

export interface AccountFormSheetProps {
  isOpen: boolean;
  onClose: () => void;
  initialData?: Account | null;
  onSave: (input: CreateAccountInput | UpdateAccountInput) => Promise<void>;
  defaultCurrency?: string;
}

const ACCOUNT_TYPES: { id: string; label: string; icon: React.FC<{ className?: string }>; desc: string }[] = [
  { id: 'cash', label: 'Cash', icon: Money, desc: 'Physical currency' },
  { id: 'wallet', label: 'UPI / wallet', icon: Wallet, desc: 'GPay, PhonePe, Paytm' },
  { id: 'card', label: 'Card', icon: CreditCard, desc: 'Credit / Debit cards' },
  { id: 'bank', label: 'Savings', icon: Bank, desc: 'Bank account' },
];

export const AccountFormSheet: React.FC<AccountFormSheetProps> = ({
  isOpen,
  onClose,
  initialData,
  onSave,
  defaultCurrency = getActiveCurrencySymbol(),
}) => {
  const isEditing = Boolean(initialData);

  const [name, setName] = useState<string>('');
  const [type, setType] = useState<string>('cash');
  const [balance, setBalance] = useState<string>('0');
  const [isDefault, setIsDefault] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const savingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      savingRef.current = false;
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
      setError('Please provide a wallet name.');
      return;
    }

    const parsedBalance = parseFloat(balance.trim());
    if (isNaN(parsedBalance)) {
      setError('Please provide a valid balance number.');
      return;
    }

    if (savingRef.current) return;
    savingRef.current = true;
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
      savingRef.current = false;
      void logError('APP', err, { where: 'AccountFormSheet.handleSubmit' });
      setError(err instanceof Error ? err.message : "Couldn't save wallet.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={isEditing ? 'Edit wallet' : 'Add wallet'}
      description="Cash, UPI, bank or card."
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
            {isEditing ? 'Save' : 'Add wallet'}
          </Button>
        </div>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {error && (
          <div className="p-3 rounded-[16px] bg-[var(--semantic-expense-subtle)] border border-[var(--semantic-expense-border)] text-[var(--semantic-expense-fg)] type-caption !font-medium">
            {error}
          </div>
        )}

        {/* 1. Account Name */}
        <Input
          label="Name"
          type="text"
          placeholder="e.g. HDFC salary, pocket cash, Paytm UPI"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
        />

        {/* 2. Account Type Selector */}
        <div className="space-y-1.5">
          <label className="type-caption !font-semibold text-[var(--text-secondary)] select-none">
            Account type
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
                  aria-pressed={isSelected}
                  className={`p-3 rounded-[16px] border text-left flex items-start gap-2.5 transition-all ${
                    isSelected
                      ? 'border-[var(--accent)] bg-[color-mix(in_oklab,var(--accent)_10%,transparent)] text-[var(--accent)] ring-1 ring-[var(--accent)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-5 h-5 stroke-[2] shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="type-caption !font-semibold text-[var(--text-primary)] flex items-center justify-between">
                      <span>{t.label}</span>
                      {isSelected && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
                    </div>
                    <div className="type-caption text-[var(--text-secondary)] truncate mt-0.5">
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
          helperText="Goes up and down as you add expenses."
        />

        {/* 4. Set Default Account */}
        <div className="p-3 rounded-[16px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-between gap-2">
          <div className="space-y-0.5 pr-2 min-w-0">
            <span className="type-caption !font-semibold text-[var(--text-primary)]">
              Use by default
            </span>
            <p className="type-caption text-[var(--text-secondary)]">
              New expenses use this account.
            </p>
          </div>
          <button
            type="button"
            role="checkbox"
            aria-checked={isDefault}
            aria-label="Use by default"
            onClick={() => setIsDefault(!isDefault)}
            className="min-w-[44px] min-h-[44px] shrink-0 flex items-center justify-center rounded-[16px] hover:bg-[var(--accent-subtle)] transition-colors cursor-pointer"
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
