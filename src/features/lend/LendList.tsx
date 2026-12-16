/**
 * SpendSense v2.2.0 - LendList Component (W1-6, W1-9)
 * Renders the liquid glass summary card, filter tabs with count badges,
 * "Remind All" batch reminders with staggered delay,
 * empty states per tab, and maps over extracted LendingCard items.
 *
 * RULE: Extracted component so NO hooks are called inside .map()!
 */

import React, { useState, useMemo, useEffect } from 'react';
import {
  HandCoins,
  Bell,
  ArrowDownLeft,
  Users,
  CheckCircle,
  SlidersHorizontal,
  Plus,
} from '@/ui/icons';
import { LendingCard } from './LendingCard';
import { sendBatchReminders } from './reminders';
import { EmptyState } from '../../ui/EmptyState';
import { formatINR } from '../../core/format/currency';
import type { LendingWithDetails } from '../../db/types';
import { isLendingSettled, type LendTab, type LendTypeFilter } from './types';

export type { LendTab, LendTypeFilter };

export interface LendListProps {
  lendings: LendingWithDetails[];
  onAddNew: () => void;
  onEdit: (item: LendingWithDetails) => void;
  onRecordPayment: (item: LendingWithDetails) => void;
  onQuickSettle: (item: LendingWithDetails) => Promise<void>;
  onUndoReturned: (item: LendingWithDetails) => Promise<void>;
  onScheduleReminder?: (item: LendingWithDetails) => void;
  onOpenProfile?: (borrowerId: string) => void;
  onOpenStatement?: (borrowerId: string) => void;
  onDelete?: (item: LendingWithDetails) => void;
}

export const LendList: React.FC<LendListProps> = ({
  lendings,
  onAddNew,
  onEdit,
  onRecordPayment,
  onQuickSettle,
  onUndoReturned,
  onScheduleReminder,
  onOpenProfile,
  onOpenStatement,
  onDelete,
}) => {
  const [activeTab, setActiveTab] = useState<LendTab>('pending');
  const [typeFilter, setTypeFilter] = useState<LendTypeFilter>('all');
  const [isRemindingAll, setIsRemindingAll] = useState<boolean>(false);
  const [visibleLimit, setVisibleLimit] = useState<number>(50);

  useEffect(() => {
    setVisibleLimit(50);
  }, [activeTab, typeFilter]);

  // Compute metrics for liquid glass summary card
  const bannerMetrics = useMemo(() => {
    let pendingToCollect = 0;
    let totalBorrowed = 0;
    const activeBorrowerSet = new Set<string>();

    for (const item of lendings) {
      const remaining =
        item.remaining_amount !== undefined ? item.remaining_amount : item.amount;
      const isItemSettled = isLendingSettled(item);

      if (item.type === 'lent') {
        if (!isItemSettled && remaining > 0) {
          pendingToCollect += remaining;
          activeBorrowerSet.add(item.borrower_id || item.borrower_name || item.id);
        }
      } else if (item.type === 'borrowed') {
        totalBorrowed += item.amount;
      }
    }

    return {
      pendingToCollect,
      totalBorrowed,
      activeBorrowersCount: activeBorrowerSet.size,
    };
  }, [lendings]);

  // Tab counts
  const tabCounts = useMemo(() => {
    let pending = 0;
    let returned = 0;

    for (const item of lendings) {
      if (!isLendingSettled(item)) {
        pending++;
      } else {
        returned++;
      }
    }

    return {
      pending,
      returned,
      all: lendings.length,
    };
  }, [lendings]);

  // Filtered list based on active tab and type filter
  const displayedItems = useMemo(() => {
    return lendings.filter((item) => {
      // 1. Tab filter
      const isItemSettled = isLendingSettled(item);

      if (activeTab === 'pending' && isItemSettled) return false;
      if (activeTab === 'returned' && !isItemSettled) return false;

      // 2. Type filter
      if (typeFilter !== 'all' && item.type !== typeFilter) return false;

      return true;
    });
  }, [lendings, activeTab, typeFilter]);

  // Pending lent loans eligible for batch reminders
  const pendingLentLoans = useMemo(() => {
    return lendings.filter((item) => {
      const remaining =
        item.remaining_amount !== undefined ? item.remaining_amount : item.amount;
      return item.type === 'lent' && !isLendingSettled(item) && remaining > 0;
    });
  }, [lendings]);

  const handleRemindAll = async () => {
    if (isRemindingAll || pendingLentLoans.length === 0) return;
    try {
      setIsRemindingAll(true);
      await sendBatchReminders(pendingLentLoans);
    } finally {
      setIsRemindingAll(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. Flat Summary Card */}
      <div className="relative overflow-hidden rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-2.5">

        <div className="relative z-10 flex items-center justify-between gap-3 min-h-[44px]">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[12px] bg-[var(--accent-subtle)] text-[var(--accent)] border border-[var(--border-hairline)] type-caption font-semibold tracking-wide">
            <HandCoins size={14} weight="regular" />
            <span>To Collect</span>
          </span>

          {/* Remind All Action with 44px min touch target */}
          {pendingLentLoans.length > 0 && (
            <button
              type="button"
              onClick={handleRemindAll}
              disabled={isRemindingAll}
              aria-label={`${isRemindingAll ? 'Sending...' : 'Remind All'} — Send reminders to ${pendingLentLoans.length} borrowers`}
              className="min-h-[44px] px-3.5 py-2 rounded-[12px] bg-[var(--bg-glass-elevated)] hover:bg-[var(--bg-surface)] active:scale-95 text-[var(--text-primary)] border border-[var(--border-hairline)] flex items-center gap-1.5 type-caption font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:opacity-50 select-none shadow-sm"
              title="Remind all borrowers"
            >
              <Bell size={14} weight={isRemindingAll ? 'fill' : 'regular'} />
              <span>{isRemindingAll ? 'Sending...' : 'Remind All'}</span>
            </button>
          )}
        </div>

        {/* Big formatted pending to collect */}
        <div className="relative z-10 type-large-title font-bold tracking-tight text-[var(--text-primary)] font-tabular">
          {formatINR(bannerMetrics.pendingToCollect)}
        </div>

        {/* Sub-metrics: Total Borrowed & Active Borrowers with concentric 16px inner radius */}
        <div className="relative z-10 pt-3 border-t border-[var(--border-hairline)] flex items-center justify-between text-[var(--text-secondary)] flex-wrap gap-2.5">
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[16px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] type-footnote">
            <Users size={14} weight="regular" className="text-[var(--text-secondary)]" />
            <span>
              <strong className="text-[var(--text-primary)] font-semibold font-tabular">
                {bannerMetrics.activeBorrowersCount}
              </strong>{' '}
              Borrowers
            </span>
          </div>

          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[16px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] type-footnote">
            <ArrowDownLeft size={14} weight="bold" className="text-[var(--semantic-warning)]" />
            <span>
              Borrowed:{' '}
              <strong className="text-[var(--text-primary)] font-semibold font-tabular">
                {formatINR(bannerMetrics.totalBorrowed)}
              </strong>
            </span>
          </div>
        </div>
      </div>

      {/* 2. Filter Tabs: "Pending", "Returned", "All" with concentric radii & 44px min touch targets */}
      <div className="flex items-center justify-between gap-2 flex-wrap min-w-0">
        <div
          role="tablist"
          aria-label="Lending filters"
          className="flex flex-wrap items-center gap-1 p-1 rounded-[16px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] select-none max-w-full"
        >
          {/* Pending Tab */}
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'pending'}
            onClick={() => setActiveTab('pending')}
            className={`relative min-h-[44px] min-w-[44px] px-2.5 sm:px-3.5 py-2 type-caption font-semibold rounded-[12px] flex items-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
              activeTab === 'pending'
                ? 'bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] text-[var(--text-primary)]'
                : 'border border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span className="relative z-10 flex items-center gap-1">
              <span>Pending</span>
              <span className="type-caption font-bold font-tabular px-1.5 py-0.5 rounded-full bg-[var(--semantic-warning-bg)] text-[var(--semantic-warning-fg)] border border-[var(--semantic-warning-border)]">
                {tabCounts.pending}
              </span>
            </span>
          </button>

          {/* Returned Tab */}
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'returned'}
            onClick={() => setActiveTab('returned')}
            className={`relative min-h-[44px] min-w-[44px] px-2.5 sm:px-3.5 py-2 type-caption font-semibold rounded-[12px] flex items-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
              activeTab === 'returned'
                ? 'bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] text-[var(--text-primary)]'
                : 'border border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span className="relative z-10 flex items-center gap-1">
              <span>Returned</span>
              <span className="type-caption font-bold font-tabular px-1.5 py-0.5 rounded-full bg-[var(--semantic-success-bg)] text-[var(--semantic-success-fg)] border border-[var(--semantic-success-border)]">
                {tabCounts.returned}
              </span>
            </span>
          </button>

          {/* All Tab */}
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'all'}
            onClick={() => setActiveTab('all')}
            className={`relative min-h-[44px] min-w-[44px] px-2.5 sm:px-3.5 py-2 type-caption font-semibold rounded-[12px] flex items-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
              activeTab === 'all'
                ? 'bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] text-[var(--text-primary)]'
                : 'border border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span className="relative z-10 flex items-center gap-1">
              <span>All</span>
              <span className="type-caption font-bold font-tabular px-1.5 py-0.5 rounded-full bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-hairline)]">
                {tabCounts.all}
              </span>
            </span>
          </button>
        </div>

        {/* Secondary Type Filter: All / Lent / Borrowed with 44px touch target */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() =>
              setTypeFilter(typeFilter === 'all' ? 'lent' : typeFilter === 'lent' ? 'borrowed' : 'all')
            }
            aria-label={`Filter: ${typeFilter}`}
            className="min-h-[44px] px-3.5 py-2 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] flex items-center gap-1.5 type-caption font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            title="Filter by Lent or Borrowed"
          >
            <SlidersHorizontal size={14} weight="regular" className="text-[var(--text-secondary)]" />
            <span className="capitalize">{typeFilter === 'all' ? 'Filter' : typeFilter}</span>
          </button>
        </div>
      </div>

      {/* 3. Empty States per Tab */}
      {displayedItems.length === 0 ? (
        <div key={activeTab}>
          {activeTab === 'pending' && (
            <EmptyState
              icon={<CheckCircle size={28} weight="fill" className="text-[var(--semantic-success)]" />}
              title="All Loans Settled"
              description="You have no pending balances to collect or repay."
              action={{
                label: 'Add New Loan',
                onClick: onAddNew,
                variant: 'primary',
              }}
            />
          )}

          {activeTab === 'returned' && (
            <EmptyState
              icon={<HandCoins size={28} weight="regular" className="text-[var(--accent)]" />}
              title="No Settled Loans Yet"
              description="Completed and fully settled loans will appear here."
              action={{
                label: 'Add Loan',
                onClick: onAddNew,
                variant: 'secondary',
              }}
            />
          )}

          {activeTab === 'all' && (
            <EmptyState
              icon={<HandCoins size={28} weight="regular" className="text-[var(--text-secondary)]" />}
              title="No Loans Tracked"
              description="Track money lent to or borrowed from others."
              action={{
                label: 'Add First Loan',
                onClick: onAddNew,
                variant: 'primary',
                icon: <Plus size={16} weight="bold" />,
              }}
            />
          )}
        </div>
      ) : (
        /* 4. Paginated List of Memoized Lending Cards */
        <div className="space-y-3">
          {displayedItems.slice(0, visibleLimit).map((item) => (
            <LendingCard
              key={item.id}
              item={item}
              onEdit={onEdit}
              onRecordPayment={onRecordPayment}
              onQuickSettle={onQuickSettle}
              onUndoReturned={onUndoReturned}
              onScheduleReminder={onScheduleReminder}
              onOpenProfile={onOpenProfile}
              onOpenStatement={onOpenStatement}
              onDelete={onDelete}
            />
          ))}
          {displayedItems.length > visibleLimit && (
            <div className="pt-2 flex justify-center">
              <button
                type="button"
                onClick={() => setVisibleLimit((prev) => prev + 50)}
                className="min-h-[44px] px-4 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] type-caption font-medium"
              >
                Show more ({displayedItems.length - visibleLimit} remaining)
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
