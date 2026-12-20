/**
 * SpendSense v2.2.0 - GoalsSection (Design Reset)
 * 
 * Goals list with active and achieved goals, filters, "+ New Goal" action,
 * and integration with GoalFormSheet & GoalCard.
 * Liquid glass surfaces, Phosphor icons, 44px min touch targets,
 * concentric radii, and token colors only.
 */

import React, { useState, useMemo } from 'react';
import { Target, Plus } from '@/ui/icons';
import { useGoals } from '../../core/data';
import { Button } from '../../ui/button';
import { EmptyState } from '../../ui/EmptyState';
import { toast } from '../../ui/useToast';
import type { Goal } from '../../db';
import { GoalCard } from './GoalCard';
import { GoalFormSheet, type GoalFormData } from './GoalFormSheet';
import { logError } from '@/core/logging';

export type GoalFilter = 'all' | 'active' | 'achieved';

export const GoalsSection: React.FC = () => {
  const { goals, loading, addGoal, updateGoal, deleteGoal, addFunds } = useGoals();

  const [filter, setFilter] = useState<GoalFilter>('all');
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

  const filteredGoals = useMemo(() => {
    switch (filter) {
      case 'active':
        return activeGoals;
      case 'achieved':
        return achievedGoals;
      case 'all':
      default:
        return goals;
    }
  }, [filter, activeGoals, achievedGoals, goals]);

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

  return (
    <section className="space-y-4">
      {/* Section Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-[12px] bg-[color-mix(in_oklab,var(--accent)_10%,transparent)] text-[var(--accent)] border border-[color:color-mix(in_oklab,var(--accent)_20%,transparent)] flex items-center justify-center shadow-xs">
            <Target size={18} weight="regular" />
          </div>
          <div>
            <h3 className="type-headline text-[var(--text-primary)]">
              Savings goals
            </h3>
            <p className="type-caption text-[var(--text-secondary)]">
              {activeGoals.length} active &bull; {achievedGoals.length} achieved
            </p>
          </div>
        </div>

        {/* New Goal Button with concentric control radius 12px */}
        <Button
          type="button"
          size="sm"
          variant="primary"
          onClick={handleOpenCreate}
          className="min-h-[44px] flex items-center gap-1.5 type-footnote font-semibold px-3.5 rounded-[12px] shadow-sm"
        >
          <Plus size={14} weight="bold" />
          <span>New goal</span>
        </Button>
      </div>

      {/* Filter Tabs - Min 44px touch targets, concentric control radii */}
      {goals.length > 0 && (
        <div
          role="tablist"
          aria-label="Filter goals"
          className="flex p-1 rounded-[16px] glass-flat"
        >
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'all'}
            onClick={() => setFilter('all')}
            className={`flex-1 min-h-[44px] flex items-center justify-center type-footnote font-semibold rounded-[12px] transition-all select-none ${
              filter === 'all'
                ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[color-mix(in_oklab,var(--text-primary)_10%,transparent)]'
            }`}
          >
            All ({goals.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'active'}
            onClick={() => setFilter('active')}
            className={`flex-1 min-h-[44px] flex items-center justify-center type-footnote font-semibold rounded-[12px] transition-all select-none ${
              filter === 'active'
                ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[color-mix(in_oklab,var(--text-primary)_10%,transparent)]'
            }`}
          >
            Active ({activeGoals.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'achieved'}
            onClick={() => setFilter('achieved')}
            className={`flex-1 min-h-[44px] flex items-center justify-center type-footnote font-semibold rounded-[12px] transition-all select-none ${
              filter === 'achieved'
                ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[color-mix(in_oklab,var(--text-primary)_10%,transparent)]'
            }`}
          >
            Achieved ({achievedGoals.length})
          </button>
        </div>
      )}

      {/* Goal Cards List */}
      <div className="space-y-3">
        {loading ? (
          <div className="space-y-3">
            {[1, 2].map((i) => (
              <div
                key={i}
                className="w-full h-32 rounded-[24px] glass-flat animate-pulse"
              />
            ))}
          </div>
        ) : filteredGoals.length > 0 ? (
          filteredGoals.map((goal) => (
            <GoalCard
              key={goal.id}
              goal={goal}
              onEdit={handleOpenEdit}
              onDelete={handleDeleteGoal}
              onAddFunds={handleAddFunds}
            />
          ))
        ) : (
          <div className="p-6 rounded-[24px] glass-flat text-center space-y-2">
            <EmptyState
              title={
                filter === 'active'
                  ? 'No active goals'
                  : filter === 'achieved'
                  ? 'No completed goals yet'
                  : 'No savings goals'
              }
              description={
                filter === 'active'
                  ? 'Every goal is done.'
                  : filter === 'achieved'
                  ? 'Add money to a goal when you save some'
                  : 'Set financial targets (Emergency fund, Laptop, Trip) to track your progress.'
              }
              action={{
                label: 'New goal',
                onClick: handleOpenCreate,
              }}
            />
          </div>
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
