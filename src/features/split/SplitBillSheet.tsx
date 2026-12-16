/**
 * SpendSense v2 - SplitBillSheet Component
 * BottomSheet triggered from an expense row ("Split with friends").
 *
 * Features:
 * - Liquid Glass look with design tokens & Phosphor icons.
 * - Participant selector chips with inline "+ Add Friend" option.
 * - Mode tabs: Equal, Custom amounts, Percentage, By Shares.
 * - Live share preview table showing individual breakdown.
 * - Real-time sum validation with remaining discrepancy pill.
 * - Confirm Split button.
 * - Edit / Undo split with safe guard blocking deletion if payments exist.
 */

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Users,
  Check,
  WarningCircle,
  Percent,
  Coins,
  Scales,
  UserPlus,
  ArrowCounterClockwise,
} from '@/ui/icons';
import { BottomSheet } from '../../ui/BottomSheet';
import { Input } from '../../ui/Input';
import { Button } from '../../ui/button';
import { Pill } from '../../ui/Pill';
import { Avatar } from '../../ui/Avatar';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { toast } from '../../ui/useToast';
import { formatINR } from '../../core/format';
import { borrowersRepo } from '../../db/repositories/borrowers';
import {
  calculateSplit,
  executeSplit,
  undoSplit,
  getSplitByExpenseId,
  canUndoSplit,
} from './splitEngine';
import {
  USER_BORROWER_ID,
  type SplitMode,
  type SplitParticipantInput,
  type SplitDetails,
} from './types';
import type { ExpenseWithDetails, Borrower } from '../../db/types';

export interface SplitBillSheetProps {
  isOpen: boolean;
  onClose: () => void;
  expense: ExpenseWithDetails | null;
  onSuccess?: () => void;
}

const MODES: { id: SplitMode; label: string; icon: any }[] = [
  { id: 'equal', label: 'Equal', icon: Scales },
  { id: 'custom', label: 'Custom', icon: Coins },
  { id: 'percentage', label: 'Pct', icon: Percent },
  { id: 'shares', label: 'Shares', icon: Users },
];

export const SplitBillSheet: React.FC<SplitBillSheetProps> = ({
  isOpen,
  onClose,
  expense,
  onSuccess,
}) => {
  const expenseTotal = expense ? Number(expense.amount) || 0 : 0;

  // Master borrower list
  const [allBorrowers, setAllBorrowers] = useState<Borrower[]>([]);
  // Selected friend borrower IDs
  const [selectedFriendIds, setSelectedFriendIds] = useState<string[]>([]);
  // Active mode
  const [mode, setMode] = useState<SplitMode>('equal');

  // Per-participant custom/percentage/shares values (keyed by borrowerId)
  const [customAmounts, setCustomAmounts] = useState<Record<string, string>>({});
  const [percentages, setPercentages] = useState<Record<string, string>>({});
  const [sharesWeights, setSharesWeights] = useState<Record<string, string>>({});

  // Inline "Add Friend" form state
  const [isAddingFriend, setIsAddingFriend] = useState<boolean>(false);
  const [newFriendName, setNewFriendName] = useState<string>('');
  const [newFriendPhone, setNewFriendPhone] = useState<string>('');
  const [isSavingFriend, setIsSavingFriend] = useState<boolean>(false);

  // Existing split state for Edit/Undo
  const [existingSplit, setExistingSplit] = useState<SplitDetails | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Undo confirmation dialog
  const [showUndoConfirm, setShowUndoConfirm] = useState<boolean>(false);
  const [isUndoing, setIsUndoing] = useState<boolean>(false);

  // Blocked undo alert modal
  const [blockedUndoMessage, setBlockedUndoMessage] = useState<string | null>(null);

  // Load borrowers and existing split details when sheet opens
  useEffect(() => {
    if (!isOpen || !expense) {
      setIsAddingFriend(false);
      setNewFriendName('');
      setNewFriendPhone('');
      setExistingSplit(null);
      return;
    }

    let isMounted = true;

    async function loadInitialData() {
      try {
        const [borrowers, split] = await Promise.all([
          borrowersRepo.getAll(),
          getSplitByExpenseId(expense!.id),
        ]);

        if (!isMounted) return;

        setAllBorrowers(borrowers);
        setExistingSplit(split);

        if (split && split.shares.length > 0) {
          // Pre-populate existing split configuration
          setMode(split.mode);
          const friendShares = split.friendShares;
          setSelectedFriendIds(friendShares.map((s) => s.borrower_id));

          const initialCustom: Record<string, string> = {};
          const initialPct: Record<string, string> = {};
          const initialShares: Record<string, string> = {};

          split.shares.forEach((s) => {
            initialCustom[s.borrower_id] = s.share.toString();
            if (split.total > 0) {
              const pct = ((s.share / split.total) * 100).toFixed(1);
              initialPct[s.borrower_id] = pct;
            }
            initialShares[s.borrower_id] = '1';
          });

          setCustomAmounts(initialCustom);
          setPercentages(initialPct);
          setSharesWeights(initialShares);
        } else {
          // Default clean state
          setMode('equal');
          setSelectedFriendIds([]);
          setCustomAmounts({});
          setPercentages({});
          setSharesWeights({});
        }
      } catch (err) {
        console.error('[SplitBillSheet] Error loading initial data:', err);
      }
    }

    loadInitialData();

    return () => {
      isMounted = false;
    };
  }, [isOpen, expense]);

  // Construct participant inputs
  const participantInputs: SplitParticipantInput[] = useMemo(() => {
    const list: SplitParticipantInput[] = [
      {
        borrowerId: USER_BORROWER_ID,
        name: 'You (Payer)',
        isPayer: true,
        customAmount:
          customAmounts[USER_BORROWER_ID] !== undefined
            ? parseFloat(customAmounts[USER_BORROWER_ID])
            : undefined,
        percentage:
          percentages[USER_BORROWER_ID] !== undefined
            ? parseFloat(percentages[USER_BORROWER_ID])
            : undefined,
        shares:
          sharesWeights[USER_BORROWER_ID] !== undefined
            ? parseFloat(sharesWeights[USER_BORROWER_ID])
            : 1,
      },
    ];

    selectedFriendIds.forEach((friendId) => {
      const borrower = allBorrowers.find((b) => b.id === friendId);
      list.push({
        borrowerId: friendId,
        name: borrower ? borrower.name : 'Friend',
        phone: borrower?.phone,
        isPayer: false,
        customAmount:
          customAmounts[friendId] !== undefined
            ? parseFloat(customAmounts[friendId])
            : undefined,
        percentage:
          percentages[friendId] !== undefined
            ? parseFloat(percentages[friendId])
            : undefined,
        shares:
          sharesWeights[friendId] !== undefined
            ? parseFloat(sharesWeights[friendId])
            : 1,
      });
    });

    return list;
  }, [allBorrowers, selectedFriendIds, customAmounts, percentages, sharesWeights]);

  // Live calculation result
  const calculation = useMemo(() => {
    return calculateSplit(expenseTotal, mode, participantInputs);
  }, [expenseTotal, mode, participantInputs]);

  // Toggle friend selection
  const handleToggleFriend = useCallback((friendId: string) => {
    setSelectedFriendIds((prev) => {
      if (prev.includes(friendId)) {
        return prev.filter((id) => id !== friendId);
      }
      return [...prev, friendId];
    });
  }, []);

  // Save new friend dynamically
  const handleCreateFriend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newFriendName.trim();
    if (!trimmedName) return;

    try {
      setIsSavingFriend(true);
      const created = await borrowersRepo.create({
        name: trimmedName,
        phone: newFriendPhone.trim() || undefined,
      });

      setAllBorrowers((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      // Auto-select the newly added friend
      setSelectedFriendIds((prev) => [...prev, created.id]);
      setNewFriendName('');
      setNewFriendPhone('');
      setIsAddingFriend(false);
      toast.success(`Added ${created.name}`);
    } catch (err) {
      console.error('[SplitBillSheet] Failed to create friend:', err);
      toast.error('Failed to add friend');
    } finally {
      setIsSavingFriend(false);
    }
  };

  // Confirm Split submission
  const handleConfirmSplit = async () => {
    if (!expense || !calculation.isValid || selectedFriendIds.length === 0) {
      return;
    }

    try {
      setIsSubmitting(true);
      await executeSplit({
        expenseId: expense.id,
        total: expenseTotal,
        mode,
        participants: participantInputs,
        note: `Split for ${expense.note || expense.category_name || 'Expense'}`,
      });

      toast.success(
        existingSplit
          ? 'Split updated'
          : `Split ${formatINR(expenseTotal)} with ${selectedFriendIds.length} friends`
      );

      onSuccess?.();
      onClose();
    } catch (err: any) {
      console.error('[SplitBillSheet] Execution error:', err);
      toast.error(err.message || 'Failed to split expense');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Undo Split initiation
  const handleTriggerUndo = async () => {
    if (!expense) return;

    try {
      const check = await canUndoSplit(expense.id);
      if (!check.canUndo) {
        setBlockedUndoMessage(
          check.message ||
            'Payments have already been recorded against linked loans. Please settle or delete those payments first.'
        );
        return;
      }
      setShowUndoConfirm(true);
    } catch (err: any) {
      toast.error(err.message || 'Unable to verify split status');
    }
  };

  // Execute safe undo
  const handleConfirmUndo = async () => {
    if (!expense) return;

    try {
      setIsUndoing(true);
      await undoSplit(expense.id);
      toast.success('Split removed');
      setShowUndoConfirm(false);
      onSuccess?.();
      onClose();
    } catch (err: any) {
      console.error('[SplitBillSheet] Undo error:', err);
      toast.error(err.message || 'Failed to undo split');
    } finally {
      setIsUndoing(false);
    }
  };

  if (!expense) return null;

  const friendsCount = selectedFriendIds.length;
  const totalParticipants = friendsCount + 1; // You + friends

  return (
    <>
      <BottomSheet
        isOpen={isOpen}
        onClose={onClose}
        maxHeight="92vh"
        title={
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[var(--accent-subtle)] text-[var(--accent)] flex items-center justify-center shrink-0 border border-[var(--border-hairline)]">
              <Users size={16} weight="regular" />
            </div>
            <div>
              <h2 className="type-headline font-bold text-[var(--text-primary)] leading-tight">
                {existingSplit ? 'Edit Split' : 'Split Bill'}
              </h2>
              <p className="type-caption text-[var(--text-secondary)] truncate">
                {expense.note?.trim() ? expense.note : expense.category_name || 'Expense'} •{' '}
                <span className="font-semibold text-[var(--text-primary)] font-tabular">{formatINR(expenseTotal)}</span>
              </p>
            </div>
          </div>
        }
        footer={
          <div className="w-full flex flex-col gap-2 pt-2 pb-safe">
            {/* Real-time sum validation pill */}
            <div className="flex items-center justify-between px-1 type-footnote">
              <span className="text-[var(--text-secondary)]">
                Allocated: <strong className="text-[var(--text-primary)] font-tabular">{formatINR(calculation.sum)}</strong>{' '}
                of <span className="font-tabular">{formatINR(expenseTotal)}</span>
              </span>

              {calculation.discrepancy === 0 ? (
                <Pill variant="success" dot size="sm" className="font-tabular">
                  ₹0 remaining
                </Pill>
              ) : calculation.discrepancy > 0 ? (
                <Pill variant="warning" dot size="sm" className="font-tabular">
                  {formatINR(calculation.discrepancy)} remaining
                </Pill>
              ) : (
                <Pill variant="danger" dot size="sm" className="font-tabular">
                  {formatINR(Math.abs(calculation.discrepancy))} over
                </Pill>
              )}
            </div>

            {/* Action buttons */}
            <div className="flex items-center gap-2">
              {existingSplit && (
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  onClick={handleTriggerUndo}
                  className="min-h-[44px] rounded-xl text-[var(--semantic-expense)] hover:bg-[var(--semantic-expense-subtle)] border-[var(--semantic-expense)]/30"
                  aria-label="Undo Split"
                  title="Remove split and linked friend loans"
                >
                  <ArrowCounterClockwise size={16} weight="bold" />
                </Button>
              )}

              <Button
                type="button"
                variant="primary"
                size="md"
                fullWidth
                isLoading={isSubmitting}
                disabled={!calculation.isValid || friendsCount === 0 || isSubmitting}
                onClick={handleConfirmSplit}
                className="min-h-[44px] rounded-xl font-semibold type-body"
              >
                {existingSplit
                  ? 'Update Split'
                  : friendsCount === 0
                  ? 'Select friends'
                  : `Confirm (${formatINR(expenseTotal)})`}
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-4 pb-4">
          {/* Section 1: Participant Selector Chips */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="type-caption font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Participants ({totalParticipants})
              </label>
              {!isAddingFriend && (
                <button
                  type="button"
                  onClick={() => setIsAddingFriend(true)}
                  className="inline-flex items-center gap-1 type-footnote font-semibold text-[var(--accent)] hover:underline min-h-[44px] px-2"
                >
                  <UserPlus size={14} weight="regular" />
                  <span>Add Friend</span>
                </button>
              )}
            </div>

            {/* Inline Add Friend Form */}
            {isAddingFriend && (
              <form
                onSubmit={handleCreateFriend}
                className="p-3 bg-[var(--bg-glass-card)] border border-[var(--border-hairline)] rounded-2xl space-y-2.5 animate-in fade-in slide-in-from-top-1"
              >
                <div className="flex items-center justify-between">
                  <span className="type-footnote font-semibold text-[var(--text-primary)]">Add Friend</span>
                  <button
                    type="button"
                    onClick={() => setIsAddingFriend(false)}
                    className="min-h-[44px] px-2 type-caption text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    Cancel
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Input
                    placeholder="Friend's Name *"
                    value={newFriendName}
                    onChange={(e) => setNewFriendName(e.target.value)}
                    required
                    autoFocus
                  />
                  <Input
                    placeholder="Phone (optional)"
                    type="tel"
                    value={newFriendPhone}
                    onChange={(e) => setNewFriendPhone(e.target.value)}
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <Button
                    type="submit"
                    size="sm"
                    variant="primary"
                    isLoading={isSavingFriend}
                    disabled={!newFriendName.trim() || isSavingFriend}
                    className="min-h-[44px] rounded-xl"
                  >
                    Save & Add
                  </Button>
                </div>
              </form>
            )}

            {/* Chips Container */}
            <div className="flex flex-wrap items-center gap-2 max-h-36 overflow-y-auto py-1">
              {/* You (Payer) Chip - Always selected */}
              <div
                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[44px] rounded-full type-footnote font-semibold select-none border bg-[var(--accent)] text-[var(--accent-foreground)] border-[var(--accent)] shadow-sm"
                aria-label="You (Payer)"
              >
                <Check size={14} weight="bold" />
                <span>You (Payer)</span>
              </div>

              {/* Friend Chips */}
              {allBorrowers.map((borrower) => {
                const isSelected = selectedFriendIds.includes(borrower.id);
                return (
                  <button
                    key={borrower.id}
                    type="button"
                    role="checkbox"
                    aria-checked={isSelected}
                    onClick={() => handleToggleFriend(borrower.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[44px] rounded-full type-footnote font-medium transition-all select-none border active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                      isSelected
                        ? 'bg-[var(--accent-subtle)] text-[var(--accent)] border-[var(--accent)]/30 font-semibold'
                        : 'bg-[var(--bg-glass-card)] text-[var(--text-primary)] border-[var(--border-hairline)] hover:bg-[var(--bg-glass-elevated)]'
                    }`}
                  >
                    <div
                      className={`w-3.5 h-3.5 rounded-full flex items-center justify-center text-[12px] border ${
                        isSelected
                          ? 'bg-[var(--accent)] text-[var(--accent-foreground)] border-[var(--accent)]'
                          : 'border-[var(--text-tertiary)]'
                      }`}
                    >
                      {isSelected && <Check size={10} weight="bold" />}
                    </div>
                    <span>{borrower.name}</span>
                  </button>
                );
              })}
            </div>

            {friendsCount === 0 && (
              <p className="type-caption text-[var(--semantic-warning)] font-medium flex items-center gap-1">
                <WarningCircle size={14} weight="fill" className="shrink-0" />
                Select at least one friend above to split this bill.
              </p>
            )}
          </div>

          {/* Section 2: Mode Tabs */}
          <div className="space-y-1.5">
            <label className="type-caption font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Split Mode
            </label>
            <div className="grid grid-cols-2 min-[340px]:grid-cols-4 gap-2 p-1.5 bg-[var(--bg-glass-card)] rounded-2xl border border-[var(--border-hairline)]">
              {MODES.map((m) => {
                const IconComponent = m.icon;
                const isActive = mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMode(m.id)}
                    className={`flex items-center justify-center gap-1.5 min-h-[44px] rounded-xl type-footnote font-semibold transition-all select-none ${
                      isActive
                        ? 'bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] shadow-xs border border-[var(--border-hairline)] font-bold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <IconComponent size={14} weight={isActive ? 'fill' : 'regular'} />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Section 3: Live Share Breakdown Table */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="type-caption font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Breakdown ({totalParticipants} shares)
              </label>
              {calculation.payerShare.remainderPaise ? (
                <span className="type-caption text-[var(--accent)] font-medium font-tabular">
                  +{formatINR(calculation.payerShare.remainderPaise / 100)} remainder
                </span>
              ) : null}
            </div>

            <div className="border border-[var(--border-hairline)] rounded-2xl overflow-hidden bg-[var(--bg-glass-card)] divide-y divide-[var(--border-hairline)] shadow-xs">
              {calculation.shares.map((share) => {
                const isPayer = share.isPayer;
                return (
                  <div
                    key={share.borrowerId}
                    className={`flex items-center justify-between p-3 gap-3 transition-colors ${
                      isPayer ? 'bg-[var(--accent-subtle)]/30' : 'hover:bg-[var(--bg-glass-elevated)]/50'
                    }`}
                  >
                    {/* Participant Details */}
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar name={share.name} size="sm" />
                      <div className="min-w-0 truncate">
                        <div className="flex items-center gap-1.5">
                          <span className="type-footnote font-semibold text-[var(--text-primary)] truncate">
                            {share.name}
                          </span>
                          {isPayer && (
                            <span className="text-[12px] font-bold px-1.5 py-0.5 rounded-full bg-[var(--accent-subtle)] text-[var(--accent)] border border-[var(--accent)]/20">
                              PAYER
                            </span>
                          )}
                        </div>
                        {share.phone && (
                          <p className="type-caption text-[var(--text-secondary)] truncate font-tabular">{share.phone}</p>
                        )}
                      </div>
                    </div>

                    {/* Mode-Specific Input / Calculated Display */}
                    <div className="flex items-center gap-2 shrink-0">
                      {mode === 'equal' && (
                        <div className="text-right">
                          <span className="type-body font-bold text-[var(--text-primary)] font-tabular">
                            {formatINR(share.amount)}
                          </span>
                        </div>
                      )}

                      {mode === 'custom' && (
                        <div className="w-28">
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder="0.00"
                            prefixText="₹"
                            value={
                              customAmounts[share.borrowerId] ??
                              (isPayer ? share.amount.toString() : '')
                            }
                            onChange={(e) => {
                              const val = e.target.value;
                              setCustomAmounts((prev) => ({
                                ...prev,
                                [share.borrowerId]: val,
                              }));
                            }}
                            className="h-9 min-h-[36px] text-right type-footnote font-tabular rounded-xl"
                          />
                        </div>
                      )}

                      {mode === 'percentage' && (
                        <div className="flex items-center gap-2">
                          <div className="w-20">
                            <Input
                              type="number"
                              step="0.1"
                              min="0"
                              max="100"
                              placeholder="0"
                              suffixText="%"
                              value={
                                percentages[share.borrowerId] ??
                                (share.percentage ? share.percentage.toString() : '')
                              }
                              onChange={(e) => {
                                const val = e.target.value;
                                setPercentages((prev) => ({
                                  ...prev,
                                  [share.borrowerId]: val,
                                }));
                              }}
                              className="h-9 min-h-[36px] text-right type-footnote font-tabular rounded-xl"
                            />
                          </div>
                          <div className="text-right w-16">
                            <span className="type-footnote font-semibold text-[var(--text-secondary)] font-tabular">
                              {formatINR(share.amount)}
                            </span>
                          </div>
                        </div>
                      )}

                      {mode === 'shares' && (
                        <div className="flex items-center gap-2">
                          <div className="flex items-center border border-[var(--border-hairline)] rounded-xl overflow-hidden bg-[var(--bg-glass-elevated)]">
                            <button
                              type="button"
                              onClick={() => {
                                const cur = Number(sharesWeights[share.borrowerId] || 1);
                                if (cur > 1) {
                                  setSharesWeights((prev) => ({
                                    ...prev,
                                    [share.borrowerId]: (cur - 1).toString(),
                                  }));
                                }
                              }}
                              className="w-8 h-9 min-h-[36px] flex items-center justify-center type-footnote font-bold hover:bg-[var(--bg-glass-card)] text-[var(--text-primary)]"
                              aria-label="Decrease share"
                            >
                              -
                            </button>
                            <span className="w-8 text-center type-footnote font-semibold text-[var(--text-primary)] font-tabular">
                              {sharesWeights[share.borrowerId] || '1'}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const cur = Number(sharesWeights[share.borrowerId] || 1);
                                setSharesWeights((prev) => ({
                                  ...prev,
                                  [share.borrowerId]: (cur + 1).toString(),
                                }));
                              }}
                              className="w-8 h-9 min-h-[36px] flex items-center justify-center type-footnote font-bold hover:bg-[var(--bg-glass-card)] text-[var(--text-primary)]"
                              aria-label="Increase share"
                            >
                              +
                            </button>
                          </div>
                          <div className="text-right w-16">
                            <span className="type-footnote font-semibold text-[var(--text-secondary)] font-tabular">
                              {formatINR(share.amount)}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Validation alert message if invalid */}
            {!calculation.isValid && calculation.validationMessage && (
              <div className="p-2.5 rounded-xl bg-[var(--semantic-expense-subtle)] border border-[var(--semantic-expense)]/25 text-[var(--semantic-expense)] type-footnote font-medium flex items-center gap-2">
                <WarningCircle size={16} weight="fill" className="shrink-0" />
                <span>{calculation.validationMessage}</span>
              </div>
            )}
          </div>
        </div>
      </BottomSheet>

      {/* Safe Undo Confirmation Dialog */}
      <ConfirmDialog
        isOpen={showUndoConfirm}
        onClose={() => setShowUndoConfirm(false)}
        onConfirm={handleConfirmUndo}
        isLoading={isUndoing}
        isDestructive
        title="Undo Expense Split?"
        description={
          <div>
            <p>
              Are you sure you want to remove this split?
            </p>
            <p className="mt-1 type-caption text-[var(--text-secondary)]">
              All linked friend loans ({existingSplit?.friendShares.length || 0}) will be deleted.
              The original expense of {formatINR(expenseTotal)} will remain in your expenses.
            </p>
          </div>
        }
        confirmText="Undo Split"
        cancelText="Keep Split"
      />

      {/* Blocked Undo Informative Dialog */}
      <ConfirmDialog
        isOpen={Boolean(blockedUndoMessage)}
        onClose={() => setBlockedUndoMessage(null)}
        onConfirm={() => setBlockedUndoMessage(null)}
        title="Cannot Undo Split"
        description={
          <div className="space-y-2">
            <p className="type-body text-[var(--text-primary)]">{blockedUndoMessage}</p>
            <p className="type-caption text-[var(--text-secondary)]">
              To safely undo this split, open Lending, locate the repayment,
              and settle or delete it first.
            </p>
          </div>
        }
        confirmText="Understood"
        cancelText=""
        icon={<WarningCircle size={24} weight="fill" className="text-[var(--semantic-warning)]" />}
      />
    </>
  );
};
