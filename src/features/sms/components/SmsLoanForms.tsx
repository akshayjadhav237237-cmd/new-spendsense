/** Small forms for turning a bank message into a loan or a repayment. */

import React, { useId, useState } from 'react';
import { Button } from '../../../ui/button';
import { Input } from '../../../ui/Input';
import { SelectMenu } from '../../../ui/SelectMenu';
import { getActiveCurrencySymbol } from '../../../core/format/currency';
import { useMoneyText } from '@/core/privacy';
import type { Borrower, LendingWithDetails, SmsInboxItem } from '../../../db';
import { foreignCurrencyOf } from '../foreignCurrency';
import { looksLikePersonTransfer } from '../repaymentMatch';
import type { MoveToLendingInput } from '../smsActivityService';

const NEW_PERSON = 'new';

/** Loans this message can pay back: right direction, and not more than what is left. */
export function loansFor(item: SmsInboxItem, openLoans: LendingWithDetails[]): LendingWithDetails[] {
  if (foreignCurrencyOf(item)) return [];
  const type = item.direction === 'credit' ? 'lent' : 'borrowed';
  return openLoans.filter((l) => l.type === type && item.amount <= (l.remaining_amount ?? l.amount) + 0.0001);
}

interface PersonFormProps {
  item: SmsInboxItem;
  borrowers: Borrower[];
  onSave: (input: MoveToLendingInput) => Promise<void>;
  onCancel: () => void;
}

/** Money out becomes a loan you gave, money in becomes one you took. */
export const SmsPersonForm: React.FC<PersonFormProps> = ({ item, borrowers, onSave, onCancel }) => {
  const id = useId();
  const isLent = item.direction === 'debit';
  const foreign = foreignCurrencyOf(item);
  const payee = foreign?.payee ?? item.merchant ?? '';
  const known = looksLikePersonTransfer(payee, borrowers).borrowerId;

  const [personId, setPersonId] = useState(known ?? NEW_PERSON);
  const [name, setName] = useState(payee.includes('@') ? '' : payee);
  const [amount, setAmount] = useState('');
  const [saving, setSaving] = useState(false);

  const typed = parseFloat(amount);
  const ready = (personId !== NEW_PERSON || name.trim()) && (!foreign || typed > 0);

  const save = async () => {
    if (!ready || saving) return;
    setSaving(true);
    try {
      await onSave({
        type: isLent ? 'lent' : 'borrowed',
        ...(personId === NEW_PERSON ? { borrowerName: name.trim() } : { borrowerId: personId }),
        ...(foreign ? { amount: typed } : {}),
      });
    } catch {
      // The caller has told the user; the form stays open.
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-2 p-3.5 rounded-[20px] bg-[var(--bg-glass-elevated)] space-y-2.5">
      <p className="type-caption font-medium text-[var(--text-secondary)]">
        {isLent ? 'Who did you lend it to?' : 'Who did you borrow it from?'}
      </p>
      {borrowers.length > 0 && (
        <SelectMenu
          ariaLabel="Person"
          value={personId}
          onChange={setPersonId}
          options={[
            { value: NEW_PERSON, label: 'New person' },
            ...borrowers.map((b) => ({ value: b.id, label: b.name })),
          ]}
          className="w-full rounded-[16px] glass-flat px-3 type-footnote text-[var(--text-primary)]"
        />
      )}
      {personId === NEW_PERSON && (
        <Input
          aria-label="Name"
          placeholder="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="min-h-[44px] h-11 type-footnote rounded-[16px]"
        />
      )}
      {foreign && (
        <div>
          <label htmlFor={`${id}-amount`} className="type-caption font-medium text-[var(--text-secondary)] block mb-1">
            Amount ({getActiveCurrencySymbol()})
          </label>
          <Input
            id={`${id}-amount`}
            type="number"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="min-h-[44px] h-11 type-footnote font-tabular rounded-[16px]"
          />
        </div>
      )}
      <div className="flex items-center justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onCancel} className="min-h-[44px] type-footnote rounded-[16px]">
          Cancel
        </Button>
        <Button
          variant="primary"
          size="sm"
          onClick={save}
          disabled={!ready}
          isLoading={saving}
          className="min-h-[44px] type-footnote px-4 rounded-[16px]"
        >
          {isLent ? 'Save as lent' : 'Save as borrowed'}
        </Button>
      </div>
    </div>
  );
};

interface LoanListProps {
  loans: LendingWithDetails[];
  onPick: (lendingId: string) => Promise<void>;
}

export const SmsLoanList: React.FC<LoanListProps> = ({ loans, onPick }) => {
  const moneyText = useMoneyText();
  const [savingId, setSavingId] = useState<string | null>(null);

  const pick = async (id: string) => {
    setSavingId(id);
    try {
      await onPick(id);
    } catch {
      // The caller has told the user; the list stays open.
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div
      className="mt-2 rounded-[20px] bg-[var(--bg-glass-elevated)] p-1.5"
      role="group"
      aria-label={loans[0]?.type === 'borrowed' ? 'Who did you pay back?' : 'Who paid you back?'}
    >
      {loans.map((l) => (
        <button
          key={l.id}
          type="button"
          disabled={savingId !== null}
          onClick={() => pick(l.id)}
          className="w-full min-h-[44px] px-3 flex items-center justify-between gap-3 rounded-[14px] text-left active:bg-[var(--bg-glass)] disabled:opacity-60"
        >
          <span className="type-footnote font-semibold text-[var(--text-primary)] truncate">
            {l.borrower_name || 'Someone'}
          </span>
          <span className="type-caption text-[var(--text-secondary)] font-tabular shrink-0">
            {savingId === l.id
              ? 'Saving…'
              : `${l.type === 'borrowed' ? 'you owe' : 'owes'} ${moneyText(l.remaining_amount ?? l.amount)}`}
          </span>
        </button>
      ))}
    </div>
  );
};
