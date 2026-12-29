/**
 * Messages waiting for a decision, with the auto-add switch and the paste box.
 * Shown in Settings > Bank SMS and in Expenses > SMS.
 */

import React, { useRef, useState } from 'react';
import { ArrowClockwise, Tray, Lightning, Checks } from '@/ui/icons';
import { Button } from '../../../ui/button';
import { Switch } from '../../../ui/Switch';
import { toast } from '../../../ui/useToast';
import { PermissionRationaleModal } from '../../../core/permissions/PermissionRationaleModal';
import type { UseSmsInboxResult } from '../useSmsInbox';
import { RepaymentSuggestionCard } from './RepaymentSuggestionCard';
import { SmsItemCard } from './SmsItemCard';
import { PasteMessageBox } from './PasteMessageBox';
import { foreignCurrencyOf } from '../foreignCurrency';
import { looksLikePersonTransfer } from '../repaymentMatch';
import { withSmsNotice } from '../smsNotice';
import { logError } from '@/core/logging';

export const SmsReviewPanel: React.FC<{ inbox: UseSmsInboxResult }> = ({ inbox }) => {
  const {
    items,
    repaymentSuggestions,
    openLoans,
    borrowers,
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
    saveAsLoan,
    rescanInbox,
    toggleAutoAdd,
    addPastedMessage,
    possibleDuplicateIds,
  } = inbox;

  const [dismissedSuggestions, setDismissedSuggestions] = useState<Set<string>>(new Set());
  const [isBulkApproving, setIsBulkApproving] = useState(false);

  // Auto-add was tapped before SMS access was allowed
  const wantsAutoAdd = useRef(false);

  const smsOff = permissionStatus !== 'granted';
  // Foreign currency, possible duplicates and money that may be a loan need a tap each.
  const pendingDebits = items.filter(
    (i) =>
      i.direction === 'debit' &&
      !foreignCurrencyOf(i) &&
      !possibleDuplicateIds.has(i.id) &&
      !looksLikePersonTransfer(i.merchant, borrowers).isPerson
  );
  const activeSuggestions = repaymentSuggestions.filter(
    (s) => !dismissedSuggestions.has(s.smsItem.id)
  );
  // A message shown as a repayment match isn't listed a second time below.
  const suggestedIds = new Set(activeSuggestions.map((s) => s.smsItem.id));
  const listItems = items.filter((i) => !suggestedIds.has(i.id));

  const handleDismissSuggestion = (smsId: string) => {
    setDismissedSuggestions((prev) => new Set(prev).add(smsId));
  };

  const handleBulkApprove = async () => {
    try {
      setIsBulkApproving(true);
      await bulkApprove();
    } catch (err) {
      void logError('PLUGIN_SMS', err, { where: 'SmsReviewPanel.handleBulkApprove' });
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
      wantsAutoAdd.current = false;
      toast.show('SMS access is off. You can still add expenses yourself.', { variant: 'info' });
      return;
    }
    if (wantsAutoAdd.current) {
      wantsAutoAdd.current = false;
      await toggleAutoAdd(true);
    }
  };

  return (
    <div className="space-y-4">
      {/* Controls: auto-add switch and rescan */}
      <div className="px-4 py-2 rounded-[24px] glass-flat flex items-center justify-between gap-3 min-h-[60px]">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div
            className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
              autoAddEnabled
                ? 'bg-[var(--accent-subtle)] text-[var(--accent)]'
                : 'bg-[var(--bg-glass-elevated)] text-[var(--text-secondary)]'
            }`}
          >
            <Lightning size={18} weight={autoAddEnabled ? 'fill' : 'regular'} />
          </div>
          <div className="min-w-0">
            <div className="type-subhead font-semibold text-[var(--text-primary)] truncate">Auto-add</div>
            <p className="type-caption text-[var(--text-secondary)]">
              {autoAddEnabled ? 'Payments to shops are added. Payments to people wait for you.' : 'Off. You approve each one.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Switch
            checked={autoAddEnabled}
            ariaLabel="Auto-add"
            onChange={(next) => {
              if (next && permissionStatus !== 'granted') {
                wantsAutoAdd.current = true;
                setShowPermissionModal(true);
                return;
              }
              toggleAutoAdd(next);
            }}
          />

          <button
            type="button"
            onClick={handleRescanClick}
            disabled={scanning}
            aria-label="Rescan"
            className="w-11 h-11 rounded-full glass-flat flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform"
          >
            <ArrowClockwise size={18} weight="bold" className={scanning ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* Repayment Suggestions (Pinned at top) */}
      {activeSuggestions.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between type-caption font-medium text-[var(--text-secondary)] px-1">
            <span className="flex items-center gap-1 font-semibold">
              Repayment matches
            </span>
          </div>

          {activeSuggestions.map((suggestion) => (
            <RepaymentSuggestionCard
              key={suggestion.smsItem.id}
              suggestion={suggestion}
              onRecordPayment={(i, id) => withSmsNotice(() => recordRepayment(i, id), 'Repayment saved in Lend.')}
              onDismiss={() => handleDismissSuggestion(suggestion.smsItem.id)}
            />
          ))}
        </div>
      )}

      {/* Bulk Approve Header when multiple debits exist */}
      {pendingDebits.length > 1 && (
        <div className="flex items-center justify-between px-1 pt-1">
          <span className="type-footnote font-medium text-[var(--text-secondary)]">
            {pendingDebits.length} from shops
          </span>

          <Button
            variant="primary"
            size="sm"
            onClick={handleBulkApprove}
            isLoading={isBulkApproving}
            leftIcon={<Checks size={20} weight="regular" />}
            className="type-footnote min-h-[44px] px-3.5 rounded-[16px]"
          >
            Add all as expenses
          </Button>
        </div>
      )}

      {/* Detected Transaction List */}
      {listItems.length > 0 ? (
        <div className="space-y-3">
          {listItems.map((item) => (
            <SmsItemCard
              key={item.id}
              item={item}
              accounts={accounts}
              categories={categories}
              borrowers={borrowers}
              onApprove={(i, o) => withSmsNotice(() => approveItem(i, o))}
              onReject={rejectItem}
              openLoans={openLoans}
              mayBeDuplicate={possibleDuplicateIds.has(item.id)}
              onRecordRepayment={(i, id) => withSmsNotice(() => recordRepayment(i, id), 'Repayment saved in Lend.')}
              onSaveAsLoan={(i, input) => withSmsNotice(() => saveAsLoan(i, input), 'Saved in Lend.')}
            />
          ))}
        </div>
      ) : activeSuggestions.length > 0 ? null : (
        /* Empty State */
        <div className="py-12 px-4 flex flex-col items-center justify-center text-center space-y-4 rounded-[24px] glass-flat">
          <div className="w-14 h-14 rounded-full bg-[var(--accent-subtle)] text-[var(--accent)] flex items-center justify-center">
            <Tray size={24} weight="regular" />
          </div>

          <div className="max-w-xs space-y-1">
            <h3 className="type-headline font-semibold text-[var(--text-primary)]">
              {smsOff ? 'SMS import is off' : 'All caught up'}
            </h3>
            <p className="type-caption text-[var(--text-secondary)] leading-relaxed">
              {smsOff
                ? 'Turn it on to find payments in your bank and UPI messages.'
                : 'No bank or UPI messages to review.'}
            </p>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row gap-2.5 w-full max-w-xs">
            <Button
              variant="primary"
              onClick={handleRescanClick}
              isLoading={scanning}
              leftIcon={smsOff ? undefined : <ArrowClockwise size={20} weight="regular" />}
              className="w-full min-h-[44px] rounded-[16px]"
            >
              {smsOff ? 'Turn on SMS import' : 'Check again'}
            </Button>
          </div>
        </div>
      )}

      <PasteMessageBox onCheck={addPastedMessage} />

      {/* Permission Rationale Modal */}
      <PermissionRationaleModal
        isOpen={showPermissionModal}
        permission="sms"
        isPermanentlyDenied={smsAccessBlocked}
        onConfirm={handlePermissionConfirm}
        onCancel={() => {
          wantsAutoAdd.current = false;
          setShowPermissionModal(false);
        }}
      />
    </div>
  );
};
