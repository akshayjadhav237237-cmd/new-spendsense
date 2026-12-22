/**
 * SpendSense v2 - ReminderLogModal Component
 * 
 * Audit log viewer modal/sheet for all reminder events:
 * - Shows timestamp, status (delivered, sent, failed), borrower, and full message
 * - Filtering by status ('all', 'delivered', 'sent', 'failed')
 * - Search by borrower name or message content
 * - One-click message copying
 * - Clear log history with ConfirmDialog
 * - Liquid Glass styling with tokens and Phosphor icons
 */

import React, { useState, useEffect, useMemo } from 'react';
import {
  FileText,
  CheckCircle,
  PaperPlaneRight,
  WarningCircle,
  Copy,
  Trash,
  MagnifyingGlass,
  Clock,
  User,
} from '@/ui/icons';
import { BottomSheet } from '../../ui/BottomSheet';
import { Button } from '../../ui/button';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { EmptyState } from '../../ui/EmptyState';
import { toast } from '../../ui/useToast';
import { formatDateTime } from '../../core/format/date';
import { hideAmountsInText } from '../../core/format/hideAmounts';
import { usePrivacy } from '../../core/privacy';
import {
  reminderLogRepo,
  copyToClipboard,
  type ReminderLog,
} from './reminderEngine';
import type { ReminderLogModalProps } from './types';
import { logWarn } from '@/core/logging';

export const ReminderLogModal: React.FC<ReminderLogModalProps> = ({
  isOpen,
  onClose,
  lendingId,
}) => {
  const { isAmountsHidden, isPeeking } = usePrivacy();
  const [logs, setLogs] = useState<ReminderLog[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isConfirmClearOpen, setIsConfirmClearOpen] = useState<boolean>(false);
  const [isClearing, setIsClearing] = useState<boolean>(false);

  // Load logs
  const loadLogs = async () => {
    try {
      const res = await reminderLogRepo.getAll({
        lendingId,
        status: statusFilter === 'all' ? undefined : statusFilter,
        limit: 200,
      });
      setLogs(res);
    } catch (err) {
      void logWarn('APP', '[ReminderLogModal] load error:', { where: 'ReminderLogModal.loadLogs' });
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadLogs();
    }
  }, [isOpen, lendingId, statusFilter]);

  // Filtered logs by search query
  const filteredLogs = useMemo(() => {
    if (!searchQuery.trim()) return logs;
    const q = searchQuery.toLowerCase().trim();
    return logs.filter((log) => {
      const matchMsg = log.message.toLowerCase().includes(q);
      const matchBorrower = (log.borrower_name || '').toLowerCase().includes(q);
      const matchStatus = log.status.toLowerCase().includes(q);
      return matchMsg || matchBorrower || matchStatus;
    });
  }, [logs, searchQuery]);

  // Copy message handler
  const handleCopyMessage = async (msg: string) => {
    const copied = await copyToClipboard(msg);
    if (copied) {
      toast.show('Copied to clipboard', { variant: 'info' });
    } else {
      toast.error("Couldn't copy");
    }
  };

  // Clear logs handler
  const handleConfirmClear = async () => {
    try {
      setIsClearing(true);
      await reminderLogRepo.clear(lendingId);
      toast.success('Cleared');
      setLogs([]);
      setIsConfirmClearOpen(false);
    } catch (err: any) {
      toast.error(err?.message || "Couldn't clear logs");
    } finally {
      setIsClearing(false);
    }
  };

  return (
    <>
      <BottomSheet
        isOpen={isOpen}
        onClose={onClose}
        title={
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-[16px] bg-[var(--accent-subtle)] text-[var(--accent)] flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div>
              <h2 className="type-headline text-[var(--text-primary)]">Reminder history</h2>
              <p className="type-caption text-[var(--text-secondary)]">
                Reminders you've sent
              </p>
            </div>
          </div>
        }
        maxHeight="90vh"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button
              type="button"
              variant="outline"
              className="type-caption min-h-[44px] text-[var(--semantic-expense)] hover:bg-[var(--semantic-expense-subtle)] border-[var(--semantic-expense)]"
              onClick={() => setIsConfirmClearOpen(true)}
              disabled={logs.length === 0}
            >
              <Trash className="w-3.5 h-3.5 mr-1.5" />
              Clear history
            </Button>
            <Button
              type="button"
              variant="primary"
              className="min-h-[44px] px-6 type-caption font-semibold"
              onClick={onClose}
            >
              Close
            </Button>
          </div>
        }
      >
        <div className="space-y-4 pb-4">
          {/* Search bar & Filter tabs */}
          <div className="space-y-2.5">
            {/* Search Input */}
            <div className="relative">
              <MagnifyingGlass className="w-4 h-4 text-[var(--text-secondary)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search"
                aria-label="Search sent reminders"
                className="w-full min-h-[44px] pl-9 pr-3.5 py-2 rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-glass)] text-[var(--text-primary)] type-caption placeholder:text-[var(--text-tertiary)] focus:outline-none"
              />
            </div>

            {/* Filter Chips */}
            <div className="flex flex-wrap items-center gap-2 pb-1">
              {[
                { id: 'all', label: 'All' },
                { id: 'sent', label: 'Sent' },
                { id: 'failed', label: 'Failed' },
              ].map((tab) => {
                const isActive = statusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    className={`min-h-[44px] min-w-[44px] px-3 py-2 rounded-[16px] type-caption font-medium whitespace-nowrap transition-colors flex items-center gap-1.5 ${
                      isActive
                        ? 'bg-[var(--accent)] text-[var(--accent-foreground)]'
                        : 'glass-flat text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Logs List */}
          {filteredLogs.length === 0 ? (
            <div className="py-8">
              <EmptyState
                icon={<FileText className="w-7 h-7" />}
                title="No reminders sent yet"
                description={
                  searchQuery
                    ? 'No reminder logs matched your search.'
                    : 'Reminders will be logged here automatically.'
                }
              />
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredLogs.map((log) => {
                const isDelivered = log.status === 'delivered';
                const isSent = log.status === 'sent';
                const isFailed = log.status === 'failed';

                return (
                  <div
                    key={log.id}
                    className="p-3.5 rounded-[24px] border border-[var(--border-hairline)] bg-[var(--bg-glass)] text-[var(--text-primary)] space-y-2"
                  >
                    {/* Header: Status badge, timestamp, borrower */}
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-2">
                        {/* Status Badge */}
                        <span
                          className={`inline-flex items-center gap-1 type-caption font-semibold px-2 py-0.5 rounded-full border ${
                            isDelivered
                              ? 'bg-[var(--semantic-success-subtle)] text-[var(--semantic-success)] border-[var(--semantic-success)]'
                              : isSent
                              ? 'bg-[var(--accent)] text-[var(--accent-foreground)] border-transparent'
                              : 'bg-[var(--semantic-expense-subtle)] text-[var(--semantic-expense)] border-[var(--semantic-expense)]'
                          }`}
                        >
                          {isDelivered && <CheckCircle className="w-3 h-3" weight="bold" />}
                          {isSent && <PaperPlaneRight className="w-3 h-3" weight="bold" />}
                          {isFailed && <WarningCircle className="w-3 h-3" weight="bold" />}
                          <span className="capitalize">{log.status}</span>
                        </span>

                        {log.borrower_name && (
                          <span className="type-caption font-medium text-[var(--text-primary)] flex items-center gap-1">
                            <User className="w-3 h-3 text-[var(--text-secondary)]" />
                            <span>{log.borrower_name}</span>
                          </span>
                        )}
                      </div>

                      {/* Timestamp */}
                      <div className="type-caption text-[var(--text-secondary)] flex items-center gap-1 font-tabular">
                        <Clock className="w-3 h-3" />
                        <span>{formatDateTime(log.sent_at)}</span>
                      </div>
                    </div>

                    {/* Message Body */}
                    <div className="p-2.5 rounded-[16px] bg-[var(--bg-glass-elevated)] border border-[var(--border-hairline)] type-caption text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap select-text">
                      {isAmountsHidden && !isPeeking ? hideAmountsInText(log.message) : log.message}
                    </div>

                    {/* Footer Actions */}
                    <div className="flex items-center justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => handleCopyMessage(log.message)}
                        className="min-h-[44px] px-2.5 py-1 rounded-lg type-caption text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-glass-elevated)] flex items-center gap-1 transition-colors"
                      >
                        <Copy className="w-3 h-3" />
                        <span>Copy</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </BottomSheet>

      {/* Confirm Clear Dialog */}
      <ConfirmDialog
        isOpen={isConfirmClearOpen}
        onClose={() => setIsConfirmClearOpen(false)}
        onConfirm={handleConfirmClear}
        title="Clear history?"
        description="Your reminder history will be deleted."
        confirmText="Clear history"
        isDestructive={true}
        isLoading={isClearing}
      />
    </>
  );
};
