/** Expenses > SMS: messages to review, and what was added from messages, with Move and Undo. */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowCounterClockwise } from '@/ui/icons';
import type { SmsInboxItem } from '@/db';
import { formatIndianDate } from '@/core/format/date';
import { Money } from '@/ui/Money';
import { Button } from '@/ui/button';
import { cn } from '@/ui/utils';
import { logError } from '@/core/logging';
import { useSmsInbox, type UseSmsInboxResult } from '../useSmsInbox';
import { foreignCurrencyOf } from '../foreignCurrency';
import { withSmsNotice } from '../smsNotice';
import { SmsReviewPanel } from './SmsReviewPanel';
import { loansFor, SmsLoanList, SmsPersonForm } from './SmsLoanForms';

const FIRST_SHOWN = 20;
const NO_IDS: string[] = [];

export interface SmsActivityViewProps {
  focusSection?: 'review' | 'auto';
  highlightIds?: string[];
}

function whereItWent(item: SmsInboxItem): string {
  if (item.linked_type === 'payment' || (!item.linked_type && item.direction === 'credit')) return 'Repayment in Lend';
  if (item.linked_type === 'lending') return item.direction === 'credit' ? 'Borrowed, in Lend' : 'Lent, in Lend';
  return 'Expense';
}

const AddedRow: React.FC<{ item: SmsInboxItem; inbox: UseSmsInboxResult; highlighted: boolean }> = ({
  item,
  inbox,
  highlighted,
}) => {
  const { borrowers, openLoans, approveItem, recordRepayment, saveAsLoan, undoItem } = inbox;
  const [picking, setPicking] = useState<'person' | 'loan' | null>(null);
  const [busy, setBusy] = useState(false);

  const foreign = foreignCurrencyOf(item);
  const isDebit = item.direction === 'debit';
  const isExpense = isDebit && (!item.linked_type || item.linked_type === 'expense');
  const loans = isExpense ? loansFor(item, openLoans) : [];
  const name = foreign?.payee ?? item.merchant ?? item.sender;

  const act = async (run: () => Promise<void>, done: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await withSmsNotice(run, done);
      setPicking(null);
    } catch (err) {
      void logError('PLUGIN_SMS', err, { where: 'SmsActivityView.act' });
    } finally {
      setBusy(false);
    }
  };
  const buttonClass = 'min-h-[44px] type-footnote px-3 rounded-[16px] whitespace-nowrap';

  return (
    <li
      data-sms-id={item.id}
      className={cn('p-4 rounded-[24px] glass-flat', highlighted && 'ring-2 ring-[var(--accent)]')}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="type-subhead font-semibold text-[var(--text-primary)] truncate">{name}</p>
          <p className="type-caption text-[var(--text-secondary)]">
            {formatIndianDate(item.parsed_at, 'medium')} · {whereItWent(item)}
          </p>
        </div>
        {!foreign && (
          <span className="type-subhead font-bold font-tabular text-[var(--text-primary)] shrink-0">
            <Money amount={item.amount} />
          </span>
        )}
      </div>

      {picking === 'loan' && (
        <SmsLoanList loans={loans} onPick={(id) => act(() => recordRepayment(item, id), 'Repayment saved in Lend.')} />
      )}
      {picking === 'person' ? (
        <SmsPersonForm
          item={item}
          borrowers={borrowers}
          onSave={(input) => act(() => saveAsLoan(item, input), 'Moved to Lend.')}
          onCancel={() => setPicking(null)}
        />
      ) : (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {isExpense && (
            <Button variant="outline" size="sm" disabled={busy} onClick={() => setPicking('person')} className={buttonClass}>
              I lent this
            </Button>
          )}
          {loans.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => setPicking((v) => (v === 'loan' ? null : 'loan'))}
              className={buttonClass}
            >
              {picking === 'loan' ? 'Cancel' : 'I paid back…'}
            </Button>
          )}
          {isDebit && !isExpense && !foreign && (
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => act(() => approveItem(item), 'Moved to Expenses.')}
              className={buttonClass}
            >
              Make it an expense
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            aria-label={`Undo ${name}`}
            leftIcon={<ArrowCounterClockwise size={16} weight="regular" />}
            onClick={() => act(() => undoItem(item), 'Undone. It\u2019s back in the review list.')}
            className={cn(buttonClass, 'ml-auto')}
          >
            Undo
          </Button>
        </div>
      )}
    </li>
  );
};

export const SmsActivityView: React.FC<SmsActivityViewProps> = ({ focusSection, highlightIds = NO_IDS }) => {
  const inbox = useSmsInbox();
  const { addedItems, loading } = inbox;
  const [showAll, setShowAll] = useState(false);
  const addedRef = useRef<HTMLElement>(null);
  const focusedFor = useRef<string[] | null>(null);

  const highlighted = useMemo(() => new Set(highlightIds), [highlightIds]);
  const shown = showAll
    ? addedItems
    : addedItems.filter((item, i) => i < FIRST_SHOWN || highlighted.has(item.id));

  // After "View" on the notice: go to the new entries, once per tap.
  useEffect(() => {
    if (loading || focusSection !== 'auto' || focusedFor.current === highlightIds) return;
    focusedFor.current = highlightIds;
    const section = addedRef.current;
    const row = Array.from(section?.querySelectorAll<HTMLElement>('[data-sms-id]') ?? []).find((el) =>
      highlighted.has(el.dataset.smsId || '')
    );
    if (row) row.scrollIntoView({ block: 'center' });
    else section?.scrollIntoView({ block: 'start' });
  }, [focusSection, highlightIds, highlighted, loading]);

  return (
    <div className="space-y-6 px-4 pb-8 pt-4">
      <section aria-labelledby="sms-review-title" className="space-y-3">
        <h2 id="sms-review-title" className="type-headline font-bold text-[var(--text-primary)] px-1">
          To review
        </h2>
        <SmsReviewPanel inbox={inbox} />
      </section>

      <section ref={addedRef} aria-labelledby="sms-added-title" className="space-y-3 scroll-mt-28">
        <h2 id="sms-added-title" className="type-headline font-bold text-[var(--text-primary)] px-1">
          Added from SMS
        </h2>
        {shown.length > 0 ? (
          <ul className="space-y-3">
            {shown.map((item) => (
              <AddedRow key={item.id} item={item} inbox={inbox} highlighted={highlighted.has(item.id)} />
            ))}
          </ul>
        ) : (
          <p className="type-footnote text-[var(--text-secondary)] px-1">
            Expenses and repayments added from messages show up here. You can move or undo them.
          </p>
        )}
        {shown.length < addedItems.length && (
          <Button variant="outline" size="sm" onClick={() => setShowAll(true)} className="w-full min-h-[44px] rounded-[16px]">
            Show older
          </Button>
        )}
      </section>
    </div>
  );
};
