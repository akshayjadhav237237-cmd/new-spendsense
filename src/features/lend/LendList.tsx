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
  CheckCircle,
  SlidersHorizontal,
  Plus,
} from '@/ui/icons';
import { LendingCard } from './LendingCard';
import { BorrowerGroupCard, groupLoansByPerson, type BorrowerGroup } from './BorrowerGroupCard';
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
  /** Remind a person about everything they owe. */
  onRemindPerson?: (borrowerId: string) => void;
  /** Record one payment from a person, spread over their open loans. */
  onPersonPayment?: (borrowerId: string, type: 'lent' | 'borrowed') => void;
  onSettleAll?: (group: BorrowerGroup) => void;
  /** Bell: pick who to remind. */
  onRemindAll?: () => void;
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
  onRemindPerson,
  onPersonPayment,
  onSettleAll,
  onRemindAll,
}) => {
  const [activeTab, setActiveTab] = useState<LendTab>('pending');
  const [typeFilter, setTypeFilter] = useState<LendTypeFilter>('all');
  const [visibleLimit, setVisibleLimit] = useState<number>(30);

  useEffect(() => {
    setVisibleLimit(30);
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

  // One entry per person, so lending to someone again doesn't stack another card.
  const groups = useMemo(() => groupLoansByPerson(displayedItems), [displayedItems]);
  const owingPeople = useMemo(
    () => new Set(pendingLentLoans.map((l) => l.borrower_id || l.borrower_name)).size,
    [pendingLentLoans]
  );

  const typeFilterActive = typeFilter !== 'all';

  return (
    <div className="space-y-4">
      {/* Summary: money to collect, with remind-all and add */}
      <div className="flex items-start justify-between gap-3 px-1 pt-1">
        <div className="min-w-0">
          <p className="type-footnote text-[var(--text-tertiary)]">To collect</p>
          <p className="truncate type-large-title font-bold font-tabular text-[var(--text-primary)]">
            {formatINR(bannerMetrics.pendingToCollect, { showDecimals: !Number.isInteger(bannerMetrics.pendingToCollect) })}
          </p>
          <p className="type-footnote text-[var(--text-tertiary)]">
            {bannerMetrics.activeBorrowersCount} {bannerMetrics.activeBorrowersCount === 1 ? 'borrower' : 'borrowers'}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {pendingLentLoans.length > 0 && (
            <button
              type="button"
              onClick={() => onRemindAll?.()}
              aria-label={`Remind people who owe you (${owingPeople})`}
              title="Remind people who owe you"
              className="glass-flat flex h-11 w-11 min-h-[44px] min-w-[44px] select-none items-center justify-center rounded-full text-[var(--text-secondary)] outline-none transition-all hover:text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:scale-95 disabled:opacity-50"
            >
              <Bell size={20} weight="regular" />
            </button>
          )}
          <button
            type="button"
            onClick={onAddNew}
            aria-label="Add loan"
            className="flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-foreground)] shadow-[0_6px_18px_-6px_var(--accent)] outline-none transition-transform focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 active:scale-95"
          >
            <Plus size={22} weight="regular" />
          </button>
        </div>
      </div>

      {/* Tabs + lent/borrowed filter */}
      <div className="flex items-center gap-2">
        <div role="tablist" aria-label="Lending filters" className="flex min-w-0 flex-1 select-none items-center rounded-[18px] bg-[var(--accent-subtle)] p-1">
          {(
            [
              { id: 'pending', label: 'Pending' },
              { id: 'returned', label: 'Returned' },
              { id: 'all', label: 'All' },
            ] as Array<{ id: LendTab; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex min-h-[44px] min-w-[44px] flex-1 items-center justify-center rounded-[14px] px-2 type-footnote transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                activeTab === tab.id
                  ? 'bg-[var(--bg-glass-strong)] font-semibold text-[var(--accent)] shadow-[var(--glass-shadow)]'
                  : 'font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() =>
            setTypeFilter(typeFilter === 'all' ? 'lent' : typeFilter === 'lent' ? 'borrowed' : 'all')
          }
          aria-label={`Filter: ${typeFilter}`}
          title="Filter by lent or borrowed"
          className={`flex h-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
            typeFilterActive
              ? 'bg-[var(--accent-subtle)] px-3 type-footnote font-semibold capitalize text-[var(--accent)]'
              : 'glass-flat w-11 text-[var(--text-secondary)]'
          }`}
        >
          <SlidersHorizontal size={18} weight="regular" />
          {typeFilterActive && <span>{typeFilter}</span>}
        </button>
      </div>

      {/* 3. Empty States per Tab */}
      {displayedItems.length === 0 ? (
        <div key={activeTab}>
          {activeTab === 'pending' && (
            <EmptyState
              icon={<CheckCircle size={28} weight="fill" className="text-[var(--semantic-success)]" />}
              title="All settled"
              description="Nobody owes you, and you owe nobody."
              action={{
                label: 'Add loan',
                onClick: onAddNew,
                variant: 'primary',
              }}
            />
          )}

          {activeTab === 'returned' && (
            <EmptyState
              icon={<HandCoins size={28} weight="regular" className="text-[var(--accent)]" />}
              title="Nothing settled yet"
              description="Paid-back loans show up here."
              action={{
                label: 'Add loan',
                onClick: onAddNew,
                variant: 'secondary',
              }}
            />
          )}

          {activeTab === 'all' && (
            <EmptyState
              icon={<HandCoins size={28} weight="regular" className="text-[var(--text-secondary)]" />}
              title="No loans yet"
              description="Keep track of money you lend or borrow."
              action={{
                label: 'Add loan',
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
          {groups.slice(0, visibleLimit).map((group) => {
            const handlers = {
              onEdit,
              onRecordPayment,
              onQuickSettle,
              onUndoReturned,
              onScheduleReminder,
              onOpenProfile,
              onOpenStatement,
              onDelete,
              onRemind: onRemindPerson ? (l: LendingWithDetails) => onRemindPerson(l.borrower_id) : undefined,
            };
            return group.loans.length === 1 ? (
              <LendingCard key={group.key} item={group.loans[0]} {...handlers} />
            ) : (
              <BorrowerGroupCard
                key={group.key}
                group={group}
                {...handlers}
                onRemindPerson={(g) => onRemindPerson?.(g.borrowerId)}
                onPersonPayment={(g) => onPersonPayment?.(g.borrowerId, g.type)}
                onSettleAll={onSettleAll}
              />
            );
          })}
          {groups.length > visibleLimit && (
            <div className="pt-2 flex justify-center">
              <button
                type="button"
                onClick={() => setVisibleLimit((prev) => prev + 30)}
                className="glass-flat min-h-[44px] rounded-full px-5 type-footnote font-medium text-[var(--text-primary)]"
              >
                Show more ({groups.length - visibleLimit})
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
