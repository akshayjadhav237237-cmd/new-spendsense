/**
 * SpendSense v2.2.0 - GoalsSection (Design Reset)
 * 
 * Goals list with active and achieved goals, filters, "+ New Goal" action,
 * and integration with GoalFormSheet & GoalCard.
 * Liquid glass surfaces, Phosphor icons, 44px min touch targets,
 * concentric radii, and token colors only.
 */

import React, { useState, useMemo } from 'react';
import { Plus, CaretDown } from '@/ui/icons';
import { formatINR } from '../../core/format/currency';
import { useGoals } from '../../core/data';
import { EmptyState } from '../../ui/EmptyState';
import { toast } from '../../ui/useToast';
import type { Goal } from '../../db';
import { GoalCard } from './GoalCard';
import { GoalFormSheet, type GoalFormData } from './GoalFormSheet';
import { logError } from '@/core/logging';

export type GoalFilter = 'all' | 'active' | 'achieved';

/** What a goal needs per day to make its deadline (0 when there's no deadline or it has passed). */
function perDayNeeded(goal: Goal): number {
  const remaining = goal.target_amount - goal.current_amount;
  if (!goal.deadline || remaining <= 0) return 0;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(goal.deadline);
  due.setHours(0, 0, 0, 0);
  const days = Math.ceil((due.getTime() - today.getTime()) / 86_400_000);
  if (days < 0) return 0;
  return days <= 1 ? remaining : Math.ceil(remaining / days);
}

export const GoalsSection: React.FC = () => {
  const { goals, loading, addGoal, updateGoal, deleteGoal, addFunds } = useGoals();

  const [showDone, setShowDone] = useState(false);
  const [isFormSheetOpen, setIsFormSheetOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);

  const activeGoals = useMemo(
    () => goals.filter((g) => g.status === 'active' && g.current_amount < g.target_amount),
    [goals]
  );

  const achievedGoals = useMemo(
    () => goals.filter((g) => g.status === 'achieved' || g.current_amount >= g.target_amount),
    [goals]
  );

  const handleOpenCreate = () => {
    setEditingGoal(null);
    setIsFormSheetOpen(true);
  };

  const handleOpenEdit = (goal: Goal) => {
    setEditingGoal(goal);
    setIsFormSheetOpen(true);
  };

  const handleFormSubmit = async (data: GoalFormData) => {
    try {
      if (editingGoal) {
        await updateGoal({
          id: editingGoal.id,
          name: data.name,
          target_amount: data.target_amount,
          current_amount: data.current_amount,
          icon: data.icon,
          color: data.color,
          deadline: data.deadline,
          status: data.current_amount >= data.target_amount ? 'achieved' : 'active',
        });
        toast.success(`Saved ${data.name}`);
      } else {
        await addGoal({
          name: data.name,
          target_amount: data.target_amount,
          current_amount: data.current_amount,
          icon: data.icon,
          color: data.color,
          deadline: data.deadline,
          status: data.current_amount >= data.target_amount ? 'achieved' : 'active',
        });
        toast.success(`Added ${data.name}`);
      }
    } catch (err) {
      void logError('APP', err, { where: 'GoalsSection.handleFormSubmit' });
      toast.error("Couldn't save goal");
      throw err;
    }
  };

  const handleDeleteGoal = async (id: string) => {
    await deleteGoal(id);
  };

  const handleAddFunds = async (id: string, amount: number) => {
    return await addFunds(id, amount);
  };

  const inr = (n: number) => formatINR(n, { showDecimals: false });
  const savedTotal = activeGoals.reduce((sum, g) => sum + g.current_amount, 0);
  const targetTotal = activeGoals.reduce((sum, g) => sum + g.target_amount, 0);
  const perDayTotal = activeGoals.reduce((sum, g) => sum + perDayNeeded(g), 0);
  const visibleGoals = showDone ? goals : activeGoals;

  return (
    <section className="space-y-2.5">
      {/* Header: what's saved, and what it takes per day to stay on time */}
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="type-headline text-[var(--text-primary)]">Savings goals</h3>
          {activeGoals.length > 0 ? (
            <p className="type-caption text-[var(--text-secondary)] font-tabular truncate">
              {inr(savedTotal)} of {inr(targetTotal)} saved
              {perDayTotal > 0 && (
                <>
                  {' · '}
                  <span className="font-semibold text-[var(--text-primary)]">save {inr(perDayTotal)}/day</span>
                </>
              )}
            </p>
          ) : goals.length > 0 ? (
            <p className="type-caption text-[var(--text-secondary)]">All goals reached</p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={handleOpenCreate}
          aria-label="New goal"
          className="glass-flat w-11 h-11 rounded-full flex items-center justify-center text-[var(--text-primary)] active:scale-95 outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <Plus size={18} weight="bold" />
        </button>
      </div>

      <div className="space-y-2">
        {loading ? (
          [1, 2].map((i) => <div key={i} className="w-full h-[92px] rounded-[22px] glass-flat animate-pulse" />)
        ) : goals.length === 0 ? (
          <div className="p-6 rounded-[22px] glass-flat text-center">
            <EmptyState
              title="No savings goals"
              description="Set a target like a trip or a new phone and track it here."
              action={{ label: 'New goal', onClick: handleOpenCreate }}
            />
          </div>
        ) : (
          visibleGoals.map((goal) => (
            <GoalCard
              key={goal.id}
              goal={goal}
              onEdit={handleOpenEdit}
              onDelete={handleDeleteGoal}
              onAddFunds={handleAddFunds}
            />
          ))
        )}

        {achievedGoals.length > 0 && (
          <button
            type="button"
            onClick={() => setShowDone((v) => !v)}
            aria-expanded={showDone}
            className="w-full min-h-[44px] flex items-center justify-center gap-1 type-footnote font-medium text-[var(--text-secondary)]"
          >
            {showDone ? 'Hide reached goals' : `Show reached goals (${achievedGoals.length})`}
            <CaretDown size={14} weight="bold" className={`transition-transform ${showDone ? 'rotate-180' : ''}`} />
          </button>
        )}
      </div>

      {/* Goal Form BottomSheet */}
      <GoalFormSheet
        isOpen={isFormSheetOpen}
        onClose={() => {
          setIsFormSheetOpen(false);
          setEditingGoal(null);
        }}
        onSubmit={handleFormSubmit}
        initialGoal={editingGoal}
      />
    </section>
  );
};
