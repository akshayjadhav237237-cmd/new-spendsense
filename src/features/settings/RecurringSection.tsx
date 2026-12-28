/**
 * SpendSense v2 - Recurring Expenses Management Section
 * Displays recurring rules list, status toggles, due badges, add/edit sheet, and confirm deletion dialog.
 */

import { getActiveCurrencySymbol } from '@/core/format/currency';
import React, { useState, useEffect, useMemo } from 'react';
import {
  Calendar,
  Plus,
  Clock,
  Trash2,
  Edit2,
  Play,
  Pause,
  AlertCircle,
  Repeat,
  CheckCircle2,
  AlertTriangle,
} from '../../ui/icons';
import { Button, ConfirmDialog, CategoryIcon } from '../../ui';
import { Money } from '../../ui/Money';
import { useRecurring } from '../../core/data/useRecurring';
import { useAccounts } from '../../core/data/useAccounts';
import { categoriesRepo, type Category, type RecurringTransaction } from '../../db';
import { formatIndianDate } from '../../core/format/date';
import { RecurringFormSheet } from './RecurringFormSheet';
import { toast } from '../../ui/useToast';
import { logError } from '@/core/logging';

export interface RecurringSectionProps {
  currencySymbol?: string;
}

export function getDueBadge(dueDate: number): {
  label: string;
  variant: 'today' | 'upcoming' | 'overdue';
} {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const due = new Date(dueDate);
  due.setHours(0, 0, 0, 0);

  const diffMs = due.getTime() - today.getTime();
  const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));

  if (diffDays === 0) {
    return { label: 'Due today', variant: 'today' };
  } else if (diffDays < 0) {
    const abs = Math.abs(diffDays);
    return {
      label: abs === 1 ? 'Overdue by 1 day' : `Overdue by ${abs} days`,
      variant: 'overdue',
    };
  } else if (diffDays === 1) {
    return { label: 'Due tomorrow', variant: 'upcoming' };
  } else {
    return { label: `Due in ${diffDays} days`, variant: 'upcoming' };
  }
}

export const RecurringSection: React.FC<RecurringSectionProps> = ({
  currencySymbol = getActiveCurrencySymbol(),
}) => {
  const {
    recurring,
    loading: recurringLoading,
    addRecurring,
    updateRecurring,
    deleteRecurring,
    toggleActive,
  } = useRecurring();

  const { accounts } = useAccounts();
  const [categories, setCategories] = useState<Category[]>([]);
  const [isSheetOpen, setIsSheetOpen] = useState<boolean>(false);
  const [editingItem, setEditingItem] = useState<RecurringTransaction | null>(null);

  // Delete Confirmation Dialog State
  const [itemToDelete, setItemToDelete] = useState<RecurringTransaction | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  // Load categories
  useEffect(() => {
    let mounted = true;
    categoriesRepo
      .getAll()
      .then((data) => {
        if (mounted) setCategories(data);
      })
      .catch((err) => {
        void logError('APP', err, { where: 'RecurringSection.RecurringSection' });
      });
    return () => {
      mounted = false;
    };
  }, []);

  const categoryMap = useMemo(() => {
    const map = new Map<string, Category>();
    for (const c of categories) {
      map.set(c.id, c);
    }
    return map;
  }, [categories]);

  const accountMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of accounts) {
      map.set(a.id, a.name);
    }
    return map;
  }, [accounts]);

  const handleOpenAdd = () => {
    setEditingItem(null);
    setIsSheetOpen(true);
  };

  const handleOpenEdit = (item: RecurringTransaction) => {
    setEditingItem(item);
    setIsSheetOpen(true);
  };

  const handleSaveItem = async (input: any) => {
    if (editingItem) {
      await updateRecurring(input);
      toast.success('Saved');
    } else {
      await addRecurring(input);
      toast.success('Added');
    }
  };

  const handleConfirmDelete = async () => {
    if (!itemToDelete) return;
    setIsDeleting(true);
    try {
      await deleteRecurring(itemToDelete.id);
      toast.success('Recurring expense removed');
      setItemToDelete(null);
    } catch (err) {
      void logError('APP', err, { where: 'RecurringSection.handleConfirmDelete' });
      toast.error("Couldn't delete recurring expense");
    } finally {
      setIsDeleting(false);
    }
  };

  const handleToggleActive = async (item: RecurringTransaction) => {
    const willBeActive = item.is_active === 0;
    try {
      await toggleActive(item.id, willBeActive);
      toast.info(willBeActive ? 'Recurring expense resumed' : 'Recurring expense paused');
    } catch (err) {
      void logError('APP', err, { where: 'RecurringSection.handleToggleActive' });
      toast.error("Couldn't update recurring status");
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="type-footnote !font-semibold text-[var(--text-secondary)] flex items-center gap-2">
            <Repeat className="w-4 h-4 stroke-[2] text-[var(--accent)]" />
            <span>Recurring expenses</span>
          </h2>
          <p className="type-caption text-[var(--text-secondary)] mt-0.5">
            Rent, bills and subscriptions, added on the day.
          </p>
        </div>

        <Button
          type="button"
          size="sm"
          variant="primary"
          leftIcon={<Plus className="w-4 h-4 stroke-[2]" />}
          onClick={handleOpenAdd}
          className="shrink-0 whitespace-nowrap"
        >
          Add rule
        </Button>
      </div>

      {/* List or Loading or Empty State */}
      {recurringLoading && recurring.length === 0 ? (
        <div className="p-6 rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-center space-y-2">
          <Clock className="w-6 h-6 stroke-[2] mx-auto text-[var(--text-secondary)] animate-pulse" />
          <p className="type-caption text-[var(--text-secondary)]">Loading recurring expenses...</p>
        </div>
      ) : recurring.length === 0 ? (
        <div className="p-8 rounded-[24px] bg-[var(--bg-surface)] border border-dashed border-[var(--border-subtle)] text-center space-y-3">
          <div className="w-12 h-12 rounded-[24px] bg-[color-mix(in_oklab,var(--accent)_10%,transparent)] border border-[color:color-mix(in_oklab,var(--accent)_20%,transparent)] text-[var(--accent)] mx-auto flex items-center justify-center">
            <Repeat className="w-6 h-6 stroke-[2]" />
          </div>
          <div>
            <h3 className="type-footnote !font-semibold text-[var(--text-primary)]">No recurring expenses set</h3>
            <p className="type-caption text-[var(--text-secondary)] max-w-xs mx-auto mt-1">
              Add rent, bills or subscriptions and they'll be added on the due date.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleOpenAdd}
            leftIcon={<Plus className="w-3.5 h-3.5 stroke-[2]" />}
          >
            Add one
          </Button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {recurring.map((item) => {
            const cat = categoryMap.get(item.category_id);
            const accountName = accountMap.get(item.account_id) || 'Default wallet';
            const dueBadge = getDueBadge(item.next_due_date);
            const isPaused = item.is_active === 0;

            return (
              <div
                key={item.id}
                className={`p-3.5 rounded-[24px] border transition-all ${
                  isPaused
                    ? 'bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] border-[var(--border-subtle)] opacity-70'
                    : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] shadow-sm hover:border-[var(--accent)]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  {/* Left: Icon & Title */}
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-10 h-10 rounded-[16px] flex items-center justify-center type-title shrink-0 border"
                      style={{
                        backgroundColor: cat?.color ? `color-mix(in oklch, ${cat.color} 9%, transparent)` : 'var(--bg-elevated)',
                        borderColor: cat?.color ? `color-mix(in oklch, ${cat.color} 19%, transparent)` : 'var(--border-subtle)',
                      }}
                    >
                      <CategoryIcon category={cat?.name || cat?.icon || 'Coins'} size={20} />
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="type-footnote !font-semibold text-[var(--text-primary)] truncate">
                          {item.note || cat?.name || 'Recurring expense'}
                        </span>
                        {isPaused && (
                          <span className="type-caption !font-semibold px-1.5 py-0.5 rounded bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] text-[var(--text-secondary)] border border-[var(--border-subtle)] shrink-0">
                            Paused
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 type-caption text-[var(--text-secondary)] mt-0.5">
                        <span className="capitalize font-medium">{item.frequency}</span>
                        <span>•</span>
                        <span className="truncate">{accountName}</span>
                      </div>
                    </div>
                  </div>

                  {/* Right: Amount */}
                  <div className="text-right shrink-0">
                    <div className="type-footnote !font-bold text-[var(--text-primary)]">
                      <Money amount={item.amount} showDecimals={!Number.isInteger(item.amount)} />
                    </div>
                    <div className="type-caption text-[var(--text-secondary)] capitalize">
                      per {item.frequency === 'daily' ? 'day' : item.frequency === 'weekly' ? 'week' : item.frequency === 'yearly' ? 'year' : 'month'}
                    </div>
                  </div>
                </div>

                {/* Bottom Row: Next due & Controls */}
                <div className="mt-3 pt-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between type-caption">
                  {/* Due Date & Badge */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="type-caption text-[var(--text-secondary)] flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 stroke-[2]" />
                      <span>{formatIndianDate(item.next_due_date, 'medium')}</span>
                    </span>

                    {!isPaused && (
                      <span
                        className={`type-caption !font-semibold px-2 py-0.5 rounded-full border inline-flex items-center gap-1 ${
                          dueBadge.variant === 'today'
                            ? 'bg-[var(--semantic-warning-subtle)] text-[var(--semantic-warning-fg)] border-[var(--semantic-warning-border)]'
                            : dueBadge.variant === 'overdue'
                            ? 'bg-[var(--semantic-expense-subtle)] text-[var(--semantic-expense-fg)] border-[var(--semantic-expense-border)]'
                            : 'bg-[color-mix(in_oklab,var(--accent)_10%,transparent)] text-[var(--accent)] border-[color:color-mix(in_oklab,var(--accent)_25%,transparent)]'
                        }`}
                      >
                        {dueBadge.variant === 'today' ? (
                          <AlertTriangle className="w-3 h-3 stroke-[2.5]" />
                        ) : dueBadge.variant === 'overdue' ? (
                          <AlertCircle className="w-3 h-3 stroke-[2.5]" />
                        ) : (
                          <CheckCircle2 className="w-3 h-3 stroke-[2.5]" />
                        )}
                        <span>{dueBadge.label}</span>
                      </span>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-1">
                    {/* Toggle Pause / Resume */}
                    <button
                      type="button"
                      aria-label={`${isPaused ? 'Resume' : 'Pause'} ${item.note || cat?.name || 'recurring expense'}`}
                      title={isPaused ? 'Resume rule' : 'Pause rule'}
                      onClick={() => handleToggleActive(item)}
                      className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg border transition-colors ${
                        isPaused
                          ? 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--accent)] hover:bg-[var(--accent-subtle)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {isPaused ? (
                        <Play className="w-3.5 h-3.5 stroke-[2] fill-current" />
                      ) : (
                        <Pause className="w-3.5 h-3.5 stroke-[2]" />
                      )}
                    </button>

                    {/* Edit */}
                    <button
                      type="button"
                      aria-label={`Edit ${item.note || cat?.name || 'recurring expense'}`}
                      title="Edit rule"
                      onClick={() => handleOpenEdit(item)}
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--text-primary)] transition-colors"
                    >
                      <Edit2 className="w-3.5 h-3.5 stroke-[2]" />
                    </button>

                    {/* Delete */}
                    <button
                      type="button"
                      aria-label={`Delete ${item.note || cat?.name || 'recurring expense'}`}
                      title="Delete rule"
                      onClick={() => setItemToDelete(item)}
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--semantic-expense-fg)] hover:bg-[var(--semantic-expense-subtle)] hover:border-[var(--semantic-expense-border)] transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5 stroke-[2]" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Sheet */}
      <RecurringFormSheet
        isOpen={isSheetOpen}
        onClose={() => setIsSheetOpen(false)}
        initialData={editingItem}
        categories={categories}
        accounts={accounts}
        onSave={handleSaveItem}
        currencySymbol={currencySymbol}
      />

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        isOpen={Boolean(itemToDelete)}
        onClose={() => setItemToDelete(null)}
        onConfirm={handleConfirmDelete}
        title="Delete recurring expense?"
        description={
          itemToDelete ? (
            <span>
              Are you sure you want to delete{' '}
              <strong>{itemToDelete.note || 'this recurring rule'}</strong>? Previously
              generated expenses will remain intact.
            </span>
          ) : undefined
        }
        confirmText="Delete rule"
        cancelText="Cancel"
        isDestructive={true}
        isLoading={isDeleting}
      />
    </div>
  );
};
