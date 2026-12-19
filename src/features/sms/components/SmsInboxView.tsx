/**
 * SpendSense v2 - SMS Inbox View Component
 * Full-width view variant for settings, standalone screen, or tabs.
 * Liquid Glass styling with tokens and Phosphor icons.
 */

import React, { useState } from 'react';
import {
  ArrowClockwise,
  Tray,
  Checks,
  DeviceMobile,
} from '@/ui/icons';
import { Button } from '../../../ui/button';
import { toast } from '../../../ui/useToast';
import { PermissionRationaleModal } from '../../../core/permissions/PermissionRationaleModal';
import { useSmsInbox } from '../useSmsInbox';
import { RepaymentSuggestionCard } from './RepaymentSuggestionCard';
import { SmsItemCard } from './SmsItemCard';

export const SmsInboxView: React.FC = () => {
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
    smsAccessBlocked,
    requestSmsAccessAndScan,
    approveItem,
    rejectItem,
    bulkApprove,
    recordRepayment,
    rescanInbox,
    toggleAutoAdd,
  } = useSmsInbox();

  const [dismissedSuggestions, setDismissedSuggestions] = useState<Set<string>>(new Set());
  const [isBulkApproving, setIsBulkApproving] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(50);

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
      console.error('[SmsInboxView] Bulk approve error:', err);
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
    const granted = await requestSmsAccessAndScan();
    if (!granted) {
      toast.show('SMS access is off. You can still add expenses yourself.', { variant: 'info' });
    }
  };

  return (
    <div className="w-full space-y-4">
      {/* Top Controls Banner */}
      <div className="p-4 rounded-[24px] glass-flat shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div
            className={`w-10 h-10 rounded-[16px] flex items-center justify-center transition-colors border border-[var(--border-hairline)] ${
              autoAddEnabled ? 'bg-[var(--accent-subtle)] text-[var(--accent)]' : 'bg-[var(--bg-glass-elevated)] text-[var(--text-secondary)]'
            }`}
          >
            <DeviceMobile size={20} weight={autoAddEnabled ? 'fill' : 'regular'} />
          </div>

          <div>
            <div className="flex items-center gap-2">
              <h3 className="type-subhead font-semibold text-[var(--text-primary)]">Bank SMS</h3>
              {autoAddEnabled && (
                <span className="type-caption font-bold px-1.5 py-0.2 rounded-full bg-[var(--semantic-success-subtle)] text-[var(--semantic-success)] border border-[color:color-mix(in_oklab,var(--semantic-success)_20%,transparent)]">
                  Auto-Add
                </span>
              )}
            </div>
            <p className="type-caption text-[var(--text-secondary)] mt-0.5">
              Turns bank and UPI SMS into expenses.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-end">
          <div className="flex items-center gap-2">
            <span className="type-caption text-[var(--text-secondary)] font-medium">Auto-Add:</span>
            <button
              type="button"
              role="switch"
              aria-checked={autoAddEnabled}
              aria-label="Toggle auto add mode"
              onClick={() => {
                  if (!autoAddEnabled && permissionStatus !== 'granted') {
                    setShowPermissionModal(true);
                  }
                  toggleAutoAdd(!autoAddEnabled);
                }}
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
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={handleRescanClick}
            isLoading={scanning}
            leftIcon={<ArrowClockwise size={14} weight="bold" className={scanning ? 'animate-spin' : ''} />}
            className="type-footnote min-h-[44px] px-3.5 rounded-[16px] border-[var(--border-hairline)]"
          >
            Check again
          </Button>
        </div>
      </div>

      {/* Repayment Suggestions */}
      {activeSuggestions.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center gap-1.5 type-caption font-semibold text-[var(--semantic-success)] px-1">
            <span>Repayment Matches ({activeSuggestions.length})</span>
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

      {/* Pending Items Header */}
      {pendingDebits.length > 1 && (
        <div className="flex items-center justify-between px-1 pt-1">
          <div className="flex items-center gap-2">
            <span className="type-caption font-semibold text-[var(--text-secondary)]">
              To review
            </span>
            <span className="px-2 py-0.5 rounded-full type-caption font-bold bg-[var(--accent-subtle)] text-[var(--accent)] border border-[color:color-mix(in_oklab,var(--accent)_20%,transparent)] font-tabular">
              {pendingDebits.length}
            </span>
          </div>

          <Button
            variant="primary"
            size="sm"
            onClick={handleBulkApprove}
            isLoading={isBulkApproving}
            leftIcon={<Checks size={20} weight="regular" />}
            className="type-footnote min-h-[44px] px-3.5 rounded-[16px]"
          >
            Approve all ({pendingDebits.length})
          </Button>
        </div>
      )}

      {/* Detected Transaction List (paginated) */}
      {items.length > 0 ? (
        <div className="space-y-3">
          {items.slice(0, visibleLimit).map((item) => (
            <SmsItemCard
              key={item.id}
              item={item}
              accounts={accounts}
              categories={categories}
              onApprove={approveItem}
              onReject={rejectItem}
            />
          ))}
          {items.length > visibleLimit && (
            <div className="pt-2 flex justify-center">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setVisibleLimit((prev) => prev + 50)}
                className="min-h-[44px] rounded-[16px]"
              >
                Show more ({items.length - visibleLimit} remaining)
              </Button>
            </div>
          )}
        </div>
      ) : (
        /* Empty State */
        <div className="py-14 px-4 flex flex-col items-center justify-center text-center space-y-4 rounded-[24px] glass-flat">
          <div className="w-14 h-14 rounded-[24px] bg-[var(--accent-subtle)] text-[var(--accent)] border border-[var(--border-hairline)] flex items-center justify-center">
            <Tray size={24} weight="regular" />
          </div>

          <div className="max-w-xs space-y-1">
            <h3 className="type-headline font-semibold text-[var(--text-primary)]">Inbox is empty</h3>
            <p className="type-caption text-[var(--text-secondary)] leading-relaxed">
              Nothing to review.
            </p>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row gap-2.5 w-full max-w-xs">
            <Button
              variant="primary"
              onClick={handleRescanClick}
              isLoading={scanning}
              leftIcon={<ArrowClockwise size={20} weight="regular" />}
              className="w-full min-h-[44px] rounded-[16px]"
            >
              Check SMS
            </Button>
          </div>
        </div>
      )}

      {/* Permission Rationale Modal */}
      <PermissionRationaleModal
        isOpen={showPermissionModal}
        permission="sms"
        isPermanentlyDenied={smsAccessBlocked}
        onConfirm={handlePermissionConfirm}
        onCancel={() => setShowPermissionModal(false)}
      />
    </div>
  );
};
