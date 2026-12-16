/**
 * SpendSense v2 - AccountTransferModal Component
 * Interactive BottomSheet to transfer funds between accounts.
 * Maintains balance integrity atomically via the accountsEngine.
 * 
 * Features:
 * - Amount input with instant INR formatted preview
 * - Source and Destination account selectors with live balances
 * - Instant balance after transfer projection
 * - Quick swap button with haptic feedback
 * - Optional transfer note
 * - Liquid Glass styling with strict design tokens
 */

import React, { useState, useEffect, useMemo } from 'react';
import { ArrowsLeftRight, WarningCircle } from '@/ui/icons';
import { BottomSheet, Button, Input, toast } from '../../ui';
import { useAccountBalances } from './useAccountBalances';
import { formatINR } from '../../core/format';
import { hapticNotification, hapticSelection } from '../../core/haptics';
import type { AccountTransferRecord } from './types';
import { cn } from '../../ui/utils';

export interface AccountTransferModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultSourceAccountId?: string;
  defaultDestinationAccountId?: string;
  onTransferSuccess?: (transfer: AccountTransferRecord) => void;
}

export const AccountTransferModal: React.FC<AccountTransferModalProps> = ({
  isOpen,
  onClose,
  defaultSourceAccountId,
  defaultDestinationAccountId,
  onTransferSuccess,
}) => {
  const { accounts, transferFunds } = useAccountBalances();

  const [fromAccountId, setFromAccountId] = useState<string>('');
  const [toAccountId, setToAccountId] = useState<string>('');
  const [amount, setAmount] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errors, setErrors] = useState<{ amount?: string; accounts?: string }>({});

  // Initialize source and destination accounts
  useEffect(() => {
    if (!isOpen || accounts.length === 0) return;

    const source =
      defaultSourceAccountId ||
      accounts.find((a) => a.is_default === 1)?.id ||
      accounts[0]?.id ||
      '';

    const dest =
      defaultDestinationAccountId ||
      accounts.find((a) => a.id !== source)?.id ||
      '';

    setFromAccountId(source);
    setToAccountId(dest);
    setAmount('');
    setNote('');
    setErrors({});
  }, [isOpen, defaultSourceAccountId, defaultDestinationAccountId, accounts]);

  const sourceAccount = useMemo(
    () => accounts.find((a) => a.id === fromAccountId),
    [accounts, fromAccountId]
  );

  const destAccount = useMemo(
    () => accounts.find((a) => a.id === toAccountId),
    [accounts, toAccountId]
  );

  const parsedAmount = parseFloat(amount) || 0;

  // Compute projections
  const sourceLiveBalance = sourceAccount?.live_balance ?? sourceAccount?.balance ?? 0;
  const destLiveBalance = destAccount?.live_balance ?? destAccount?.balance ?? 0;

  const sourceProjectedBalance = sourceLiveBalance - parsedAmount;
  const destProjectedBalance = destLiveBalance + parsedAmount;

  // Swap source and target
  const handleSwap = () => {
    hapticSelection();
    setFromAccountId(toAccountId);
    setToAccountId(fromAccountId);
    if (errors.accounts) setErrors((prev) => ({ ...prev, accounts: undefined }));
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    const newErrors: { amount?: string; accounts?: string } = {};

    if (!parsedAmount || parsedAmount <= 0) {
      newErrors.amount = 'Enter valid amount';
    }

    if (!fromAccountId || !toAccountId) {
      newErrors.accounts = 'Select both accounts';
    } else if (fromAccountId === toAccountId) {
      newErrors.accounts = 'Accounts must differ';
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      hapticNotification('error');
      return;
    }

    try {
      setIsSubmitting(true);
      const record = await transferFunds({
        fromAccountId,
        toAccountId,
        amount: parsedAmount,
        note: note.trim() || null,
        date: Date.now(),
      });

      hapticNotification('success');
      toast.success(
        `Transferred ${formatINR(parsedAmount, { showDecimals: false })}`
      );
      onTransferSuccess?.(record);
      onClose();
    } catch (err: any) {
      console.error('[AccountTransferModal] Transfer failed:', err);
      toast.error(err?.message || 'Transfer failed');
      hapticNotification('error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Transfer Funds"
      description="Move money between accounts"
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
            disabled={accounts.length < 2 || isSubmitting}
          >
            Transfer
          </Button>
        </div>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Warning if fewer than 2 accounts exist */}
        {accounts.length < 2 && (
          <div className="p-3.5 rounded-2xl bg-[var(--semantic-expense-subtle)] border border-[var(--semantic-expense)] text-[var(--semantic-expense)] flex items-center gap-2.5 type-footnote">
            <WarningCircle className="w-4 h-4 shrink-0" weight="regular" />
            <span>Need at least 2 accounts to transfer.</span>
          </div>
        )}

        {/* Amount Input */}
        <div>
          <Input
            label="Amount"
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
                ? `${formatINR(parsedAmount, { showDecimals: false })} transfer`
                : 'Enter amount to move'
            }
            autoFocus
            required
          />
        </div>

        {/* Transfer Path / Account Selectors with Swap */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="type-caption uppercase tracking-wider text-[var(--text-secondary)] select-none">
              Accounts
            </label>
            {errors.accounts && (
              <span className="text-[var(--semantic-expense)] font-normal normal-case type-caption">
                {errors.accounts}
              </span>
            )}
          </div>

          <div className="flex flex-col gap-2 relative">
            {/* Source Account (From) */}
            <div className="p-3.5 rounded-2xl bg-[var(--bg-glass)] border border-[var(--border-hairline)] space-y-1.5">
              <span className="type-caption text-[var(--text-secondary)] uppercase tracking-wider block">
                From
              </span>
              <div className="flex items-center gap-2">
                <select
                  value={fromAccountId}
                  onChange={(e) => {
                    setFromAccountId(e.target.value);
                    if (errors.accounts) setErrors((prev) => ({ ...prev, accounts: undefined }));
                  }}
                  className="w-full min-h-[44px] h-11 px-3 py-2 type-subhead rounded-xl bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] border border-[var(--border-glass)] shadow-xs focus-visible:outline-none"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id} className="bg-[var(--bg-base)] text-[var(--text-primary)]">
                      {acc.name} — {formatINR((acc as any).live_balance ?? acc.balance, { showDecimals: false })}
                    </option>
                  ))}
                </select>
              </div>
              {sourceAccount && (
                <div className="flex items-center justify-between type-footnote text-[var(--text-secondary)] pt-1">
                  <span>Balance</span>
                  <span className="font-tabular font-medium text-[var(--text-primary)]">
                    {formatINR(sourceLiveBalance, { showDecimals: false })}
                  </span>
                </div>
              )}
            </div>

            {/* Swap Button In-Between */}
            <div className="flex justify-center -my-1 z-10">
              <button
                type="button"
                onClick={handleSwap}
                title="Swap accounts"
                className={cn(
                  'w-10 h-10 min-h-[40px] rounded-xl border border-[var(--border-glass)] bg-[var(--bg-glass-elevated)] shadow-sm',
                  'flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] active:scale-95 transition-all'
                )}
              >
                <ArrowsLeftRight className="w-4 h-4" />
              </button>
            </div>

            {/* Destination Account (To) */}
            <div className="p-3.5 rounded-2xl bg-[var(--bg-glass)] border border-[var(--border-hairline)] space-y-1.5">
              <span className="type-caption text-[var(--text-secondary)] uppercase tracking-wider block">
                To
              </span>
              <div className="flex items-center gap-2">
                <select
                  value={toAccountId}
                  onChange={(e) => {
                    setToAccountId(e.target.value);
                    if (errors.accounts) setErrors((prev) => ({ ...prev, accounts: undefined }));
                  }}
                  className="w-full min-h-[44px] h-11 px-3 py-2 type-subhead rounded-xl bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] border border-[var(--border-glass)] shadow-xs focus-visible:outline-none"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id} className="bg-[var(--bg-base)] text-[var(--text-primary)]">
                      {acc.name} — {formatINR((acc as any).live_balance ?? acc.balance, { showDecimals: false })}
                    </option>
                  ))}
                </select>
              </div>
              {destAccount && (
                <div className="flex items-center justify-between type-footnote text-[var(--text-secondary)] pt-1">
                  <span>Balance</span>
                  <span className="font-tabular font-medium text-[var(--text-primary)]">
                    {formatINR(destLiveBalance, { showDecimals: false })}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Projected Balances Preview Card */}
        {parsedAmount > 0 && sourceAccount && destAccount && fromAccountId !== toAccountId && (
          <div className="p-3.5 rounded-2xl bg-[var(--bg-glass)] border border-[var(--border-hairline)] space-y-2 type-footnote">
            <span className="font-medium text-[var(--text-secondary)] uppercase tracking-wider block type-caption">
              Projected Balances
            </span>
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-primary)]">{sourceAccount.name}:</span>
              <div className="flex items-center gap-1.5 font-tabular">
                <span className="text-[var(--text-tertiary)] line-through">
                  {formatINR(sourceLiveBalance, { showDecimals: false })}
                </span>
                <span className="text-[var(--text-secondary)]">→</span>
                <span
                  className={cn(
                    'font-semibold',
                    sourceProjectedBalance < 0 ? 'text-[var(--semantic-expense)]' : 'text-[var(--text-primary)]'
                  )}
                >
                  {formatINR(sourceProjectedBalance, { showDecimals: false })}
                </span>
              </div>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-primary)]">{destAccount.name}:</span>
              <div className="flex items-center gap-1.5 font-tabular">
                <span className="text-[var(--text-tertiary)] line-through">
                  {formatINR(destLiveBalance, { showDecimals: false })}
                </span>
                <span className="text-[var(--text-secondary)]">→</span>
                <span className="font-semibold text-[var(--semantic-success)]">
                  {formatINR(destProjectedBalance, { showDecimals: false })}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Transfer Note */}
        <div>
          <Input
            label="Note"
            placeholder="Optional note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      </form>
    </BottomSheet>
  );
};
