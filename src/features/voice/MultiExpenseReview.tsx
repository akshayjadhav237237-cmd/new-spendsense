import { getActiveCurrencySymbol } from '@/core/format/currency';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ArrowCounterClockwise } from '@/ui/icons';
import { CategoryIcon } from '../../ui/CategoryIcon';
import { SelectMenu } from '../../ui/SelectMenu';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { Money } from '../../ui/Money';
import { EXPENSE_CATEGORIES } from '../expenses/types';
import { hapticImpact, hapticNotification } from '../../core/haptics';
import type { ParsedVoiceExpense, VoiceConfirmationData } from './types';

interface Row {
  key: string;
  on: boolean;
  amount: string;
  description: string;
  categoryId: string;
  paymentMode: string;
}

export interface MultiExpenseReviewProps {
  items: ParsedVoiceExpense[];
  onConfirm: (items: VoiceConfirmationData[]) => void | Promise<void>;
  onRetry: () => void;
}

const categoryIdFor = (p: ParsedVoiceExpense): string =>
  EXPENSE_CATEGORIES.find((c) => c.id === p.categoryId || c.name.toLowerCase() === p.category?.toLowerCase())?.id ||
  'cat_other';

/** Lets the person check, edit or untick each expense heard in one go. */
export const MultiExpenseReview: React.FC<MultiExpenseReviewProps> = ({ items, onConfirm, onRetry }) => {
  const [rows, setRows] = useState<Row[]>([]);
  const [day, setDay] = useState<'today' | 'yesterday'>('today');
  const [isSaving, setIsSaving] = useState(false);
  const isSavingRef = useRef(false);

  useEffect(() => {
    setRows(
      items.map((p, i) => ({
        key: `${i}-${p.raw}`,
        on: true,
        amount: p.amount !== null ? String(p.amount) : '',
        description: p.description ? p.description.charAt(0).toUpperCase() + p.description.slice(1) : 'Expense',
        categoryId: categoryIdFor(p),
        paymentMode: p.paymentMode || 'upi',
      }))
    );
  }, [items]);

  const chosen = rows.filter((r) => r.on && parseFloat(r.amount) > 0);
  const total = useMemo(() => chosen.reduce((s, r) => s + (parseFloat(r.amount) || 0), 0), [chosen]);

  const update = (key: string, patch: Partial<Row>) =>
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const save = async () => {
    if (isSavingRef.current) return;
    if (chosen.length === 0) {
      hapticImpact('heavy');
      return;
    }
    const d = new Date();
    if (day === 'yesterday') d.setDate(d.getDate() - 1);
    d.setHours(12, 0, 0, 0);
    isSavingRef.current = true;
    setIsSaving(true);
    try {
      hapticNotification('success');
      await onConfirm(
        chosen.map((r) => ({
          amount: parseFloat(r.amount),
          description: r.description.trim() || 'Expense',
          categoryId: r.categoryId,
          date: d.getTime(),
          paymentMode: r.paymentMode,
        }))
      );
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-3 rounded-[24px] border border-[var(--border-hairline)] bg-[var(--bg-glass)] p-3.5">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <p className="type-subhead font-semibold text-[var(--text-primary)]">
          Heard {rows.length} expenses
        </p>
        <span className="type-footnote font-semibold font-tabular text-[var(--text-secondary)]">
          <Money amount={total} showDecimals={!Number.isInteger(total)} />
        </span>
      </div>

      <ul className="space-y-2">
        {rows.map((r) => (
          <li
            key={r.key}
            className={`rounded-[18px] border p-2.5 transition-opacity ${
              r.on ? 'border-[var(--border-hairline)] bg-[var(--bg-glass-elevated)]' : 'border-dashed border-[var(--border-subtle)] opacity-60'
            }`}
          >
            <div className="flex items-center gap-2">
              <button
                type="button"
                role="checkbox"
                aria-checked={r.on}
                aria-label={r.on ? `Skip ${r.description}` : `Add ${r.description}`}
                onClick={() => update(r.key, { on: !r.on })}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
              >
                <span
                  className={`flex h-6 w-6 items-center justify-center rounded-full border-[1.5px] ${
                    r.on
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]'
                      : 'border-[var(--text-tertiary)]'
                  }`}
                >
                  {r.on && <Check size={14} weight="bold" />}
                </span>
              </button>
              <input
                value={r.description}
                onChange={(e) => update(r.key, { description: e.target.value })}
                aria-label="What it was"
                className="min-w-0 flex-1 min-h-[44px] rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 type-subhead text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              />
              <div className="flex w-[92px] shrink-0 items-center rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2">
                <span className="type-footnote text-[var(--text-tertiary)]">{getActiveCurrencySymbol()}</span>
                <input
                  value={r.amount}
                  inputMode="decimal"
                  onChange={(e) => update(r.key, { amount: e.target.value.replace(/[^0-9.]/g, '') })}
                  aria-label={`Amount for ${r.description}`}
                  className="min-h-[44px] w-full min-w-0 bg-transparent pl-1 text-right type-subhead font-semibold font-tabular text-[var(--text-primary)] focus-visible:outline-none"
                />
              </div>
            </div>
            <div className="mt-1.5 pl-[52px]">
              <SelectMenu
                ariaLabel={`Category for ${r.description}`}
                value={r.categoryId}
                onChange={(v) => update(r.key, { categoryId: v })}
                options={EXPENSE_CATEGORIES.map((c) => ({ value: c.id, label: c.name }))}
                icon={<CategoryIcon category={r.categoryId} size={14} weight="regular" />}
                className="rounded-full px-2 type-caption font-medium text-[var(--text-secondary)]"
              />
            </div>
          </li>
        ))}
      </ul>

      <SegmentedControl<'today' | 'yesterday'>
        ariaLabel="Date for all"
        variant="glass"
        value={day}
        onChange={setDay}
        options={[
          { value: 'today', label: 'All for today' },
          { value: 'yesterday', label: 'All for yesterday' },
        ]}
      />

      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-glass-elevated)] type-body font-medium text-[var(--text-primary)] active:scale-95"
        >
          <ArrowCounterClockwise size={16} weight="bold" />
          <span>Try again</span>
        </button>
        <button
          type="button"
          onClick={save}
          disabled={chosen.length === 0 || isSaving}
          className="inline-flex min-h-[44px] flex-[1.4] items-center justify-center gap-1.5 rounded-[16px] bg-[var(--accent)] type-body font-semibold text-[var(--accent-foreground)] shadow-md active:scale-95 disabled:opacity-50"
        >
          <Check size={18} weight="bold" />
          <span>Add {chosen.length === 1 ? '1 expense' : `all ${chosen.length}`}</span>
        </button>
      </div>
    </div>
  );
};

export default MultiExpenseReview;
