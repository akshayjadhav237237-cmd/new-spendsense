/**
 * GoalCard: one savings goal in two short rows.
 *  - Icon, name, "saved of target · days left", percent, ⋮ menu (Edit, Delete)
 *  - Thin progress bar with the next step ("Save ₹X/day · 30 days left"), and an Add button
 */

import React, { useState, useMemo } from 'react';
import { Plus, PencilSimple, Trash } from '@/ui/icons';
import { RowActionMenu } from '../../ui/RowActionMenu';
import { Button } from '../../ui/button';
import { Input } from '../../ui/Input';
import { BottomSheet } from '../../ui/BottomSheet';
import { CategoryIcon } from '../../ui/CategoryIcon';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { Money } from '../../ui/Money';
import { toast } from '../../ui/useToast';
import { formatINR, getActiveCurrencySymbol } from '../../core/format/currency';
import type { Goal } from '../../db';
import { GOAL_COLORS, type GoalColorKey } from './types';
import { logError } from '@/core/logging';

export interface GoalCardProps {
  goal: Goal;
  onEdit: (goal: Goal) => void;
  onDelete: (id: string) => Promise<void>;
  onAddFunds: (id: string, amount: number) => Promise<Goal>;
}

export const GoalCard: React.FC<GoalCardProps> = ({
  goal,
  onEdit,
  onDelete,
  onAddFunds,
}) => {
  const [isAddFundsOpen, setIsAddFundsOpen] = useState(false);
  const [fundsAmount, setFundsAmount] = useState('');
  const [isAddingFunds, setIsAddingFunds] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const rawColor = goal.color === 'indigo' ? 'neutral' : (goal.color as GoalColorKey);
  const colorKey: GoalColorKey = rawColor && rawColor in GOAL_COLORS ? rawColor : 'neutral';
  const colorConfig = GOAL_COLORS[colorKey];

  // Percentage & remaining
  const percentage = Math.min(
    100,
    Math.round((goal.current_amount / (goal.target_amount || 1)) * 100)
  );
  const remaining = Math.max(0, goal.target_amount - goal.current_amount);
  const isAchieved = goal.status === 'achieved' || percentage >= 100;

  // Deadline calculation
  const deadlineInfo = useMemo(() => {
    if (!goal.deadline) {
      return { text: 'No deadline', isUrgent: false, isOverdue: false, days: null };
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const deadline = new Date(goal.deadline);
    deadline.setHours(0, 0, 0, 0);

    const diffDays = Math.ceil(
      (deadline.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)
    );

    if (diffDays < 0) {
      return {
        text: `Overdue by ${Math.abs(diffDays)}d`,
        isUrgent: true,
        isOverdue: true,
        days: diffDays,
      };
    }
    if (diffDays === 0) {
      return { text: 'Due today', isUrgent: true, isOverdue: false, days: 0 };
    }
    if (diffDays === 1) {
      return { text: 'Due tomorrow', isUrgent: true, isOverdue: false, days: 1 };
    }
    if (diffDays <= 7) {
      return { text: `${diffDays} days left`, isUrgent: true, isOverdue: false, days: diffDays };
    }
    return { text: `${diffDays} days left`, isUrgent: false, isOverdue: false, days: diffDays };
  }, [goal.deadline]);

  // Per-day amount needed to finish by the deadline (counting today).
  const savePace = useMemo(() => {
    if (isAchieved || remaining <= 0 || deadlineInfo.days === null || deadlineInfo.days < 0) return null;
    const days = deadlineInfo.days;
    const inr = (n: number) => formatINR(n, { showDecimals: false });
    if (days === 0) return { text: `Save ${inr(Math.ceil(remaining))} today`, perDay: remaining };
    if (days === 1) return { text: `Save ${inr(Math.ceil(remaining))} by tomorrow`, perDay: remaining };
    const perDay = Math.ceil(remaining / days);
    return { text: `Save ${inr(perDay)}/day`, perDay };
  }, [isAchieved, remaining, deadlineInfo.days]);

  const handleAddFundsSubmit = async (amountToAdd: number) => {
    if (amountToAdd <= 0 || isNaN(amountToAdd)) {
      toast.error('Enter an amount');
      return;
    }

    try {
      setIsAddingFunds(true);
      const willAchieve = goal.current_amount + amountToAdd >= goal.target_amount;

      await onAddFunds(goal.id, amountToAdd);

      if (willAchieve) {
        toast.success(`Goal "${goal.name}" completed.`);
      } else {
        toast.success(`Added ${formatINR(amountToAdd, { showDecimals: false })} to "${goal.name}".`);
      }

      setIsAddFundsOpen(false);
      setFundsAmount('');
    } catch (err) {
      void logError('APP', err, { where: 'GoalCard.handleAddFundsSubmit' });
      toast.error(err instanceof Error ? err.message : "Couldn't add funds");
    } finally {
      setIsAddingFunds(false);
    }
  };

  const handleDeleteConfirm = async () => {
    try {
      setIsDeleting(true);
      await onDelete(goal.id);
      toast.success(`Goal "${goal.name}" deleted.`);
      setIsDeleteOpen(false);
    } catch (err) {
      void logError('APP', err, { where: 'GoalCard.handleDeleteConfirm' });
      toast.error("Couldn't delete goal");
    } finally {
      setIsDeleting(false);
    }
  };

  const inr = (n: number) => formatINR(n, { showDecimals: false });
  const menuItems = [
    { id: 'edit', label: 'Edit', icon: <PencilSimple size={16} weight="regular" />, onSelect: () => onEdit(goal) },
    {
      id: 'delete',
      label: 'Delete',
      destructive: true,
      icon: <Trash size={16} weight="regular" />,
      onSelect: () => setIsDeleteOpen(true),
    },
  ];

  // One plain line under the bar: what to do next, or how it stands.
  const nextStep = isAchieved
    ? { text: 'Goal reached', tone: 'text-[var(--semantic-success-fg)]' }
    : deadlineInfo.isOverdue
      ? { text: `Overdue by ${Math.abs(deadlineInfo.days ?? 0)} ${Math.abs(deadlineInfo.days ?? 0) === 1 ? 'day' : 'days'} · ${inr(remaining)} to go`, tone: 'text-[var(--semantic-expense-fg)]' }
      : savePace
        ? { text: (deadlineInfo.days ?? 0) > 1 ? `${savePace.text} · ${deadlineInfo.text}` : savePace.text, tone: 'text-[var(--text-primary)]' }
        : { text: `${inr(remaining)} to go`, tone: 'text-[var(--text-secondary)]' };

  return (
    <div className="glass-flat rounded-[22px] px-3 py-2.5 flex flex-col gap-2">
      {/* Row 1: icon, name, saved of target, percent, menu */}
      <div className="flex items-center gap-2.5">
        <div
          className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${colorConfig.badgeBg} ${colorConfig.textClass}`}
          aria-hidden="true"
        >
          <CategoryIcon category={goal.icon || 'Coins'} size={18} />
        </div>
        <div className="min-w-0 flex-1">
          <h4 className="type-subhead font-semibold text-[var(--text-primary)] truncate">{goal.name}</h4>
          <p className="type-caption text-[var(--text-tertiary)] truncate font-tabular">
            <Money amount={goal.current_amount} /> of <Money amount={goal.target_amount} />
          </p>
        </div>
        <span className="type-subhead font-bold font-tabular text-[var(--text-primary)] shrink-0">{percentage}%</span>
        <RowActionMenu items={menuItems} ariaLabel={`Actions for ${goal.name}`} />
      </div>

      {/* Row 2: bar, next step, add money */}
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <div
            role="progressbar"
            aria-valuenow={goal.current_amount}
            aria-valuemin={0}
            aria-valuemax={goal.target_amount}
            aria-label={`${goal.name}: ${percentage}% saved`}
            className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--accent-subtle)]"
          >
            <div
              style={{ width: `${percentage}%`, backgroundColor: colorConfig.hex }}
              className="h-full rounded-full transition-[width] duration-300 ease-out"
            />
          </div>
          <p className={`type-caption font-medium truncate font-tabular ${nextStep.tone}`}>
            {isAchieved
              ? 'Goal reached'
              : deadlineInfo.isOverdue ? (
                <>
                  Overdue by {Math.abs(deadlineInfo.days ?? 0)} {Math.abs(deadlineInfo.days ?? 0) === 1 ? 'day' : 'days'} · <Money amount={remaining} /> to go
                </>
              ) : savePace ? (
                <>
                  Save <Money amount={Math.ceil(deadlineInfo.days === 0 || deadlineInfo.days === 1 ? remaining : savePace.perDay)} />
                  {deadlineInfo.days === 0 ? ' today' : deadlineInfo.days === 1 ? ' by tomorrow' : '/day'}
                  {(deadlineInfo.days ?? 0) > 1 ? ` · ${deadlineInfo.text}` : ''}
                </>
              ) : (
                <>
                  <Money amount={remaining} /> to go
                </>
              )}
          </p>
        </div>
        {!isAchieved && (
          <button
            type="button"
            onClick={() => setIsAddFundsOpen(true)}
            aria-label={`Add money to ${goal.name}`}
            className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-full bg-[var(--accent)] px-3.5 type-footnote font-semibold text-[var(--accent-foreground)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 active:scale-95"
          >
            <Plus size={14} weight="bold" />
            Add
          </button>
        )}
      </div>

      {/* Add Funds Quick BottomSheet */}
      <BottomSheet
        isOpen={isAddFundsOpen}
        onClose={() => {
          setIsAddFundsOpen(false);
          setFundsAmount('');
        }}
        title={`Add funds to ${goal.name}`}
        description={`Current saved: ${formatINR(goal.current_amount, { showDecimals: false })} of ${formatINR(goal.target_amount, { showDecimals: false })}`}
      >
        <div className="p-4 space-y-4 pb-8">
          {/* Quick preset chips - 44px min touch targets, concentric control radii 12px */}
          <div>
            <label className="block type-caption font-medium text-[var(--text-secondary)] mb-2">
              Amount
            </label>
            <div className="grid grid-cols-4 gap-2">
              {[500, 1000, 2000, 5000].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setFundsAmount(String(preset))}
                  className="min-h-[44px] px-2 rounded-[12px] glass-flat type-footnote font-semibold font-tabular text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-all"
                >
                  +{formatINR(preset, { compact: true, showDecimals: false })}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block type-caption font-medium text-[var(--text-secondary)] mb-1.5">
              Custom amount ({getActiveCurrencySymbol()})
            </label>
            <Input
              type="number"
              min="1"
              step="1"
              placeholder="e.g. 1500"
              value={fundsAmount}
              onChange={(e) => setFundsAmount(e.target.value)}
              className="type-title !font-bold font-tabular rounded-[12px]"
              autoFocus
            />
          </div>

          <div className="flex gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setIsAddFundsOpen(false);
                setFundsAmount('');
              }}
              className="flex-1 min-h-[48px] rounded-[12px] type-footnote font-semibold"
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={isAddingFunds || !fundsAmount || Number(fundsAmount) <= 0}
              onClick={() => handleAddFundsSubmit(Number(fundsAmount))}
              className="flex-1 min-h-[48px] rounded-[12px] type-footnote font-semibold"
            >
              {isAddingFunds ? 'Adding...' : 'Add money'}
            </Button>
          </div>
        </div>
      </BottomSheet>

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        isOpen={isDeleteOpen}
        onClose={() => setIsDeleteOpen(false)}
        onConfirm={handleDeleteConfirm}
        title={`Delete goal "${goal.name}"?`}
        description="Your expenses won't be affected."
        confirmText={isDeleting ? 'Deleting...' : 'Delete goal'}
        cancelText="Keep goal"
        isDestructive={true}
      />
    </div>
  );
};
