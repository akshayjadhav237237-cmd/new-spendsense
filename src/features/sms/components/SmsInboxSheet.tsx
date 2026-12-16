/**
 * SpendSense v2 - Detected SMS Inbox BottomSheet
 * Review pending transactions, bulk approve, configure auto-add mode,
 * rescan inbox, and approve intelligent repayment matches.
 * Liquid Glass styling with tokens and Phosphor icons.
 */

import React, { useState } from 'react';
import {
  ArrowClockwise,
  Tray,
  Lightning,
  Checks,
} from '@/ui/icons';
import { BottomSheet } from '../../../ui/BottomSheet';
import { Button } from '../../../ui/button';
import { PermissionRationaleModal } from '../../../core/permissions/PermissionRationaleModal';
import { useSmsInbox } from '../useSmsInbox';
import { RepaymentSuggestionCard } from './RepaymentSuggestionCard';
import { SmsItemCard } from './SmsItemCard';

export interface SmsInboxSheetProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SmsInboxSheet: React.FC<SmsInboxSheetProps> = ({ isOpen, onClose }) => {
  const {
    items,
    repaymentSuggestions,
    accounts,
    categories,
    autoAddEnabled,
    scanning,
    permissionStatus,
    showPermissionModal,
    setShowPermissionModal,
    approveItem,
    rejectItem,
    bulkApprove,
    recordRepayment,
    rescanInbox,
    toggleAutoAdd,
  } = useSmsInbox();

  const [dismissedSuggestions, setDismissedSuggestions] = useState<Set<string>>(new Set());
  const [isBulkApproving, setIsBulkApproving] = useState(false);

  const pendingDebits = items.filter((i) => i.direction === 'debit');
  const activeSuggestions = repaymentSuggestions.filter(
    (s) => !dismissedSuggestions.has(s.smsItem.id)
  );

  const handleDismissSuggestion = (smsId: string) => {
    setDismissedSuggestions((prev) => new Set(prev).add(smsId));
  };

  const handleBulkApprove = async () => {
    try {
      setIsBulkApproving(true);
      await bulkApprove();
    } catch (err) {
      console.error('[SmsInboxSheet] Bulk approve error:', err);
    } finally {
      setIsBulkApproving(false);
    }
  };

  const handleRescanClick = async () => {
    if (permissionStatus !== 'granted') {
      setShowPermissionModal(true);
      return;
    }
    await rescanInbox();
  };

  const handlePermissionConfirm = async () => {
    setShowPermissionModal(false);
    await rescanInbox();
  };

  return (
    <>
      <BottomSheet
        isOpen={isOpen}
        onClose={onClose}
        title={
          <div className="flex items-center gap-2">
            <span className="type-headline font-bold text-[var(--text-primary)]">SMS Inbox</span>
            {items.length > 0 && (
              <span className="px-2 py-0.5 type-caption font-bold rounded-full bg-[var(--accent-subtle)] text-[var(--accent)] border border-[var(--accent)]/20 font-tabular">
                {items.length}
              </span>
            )}
          </div>
        }
        description="Review detected bank & UPI alerts"
        maxHeight="92vh"
      >
        <div className="space-y-4 pb-4">
          {/* Controls Bar: Auto-Add Mode & Rescan Button */}
          <div className="p-3.5 rounded-2xl bg-[var(--bg-glass-card)] border border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors border border-[var(--border-hairline)] ${
                  autoAddEnabled
                    ? 'bg-[var(--accent-subtle)] text-[var(--accent)]'
                    : 'bg-[var(--bg-glass-elevated)] text-[var(--text-secondary)]'
                }`}
              >
                <Lightning size={16} weight={autoAddEnabled ? 'fill' : 'regular'} />
              </div>

              <div>
                <div className="flex items-center gap-1.5">
                  <span className="type-subhead font-semibold text-[var(--text-primary)]">Auto-Add Mode</span>
                  {autoAddEnabled && (
                    <span className="type-caption font-bold uppercase tracking-wider px-1.5 py-0.2 rounded-full bg-[var(--semantic-success-subtle)] text-[var(--semantic-success)] border border-[var(--semantic-success)]/20">
                      Active
                    </span>
                  )}
                </div>
                <p className="type-caption text-[var(--text-secondary)]">
                  {autoAddEnabled ? 'Auto-adds debits to expenses' : 'Requires review before adding'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {/* Toggle Switch */}
              <button
                type="button"
                role="switch"
                aria-checked={autoAddEnabled}
                aria-label="Toggle auto add mode"
                onClick={() => toggleAutoAdd(!autoAddEnabled)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                  autoAddEnabled ? 'bg-[var(--accent)]' : 'bg-[var(--text-tertiary)]'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                    autoAddEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>

              {/* Rescan Button */}
              <Button
                variant="outline"
                size="sm"
                onClick={handleRescanClick}
                isLoading={scanning}
                leftIcon={<ArrowClockwise size={14} weight="bold" className={scanning ? 'animate-spin' : ''} />}
                className="type-footnote min-h-[44px] px-3 font-medium rounded-xl border-[var(--border-hairline)]"
              >
                Rescan
              </Button>
            </div>
          </div>

          {/* Repayment Suggestions (Pinned at top) */}
          {activeSuggestions.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between type-caption font-medium text-[var(--text-secondary)] px-1">
                <span className="flex items-center gap-1 text-[var(--semantic-success)] font-semibold">
                  Repayment Matches ({activeSuggestions.length})
                </span>
              </div>

              {activeSuggestions.map((suggestion) => (
                <RepaymentSuggestionCard
                  key={suggestion.smsItem.id}
                  suggestion={suggestion}
                  onRecordPayment={recordRepayment}
                  onDismiss={() => handleDismissSuggestion(suggestion.smsItem.id)}
                />
              ))}
            </div>
          )}

          {/* Bulk Approve Header when multiple debits exist */}
          {pendingDebits.length > 1 && (
            <div className="flex items-center justify-between px-1 pt-1">
              <span className="type-caption font-semibold text-[var(--text-secondary)] uppercase tracking-wider">
                Pending Review ({pendingDebits.length})
              </span>

              <Button
                variant="primary"
                size="sm"
                onClick={handleBulkApprove}
                isLoading={isBulkApproving}
                leftIcon={<Checks size={20} weight="regular" />}
                className="type-footnote min-h-[44px] px-3.5 rounded-xl"
              >
                Approve All ({pendingDebits.length})
              </Button>
            </div>
          )}

          {/* Detected Transaction List */}
          {items.length > 0 ? (
            <div className="space-y-3">
              {items.map((item) => (
                <SmsItemCard
                  key={item.id}
                  item={item}
                  accounts={accounts}
                  categories={categories}
                  onApprove={approveItem}
                  onReject={rejectItem}
                />
              ))}
            </div>
          ) : (
            /* Empty State */
            <div className="py-12 px-4 flex flex-col items-center justify-center text-center space-y-4 rounded-2xl bg-[var(--bg-glass-card)] border border-[var(--border-hairline)]">
              <div className="w-14 h-14 rounded-2xl bg-[var(--accent-subtle)] text-[var(--accent)] border border-[var(--border-hairline)] flex items-center justify-center">
                <Tray size={24} weight="regular" />
              </div>

              <div className="max-w-xs space-y-1">
                <h3 className="type-headline font-semibold text-[var(--text-primary)]">All caught up</h3>
                <p className="type-caption text-[var(--text-secondary)] leading-relaxed">
                  No pending bank or UPI messages to review.
                </p>
              </div>

              <div className="pt-2 flex flex-col sm:flex-row gap-2.5 w-full max-w-xs">
                <Button
                  variant="primary"
                  onClick={handleRescanClick}
                  isLoading={scanning}
                  leftIcon={<ArrowClockwise size={20} weight="regular" />}
                  className="w-full min-h-[44px] rounded-xl"
                >
                  Rescan Inbox
                </Button>
              </div>
            </div>
          )}
        </div>
      </BottomSheet>

      {/* Permission Rationale Modal */}
      <PermissionRationaleModal
        isOpen={showPermissionModal}
        permission="sms"
        onConfirm={handlePermissionConfirm}
        onCancel={() => setShowPermissionModal(false)}
      />
    </>
  );
};
