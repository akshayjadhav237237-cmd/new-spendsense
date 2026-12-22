/**
 * SpendSense v2.2.0 - GoalFormSheet (Design Reset)
 * 
 * BottomSheet form for creating and editing financial savings goals:
 *  - Title
 *  - Target amount (₹)
 *  - Current amount (₹)
 *  - 12 emoji options (Goal emoji picker is the only place emoji is permitted)
 *  - Deadline date picker
 *  - 6 color swatches (pure token-driven)
 *  - Phosphor icons, concentric control radii (12px), liquid glass styling
 */

import { getActiveCurrencySymbol } from '@/core/format/currency';
import React, { useRef, useState, useEffect } from 'react';
import { Calendar, Check, X } from '@/ui/icons';
import { BottomSheet } from '../../ui/BottomSheet';
import { Button } from '../../ui/button';
import { CategoryIcon } from '../../ui/CategoryIcon';
import { Input } from '../../ui/Input';
import type { Goal } from '../../db';
import {
  GOAL_EMOJIS,
  GOAL_COLOR_KEYS,
  GOAL_COLORS,
  type GoalColorKey,
  type GoalEmoji,
} from './types';
import { logError } from '@/core/logging';

export interface GoalFormData {
  name: string;
  target_amount: number;
  current_amount: number;
  icon: string;
  color: string;
  deadline: number | null;
}

export interface GoalFormSheetProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: GoalFormData) => Promise<void>;
  initialGoal?: Goal | null;
}

export const GoalFormSheet: React.FC<GoalFormSheetProps> = ({
  isOpen,
  onClose,
  onSubmit,
  initialGoal,
}) => {
  const isEditing = Boolean(initialGoal);

  const [name, setName] = useState('');
  const [targetAmount, setTargetAmount] = useState('');
  const [currentAmount, setCurrentAmount] = useState('');
  const [icon, setIcon] = useState<GoalEmoji>('Coins');
  const [color, setColor] = useState<GoalColorKey>('neutral');
  const [deadlineStr, setDeadlineStr] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const savingRef = useRef(false);
  const [errors, setErrors] = useState<{ name?: string; targetAmount?: string }>({});

  // Reset or pre-fill form when sheet opens or initialGoal changes
  useEffect(() => {
    if (isOpen) {
      if (initialGoal) {
        setName(initialGoal.name);
        setTargetAmount(String(initialGoal.target_amount));
        setCurrentAmount(String(initialGoal.current_amount));
        setIcon((initialGoal.icon as GoalEmoji) || 'Coins');
        const normalized = initialGoal.color === 'indigo' ? 'neutral' : (initialGoal.color as GoalColorKey);
        setColor(normalized && normalized in GOAL_COLORS ? normalized : 'neutral');
        if (initialGoal.deadline) {
          const d = new Date(initialGoal.deadline);
          const yyyy = d.getFullYear();
          const mm = String(d.getMonth() + 1).padStart(2, '0');
          const dd = String(d.getDate()).padStart(2, '0');
          setDeadlineStr(`${yyyy}-${mm}-${dd}`);
        } else {
          setDeadlineStr('');
        }
      } else {
        setName('');
        setTargetAmount('');
        setCurrentAmount('0');
        setIcon('Coins');
        setColor('neutral');
        setDeadlineStr('');
      }
      setErrors({});
      setIsSubmitting(false);
      savingRef.current = false;
    }
  }, [isOpen, initialGoal]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const newErrors: { name?: string; targetAmount?: string } = {};

    if (!name.trim()) {
      newErrors.name = 'Please enter a goal title';
    }

    const numTarget = Number(targetAmount);
    if (!targetAmount || isNaN(numTarget) || numTarget <= 0) {
      newErrors.targetAmount = 'Please enter a target amount greater than 0';
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    const numCurrent = Math.max(0, Number(currentAmount) || 0);

    let deadlineTs: number | null = null;
    if (deadlineStr) {
      const parts = deadlineStr.split('-');
      if (parts.length === 3) {
        const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 23, 59, 59);
        deadlineTs = d.getTime();
      }
    }

    // Stays set after a save, so a second tap while the sheet closes adds nothing.
    if (savingRef.current) return;
    savingRef.current = true;
    try {
      setIsSubmitting(true);
      await onSubmit({
        name: name.trim(),
        target_amount: numTarget,
        current_amount: numCurrent,
        icon,
        color,
        deadline: deadlineTs,
      });
      onClose();
    } catch (err) {
      savingRef.current = false;
      void logError('APP', err, { where: 'GoalFormSheet.handleSubmit' });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={isEditing ? 'Edit goal' : 'New goal'}
      description="Save up for something."
      maxHeight="92vh"
    >
      <form onSubmit={handleSubmit} className="p-4 space-y-4 pb-8">
        {/* Goal Title */}
        <div>
          <label htmlFor="goal-title" className="block type-caption font-medium text-[var(--text-secondary)] mb-1.5">
            Goal title *
          </label>
          <Input
            id="goal-title"
            placeholder="e.g. New phone, Goa trip"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (errors.name) setErrors((prev) => ({ ...prev, name: undefined }));
            }}
            error={errors.name}
            className="rounded-[12px]"
            autoFocus={!isEditing}
          />
        </div>

        {/* Target & Current Amounts */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="goal-target" className="block type-caption font-medium text-[var(--text-secondary)] mb-1.5">
              Target amount ({getActiveCurrencySymbol()}) *
            </label>
            <Input
              id="goal-target"
              type="number"
              min="0"
              step="any"
              placeholder="e.g. 50000"
              value={targetAmount}
              onChange={(e) => {
                setTargetAmount(e.target.value);
                if (errors.targetAmount) setErrors((prev) => ({ ...prev, targetAmount: undefined }));
              }}
              error={errors.targetAmount}
              className="font-tabular rounded-[12px]"
            />
          </div>

          <div>
            <label htmlFor="goal-saved" className="block type-caption font-medium text-[var(--text-secondary)] mb-1.5">
              Saved so far ({getActiveCurrencySymbol()})
            </label>
            <Input
              id="goal-saved"
              type="number"
              min="0"
              step="any"
              placeholder="0"
              value={currentAmount}
              onChange={(e) => setCurrentAmount(e.target.value)}
              className="font-tabular rounded-[12px]"
            />
          </div>
        </div>

        {/* 12 Icon Options */}
        <div>
          <label className="block type-caption font-medium text-[var(--text-secondary)] mb-1.5">
            Icon
          </label>
          <div className="grid grid-cols-6 gap-2 p-2 rounded-[16px] glass-flat">
            {GOAL_EMOJIS.map((emoji) => {
              const isSelected = icon === emoji;
              return (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => setIcon(emoji)}
                  className={`h-11 min-w-[44px] rounded-[12px] flex items-center justify-center transition-colors ${
                    isSelected
                      ? 'bg-[color-mix(in_oklab,var(--accent)_20%,transparent)] ring-2 ring-[var(--accent)]'
                      : 'hover:bg-[color-mix(in_oklab,var(--text-primary)_10%,transparent)]'
                  }`}
                  aria-label={`Select icon ${emoji}`}
                  aria-pressed={isSelected}
                >
                  <CategoryIcon category={emoji} size={20} />
                </button>
              );
            })}
          </div>
        </div>

        {/* 6 Color Swatches */}
        <div>
          <label className="block type-caption font-medium text-[var(--text-secondary)] mb-1.5">
            Colour
          </label>
          <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-[16px] glass-flat">
            {GOAL_COLOR_KEYS.map((cKey) => {
              const isSelected = color === cKey;
              const swatch = GOAL_COLORS[cKey];
              return (
                <button
                  key={cKey}
                  type="button"
                  onClick={() => setColor(cKey)}
                  className={`w-11 h-11 min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center transition-all ${swatch.bgClass} ${
                    isSelected
                      ? 'ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-base)] shadow-sm'
                      : 'opacity-85 hover:opacity-100'
                  }`}
                  title={swatch.name}
                  aria-label={`Select ${swatch.name} colour`}
                  aria-pressed={isSelected}
                >
                  {isSelected && <Check size={16} weight="bold" className="text-[var(--accent-foreground)]" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Deadline Date Picker */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="goal-deadline" className="type-caption font-medium text-[var(--text-secondary)] flex items-center gap-1.5">
              <Calendar size={14} weight="regular" />
              <span>Target deadline (optional)</span>
            </label>
            {deadlineStr && (
              <button
                type="button"
                onClick={() => setDeadlineStr('')}
                className="type-caption text-[var(--text-secondary)] hover:text-[var(--semantic-expense-fg)] flex items-center gap-1 min-h-[44px] min-w-[44px] px-2"
              >
                <X size={12} weight="bold" />
                Clear
              </button>
            )}
          </div>
          <input
            id="goal-deadline"
            type="date"
            value={deadlineStr}
            onChange={(e) => setDeadlineStr(e.target.value)}
            className="w-full min-h-[44px] h-11 px-3 py-2 type-footnote rounded-[12px] glass-flat text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] focus:border-transparent transition-all"
          />
        </div>

        {/* Action Buttons */}
        <div className="pt-2 flex items-center gap-3">
          <Button
            type="button"
            variant="ghost"
            onClick={onClose}
            className="flex-1 min-h-[48px] rounded-[12px] type-footnote font-semibold"
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            className="flex-1 min-h-[48px] rounded-[12px] type-footnote font-semibold"
            isLoading={isSubmitting}
          >
            {isEditing ? 'Save' : 'Create goal'}
          </Button>
        </div>
      </form>
    </BottomSheet>
  );
};
