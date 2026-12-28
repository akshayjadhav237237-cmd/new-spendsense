/**
 * SpendSense v2 - SplitBillSheet Component
 * BottomSheet triggered from an expense row ("Split with friends").
 *
 * Features:
 * - Liquid Glass look with design tokens & Phosphor icons.
 * - Participant selector chips with inline "+ Add Friend" option.
 * - Mode tabs: Equal, Custom amounts, Percentage. In Custom and Percentage,
 *   whoever you haven't typed for shares what's left automatically.
 * - Live share preview table showing individual breakdown.
 * - Real-time sum validation with remaining discrepancy pill.
 * - Confirm Split button.
 * - Edit / Undo split with safe guard blocking deletion if payments exist.
 */

import { getActiveCurrencySymbol } from '@/core/format/currency';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Users,
  Check,
  WarningCircle,
  Percent,
  Coins,
  Scales,
  Minus,
  Plus,
  UserPlus,
  ArrowCounterClockwise,
} from '@/ui/icons';
import { BottomSheet } from '../../ui/BottomSheet';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { Input } from '../../ui/Input';
import { Button } from '../../ui/button';
import { Pill } from '../../ui/Pill';
import { Avatar } from '../../ui/Avatar';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { toast } from '../../ui/useToast';
import { Money } from '../../ui/Money';
import { usePrivacy, useMoneyText } from '../../core/privacy';
import { hideAmountsInText } from '../../core/format/hideAmounts';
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
import { allocate, pinnedIds, touch, unitsToText } from './autoAllocate';
import type { ExpenseWithDetails, Borrower } from '../../db/types';
import { logError } from '@/core/logging';

export interface SplitBillSheetProps {
  isOpen: boolean;
  onClose: () => void;
  expense: ExpenseWithDetails | null;
  onSuccess?: () => void;
}

const MODES: { id: SplitMode; label: string; icon: any }[] = [
  { id: 'equal', label: 'Equal', icon: Scales },
  { id: 'custom', label: 'Custom', icon: Coins },
  { id: 'percentage', label: 'Percent', icon: Percent },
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

  // What was typed per person (keyed by borrowerId), and who was edited, oldest first.
  const [customAmounts, setCustomAmounts] = useState<Record<string, string>>({});
  const [percentages, setPercentages] = useState<Record<string, string>>({});
  const [customTouched, setCustomTouched] = useState<string[]>([]);
  const [pctTouched, setPctTouched] = useState<string[]>([]);

  // Inline "Add Friend" form state
  const [isAddingFriend, setIsAddingFriend] = useState<boolean>(false);
  const [newFriendName, setNewFriendName] = useState<string>('');
  const [newFriendPhone, setNewFriendPhone] = useState<string>('');
  const [isSavingFriend, setIsSavingFriend] = useState<boolean>(false);

  // Existing split state for Edit/Undo
  const [existingSplit, setExistingSplit] = useState<SplitDetails | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const savingRef = useRef(false);
  const addingFriendRef = useRef(false);
  const money = useMoneyText();
  const { isAmountsHidden, isPeeking } = usePrivacy();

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

    savingRef.current = false;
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
          // Pre-populate existing split configuration ("By shares" splits open as custom amounts)
          setMode(split.mode === 'shares' ? 'custom' : split.mode);
          const friendShares = split.friendShares;
          setSelectedFriendIds(friendShares.map((s) => s.borrower_id));

          const initialCustom: Record<string, string> = {};
          const initialPct: Record<string, string> = {};

          split.shares.forEach((s) => {
            initialCustom[s.borrower_id] = s.share.toString();
            if (split.total > 0) {
              initialPct[s.borrower_id] = ((s.share / split.total) * 100).toFixed(1);
            }
          });

          // Friends' saved values stay; you absorb any difference.
          const friendIds = friendShares.map((s) => s.borrower_id);
          setCustomAmounts(initialCustom);
          setPercentages(initialPct);
          setCustomTouched(friendIds);
          setPctTouched(friendIds);
        } else {
          // Default clean state
          setMode('equal');
          setSelectedFriendIds([]);
          setCustomAmounts({});
          setPercentages({});
          setCustomTouched([]);
          setPctTouched([]);
        }
      } catch (err) {
        void logError('APP', err, { where: 'SplitBillSheet.loadInitialData' });
        toast.error("Couldn't load your friends. Close this and try again.");
      }
    }

    loadInitialData();

    return () => {
      isMounted = false;
    };
  }, [isOpen, expense]);

  // Everyone in the split, payer first.
  const participantIds = useMemo(() => [USER_BORROWER_ID, ...selectedFriendIds], [selectedFriendIds]);
  const totalPaise = Math.round(expenseTotal * 100);

  // Custom: amounts in paise. Percent: tenths of a percent (1000 = 100%).
  const customUnits = useMemo(
    () => allocate({ ids: participantIds, typed: customAmounts, touched: customTouched, totalUnits: totalPaise, unitsPerOne: 100 }),
    [participantIds, customAmounts, customTouched, totalPaise]
  );
  const pctUnits = useMemo(
    () => allocate({ ids: participantIds, typed: percentages, touched: pctTouched, totalUnits: 1000, unitsPerOne: 10 }),
    [participantIds, percentages, pctTouched]
  );
  const customPinned = useMemo(() => new Set(pinnedIds(participantIds, customTouched)), [participantIds, customTouched]);
  const pctPinned = useMemo(() => new Set(pinnedIds(participantIds, pctTouched)), [participantIds, pctTouched]);

  const setCustomFor = (id: string, value: string) => {
    setCustomAmounts((prev) => ({ ...prev, [id]: value }));
    setCustomTouched((prev) => touch(prev, id));
  };
  const setPctFor = (id: string, value: string) => {
    setPercentages((prev) => ({ ...prev, [id]: value }));
    setPctTouched((prev) => touch(prev, id));
  };
  const stepPct = (id: string, delta: number) => {
    const next = Math.min(1000, Math.max(0, (pctUnits[id] ?? 0) + delta * 10));
    setPctFor(id, unitsToText(next, 10));
  };

  // Construct participant inputs
  const participantInputs: SplitParticipantInput[] = useMemo(() => {
    return participantIds.map((id) => {
      const borrower = id === USER_BORROWER_ID ? undefined : allBorrowers.find((b) => b.id === id);
      return {
        borrowerId: id,
        name: id === USER_BORROWER_ID ? 'You (Payer)' : borrower ? borrower.name : 'Friend',
        phone: borrower?.phone,
        isPayer: id === USER_BORROWER_ID,
        customAmount: (customUnits[id] ?? 0) / 100,
        percentage: (pctUnits[id] ?? 0) / 10,
      };
    });
  }, [participantIds, allBorrowers, customUnits, pctUnits]);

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
    if (!trimmedName || addingFriendRef.current) return;
    addingFriendRef.current = true;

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
      void logError('APP', err, { where: 'SplitBillSheet.handleCreateFriend' });
      toast.error("Couldn't add friend");
    } finally {
      addingFriendRef.current = false;
      setIsSavingFriend(false);
    }
  };

  // Confirm Split submission
  const handleConfirmSplit = async () => {
    if (!expense || !calculation.isValid || selectedFriendIds.length === 0) {
      return;
    }

    if (savingRef.current) return;
    savingRef.current = true;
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
          : `Split ${money(expenseTotal, { showDecimals: true })} with ${selectedFriendIds.length} ${selectedFriendIds.length === 1 ? 'friend' : 'friends'}`
      );

      onSuccess?.();
      onClose();
    } catch (err: any) {
      savingRef.current = false;
      void logError('APP', err, { where: 'SplitBillSheet.handleConfirmSplit' });
      toast.error(err.message || "Couldn't split expense");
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
            'Someone already paid you back for this. Delete those payments first.'
        );
        return;
      }
      setShowUndoConfirm(true);
    } catch (err: any) {
      toast.error(err.message || "Couldn't verify split status");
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
      void logError('APP', err, { where: 'SplitBillSheet.handleConfirmUndo' });
      toast.error(err.message || "Couldn't undo split");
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
            <div className="w-8 h-8 rounded-[16px] bg-[var(--accent-subtle)] text-[var(--accent)] flex items-center justify-center shrink-0 border border-[var(--border-hairline)]">
              <Users size={16} weight="regular" />
            </div>
            <div>
              <h2 className="type-headline font-bold text-[var(--text-primary)] leading-tight">
                {existingSplit ? 'Edit split' : 'Split bill'}
              </h2>
              <p className="type-caption text-[var(--text-secondary)] truncate">
                {expense.note?.trim() ? expense.note : expense.category_name || 'Expense'} •{' '}
                <span className="font-semibold text-[var(--text-primary)] font-tabular"><Money amount={expenseTotal} showDecimals /></span>
              </p>
            </div>
          </div>
        }
        footer={
          <div className="w-full flex flex-col gap-2 pt-2 pb-safe">
            {/* Real-time sum validation pill */}
            <div className="flex items-center justify-between px-1 type-footnote">
              <span className="text-[var(--text-secondary)]">
                Allocated: <strong className="text-[var(--text-primary)] font-tabular"><Money amount={calculation.sum} showDecimals /></strong>{' '}
                of <span className="font-tabular"><Money amount={expenseTotal} showDecimals /></span>
              </span>

              {calculation.discrepancy === 0 ? (
                <Pill variant="success" size="sm" className="font-tabular">
                  {getActiveCurrencySymbol()}0 remaining
                </Pill>
              ) : calculation.discrepancy > 0 ? (
                <Pill variant="warning" size="sm" className="font-tabular">
                  {money(calculation.discrepancy, { showDecimals: true })} remaining
                </Pill>
              ) : (
                <Pill variant="danger" size="sm" className="font-tabular">
                  {money(Math.abs(calculation.discrepancy), { showDecimals: true })} over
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
                  className="min-h-[44px] rounded-[16px] text-[var(--semantic-expense)] hover:bg-[var(--semantic-expense-subtle)] border-[color:color-mix(in_oklab,var(--semantic-expense)_30%,transparent)]"
                  aria-label="Undo split"
                  title="Remove split"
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
                className="min-h-[44px] rounded-[16px] font-semibold type-body"
              >
                {existingSplit
                  ? 'Update split'
                  : friendsCount === 0
                  ? 'Select friends'
                  : `Confirm (${money(expenseTotal, { showDecimals: true })})`}
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-4 pb-4">
          {/* Section 1: Participant Selector Chips */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="type-caption font-semibold text-[var(--text-secondary)]">
                Participants ({totalParticipants})
              </label>
              {!isAddingFriend && (
                <button
                  type="button"
                  onClick={() => setIsAddingFriend(true)}
                  className="inline-flex items-center gap-1 type-footnote font-semibold text-[var(--accent)] hover:underline min-h-[44px] px-2"
                >
                  <UserPlus size={14} weight="regular" />
                  <span>Add friend</span>
                </button>
              )}
            </div>

            {/* Inline Add Friend Form */}
            {isAddingFriend && (
              <form
                onSubmit={handleCreateFriend}
                className="p-3 glass-flat rounded-[24px] space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="type-footnote font-semibold text-[var(--text-primary)]">Add friend</span>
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
                    placeholder="Friend's name *"
                    aria-label="Friend's name"
                    value={newFriendName}
                    onChange={(e) => setNewFriendName(e.target.value)}
                    required
                    autoFocus
                  />
                  <Input
                    placeholder="Phone (optional)"
                    aria-label="Phone (optional)"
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
                    className="min-h-[44px] rounded-[16px]"
                  >
                    Save & add
                  </Button>
                </div>
              </form>
            )}

            {/* Chips Container */}
            <div className="flex flex-wrap items-center gap-2 max-h-36 overflow-y-auto py-1">
              {/* You (Payer) Chip - Always selected */}
              <div
                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[44px] rounded-full type-footnote font-semibold select-none border bg-[var(--accent)] text-[var(--accent-foreground)] border-[var(--accent)] shadow-sm"
                aria-label="You (payer)"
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
                        ? 'bg-[var(--accent)] text-[var(--accent-foreground)] border-transparent font-semibold'
                        : 'bg-[var(--bg-glass)] text-[var(--text-primary)] border-[var(--border-hairline)] hover:bg-[var(--bg-glass-elevated)]'
                    }`}
                  >
                    {isSelected ? (
                      <Check size={14} weight="bold" aria-hidden="true" />
                    ) : (
                      <span aria-hidden="true" className="h-3.5 w-3.5 rounded-full border-[1.5px] border-[var(--text-tertiary)]" />
                    )}
                    <span>{borrower.name}</span>
                  </button>
                );
              })}
            </div>

            {friendsCount === 0 && (
              <p className="type-caption text-[var(--semantic-warning)] font-medium flex items-center gap-1">
                <WarningCircle size={14} weight="fill" className="shrink-0" />
                Pick who you're splitting with.
              </p>
            )}
          </div>

          {/* Section 2: Mode Tabs */}
          <div className="space-y-1.5">
            <label className="type-caption font-semibold text-[var(--text-secondary)]">
              Split mode
            </label>
            <SegmentedControl
              ariaLabel="Split mode"
              variant="glass"
              value={mode}
              onChange={setMode}
              options={MODES.map((m) => {
                const IconComponent = m.icon;
                return {
                  value: m.id,
                  label: m.label,
                  icon: <IconComponent size={14} weight={mode === m.id ? 'fill' : 'regular'} />,
                };
              })}
            />
          </div>

          {/* Section 3: Live Share Breakdown Table */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="type-caption font-semibold text-[var(--text-secondary)]">
                Breakdown ({totalParticipants} shares)
              </label>
              {calculation.payerShare.remainderPaise ? (
                <span className="type-caption text-[var(--accent)] font-medium font-tabular">
                  <Money amount={calculation.payerShare.remainderPaise / 100} showDecimals prefix="+" /> remainder
                </span>
              ) : null}
            </div>

            <div className="border border-[var(--border-hairline)] rounded-[24px] overflow-hidden bg-[var(--bg-glass)] divide-y divide-[var(--border-hairline)]">
              {calculation.shares.map((share) => {
                const isPayer = share.isPayer;
                return (
                  <div
                    key={share.borrowerId}
                    className={`flex items-center justify-between p-3 gap-3 transition-colors ${
                      isPayer ? 'bg-[color-mix(in_oklab,var(--accent-subtle)_30%,transparent)]' : 'hover:bg-[color-mix(in_oklab,var(--bg-glass-elevated)_50%,transparent)]'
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
                        </div>
                        {mode === 'percentage' ? (
                          <p className="type-caption text-[var(--text-secondary)] truncate font-tabular"><Money amount={share.amount} showDecimals /></p>
                        ) : share.phone ? (
                          <p className="type-caption text-[var(--text-secondary)] truncate font-tabular">{share.phone}</p>
                        ) : null}
                      </div>
                    </div>

                    {/* Mode-Specific Input / Calculated Display */}
                    <div className="flex items-center gap-2 shrink-0">
                      {mode === 'equal' && (
                        <div className="text-right">
                          <span className="type-body font-bold text-[var(--text-primary)] font-tabular">
                            <Money amount={share.amount} showDecimals />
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
                            prefixText={getActiveCurrencySymbol()}
                            aria-label={`Amount for ${share.name}`}
                            value={
                              customPinned.has(share.borrowerId)
                                ? customAmounts[share.borrowerId] ?? ''
                                : unitsToText(customUnits[share.borrowerId] ?? 0, 100)
                            }
                            onChange={(e) => setCustomFor(share.borrowerId, e.target.value)}
                            onFocus={(e) => e.currentTarget.select()}
                            className={`min-h-[44px] text-right type-footnote font-tabular rounded-[16px] ${
                              customPinned.has(share.borrowerId) ? '' : 'text-[var(--text-secondary)]'
                            }`}
                          />
                        </div>
                      )}

                      {mode === 'percentage' && (
                        <div className="flex items-center gap-1.5">
                          <div className="flex items-center rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-glass-elevated)]">
                            <button
                              type="button"
                              onClick={() => stepPct(share.borrowerId, -5)}
                              aria-label={`Less for ${share.name}`}
                              className="flex min-h-[44px] min-w-[44px] items-center justify-center text-[var(--text-primary)] active:scale-95"
                            >
                              <Minus size={14} weight="bold" />
                            </button>
                            <input
                              type="number"
                              inputMode="decimal"
                              step="0.1"
                              min="0"
                              max="100"
                              aria-label={`Percent for ${share.name}`}
                              value={
                                pctPinned.has(share.borrowerId)
                                  ? percentages[share.borrowerId] ?? ''
                                  : unitsToText(pctUnits[share.borrowerId] ?? 0, 10)
                              }
                              onChange={(e) => setPctFor(share.borrowerId, e.target.value)}
                              onFocus={(e) => e.currentTarget.select()}
                              className={`w-11 bg-transparent text-center type-footnote font-semibold font-tabular outline-none ${
                                pctPinned.has(share.borrowerId) ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'
                              }`}
                            />
                            <span className="type-caption text-[var(--text-tertiary)] -ml-1 pr-0.5">%</span>
                            <button
                              type="button"
                              onClick={() => stepPct(share.borrowerId, 5)}
                              aria-label={`More for ${share.name}`}
                              className="flex min-h-[44px] min-w-[44px] items-center justify-center text-[var(--text-primary)] active:scale-95"
                            >
                              <Plus size={14} weight="bold" />
                            </button>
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
              <div className="p-2.5 rounded-[16px] bg-[var(--semantic-expense-subtle)] border border-[color:color-mix(in_oklab,var(--semantic-expense)_25%,transparent)] text-[var(--semantic-expense)] type-footnote font-medium flex items-center gap-2">
                <WarningCircle size={16} weight="fill" className="shrink-0" />
                <span>{isAmountsHidden && !isPeeking ? hideAmountsInText(calculation.validationMessage) : calculation.validationMessage}</span>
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
        title="Undo split?"
        description={
          <div>
            <p>
              The loans it made will be removed too.
            </p>
            <p className="mt-1 type-caption text-[var(--text-secondary)]">
              All linked friend loans ({existingSplit?.friendShares.length || 0}) will be deleted.
              The original expense of <Money amount={expenseTotal} showDecimals /> will remain in your expenses.
            </p>
          </div>
        }
        confirmText="Undo split"
        cancelText="Keep split"
      />

      {/* Blocked Undo Informative Dialog */}
      <ConfirmDialog
        isOpen={Boolean(blockedUndoMessage)}
        onClose={() => setBlockedUndoMessage(null)}
        onConfirm={() => setBlockedUndoMessage(null)}
        title="Can't undo yet"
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
