/**
 * What you see when you tap an expense: the details, read-only, with Edit,
 * Split, Receipt and Delete as actions. Editing is one tap further.
 */

import React from 'react';
import { PencilSimple, Trash, Camera, Users } from '@/ui/icons';
import { BottomSheet } from '@/ui/BottomSheet';
import { CategoryIcon } from '@/ui/CategoryIcon';
import { formatINR, formatIndianTime, spentAmount } from '@/core/format';
import { formatIndianDate } from '@/core/format/date';
import type { ExpenseWithDetails } from '@/db';

const PAYMENT_LABEL: Record<string, string> = {
  upi: 'UPI',
  cash: 'Cash',
  card: 'Card',
  netbanking: 'Net banking',
};

export interface ExpenseDetailsSheetProps {
  expense: ExpenseWithDetails | null;
  onClose: () => void;
  onEdit: (expense: ExpenseWithDetails) => void;
  onDelete: (expense: ExpenseWithDetails) => void;
  onSplit: (expense: ExpenseWithDetails) => void;
  onViewReceipt?: (expense: ExpenseWithDetails) => void;
}

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex min-h-[44px] items-center justify-between gap-4 px-4 py-2">
    <span className="type-footnote text-[var(--text-secondary)]">{label}</span>
    <span className="min-w-0 text-right type-subhead text-[var(--text-primary)] break-words">{children}</span>
  </div>
);

const Action: React.FC<{ icon: React.ReactNode; label: string; onClick: () => void; destructive?: boolean }> = ({
  icon,
  label,
  onClick,
  destructive,
}) => (
  <button
    type="button"
    onClick={onClick}
    className={`flex min-h-[56px] flex-1 flex-col items-center justify-center gap-1 rounded-[16px] type-caption font-semibold outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:scale-95 ${
      destructive ? 'text-[var(--semantic-expense)]' : 'text-[var(--text-primary)]'
    }`}
  >
    {icon}
    {label}
  </button>
);

export const ExpenseDetailsSheet: React.FC<ExpenseDetailsSheetProps> = ({
  expense,
  onClose,
  onEdit,
  onDelete,
  onSplit,
  onViewReceipt,
}) => {
  const isOpen = Boolean(expense);
  const e = expense;
  const category = e?.category_name || 'Expense';
  const title = e?.note?.trim() ? e.note.trim() : category;
  const total = e ? Number(e.amount) : 0;
  const mine = e ? spentAmount(e) : 0;
  const isShared = e ? mine !== total : false;
  const hasReceipt = Boolean(e?.receipt_count && e.receipt_count > 0);
  const hasSplit = Boolean(e?.split_count && e.split_count > 0);

  // Close first, then open the next sheet, so two sheets never stack.
  const then = (fn: (x: ExpenseWithDetails) => void) => () => {
    if (!e) return;
    onClose();
    fn(e);
  };

  return (
    <BottomSheet isOpen={isOpen} onClose={onClose} title="Expense" maxHeight="85vh">
      {e && (
        <div className="space-y-4 pb-2">
          <div className="flex flex-col items-center gap-2 pt-1 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--accent-subtle)] text-[var(--accent)]">
              <CategoryIcon category={e.category_name || e.category_icon} size={24} weight="regular" />
            </div>
            <p className="type-subhead text-[var(--text-secondary)] max-w-full truncate px-4">{title}</p>
            <p className="type-large-title font-bold font-tabular text-[var(--text-primary)]">
              -{formatINR(mine, { showDecimals: !Number.isInteger(mine) })}
            </p>
            {isShared && (
              <p className="type-caption text-[var(--text-tertiary)] font-tabular">
                Your share of {formatINR(total, { showDecimals: !Number.isInteger(total) })}
              </p>
            )}
          </div>

          <div className="glass-flat divide-y divide-[var(--border-hairline)] overflow-hidden rounded-[20px]">
            <Row label="Date">
              {formatIndianDate(e.date, 'long')}, {formatIndianTime(e.date)}
            </Row>
            <Row label="Category">{category}</Row>
            {e.payment_mode && <Row label="Paid by">{PAYMENT_LABEL[e.payment_mode] ?? e.payment_mode}</Row>}
            {e.account_name && <Row label="Wallet">{e.account_name}</Row>}
            {e.note?.trim() && title !== e.note.trim() ? <Row label="Note">{e.note}</Row> : null}
            {hasSplit && <Row label="Split">Shared with friends</Row>}
            {e.is_recurring === 1 && <Row label="Repeats">Yes</Row>}
          </div>

          <div className="glass-flat flex items-stretch gap-1 rounded-[20px] p-1">
            <Action icon={<PencilSimple size={20} weight="regular" />} label="Edit" onClick={then(onEdit)} />
            <Action icon={<Users size={20} weight="regular" />} label={hasSplit ? 'Edit split' : 'Split'} onClick={then(onSplit)} />
            {hasReceipt && onViewReceipt && (
              <Action icon={<Camera size={20} weight="regular" />} label="Receipt" onClick={then(onViewReceipt)} />
            )}
            <Action icon={<Trash size={20} weight="regular" />} label="Delete" destructive onClick={then(onDelete)} />
          </div>
        </div>
      )}
    </BottomSheet>
  );
};

export default ExpenseDetailsSheet;
