/**
 * SpendSense v2.2.0 - LendScreen Integration (W1-6, W1-7, W1-8, W1-9)
 * Main screen integrating Lending List, Liquid Glass Summary Banner,
 * "+ Payment" Sheet and Add/Edit Form Sheet.
 */

import React, { useState, useCallback, useEffect, useMemo, lazy, Suspense } from 'react';
import { ArrowsClockwise } from '@/ui/icons';
import { useLendings } from '../../core/data/useLendings';
import { LendList } from './LendList';
import { Button } from '../../ui/button';
import { Skeleton } from '../../ui/Skeleton';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { toast } from '../../ui/useToast';
import { useErrorInjection } from '../../core/test/errorInjection';
import type { LendingWithDetails } from '../../db/types';
import type { BorrowerGroup } from './BorrowerGroupCard';
import { syncNudges } from './nudges';
import { openLentLoans } from './personReminder';
import { isLendingSettled } from './types';
import { logError } from '@/core/logging';

const LazyPaymentSheet = lazy(() => import('./PaymentSheet').then((m) => ({ default: m.PaymentSheet })));
const LazyLendingFormSheet = lazy(() => import('./LendingFormSheet').then((m) => ({ default: m.LendingFormSheet })));
const LazyLendingReminderSheet = lazy(() => import('../reminders').then((m) => ({ default: m.LendingReminderSheet })));
const LazyPersonReminderSheet = lazy(() => import('./PersonReminderSheet').then((m) => ({ default: m.PersonReminderSheet })));
const LazyRemindPeopleSheet = lazy(() => import('./RemindPeopleSheet').then((m) => ({ default: m.RemindPeopleSheet })));
const LazyBorrowerProfileModal = lazy(() => import('../borrowers').then((m) => ({ default: m.BorrowerProfileModal })));
const LazyBorrowerStatementModal = lazy(() => import('../statement').then((m) => ({ default: m.BorrowerStatementModal })));

export const LendScreen: React.FC = () => {
  useErrorInjection('lend');
  const { lendings, loading, error, refresh, markReturned, markAllReturned, undoReturned, deleteLending } = useLendings();

  // Dialog & Sheet States
  const [isFormOpen, setIsFormOpen] = useState<boolean>(false);
  const [editingLending, setEditingLending] = useState<LendingWithDetails | null>(null);
  const [paymentTarget, setPaymentTarget] = useState<LendingWithDetails | null>(null);
  const [lendingToDelete, setLendingToDelete] = useState<LendingWithDetails | null>(null);
  const [isDeletingLending, setIsDeletingLending] = useState<boolean>(false);

  // W2-18 Reminder Sheet State
  const [reminderTarget, setReminderTarget] = useState<LendingWithDetails | null>(null);

  // Remind a person (all their open loans), and the bell's people list
  const [remindBorrowerId, setRemindBorrowerId] = useState<string | null>(null);
  const [isRemindPeopleOpen, setIsRemindPeopleOpen] = useState(false);
  // One payment spread over a person's open loans
  const [groupPayment, setGroupPayment] = useState<{ borrowerId: string; type: 'lent' | 'borrowed' } | null>(null);

  const remindTarget = useMemo(() => {
    if (!remindBorrowerId) return null;
    const loans = lendings.filter((l) => l.borrower_id === remindBorrowerId);
    if (loans.length === 0) return null;
    return {
      borrowerId: remindBorrowerId,
      name: loans[0].borrower_name || 'Someone',
      phone: loans[0].borrower_phone,
      loans,
    };
  }, [remindBorrowerId, lendings]);

  const groupPaymentLoans = useMemo(() => {
    if (!groupPayment) return [];
    return lendings.filter(
      (l) =>
        l.borrower_id === groupPayment.borrowerId &&
        l.type === groupPayment.type &&
        !isLendingSettled(l) &&
        (l.remaining_amount ?? l.amount) > 0
    );
  }, [groupPayment, lendings]);

  // Re-apply weekly nudges and drop them for people who've paid everything.
  useEffect(() => {
    if (loading) return;
    const owing = new Set(openLentLoans(lendings).map((l) => l.borrower_id));
    void syncNudges((id) => owing.has(id));
  }, [loading, lendings]);

  const handleSettleAll = useCallback(
    async (group: BorrowerGroup) => {
      try {
        const open = group.loans.filter(
          (loan) => !isLendingSettled(loan) && (loan.remaining_amount ?? loan.amount) > 0
        );
        await markAllReturned(open.map((loan) => loan.id), 'Settled');
        toast.success(`All settled with ${group.name}`);
      } catch (err: any) {
        toast.error(err?.message || "Couldn't settle");
      }
    },
    [markAllReturned]
  );

  // W2-19 Profile State
  const [profileBorrowerId, setProfileBorrowerId] = useState<string | null>(null);

  // W2-20 Statement Generator State
  const [statementBorrower, setStatementBorrower] = useState<{ id: string; name: string; phone?: string | null } | null>(null);
  const [statementLendings, setStatementLendings] = useState<LendingWithDetails[]>([]);

  const handleOpenStatement = useCallback((borrowerId: string) => {
    const borrowerLoans = lendings.filter((l) => l.borrower_id === borrowerId);
    const bName = borrowerLoans[0]?.borrower_name || 'Someone';
    const bPhone = borrowerLoans[0]?.borrower_phone;
    setStatementBorrower({ id: borrowerId, name: bName, phone: bPhone });
    setStatementLendings(borrowerLoans);
  }, [lendings]);

  const handleAddNew = useCallback(() => {
    setEditingLending(null);
    setIsFormOpen(true);
  }, []);

  const handleEdit = useCallback((item: LendingWithDetails) => {
    setEditingLending(item);
    setIsFormOpen(true);
  }, []);

  const handleRecordPayment = useCallback((item: LendingWithDetails) => {
    setPaymentTarget(item);
  }, []);

  const handleQuickSettle = useCallback(
    async (item: LendingWithDetails) => {
      try {
        await markReturned(item.id, 'Full settlement');
        toast.success(`Settled: ${item.borrower_name || 'Someone'}`);
      } catch (err: any) {
        void logError('APP', err, { where: 'LendScreen.LendScreen' });
        toast.error(err.message || 'Loan settlement failed');
      }
    },
    [markReturned]
  );

  const handleConfirmDeleteLending = useCallback(async () => {
    if (!lendingToDelete) return;
    setIsDeletingLending(true);
    try {
      await deleteLending(lendingToDelete.id);
      toast.success('Loan deleted');
      setLendingToDelete(null);
    } catch (err: any) {
      toast.error(err?.message || "Couldn't delete loan");
    } finally {
      setIsDeletingLending(false);
    }
  }, [lendingToDelete, deleteLending]);

  const handleUndoReturned = useCallback(
    async (item: LendingWithDetails) => {
      try {
        await undoReturned(item.id);
        toast.success(`Restored: ${item.borrower_name || 'Someone'}`);
      } catch (err: any) {
        void logError('APP', err, { where: 'LendScreen.LendScreen' });
        toast.error(err.message || 'Undo settlement failed');
      }
    },
    [undoReturned]
  );

  const handlePaymentSuccess = useCallback((_isFullSettlement: boolean) => {
  }, []);

  return (
    <div className="relative flex min-h-full flex-col text-[var(--text-primary)]">
      <div className="pt-[calc(var(--ss-inset-top,env(safe-area-inset-top,0px))+0.75rem)]" aria-hidden="true" />
      <h1 className="sr-only">Lend</h1>

      {/* Main Content Area with strict 16px screen padding (px-4) */}
      <main className="mx-auto w-full max-w-[430px] flex-1 px-4 py-2">
        {loading && lendings.length === 0 ? (
          <div className="space-y-4">
            {/* Banner skeleton */}
            <div className="p-5 rounded-[24px] border border-[var(--border-hairline)] bg-[var(--bg-glass)] space-y-3">
              <Skeleton className="h-4 w-32 rounded-[8px]" />
              <Skeleton className="h-9 w-44 rounded-[8px]" />
              <Skeleton className="h-4 w-full rounded-[8px]" />
            </div>

            {/* Tabs skeleton */}
            <div className="flex gap-2">
              <Skeleton className="h-11 w-24 rounded-[12px]" />
              <Skeleton className="h-11 w-24 rounded-[12px]" />
              <Skeleton className="h-11 w-20 rounded-[12px]" />
            </div>

            {/* Cards skeleton */}
            <div className="space-y-3">
              <Skeleton className="h-32 w-full rounded-[24px]" />
              <Skeleton className="h-32 w-full rounded-[24px]" />
            </div>
          </div>
        ) : error ? (
          <div className="p-6 text-center rounded-[24px] bg-[var(--semantic-expense-bg)] border border-[var(--semantic-expense-border)] text-[var(--semantic-expense)] space-y-3">
            <p className="type-headline font-semibold">Couldn't load loans</p>
            <p className="type-footnote text-[var(--text-secondary)]">An unexpected error occurred while loading your loans: {error.message}</p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => refresh()}
              leftIcon={<ArrowsClockwise size={16} weight="bold" />}
              className="rounded-[12px]"
            >
              Try again
            </Button>
          </div>
        ) : (
          <LendList
            lendings={lendings}
            onAddNew={handleAddNew}
            onEdit={handleEdit}
            onRecordPayment={handleRecordPayment}
            onQuickSettle={handleQuickSettle}
            onUndoReturned={handleUndoReturned}
            onScheduleReminder={(item) => setReminderTarget(item)}
            onOpenProfile={(bId) => setProfileBorrowerId(bId)}
            onOpenStatement={handleOpenStatement}
            onDelete={(item) => setLendingToDelete(item)}
            onRemindPerson={(id) => setRemindBorrowerId(id)}
            onPersonPayment={(id, type) => setGroupPayment({ borrowerId: id, type })}
            onSettleAll={handleSettleAll}
            onRemindAll={() => setIsRemindPeopleOpen(true)}
          />
        )}
      </main>

      <ConfirmDialog
        isOpen={Boolean(lendingToDelete)}
        onClose={() => setLendingToDelete(null)}
        onConfirm={handleConfirmDeleteLending}
        title="Delete loan?"
        description={
          lendingToDelete ? (
            <span>
              Delete record for <strong>{lendingToDelete.borrower_name || 'borrower'}</strong>?
            </span>
          ) : undefined
        }
        confirmText="Delete"
        cancelText="Cancel"
        isDestructive={true}
        isLoading={isDeletingLending}
      />

      {/* "+ Payment" Bottom Sheet (lazy-mounted on open) */}
      {paymentTarget && (
        <Suspense fallback={null}>
          <LazyPaymentSheet
            isOpen={!!paymentTarget}
            onClose={() => setPaymentTarget(null)}
            lending={paymentTarget}
            onSuccess={handlePaymentSuccess}
          />
        </Suspense>
      )}

      {groupPayment && groupPaymentLoans.length > 0 && (
        <Suspense fallback={null}>
          <LazyPaymentSheet
            isOpen
            onClose={() => setGroupPayment(null)}
            lending={groupPaymentLoans[0]}
            group={groupPaymentLoans}
            onSuccess={() => refresh()}
          />
        </Suspense>
      )}

      {isRemindPeopleOpen && (
        <Suspense fallback={null}>
          <LazyRemindPeopleSheet
            isOpen={isRemindPeopleOpen}
            onClose={() => setIsRemindPeopleOpen(false)}
            lendings={lendings}
            onPick={(id) => {
              setIsRemindPeopleOpen(false);
              setRemindBorrowerId(id);
            }}
          />
        </Suspense>
      )}

      {remindTarget && (
        <Suspense fallback={null}>
          <LazyPersonReminderSheet
            isOpen={Boolean(remindTarget)}
            onClose={() => setRemindBorrowerId(null)}
            target={remindTarget}
          />
        </Suspense>
      )}

      {/* Add / Edit Loan Bottom Sheet (lazy-mounted on open) */}
      {isFormOpen && (
        <Suspense fallback={null}>
          <LazyLendingFormSheet
            isOpen={isFormOpen}
            onClose={() => {
              setIsFormOpen(false);
              setEditingLending(null);
            }}
            lending={editingLending}
            onSuccess={() => refresh()}
          />
        </Suspense>
      )}

      {/* W2-18 Lending Reminder Schedule Sheet (lazy-mounted on open) */}
      {reminderTarget && (
        <Suspense fallback={null}>
          <LazyLendingReminderSheet
            isOpen={Boolean(reminderTarget)}
            onClose={() => setReminderTarget(null)}
            lending={reminderTarget}
          />
        </Suspense>
      )}

      {/* W2-19 Profile Modal (lazy-mounted on open) */}
      {profileBorrowerId && (
        <Suspense fallback={null}>
          <LazyBorrowerProfileModal
            isOpen={Boolean(profileBorrowerId)}
            onClose={() => setProfileBorrowerId(null)}
            borrowerId={profileBorrowerId}
            onGenerateStatement={(statement) => {
              setProfileBorrowerId(null);
              if (statement.borrower?.id) {
                handleOpenStatement(statement.borrower.id);
              }
            }}
          />
        </Suspense>
      )}

      {/* W2-20 Borrower Statement Modal (lazy-mounted on open) */}
      {statementBorrower && (
        <Suspense fallback={null}>
          <LazyBorrowerStatementModal
            isOpen={Boolean(statementBorrower)}
            onClose={() => setStatementBorrower(null)}
            borrower={statementBorrower}
            lendings={statementLendings}
          />
        </Suspense>
      )}
    </div>
  );
};

export default LendScreen;
