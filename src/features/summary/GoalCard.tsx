/**
 * SpendSense v2.2.0 - GoalCard (Design Reset)
 * 
 * Financial Goal Card styled with:
 *  - Liquid glass surface with specular rim & inner highlight
 *  - Progress bar with specular highlight
 *  - Distinct days left badge
 *  - Confetti on reaching target
 *  - 44px min touch targets, 52px button row height, concentric radii (24px card, 16px inner, 12px control)
 *  - Phosphor icons, strict token colors only, .font-tabular currency figures
 */

import React, { useState, useMemo } from 'react';
import {
  Calendar,
  Clock,
  Plus,
  PencilSimple,
  Trash,
  CheckCircle,
} from '@/ui/icons';
import { Button } from '../../ui/button';
import { Input } from '../../ui/Input';
import { BottomSheet } from '../../ui/BottomSheet';
import { CategoryIcon } from '../../ui/CategoryIcon';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { toast } from '../../ui/useToast';
import { formatINR } from '../../core/format/currency';
import type { Goal } from '../../db';
import { GOAL_COLORS, type GoalColorKey } from './types';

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

  const colorKey = (goal.color as GoalColorKey) || 'indigo';
  const colorConfig = GOAL_COLORS[colorKey] || GOAL_COLORS.indigo;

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
    const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
    if (days <= 1) return { label: days === 0 ? 'Save today to finish' : 'Save by tomorrow', amount: inr(Math.ceil(remaining)) };
    const perDay = Math.ceil(remaining / days);
    const perWeek = days >= 14 ? ` · ${inr(Math.ceil(remaining / (days / 7)))}/week` : '';
    return { label: 'To make it in time, save', amount: `${inr(perDay)}/day${perWeek}` };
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
      console.error('[GoalCard] Failed to add funds:', err);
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
      console.error('[GoalCard] Failed to delete goal:', err);
      toast.error("Couldn't delete goal");
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="glass-card rounded-[24px] p-4 space-y-3.5 group shadow-sm">
      {/* Top Row: Icon, Title, Days Left Tag, Action Buttons */}
      <div className="flex items-start justify-between gap-3 relative z-10">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-11 h-11 rounded-[16px] flex items-center justify-center shrink-0 ${colorConfig.badgeBg} border ${colorConfig.borderClass}`}
          >
            <CategoryIcon category={goal.icon || 'Coins'} size={20} />
          </div>

          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h4 className="type-headline font-bold text-[var(--text-primary)] truncate">
                {goal.name}
              </h4>
              {isAchieved && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[12px] bg-accent/10 border border-accent/20 text-accent type-caption font-medium">
                  <CheckCircle size={12} weight="regular" />
                  Completed
                </span>
              )}
            </div>

            {/* Days Left Tag */}
            <div className="flex items-center">
              {isAchieved ? (
                <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[12px] bg-accent/10 border border-accent/20 text-accent type-caption font-medium">
                  <CheckCircle size={12} weight="regular" />
                  <span>Target met</span>
                </div>
              ) : deadlineInfo.isOverdue ? (
                <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[12px] bg-[var(--semantic-expense-subtle)] border border-[var(--semantic-expense-border)] text-[var(--semantic-expense-fg)] type-caption font-medium">
                  <Clock size={12} weight="regular" />
                  <span>{deadlineInfo.text}</span>
                </div>
              ) : deadlineInfo.isUrgent ? (
                <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[12px] bg-[color-mix(in_oklab,var(--accent)_10%,transparent)] border border-[color:color-mix(in_oklab,var(--accent)_20%,transparent)] text-[var(--accent)] type-caption font-medium">
                  <Clock size={12} weight="regular" />
                  <span>{deadlineInfo.text}</span>
                </div>
              ) : goal.deadline ? (
                <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[12px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] type-caption font-medium">
                  <Calendar size={12} weight="regular" />
                  <span>{deadlineInfo.text}</span>
                </div>
              ) : (
                <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[12px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] type-caption font-medium">
                  <span>No deadline</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Action icons: Edit & Delete - 44px min touch targets, concentric control radius 12px */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onEdit(goal)}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[color-mix(in_oklab,var(--text-primary)_10%,transparent)] transition-colors"
            title={`Edit ${goal.name}`}
            aria-label={`Edit ${goal.name}`}
          >
            <PencilSimple size={16} weight="regular" />
          </button>
          <button
            type="button"
            onClick={() => setIsDeleteOpen(true)}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-[12px] text-[var(--text-secondary)] hover:text-[var(--semantic-expense-fg)] hover:bg-[var(--semantic-expense-subtle)] transition-colors"
            title={`Delete ${goal.name}`}
            aria-label={`Delete ${goal.name}`}
          >
            <Trash size={16} weight="regular" />
          </button>
        </div>
      </div>

      {/* Progress Bar Section with Specular Highlight */}
      <div className="space-y-1.5 relative z-10">
        <div className="flex items-baseline justify-between type-caption">
          <span className="type-caption text-[var(--text-secondary)]">
            <strong className="text-[var(--text-primary)] !font-bold font-tabular type-footnote">
              {formatINR(goal.current_amount, { showDecimals: false })}
            </strong>{' '}
            / {formatINR(goal.target_amount, { showDecimals: false })}
          </span>
          <span className="type-headline font-bold font-tabular tracking-tight text-[var(--text-primary)]">
            {percentage}%
          </span>
        </div>

        {/* Progress Bar Track */}
        <div
          role="progressbar"
          aria-valuenow={goal.current_amount}
          aria-valuemin={0}
          aria-valuemax={goal.target_amount}
          aria-label={`${goal.name} savings progress (${percentage}%)`}
          className="relative w-full h-3 rounded-full bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] p-0.5 border border-[var(--border-subtle)] shadow-inner overflow-hidden"
        >
          {/* Flat Progress Fill Bar */}
          <div
            style={{
              width: `${percentage}%`,
              backgroundColor: colorConfig.hex,
            }}
            className="relative h-full rounded-full transition-all duration-150 ease-out overflow-hidden"
          />
        </div>

        {/* Subtext info */}
        <div className="flex items-center justify-between type-caption text-[var(--text-secondary)] pt-0.5">
          <span className="font-medium">
            {isAchieved
              ? 'Done'
              : `₹${remaining.toLocaleString('en-IN')} remaining`}
          </span>
          {percentage < 100 && (
            <span className="type-caption font-semibold font-tabular text-[var(--text-secondary)]">
              {Math.round(100 - percentage)}% left
            </span>
          )}
        </div>

        {/* How much to put aside to make the deadline */}
        {savePace && (
          <div className="mt-2 flex items-center justify-between gap-2 rounded-[14px] bg-[var(--accent-subtle)] px-3 py-2">
            <span className="type-caption text-[var(--text-secondary)]">{savePace.label}</span>
            <span className="type-footnote font-semibold font-tabular text-[var(--text-primary)] whitespace-nowrap">
              {savePace.amount}
            </span>
          </div>
        )}
      </div>

      {/* Action Buttons: Add Funds or Celebrate - 52px row height */}
      <div className="pt-1 relative z-10">
        {!isAchieved ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setIsAddFundsOpen(true)}
            className="w-full min-h-[52px] flex items-center justify-center gap-1.5 type-footnote font-semibold rounded-[12px] glass-flat hover:bg-[color-mix(in_oklab,var(--text-primary)_10%,transparent)] transition-all shadow-xs"
          >
            <Plus size={16} weight="bold" />
            <span>Add funds</span>
          </Button>
        ) : (
          <div className="min-h-[44px] px-3 rounded-[12px] bg-accent/10 border border-accent/20 text-accent type-footnote font-semibold flex items-center justify-center gap-1.5">
            <CheckCircle size={16} weight="regular" />
            <span>Target met</span>
          </div>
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
                  className="min-h-[44px] px-2 rounded-[12px] glass-flat type-footnote font-semibold font-tabular text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-all shadow-xs"
                >
                  +{formatINR(preset, { compact: true, showDecimals: false })}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block type-caption font-medium text-[var(--text-secondary)] mb-1.5">
              Custom amount (₹)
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
