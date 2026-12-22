/**
 * SpendSense v2 - VoiceConfirmationCard Component
 * Editable card presenting parsed expense attributes:
 * - Amount with currency symbol and .font-tabular
 * - Category selector with CategoryIcon (Phosphor)
 * - Note / Description input
 * - Date selector (Today, Yesterday, Custom)
 * - Concentric radii: card 24px, inner 16px, control 12px
 * - Tokens only, no hardcoded colors
 */

import { getActiveCurrencySymbol } from '@/core/format/currency';
import React, { useState, useEffect, useRef } from 'react';
import { Check, ArrowCounterClockwise, Calendar, Tag, FileText, Wallet } from '@/ui/icons';
import { EXPENSE_CATEGORIES } from '../expenses/types';
import { CategoryIcon } from '../../ui/CategoryIcon';
import { hapticImpact, hapticNotification } from '../../core/haptics';
import type { ParsedVoiceExpense, VoiceConfirmationData } from './types';

const PAYMENT_MODES = [
  { id: 'upi', label: 'UPI' },
  { id: 'cash', label: 'Cash' },
  { id: 'card', label: 'Card' },
] as const;

export interface VoiceConfirmationCardProps {
  /** Parsed speech expense data */
  parsed: ParsedVoiceExpense;
  /** Callback when user confirms the expense */
  onConfirm: (data: VoiceConfirmationData) => void | Promise<void>;
  /** Callback to discard and record again */
  onRetry: () => void;
  /** Optional label override for the retry/reset button */
  retryLabel?: string;
  /** Optional custom class */
  className?: string;
}

export const VoiceConfirmationCard: React.FC<VoiceConfirmationCardProps> = ({
  parsed,
  onConfirm,
  onRetry,
  retryLabel = 'Re-record',
  className = '',
}) => {
  const [amountStr, setAmountStr] = useState<string>(
    parsed.amount !== null ? String(parsed.amount) : ''
  );
  const [description, setDescription] = useState<string>(parsed.description || '');

  // Match category by ID or name, fallback to 'cat_other'
  const initialCategory =
    EXPENSE_CATEGORIES.find(
      (c) =>
        c.id === parsed.categoryId ||
        c.name.toLowerCase() === parsed.category?.toLowerCase()
    )?.id || 'cat_other';

  const [categoryId, setCategoryId] = useState<string>(initialCategory);
  const [dateMs, setDateMs] = useState<number>(parsed.date || Date.now());
  const [paymentMode, setPaymentMode] = useState<string>(parsed.paymentMode || 'upi');

  // Sync if parsed prop updates
  useEffect(() => {
    setAmountStr(parsed.amount !== null ? String(parsed.amount) : '');
    setDescription(parsed.description || '');
    if (parsed.categoryId && EXPENSE_CATEGORIES.some((c) => c.id === parsed.categoryId)) {
      setCategoryId(parsed.categoryId);
    } else if (parsed.category) {
      const match = EXPENSE_CATEGORIES.find(
        (c) => c.name.toLowerCase() === parsed.category?.toLowerCase()
      );
      setCategoryId(match ? match.id : 'cat_other');
    } else {
      setCategoryId('cat_other');
    }
    if (parsed.date) {
      setDateMs(parsed.date);
    }
    setPaymentMode(parsed.paymentMode || 'upi');
  }, [parsed]);

  // Date helpers
  const isToday =
    new Date(dateMs).toDateString() === new Date().toDateString();
  const isYesterday =
    new Date(dateMs).toDateString() === new Date(Date.now() - 86400000).toDateString();

  // Blocks a second tap while the first one is still saving.
  const isSavingRef = useRef(false);

  const handleConfirm = async () => {
    if (isSavingRef.current) return;
    const finalAmount = parseFloat(amountStr);
    if (isNaN(finalAmount) || finalAmount <= 0) {
      hapticImpact('heavy');
      return;
    }

    hapticNotification('success');
    isSavingRef.current = true;
    try {
      await onConfirm({
        amount: finalAmount,
        description: description.trim() || 'Expense',
        categoryId,
        date: dateMs,
        paymentMode,
      });
    } finally {
      isSavingRef.current = false;
    }
  };

  const handleSetToday = () => {
    hapticImpact('light');
    setDateMs(Date.now());
  };

  const handleSetYesterday = () => {
    hapticImpact('light');
    const d = new Date();
    d.setDate(d.getDate() - 1);
    setDateMs(d.getTime());
  };

  const formattedDate = (() => {
    const d = new Date(dateMs);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();

  return (
    <div
      className={`rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-glass)] p-5 text-[var(--text-primary)] space-y-4 ${className}`}
    >
      {/* Header with status pill */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 type-caption font-semibold text-[var(--text-secondary)]">
          <Tag size={14} weight="regular" className="text-[var(--accent)]" />
          <span>Check this</span>
        </div>
        <span className="type-caption px-2.5 py-0.5 rounded-full bg-[var(--accent-subtle)] text-[var(--accent)] font-medium border border-[color:color-mix(in_oklab,var(--accent)_20%,transparent)]">
          Look right?
        </span>
      </div>

      {/* Amount input field */}
      <div className="space-y-1">
        <label
          htmlFor="voice-amount-input"
          className="type-caption font-medium text-[var(--text-secondary)]"
        >
          Amount ({getActiveCurrencySymbol()})
        </label>
        <div className="relative flex items-center">
          <span className="absolute left-4 type-title font-bold text-[var(--text-secondary)] pointer-events-none select-none">
            {getActiveCurrencySymbol()}
          </span>
          <input
            id="voice-amount-input"
            type="number"
            step="any"
            value={amountStr}
            onChange={(e) => setAmountStr(e.target.value)}
            placeholder="0"
            className="w-full min-h-[52px] rounded-[24px] border border-[var(--border-hairline)] bg-[var(--bg-glass-elevated)] pl-10 pr-4 type-title font-bold text-[var(--text-primary)] font-tabular focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] transition-all"
            required
            aria-required="true"
          />
        </div>
      </div>

      {/* Description input field */}
      <div className="space-y-1">
        <label
          htmlFor="voice-desc-input"
          className="type-caption font-medium text-[var(--text-secondary)] flex items-center gap-1"
        >
          <FileText size={12} weight="regular" />
          <span>Description</span>
        </label>
        <input
          id="voice-desc-input"
          type="text"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="e.g. chai, petrol, groceries"
          className="w-full min-h-[44px] rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-glass-elevated)] px-3.5 type-body font-medium text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] transition-all"
        />
      </div>

      {/* Category selector */}
      <div className="space-y-1.5">
        <label className="type-caption font-medium text-[var(--text-secondary)]">
          Category
        </label>
        <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto p-1 -m-1">
          {EXPENSE_CATEGORIES.map((cat) => {
            const isSelected = categoryId === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  hapticImpact('light');
                  setCategoryId(cat.id);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-[16px] type-footnote font-medium transition-all select-none border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                  isSelected
                    ? 'bg-[var(--accent)] text-[var(--accent-foreground)] border-transparent font-semibold'
                    : 'bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] border-[var(--border-hairline)] hover:bg-[var(--bg-glass)]'
                }`}
              >
                <CategoryIcon category={cat.id} size={14} className="shrink-0" />
                <span>{cat.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Date selector with quick chips */}
      <div className="space-y-1.5">
        <label className="type-caption font-medium text-[var(--text-secondary)] flex items-center gap-1">
          <Calendar size={12} weight="regular" />
          <span>Date</span>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleSetToday}
            className={`min-h-[44px] px-3.5 rounded-[16px] type-footnote font-medium transition-all border ${
              isToday
                ? 'bg-[var(--accent)] text-[var(--accent-foreground)] border-[var(--accent)]'
                : 'bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] border-[var(--border-hairline)] hover:bg-[var(--bg-glass)]'
            }`}
          >
            Today
          </button>
          <button
            type="button"
            onClick={handleSetYesterday}
            className={`min-h-[44px] px-3.5 rounded-[16px] type-footnote font-medium transition-all border ${
              isYesterday
                ? 'bg-[var(--accent)] text-[var(--accent-foreground)] border-[var(--accent)]'
                : 'bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] border-[var(--border-hairline)] hover:bg-[var(--bg-glass)]'
            }`}
          >
            Yesterday
          </button>
          <input
            type="date"
            value={formattedDate}
            onChange={(e) => {
              if (e.target.value) {
                const parts = e.target.value.split('-');
                const d = new Date(
                  parseInt(parts[0]),
                  parseInt(parts[1]) - 1,
                  parseInt(parts[2]),
                  12,
                  0,
                  0
                );
                setDateMs(d.getTime());
              }
            }}
            aria-label="Custom expense date"
            className="col-span-2 w-full min-w-0 min-h-[44px] rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-glass-elevated)] px-3 type-footnote text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          />
        </div>
      </div>

      {/* Payment mode selector */}
      <div className="space-y-1.5">
        <label className="type-caption font-medium text-[var(--text-secondary)] flex items-center gap-1">
          <Wallet size={12} weight="regular" />
          <span>Payment mode</span>
        </label>
        <div className="flex items-center gap-2">
          {PAYMENT_MODES.map((mode) => {
            const isSelected = paymentMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => {
                  hapticImpact('light');
                  setPaymentMode(mode.id);
                }}
                className={`flex-1 min-h-[44px] px-3 rounded-[16px] type-footnote font-medium transition-all select-none border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                  isSelected
                    ? 'bg-[var(--accent)] text-[var(--accent-foreground)] border-transparent font-semibold'
                    : 'bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] border-[var(--border-hairline)] hover:bg-[var(--bg-glass)]'
                }`}
              >
                {mode.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Action buttons */}
      <div className="flex items-center gap-2.5 pt-2">
        <button
          type="button"
          onClick={onRetry}
          className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-glass-elevated)] type-body font-medium text-[var(--text-primary)] hover:bg-[var(--bg-glass)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:scale-95 transition-all"
        >
          <ArrowCounterClockwise size={16} weight="bold" />
          <span>{retryLabel}</span>
        </button>

        <button
          type="button"
          onClick={handleConfirm}
          className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-[16px] bg-[var(--accent)] type-body font-semibold text-[var(--accent-foreground)] hover:opacity-90 shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:scale-95 transition-all"
        >
          <Check size={18} weight="bold" />
          <span>Add expense</span>
        </button>
      </div>
    </div>
  );
};
