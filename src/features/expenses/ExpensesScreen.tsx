import React, { useState, useCallback, useEffect, lazy, Suspense } from 'react';
import { Plus } from '@/ui/icons';
import { FAB } from '@/ui';
import { hapticImpact } from '@/core/haptics';
import type { ExpenseWithDetails } from '@/db';
import { ExpensesList } from './ExpensesList';
import { useErrorInjection } from '@/core/test/errorInjection';

const LazyExpenseFormSheet = lazy(() =>
  import('./ExpenseFormSheet').then((m) => ({ default: m.ExpenseFormSheet }))
);
const LazyReceiptViewer = lazy(() =>
  import('./ReceiptViewer').then((m) => ({ default: m.ReceiptViewer }))
);

export const ExpensesScreen: React.FC = () => {
  useErrorInjection('expenses');
  // Form Sheet state
  const [isFormOpen, setIsFormOpen] = useState<boolean>(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseWithDetails | null>(null);
  const [pendingAction, setPendingAction] = useState<'add_expense' | 'voice' | 'scan' | null>(null);

  // Receipt Viewer state
  const [isReceiptViewerOpen, setIsReceiptViewerOpen] = useState<boolean>(false);
  const [viewingReceiptExpense, setViewingReceiptExpense] = useState<ExpenseWithDetails | null>(null);

  // Bulk Selection state (hides FAB when selecting)
  const [isSelectMode, setIsSelectMode] = useState<boolean>(false);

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
      setEditingExpense(null);
      setPendingAction(modal);
      setIsFormOpen(true);
    };
    const initial = (window as any).__SpendSensePendingExpenseModal__;
    if (initial) consumeModal(initial);

    const onAction = (ev: Event) => {
      consumeModal((ev as CustomEvent)?.detail?.modal);
    };
    window.addEventListener('spendsense:open-expense-action', onAction);
    return () => window.removeEventListener('spendsense:open-expense-action', onAction);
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
    <div className="relative min-h-screen bg-[var(--bg-base)] text-[var(--text-primary)] flex flex-col">
      <div className="pt-[calc(var(--ss-inset-top,env(safe-area-inset-top,0px))+0.5rem)]" aria-hidden="true" />
      <h1 className="sr-only">Daily Spending</h1>

      {/* Expenses List View */}
      <main className="flex-1">
        <ExpensesList
          onAddExpense={handleOpenAdd}
          onEditExpense={handleEditExpense}
          onViewReceipt={handleViewReceipt}
          onSelectModeChange={setIsSelectMode}
        />
      </main>

      {/* Floating Action Button (+ Add Expense) - hidden during bulk selection */}
      {!isSelectMode && (
        <FAB
          aria-label="Add"
          onClick={handleOpenAdd}
          icon={<Plus size={24} weight="regular" />}
        />
      )}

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
