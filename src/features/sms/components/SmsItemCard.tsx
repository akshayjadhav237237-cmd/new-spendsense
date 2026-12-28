/**
 * SpendSense v2 - SMS Item Card
 * Review card for detected bank/UPI transaction alerts.
 * Supports inline editing (amount, category, account, note), quick approve, and reject.
 * Liquid Glass styling with tokens, Phosphor icons, and font-tabular numbers.
 */

import React, { useId, useState } from 'react';
import {
  Check,
  X,
  PencilSimple,
} from '@/ui/icons';
import { Button } from '../../../ui/button';
import { Input } from '../../../ui/Input';
import { SelectMenu } from '../../../ui/SelectMenu';
import { getActiveCurrencySymbol } from '../../../core/format/currency';
import { Money } from '../../../ui/Money';
import { formatDateTime } from '../../../core/format/date';
import type { SmsInboxItem, Account, Category, LendingWithDetails } from '../../../db';
import type { ApproveItemOverrides } from '../useSmsInbox';
import { logError } from '@/core/logging';
import { useMoneyText, usePrivacy } from '@/core/privacy';
import { foreignCurrencyOf } from '../foreignCurrency';
import { inferCategory } from '../parser/patterns';

interface SmsItemCardProps {
  item: SmsInboxItem;
  accounts: Account[];
  categories: Category[];
  onApprove: (item: SmsInboxItem, overrides?: ApproveItemOverrides) => Promise<void>;
  onReject: (id: string) => Promise<void>;
  /** Loans you gave that are still open; money received can be recorded against one. */
  openLoans?: LendingWithDetails[];
  /** The same amount is already in the app around this time. */
  mayBeDuplicate?: boolean;
  onRecordRepayment?: (item: SmsInboxItem, lendingId: string) => Promise<void>;
}

export const SmsItemCard: React.FC<SmsItemCardProps> = React.memo(({
  item,
  accounts,
  categories,
  onApprove,
  onReject,
  openLoans = [],
  mayBeDuplicate = false,
  onRecordRepayment,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [isPickingLoan, setIsPickingLoan] = useState(false);
  const [recordingLoanId, setRecordingLoanId] = useState<string | null>(null);
  const [isApproving, setIsApproving] = useState(false);
  const [isRejecting, setIsRejecting] = useState(false);

  const fieldId = useId();
  const moneyText = useMoneyText();
  const { isAmountsHidden, isPeeking } = usePrivacy();

  // 45 dollars is not 45 rupees: the user types what they were charged.
  const foreign = foreignCurrencyOf(item);
  const payee = foreign?.payee ?? item.merchant;

  // Form edit states
  const [amountStr, setAmountStr] = useState(foreign ? '' : item.amount.toString());
  const [merchant, setMerchant] = useState(payee || '');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(() => {
    const inferred = inferCategory(payee, '');
    return (categories.find((c) => c.id === inferred) ?? categories[0])?.id || '';
  });
  const [selectedAccountId, setSelectedAccountId] = useState<string>(() => {
    if (item.account_last4) {
      const match = accounts.find((a) => a.name.includes(item.account_last4!));
      if (match) return match.id;
    }
    return accounts.find((a) => a.is_default === 1)?.id || accounts[0]?.id || '';
  });
  const [note, setNote] = useState('');

  const isDebit = item.direction === 'debit';
  const typedAmount = parseFloat(amountStr);
  const hasAmount = Number.isFinite(typedAmount) && typedAmount > 0;

  const handleQuickApprove = async () => {
    try {
      setIsApproving(true);
      await onApprove(item);
    } catch (err) {
      void logError('PLUGIN_SMS', err, { where: 'SmsItemCard.handleQuickApprove' });
    } finally {
      setIsApproving(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!hasAmount) return;
    try {
      setIsApproving(true);
      await onApprove(item, {
        amount: typedAmount,
        merchant: merchant || payee || undefined,
        categoryId: selectedCategoryId || undefined,
        accountId: selectedAccountId || undefined,
        note: note || (merchant ? `SMS: ${merchant}` : undefined),
      });
      setIsEditing(false);
    } catch (err) {
      void logError('PLUGIN_SMS', err, { where: 'SmsItemCard.handleSaveEdit' });
    } finally {
      setIsApproving(false);
    }
  };

  // A loan can only take what is still owed on it.
  const loansForCredit = openLoans.filter(
    (l) => l.type === 'lent' && item.amount <= (l.remaining_amount ?? l.amount) + 0.0001
  );

  const handleRecordRepayment = async (lendingId: string) => {
    if (!onRecordRepayment) return;
    try {
      setRecordingLoanId(lendingId);
      await onRecordRepayment(item, lendingId);
    } catch (err) {
      void logError('PLUGIN_SMS', err, { where: 'SmsItemCard.handleRecordRepayment' });
    } finally {
      setRecordingLoanId(null);
    }
  };

  const handleReject = async () => {
    try {
      setIsRejecting(true);
      await onReject(item.id);
    } catch (err) {
      void logError('PLUGIN_SMS', err, { where: 'SmsItemCard.handleReject' });
    } finally {
      setIsRejecting(false);
    }
  };

  return (
    <div className="p-4 rounded-[24px] glass-flat">
      <div className="flex items-center justify-between gap-2 type-caption text-[var(--text-secondary)]">
        <span className="truncate font-medium text-[var(--text-primary)]">
          {item.sender}
          {item.account_last4 ? <span className="text-[var(--text-secondary)] font-tabular">{` ••${item.account_last4}`}</span> : null}
        </span>
        <span className="shrink-0 font-tabular">{formatDateTime(item.parsed_at)}</span>
      </div>

      {/* Main Content: Amount & Payee */}
      <div className="py-3 flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span
              className={`type-title font-bold tracking-tight font-tabular ${
                isDebit ? 'text-[var(--text-primary)]' : 'text-[var(--semantic-success)]'
              }`}
            >
              {foreign ? (
                `${isDebit ? '-' : '+'}${foreign.code} ${isAmountsHidden && !isPeeking ? '••••' : item.amount.toFixed(2)}`
              ) : (
                <Money amount={item.amount} showDecimals prefix={isDebit ? '-' : '+'} />
              )}
            </span>

          </div>

          <p className="type-subhead font-medium text-[var(--text-primary)] truncate mt-1">
            {payee || 'Unknown merchant'}
          </p>
          {isDebit && (foreign || mayBeDuplicate) && (
            <p className="type-caption text-[var(--text-secondary)] mt-1">
              {foreign
                ? `Tap Edit and enter the amount in ${getActiveCurrencySymbol()}.`
                : 'You may have added this already.'}
            </p>
          )}

        </div>
      </div>

      {/* Inline Edit Form */}
      {isEditing && (
        <div className="mt-2 p-3.5 rounded-[20px] bg-[var(--bg-glass-elevated)] space-y-3">
          <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2.5">
            <div>
              <label htmlFor={`${fieldId}-amount`} className="type-caption font-medium text-[var(--text-secondary)] block mb-1">
                Amount ({getActiveCurrencySymbol()})
              </label>
              <Input
                id={`${fieldId}-amount`}
                type="number"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                className="min-h-[44px] h-11 type-footnote font-tabular rounded-[16px]"
              />
            </div>

            <div>
              <label htmlFor={`${fieldId}-payee`} className="type-caption font-medium text-[var(--text-secondary)] block mb-1">
                Paid to
              </label>
              <Input
                id={`${fieldId}-payee`}
                type="text"
                value={merchant}
                onChange={(e) => setMerchant(e.target.value)}
                placeholder="Payee name"
                className="min-h-[44px] h-11 type-footnote rounded-[16px]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2.5">
            <div>
              <span className="type-caption font-medium text-[var(--text-secondary)] block mb-1">
                Category
              </span>
              <SelectMenu
                ariaLabel="Category"
                value={selectedCategoryId}
                onChange={setSelectedCategoryId}
                options={categories.map((c) => ({ value: c.id, label: c.name }))}
                className="w-full rounded-[16px] glass-flat px-3 type-footnote text-[var(--text-primary)]"
              />
            </div>

            <div>
              <span className="type-caption font-medium text-[var(--text-secondary)] block mb-1">
                Wallet
              </span>
              <SelectMenu
                ariaLabel="Wallet"
                value={selectedAccountId}
                onChange={setSelectedAccountId}
                options={accounts.map((a) => ({ value: a.id, label: a.name, hint: a.type }))}
                className="w-full rounded-[16px] glass-flat px-3 type-footnote text-[var(--text-primary)]"
              />
            </div>
          </div>

          <div>
            <label htmlFor={`${fieldId}-note`} className="type-caption font-medium text-[var(--text-secondary)] block mb-1">
              Note (optional)
            </label>
            <Input
              id={`${fieldId}-note`}
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Dinner with friends"
              className="min-h-[44px] h-11 type-footnote rounded-[16px]"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setIsEditing(false)}
              className="min-h-[44px] type-footnote text-[var(--text-secondary)] rounded-[16px]"
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleSaveEdit}
              disabled={!hasAmount}
              isLoading={isApproving}
              className="min-h-[44px] type-footnote rounded-[16px]"
            >
              Save
            </Button>
          </div>
        </div>
      )}

      {/* Money received: record it against a loan, never as an expense */}
      {!isDebit && isPickingLoan && (
        <div className="mt-1 mb-2 rounded-[20px] bg-[var(--bg-glass-elevated)] p-1.5" role="list" aria-label="Who paid you back?">
          {loansForCredit.map((l) => (
            <button
              key={l.id}
              type="button"
              role="listitem"
              disabled={recordingLoanId !== null}
              onClick={() => handleRecordRepayment(l.id)}
              className="w-full min-h-[44px] px-3 flex items-center justify-between gap-3 rounded-[14px] text-left active:bg-[var(--bg-glass)] disabled:opacity-60"
            >
              <span className="type-footnote font-semibold text-[var(--text-primary)] truncate">
                {l.borrower_name || 'Someone'}
              </span>
              <span className="type-caption text-[var(--text-secondary)] font-tabular shrink-0">
                {recordingLoanId === l.id ? 'Saving…' : `owes ${moneyText(l.remaining_amount ?? l.amount)}`}
              </span>
            </button>
          ))}
        </div>
      )}

      {!isDebit && !isEditing && (
        <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleReject}
            isLoading={isRejecting}
            leftIcon={<X size={16} weight="bold" />}
            className="min-h-[44px] min-w-[44px] type-footnote text-[var(--text-secondary)] hover:text-[var(--semantic-expense)] px-3 rounded-[16px]"
          >
            Dismiss
          </Button>
          {loansForCredit.length > 0 && onRecordRepayment ? (
            <Button
              variant={isPickingLoan ? 'outline' : 'primary'}
              size="sm"
              onClick={() => setIsPickingLoan((v) => !v)}
              leftIcon={isPickingLoan ? undefined : <Check size={16} weight="bold" />}
              className="min-h-[44px] type-footnote px-4 rounded-[16px]"
            >
              {isPickingLoan ? 'Cancel' : 'Paid back by…'}
            </Button>
          ) : (
            <span className="type-caption text-[var(--text-secondary)] text-right">Money received</span>
          )}
        </div>
      )}

      {/* Action Footer Buttons (min-h-[44px] touch target compliant) */}
      {isDebit && !isEditing && (
        <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleReject}
            isLoading={isRejecting}
            leftIcon={<X size={16} weight="bold" />}
            className="min-h-[44px] min-w-[44px] type-footnote text-[var(--text-secondary)] hover:text-[var(--semantic-expense)] px-3 rounded-[16px]"
          >
            Dismiss
          </Button>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsEditing(true)}
              leftIcon={<PencilSimple size={14} weight="regular" />}
              className="min-h-[44px] type-footnote px-3 rounded-[16px]"
            >
              Edit
            </Button>

            <Button
              variant="primary"
              size="sm"
              onClick={foreign ? () => setIsEditing(true) : handleQuickApprove}
              isLoading={isApproving}
              leftIcon={<Check size={16} weight="bold" />}
              className="min-h-[44px] type-footnote px-4 rounded-[16px]"
            >
              Approve
            </Button>
          </div>
        </div>
      )}
    </div>
  );
});
