/**
 * SpendSense v2 - SMS Item Card
 * Review card for detected bank/UPI transaction alerts.
 * Supports inline editing (amount, category, account, note), quick approve, and reject.
 * Liquid Glass styling with tokens, Phosphor icons, and font-tabular numbers.
 */

import React, { useState } from 'react';
import {
  Check,
  X,
  PencilSimple,
  ArrowUpRight,
  ArrowDownLeft,
  CreditCard,
  Buildings,
  Calendar,
} from '@/ui/icons';
import { Button } from '../../../ui/button';
import { Input } from '../../../ui/Input';
import { formatINR } from '../../../core/format/currency';
import { formatDateTime } from '../../../core/format/date';
import type { SmsInboxItem, Account, Category } from '../../../db';
import type { ApproveItemOverrides } from '../useSmsInbox';

interface SmsItemCardProps {
  item: SmsInboxItem;
  accounts: Account[];
  categories: Category[];
  onApprove: (item: SmsInboxItem, overrides?: ApproveItemOverrides) => Promise<void>;
  onReject: (id: string) => Promise<void>;
}

export const SmsItemCard: React.FC<SmsItemCardProps> = React.memo(({
  item,
  accounts,
  categories,
  onApprove,
  onReject,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [isApproving, setIsApproving] = useState(false);
  const [isRejecting, setIsRejecting] = useState(false);

  // Form edit states
  const [amountStr, setAmountStr] = useState(item.amount.toString());
  const [merchant, setMerchant] = useState(item.merchant || '');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(categories[0]?.id || '');
  const [selectedAccountId, setSelectedAccountId] = useState<string>(() => {
    if (item.account_last4) {
      const match = accounts.find((a) => a.name.includes(item.account_last4!));
      if (match) return match.id;
    }
    return accounts.find((a) => a.is_default === 1)?.id || accounts[0]?.id || '';
  });
  const [note, setNote] = useState('');

  const isDebit = item.direction === 'debit';

  const handleQuickApprove = async () => {
    try {
      setIsApproving(true);
      await onApprove(item);
    } catch (err) {
      console.error('[SmsItemCard] Approve failed:', err);
    } finally {
      setIsApproving(false);
    }
  };

  const handleSaveEdit = async () => {
    try {
      setIsApproving(true);
      const parsedAmount = parseFloat(amountStr) || item.amount;
      await onApprove(item, {
        amount: parsedAmount,
        merchant: merchant || item.merchant || undefined,
        categoryId: selectedCategoryId || undefined,
        accountId: selectedAccountId || undefined,
        note: note || (merchant ? `SMS: ${merchant}` : undefined),
      });
      setIsEditing(false);
    } catch (err) {
      console.error('[SmsItemCard] Edit approve failed:', err);
    } finally {
      setIsApproving(false);
    }
  };

  const handleReject = async () => {
    try {
      setIsRejecting(true);
      await onReject(item.id);
    } catch (err) {
      console.error('[SmsItemCard] Reject failed:', err);
    } finally {
      setIsRejecting(false);
    }
  };

  return (
    <div className="p-4 rounded-2xl bg-[var(--bg-glass-card)] border border-[var(--border-hairline)] shadow-xs transition-all hover:border-[var(--text-tertiary)]">
      {/* Top Header: Sender & Date */}
      <div className="flex items-center justify-between type-caption text-[var(--text-secondary)] pb-2 border-b border-[var(--border-hairline)]">
        <div className="flex items-center gap-1.5 font-medium">
          <Buildings size={14} weight="regular" className="text-[var(--accent)]" />
          <span className="uppercase tracking-wide text-[var(--text-primary)]">{item.sender}</span>
          {item.account_last4 && (
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-[var(--bg-glass-elevated)] text-[12px] text-[var(--text-primary)] font-tabular border border-[var(--border-hairline)]">
              <CreditCard size={12} weight="regular" />
              ••{item.account_last4}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 text-[12px] font-tabular">
          <Calendar size={12} weight="regular" />
          <span>{formatDateTime(item.parsed_at)}</span>
        </div>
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
              {isDebit ? '-' : '+'}
              {formatINR(item.amount)}
            </span>

            <span
              className={`inline-flex items-center gap-0.5 text-[12px] font-semibold uppercase px-1.5 py-0.5 rounded-full ${
                isDebit
                  ? 'bg-[var(--semantic-expense-subtle)] text-[var(--semantic-expense)] border border-[var(--semantic-expense)]/20'
                  : 'bg-[var(--semantic-success-subtle)] text-[var(--semantic-success)] border border-[var(--semantic-success)]/20'
              }`}
            >
              {isDebit ? (
                <>
                  <ArrowUpRight size={10} weight="bold" />
                  Debit
                </>
              ) : (
                <>
                  <ArrowDownLeft size={10} weight="bold" />
                  Credit
                </>
              )}
            </span>
          </div>

          <p className="type-subhead font-medium text-[var(--text-primary)] truncate mt-1">
            {item.merchant || 'Unknown Payee / Merchant'}
          </p>

          {item.raw_body && (
            <p className="type-caption text-[var(--text-secondary)] line-clamp-1 mt-0.5 opacity-80">
              {item.raw_body}
            </p>
          )}
        </div>
      </div>

      {/* Inline Edit Form */}
      {isEditing && (
        <div className="mt-2 p-3.5 rounded-xl bg-[var(--bg-glass-elevated)] border border-[var(--border-hairline)] space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="type-caption font-medium text-[var(--text-secondary)] block mb-1">
                Amount (₹)
              </label>
              <Input
                type="number"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                className="min-h-[44px] h-11 type-footnote font-tabular rounded-xl"
              />
            </div>

            <div>
              <label className="type-caption font-medium text-[var(--text-secondary)] block mb-1">
                Merchant / Note
              </label>
              <Input
                type="text"
                value={merchant}
                onChange={(e) => setMerchant(e.target.value)}
                placeholder="Payee name"
                className="min-h-[44px] h-11 type-footnote rounded-xl"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="type-caption font-medium text-[var(--text-secondary)] block mb-1">
                Category
              </label>
              <select
                value={selectedCategoryId}
                onChange={(e) => setSelectedCategoryId(e.target.value)}
                className="w-full min-h-[44px] h-11 px-3 rounded-xl bg-[var(--bg-glass-card)] border border-[var(--border-hairline)] type-footnote text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="type-caption font-medium text-[var(--text-secondary)] block mb-1">
                Account
              </label>
              <select
                value={selectedAccountId}
                onChange={(e) => setSelectedAccountId(e.target.value)}
                className="w-full min-h-[44px] h-11 px-3 rounded-xl bg-[var(--bg-glass-card)] border border-[var(--border-hairline)] type-footnote text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.type})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="type-caption font-medium text-[var(--text-secondary)] block mb-1">
              Custom Note (optional)
            </label>
            <Input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Dinner with friends"
              className="min-h-[44px] h-11 type-footnote rounded-xl"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setIsEditing(false)}
              className="min-h-[44px] type-footnote text-[var(--text-secondary)] rounded-xl"
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleSaveEdit}
              isLoading={isApproving}
              className="min-h-[44px] type-footnote rounded-xl"
            >
              Save & Approve
            </Button>
          </div>
        </div>
      )}

      {/* Action Footer Buttons (min-h-[44px] touch target compliant) */}
      {!isEditing && (
        <div className="pt-2 border-t border-[var(--border-hairline)] flex items-center justify-between gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleReject}
            isLoading={isRejecting}
            leftIcon={<X size={16} weight="bold" />}
            className="min-h-[44px] min-w-[44px] type-footnote text-[var(--text-secondary)] hover:text-[var(--semantic-expense)] px-3 rounded-xl"
          >
            Dismiss
          </Button>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsEditing(true)}
              leftIcon={<PencilSimple size={14} weight="regular" />}
              className="min-h-[44px] type-footnote px-3 rounded-xl border-[var(--border-hairline)]"
            >
              Edit
            </Button>

            <Button
              variant="primary"
              size="sm"
              onClick={handleQuickApprove}
              isLoading={isApproving}
              leftIcon={<Check size={16} weight="bold" />}
              className="min-h-[44px] type-footnote px-4 rounded-xl"
            >
              Approve
            </Button>
          </div>
        </div>
      )}
    </div>
  );
});
