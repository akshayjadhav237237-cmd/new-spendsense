/**
 * Sovane - SMS activity view (inside Expenses -> SMS)
 *
 * Two sections:
 * - Needs review: messages waiting for your choice (Expense, Lent, Borrowed, Repayment, Ignore).
 * - Added automatically: what auto-add recorded, newest first, with Move and Undo actions.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowCounterClockwise,
  ArrowClockwise,
  Check,
  X,
  Tray,
  Lightning,
} from '@/ui/icons';
import {
  accountsRepo,
  borrowersRepo,
  categoriesRepo,
  expensesRepo,
  lendingsRepo,
  paymentsRepo,
  runInTransaction,
  type Account,
  type Borrower,
  type Category,
  type LendingWithDetails,
  type SmsInboxItem,
} from '@/db';
import { emitDataChange } from '@/core/data/dataEvents';
import { formatIndianDate } from '@/core/format/date';
import { Money } from '@/ui/Money';
import { Button } from '@/ui/button';
import { Input } from '@/ui/Input';
import { toast } from '@/ui/useToast';
import { cn } from '@/ui/utils';
import { logError } from '@/core/logging';
import { smsInboxRepo } from '../smsInboxRepo';
import { looksLikePersonTransfer } from '../repaymentMatch';
import {
  ignoreSmsEntry,
  moveSmsEntryToExpense,
  moveSmsEntryToLending,
  moveSmsEntryToRepayment,
  undoSmsEntry,
  type SmsActivityDeps,
} from '../smsActivityService';
import { inferCategory } from '../parser/patterns';
import { PasteMessageBox } from './PasteMessageBox';
import { importPastedSms, type PasteResult } from '../smsQueueSync';
import { settingsRepo } from '@/db';

const ACTIVITY_DEPS: SmsActivityDeps = {
  smsInboxRepo,
  expensesRepo,
  borrowersRepo,
  lendingsRepo,
  paymentsRepo,
  runInTransaction,
  emitDataChange,
};

export interface SmsActivityViewProps {
  focusSection?: 'review' | 'auto';
  highlightIds?: string[];
  onPendingCountChange?: (count: number) => void;
}

type ActionMode = 'lent' | 'borrowed' | 'repayment' | null;

function whereLabel(item: SmsInboxItem): string {
  if (item.linked_type === 'lending') return 'Saved in Lend';
  if (item.linked_type === 'payment') return 'Recorded as repayment';
  if (item.linked_type === 'expense') return 'Added to Expenses';
  return item.direction === 'credit' ? 'Money received' : 'Added to Expenses';
}

export const SmsActivityView: React.FC<SmsActivityViewProps> = ({
  focusSection,
  highlightIds = [],
  onPendingCountChange,
}) => {
  const [pending, setPending] = useState<SmsInboxItem[]>([]);
  const [autoAdded, setAutoAdded] = useState<SmsInboxItem[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [borrowers, setBorrowers] = useState<Borrower[]>([]);
  const [openLoans, setOpenLoans] = useState<LendingWithDetails[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [activeRowId, setActiveRowId] = useState<string | null>(null);
  const [activeMode, setActiveMode] = useState<ActionMode>(null);
  const [selectedBorrowerId, setSelectedBorrowerId] = useState<string>('');
  const [newPersonName, setNewPersonName] = useState<string>('');
  const [selectedLoanId, setSelectedLoanId] = useState<string>('');
  const autoSectionRef = useRef<HTMLElement>(null);
  const reviewSectionRef = useRef<HTMLElement>(null);

  const highlightSet = useMemo(() => new Set(highlightIds), [highlightIds]);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const [p, a, accs, cats, people, loans] = await Promise.all([
        smsInboxRepo.getPending(),
        smsInboxRepo.getAutoAdded(),
        accountsRepo.getAll(),
        categoriesRepo.getAll(),
        borrowersRepo.getAll(),
        lendingsRepo.getAll('pending'),
      ]);
      setPending(p);
      setAutoAdded(a);
      setAccounts(accs);
      setCategories(cats);
      setBorrowers(people);
      setOpenLoans(loans.filter((l) => l.type === 'lent' && (l.remaining_amount ?? l.amount) > 0.009));
      onPendingCountChange?.(p.length);
    } catch (err) {
      void logError('PLUGIN_SMS', err, { where: 'SmsActivityView.load' });
    } finally {
      setLoading(false);
    }
  }, [onPendingCountChange]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (loading) return;
    if (focusSection === 'auto' && autoSectionRef.current) {
      autoSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (focusSection === 'review' && reviewSectionRef.current) {
      reviewSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [focusSection, loading, highlightIds]);

  const resetPicker = () => {
    setActiveRowId(null);
    setActiveMode(null);
    setSelectedBorrowerId('');
    setNewPersonName('');
    setSelectedLoanId('');
  };

  const openPicker = (item: SmsInboxItem, mode: Exclude<ActionMode, null>) => {
    setActiveRowId(item.id);
    setActiveMode(mode);
    const signal = looksLikePersonTransfer(item.merchant, borrowers);
    if (mode === 'lent' || mode === 'borrowed') {
      setSelectedBorrowerId(signal.borrowerId || '');
      setNewPersonName(signal.borrowerId ? '' : (item.merchant && !item.merchant.includes('@') ? item.merchant : ''));
    } else {
      setSelectedLoanId(openLoans[0]?.id || '');
    }
  };

  const defaultAccountId = useMemo(
    () => (accounts.find((a) => a.is_default === 1) || accounts[0])?.id || 'acc_default_cash',
    [accounts]
  );

  const pickCategoryId = (item: SmsInboxItem): string => {
    const guess = inferCategory(item.merchant, '');
    return categories.find((c) => c.id === guess)?.id || categories[0]?.id || 'cat_other';
  };

  const runAction = async (id: string, fn: () => Promise<void>, successMessage: string) => {
    if (busyId) return;
    setBusyId(id);
    try {
      await fn();
      resetPicker();
      await load();
      toast.show(successMessage, { variant: 'success' });
    } catch (err) {
      void logError('PLUGIN_SMS', err, { where: 'SmsActivityView.runAction' });
      const msg = err instanceof Error ? err.message : 'Could not update this entry.';
      toast.show(msg, { variant: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  const handlePaste = async (text: string): Promise<PasteResult> => {
    const res = await importPastedSms(
      {
        bridge: {
          isNativeAvailable: () => false,
          checkReadPermission: async () => false,
          getPendingQueue: async () => [],
          ackPendingQueue: async () => ({ removed: 0, remaining: 0 }),
          getInboxMessages: async () => [],
        },
        smsInboxRepo,
        expensesRepo,
        accountsRepo,
        borrowersRepo,
        categoriesRepo,
        settingsRepo,
        lendingsRepo,
        paymentsRepo,
        runInTransaction,
        emitDataChange,
      },
      text
    );
    if (res.status === 'added') {
      await load();
    }
    return res;
  };

  const renderPicker = (item: SmsInboxItem) => {
    if (activeRowId !== item.id || !activeMode) return null;
    if (activeMode === 'repayment') {
      return (
        <div className="mt-2 pt-2 border-t border-[var(--border-subtle)] space-y-2">
          <label className="block type-caption font-medium text-[var(--text-secondary)]">
            Choose loan
          </label>
          {openLoans.length === 0 ? (
            <p className="type-caption text-[var(--text-tertiary)]">
              No open loans to record a repayment against.
            </p>
          ) : (
            <select
              aria-label="Choose loan for repayment"
              value={selectedLoanId}
              onChange={(e) => setSelectedLoanId(e.target.value)}
              className="w-full min-h-[44px] rounded-[14px] px-3 bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] type-footnote border border-[var(--border-subtle)]"
            >
              {openLoans.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.borrower_name || 'Someone'}
                </option>
              ))}
            </select>
          )}
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="primary"
              disabled={!selectedLoanId || busyId === item.id}
              onClick={() =>
                runAction(
                  item.id,
                  () => moveSmsEntryToRepayment(item.id, selectedLoanId, ACTIVITY_DEPS).then(() => {}),
                  'Recorded as repayment.'
                )
              }
              className="min-h-[44px] rounded-[14px] flex-1"
            >
              Save repayment
            </Button>
            <Button size="sm" variant="ghost" onClick={resetPicker} className="min-h-[44px] rounded-[14px]">
              Cancel
            </Button>
          </div>
        </div>
      );
    }

    const isLent = activeMode === 'lent';
    return (
      <div className="mt-2 pt-2 border-t border-[var(--border-subtle)] space-y-2">
        {borrowers.length > 0 && (
          <select
            aria-label={isLent ? 'Pick who you lent to' : 'Pick who you borrowed from'}
            value={selectedBorrowerId}
            onChange={(e) => {
              setSelectedBorrowerId(e.target.value);
              if (e.target.value) setNewPersonName('');
            }}
            className="w-full min-h-[44px] rounded-[14px] px-3 bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] type-footnote border border-[var(--border-subtle)]"
          >
            <option value="">New person...</option>
            {borrowers.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        )}
        {!selectedBorrowerId && (
          <Input
            aria-label="Person name"
            placeholder="Name of person"
            value={newPersonName}
            onChange={(e) => setNewPersonName(e.target.value)}
            className="min-h-[44px]"
          />
        )}
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="primary"
            disabled={(!selectedBorrowerId && !newPersonName.trim()) || busyId === item.id}
            onClick={() =>
              runAction(
                item.id,
                () =>
                  moveSmsEntryToLending(
                    item.id,
                    {
                      type: activeMode,
                      borrowerId: selectedBorrowerId || undefined,
                      borrowerName: selectedBorrowerId ? undefined : newPersonName.trim(),
                    },
                    ACTIVITY_DEPS
                  ).then(() => {}),
                isLent ? 'Moved to Lend.' : 'Saved as borrowed.'
              )
            }
            className="min-h-[44px] rounded-[14px] flex-1"
          >
            {isLent ? 'Save as lent' : 'Save as borrowed'}
          </Button>
          <Button size="sm" variant="ghost" onClick={resetPicker} className="min-h-[44px] rounded-[14px]">
            Cancel
          </Button>
        </div>
      </div>
    );
  };

  const renderCard = (item: SmsInboxItem, isAuto: boolean) => {
    const highlighted = highlightSet.has(item.id);
    const signal = !isAuto && item.direction === 'debit' ? looksLikePersonTransfer(item.merchant, borrowers) : null;
    const isBusy = busyId === item.id;

    return (
      <div
        key={item.id}
        data-sms-id={item.id}
        className={cn(
          'rounded-[20px] p-3.5 glass-flat space-y-2 transition-colors',
          highlighted && 'ring-2 ring-[var(--accent)]'
        )}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="type-subhead font-semibold text-[var(--text-primary)] truncate">
              {item.merchant || item.sender}
            </div>
            <div className="type-caption text-[var(--text-secondary)]">
              {formatIndianDate(item.parsed_at, 'medium')}
              {isAuto ? ` · ${whereLabel(item)}` : item.direction === 'credit' ? ' · Credit' : ' · Debit'}
            </div>
            {signal?.isPerson && (
              <p className="mt-1 type-caption text-[var(--semantic-warning-fg)]">
                {signal.reason === 'known_person'
                  ? `Matches ${signal.borrowerName} in Lend. Check before adding as an expense.`
                  : signal.reason === 'personal_upi'
                    ? 'Looks like a personal UPI ID. Confirm whether this was a loan or an expense.'
                    : 'Looks like a person name. Confirm before adding as an expense.'}
              </p>
            )}
          </div>
          <div className="type-subhead font-bold font-tabular text-[var(--text-primary)] shrink-0">
            <Money amount={item.amount} />
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 pt-1">
          {!isAuto ? (
            <>
              <Button
                size="sm"
                variant="primary"
                disabled={isBusy}
                leftIcon={<Check size={16} weight="regular" />}
                onClick={() =>
                  runAction(
                    item.id,
                    () =>
                      moveSmsEntryToExpense(
                        item.id,
                        { accountId: defaultAccountId, categoryId: pickCategoryId(item) },
                        ACTIVITY_DEPS
                      ).then(() => {}),
                    'Added as expense.'
                  )
                }
                className="min-h-[44px] rounded-[14px] px-3"
              >
                Expense
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={isBusy}
                onClick={() => openPicker(item, 'lent')}
                className="min-h-[44px] rounded-[14px] px-3"
              >
                Lent to someone
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={isBusy}
                onClick={() => openPicker(item, 'borrowed')}
                className="min-h-[44px] rounded-[14px] px-3"
              >
                Borrowed
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={isBusy}
                onClick={() => openPicker(item, 'repayment')}
                className="min-h-[44px] rounded-[14px] px-3"
              >
                Repayment
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={isBusy}
                aria-label={`Ignore ${item.merchant || item.sender}`}
                leftIcon={<X size={16} weight="regular" />}
                onClick={() =>
                  runAction(
                    item.id,
                    () => ignoreSmsEntry(item.id, ACTIVITY_DEPS),
                    'Ignored.'
                  )
                }
                className="min-h-[44px] rounded-[14px] px-3"
              >
                Ignore
              </Button>
            </>
          ) : (
            <>
              <Button
                size="sm"
                variant="secondary"
                disabled={isBusy}
                onClick={() => openPicker(item, 'lent')}
                className="min-h-[44px] rounded-[14px] px-3"
              >
                Move to Lend
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={isBusy}
                onClick={() => openPicker(item, 'borrowed')}
                className="min-h-[44px] rounded-[14px] px-3"
              >
                Borrowed
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={isBusy}
                onClick={() => openPicker(item, 'repayment')}
                className="min-h-[44px] rounded-[14px] px-3"
              >
                Repayment
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={isBusy}
                leftIcon={<ArrowCounterClockwise size={16} weight="regular" />}
                onClick={() =>
                  runAction(
                    item.id,
                    () => undoSmsEntry(item.id, ACTIVITY_DEPS).then(() => {}),
                    'Moved back to Needs review.'
                  )
                }
                className="min-h-[44px] rounded-[14px] px-3"
              >
                Undo
              </Button>
            </>
          )}
        </div>

        {renderPicker(item)}
      </div>
    );
  };

  return (
    <div className="space-y-5 px-4 pb-8 pt-2">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="type-title-3 font-bold text-[var(--text-primary)]">SMS activity</h2>
          <p className="type-caption text-[var(--text-secondary)]">
            Review payments to people and move or undo auto-added items.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          aria-label="Refresh SMS activity"
          className="w-11 h-11 rounded-full glass-flat flex items-center justify-center text-[var(--text-primary)] shrink-0"
        >
          <ArrowClockwise size={18} weight="bold" className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      {/* Needs review */}
      <section ref={reviewSectionRef} aria-label="Needs review" className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <h3 className="type-subhead font-semibold text-[var(--text-primary)]">Needs review</h3>
          <span className="type-caption font-semibold text-[var(--text-secondary)] font-tabular">
            {pending.length}
          </span>
        </div>
        {pending.length > 0 ? (
          <div className="space-y-2.5">{pending.map((item) => renderCard(item, false))}</div>
        ) : (
          <div className="rounded-[20px] glass-flat p-5 text-center space-y-1.5">
            <div className="mx-auto w-10 h-10 rounded-full bg-[var(--accent-subtle)] text-[var(--accent)] flex items-center justify-center">
              <Tray size={20} weight="regular" />
            </div>
            <p className="type-subhead font-semibold text-[var(--text-primary)]">Nothing waiting</p>
            <p className="type-caption text-[var(--text-secondary)]">
              Payments to people and unclear bank messages show up here.
            </p>
          </div>
        )}
      </section>

      {/* Added automatically */}
      <section ref={autoSectionRef} aria-label="Added automatically" className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <h3 className="type-subhead font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
            <Lightning size={16} weight="regular" />
            Added automatically
          </h3>
          <span className="type-caption font-semibold text-[var(--text-secondary)] font-tabular">
            {autoAdded.length}
          </span>
        </div>
        {autoAdded.length > 0 ? (
          <div className="space-y-2.5">{autoAdded.map((item) => renderCard(item, true))}</div>
        ) : (
          <div className="rounded-[20px] glass-flat p-5 text-center space-y-1">
            <p className="type-subhead font-semibold text-[var(--text-primary)]">No auto-added entries yet</p>
            <p className="type-caption text-[var(--text-secondary)]">
              When auto-add records a clear shop payment or repayment, it appears here so you can move or undo it.
            </p>
          </div>
        )}
      </section>

      <PasteMessageBox onCheck={handlePaste} />
    </div>
  );
};
