import React, { useState, useCallback, useEffect, lazy, Suspense } from 'react';
import { hapticImpact } from '@/core/haptics';
import type { ExpenseWithDetails } from '@/db';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { ExpensesList } from './ExpensesList';
import { useErrorInjection } from '@/core/test/errorInjection';
import { subscribeDataChange } from '@/core/data/dataEvents';
import { logError } from '@/core/logging';
import { smsInboxRepo } from '@/features/sms/smsInboxRepo';

const LazyExpenseFormSheet = lazy(() =>
  import('./ExpenseFormSheet').then((m) => ({ default: m.ExpenseFormSheet }))
);
const LazyReceiptViewer = lazy(() =>
  import('./ReceiptViewer').then((m) => ({ default: m.ReceiptViewer }))
);
const LazySmsActivityView = lazy(() =>
  import('@/features/sms/components/SmsActivityView').then((m) => ({ default: m.SmsActivityView }))
);

type ExpensesSubView = 'expenses' | 'sms';

export const ExpensesScreen: React.FC = () => {
  useErrorInjection('expenses');
  const [subView, setSubView] = useState<ExpensesSubView>('expenses');
  const [smsFocusSection, setSmsFocusSection] = useState<'review' | 'auto' | undefined>(undefined);
  const [smsHighlightIds, setSmsHighlightIds] = useState<string[]>([]);
  const [pendingSmsCount, setPendingSmsCount] = useState<number>(0);

  // Form Sheet state
  const [isFormOpen, setIsFormOpen] = useState<boolean>(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseWithDetails | null>(null);
  const [pendingAction, setPendingAction] = useState<'add_expense' | 'voice' | 'scan' | null>(null);

  // Receipt Viewer state
  const [isReceiptViewerOpen, setIsReceiptViewerOpen] = useState<boolean>(false);
  const [viewingReceiptExpense, setViewingReceiptExpense] = useState<ExpenseWithDetails | null>(null);

  useEffect(() => {
    let active = true;
    const count = () =>
      void smsInboxRepo
        .getPending()
        .then((rows) => {
          if (active) setPendingSmsCount(rows.length);
        })
        .catch((err) => logError('PLUGIN_SMS', err, { where: 'ExpensesScreen.pendingCount' }));
    count();
    const unsubscribe = subscribeDataChange('sms:changed', count);
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // Handlers
  const handleOpenAdd = useCallback(() => {
    hapticImpact('light');
    setEditingExpense(null);
    setIsFormOpen(true);
  }, []);

  const handleEditExpense = useCallback((expense: ExpenseWithDetails) => {
    hapticImpact('light');
    setEditingExpense(expense);
    setIsFormOpen(true);
  }, []);

  const handleCloseForm = useCallback(() => {
    setIsFormOpen(false);
    setEditingExpense(null);
    setPendingAction(null);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const consumeModal = (modal?: 'add_expense' | 'voice' | 'scan' | null) => {
      if (!modal) return;
      delete (window as any).__SpendSensePendingExpenseModal__;
      setSubView('expenses');
      setEditingExpense(null);
      setPendingAction(modal);
      setIsFormOpen(true);
    };
    const initial = (window as any).__SpendSensePendingExpenseModal__;
    if (initial) consumeModal(initial);

    const consumeSmsView = (detail?: { section?: 'review' | 'auto'; highlightIds?: string[] }) => {
      if (!detail) return;
      delete (window as any).__SpendSensePendingSmsView__;
      setSubView('sms');
      setSmsFocusSection(detail.section === 'review' ? 'review' : 'auto');
      setSmsHighlightIds(Array.isArray(detail.highlightIds) ? detail.highlightIds : []);
    };
    const initialSms = (window as any).__SpendSensePendingSmsView__;
    if (initialSms) consumeSmsView(initialSms);

    const onAction = (ev: Event) => {
      consumeModal((ev as CustomEvent)?.detail?.modal);
    };
    const onSmsView = (ev: Event) => {
      consumeSmsView((ev as CustomEvent)?.detail);
    };
    window.addEventListener('spendsense:open-expense-action', onAction);
    window.addEventListener('spendsense:open-sms-activity', onSmsView);
    return () => {
      window.removeEventListener('spendsense:open-expense-action', onAction);
      window.removeEventListener('spendsense:open-sms-activity', onSmsView);
    };
  }, []);

  const handleViewReceipt = useCallback((expense: ExpenseWithDetails) => {
    hapticImpact('light');
    setViewingReceiptExpense(expense);
    setIsReceiptViewerOpen(true);
  }, []);

  const handleCloseReceiptViewer = useCallback(() => {
    setIsReceiptViewerOpen(false);
    setViewingReceiptExpense(null);
  }, []);

  return (
    <div className="relative flex min-h-full flex-col text-[var(--text-primary)]">
      <h1 className="sr-only">Daily spending</h1>

      <div className="px-4 pt-3 pb-1">
        <SegmentedControl<ExpensesSubView>
          ariaLabel="Expenses view"
          value={subView}
          onChange={(next) => {
            setSubView(next);
            if (next === 'expenses') {
              setSmsFocusSection(undefined);
              setSmsHighlightIds([]);
            }
          }}
          options={[
            { value: 'expenses', label: 'Expenses' },
            {
              value: 'sms',
              label: 'SMS',
              ariaLabel: pendingSmsCount > 0 ? `SMS, ${pendingSmsCount} to review` : 'SMS',
              badge:
                pendingSmsCount > 0 ? (
                  <span className="inline-flex min-w-[20px] items-center justify-center rounded-full border border-current px-1.5 type-caption font-semibold font-tabular">
                    {pendingSmsCount}
                  </span>
                ) : undefined,
            },
          ]}
        />
      </div>

      {/* Expenses List or SMS Activity View */}
      <main className="flex-1">
        {subView === 'sms' ? (
          <Suspense fallback={null}>
            <LazySmsActivityView
              focusSection={smsFocusSection}
              highlightIds={smsHighlightIds}
            />
          </Suspense>
        ) : (
          <ExpensesList
            onAddExpense={handleOpenAdd}
            onEditExpense={handleEditExpense}
            onViewReceipt={handleViewReceipt}
          />
        )}
      </main>

      {/* Expense Add / Edit BottomSheet (lazy-mounted on open) */}
      {isFormOpen && (
        <Suspense fallback={null}>
          <LazyExpenseFormSheet
            isOpen={isFormOpen}
            onClose={handleCloseForm}
            initialExpense={editingExpense}
            initialQuickAction={pendingAction}
          />
        </Suspense>
      )}

      {/* Attached Receipt High-Res Viewer Modal (lazy-mounted on open) */}
      {isReceiptViewerOpen && (
        <Suspense fallback={null}>
          <LazyReceiptViewer
            isOpen={isReceiptViewerOpen}
            onClose={handleCloseReceiptViewer}
            expense={viewingReceiptExpense}
          />
        </Suspense>
      )}
    </div>
  );
};

export default ExpensesScreen;
