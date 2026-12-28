/**
 * One card per person. Lending to the same person again adds to their card
 * instead of stacking a new one; expand it to see each loan on its own.
 */

import React, { useMemo, useState } from 'react';
import { Bell, CaretDown, Check, FileText, Plus, User } from '@/ui/icons';
import { Avatar } from '../../ui/Avatar';
import { RowActionMenu } from '../../ui/RowActionMenu';
import { Money } from '../../ui/Money';
import { formatFit, formatFitShort } from '../../core/format/currency';
import { cn } from '../../ui/utils';
import type { LendingWithDetails } from '../../db/types';
import { LendingCard, type LendingCardProps } from './LendingCard';
import { isLendingSettled } from './types';
import { getDueInfo, DUE_TONE_CLASS } from './dueDate';

export interface BorrowerGroup {
  key: string;
  borrowerId: string;
  name: string;
  phone?: string | null;
  type: 'lent' | 'borrowed';
  loans: LendingWithDetails[];
  lent: number;
  paid: number;
  remaining: number;
  openCount: number;
  latest: number;
}

const remainingOf = (l: LendingWithDetails) =>
  Math.max(0, l.remaining_amount !== undefined ? l.remaining_amount : l.amount || 0);

/** Groups loans by person and direction, keeping the incoming order of people. */
export function groupLoansByPerson(loans: LendingWithDetails[]): BorrowerGroup[] {
  const map = new Map<string, BorrowerGroup>();
  for (const l of loans) {
    const type = l.type === 'borrowed' ? 'borrowed' : 'lent';
    const pid = l.borrower_id || l.borrower_name || l.id;
    const key = `${pid}|${type}`;
    let g = map.get(key);
    if (!g) {
      g = {
        key,
        borrowerId: l.borrower_id,
        name: l.borrower_name || 'Someone',
        phone: l.borrower_phone,
        type,
        loans: [],
        lent: 0,
        paid: 0,
        remaining: 0,
        openCount: 0,
        latest: 0,
      };
      map.set(key, g);
    }
    g.loans.push(l);
    g.lent += l.amount || 0;
    g.paid += l.total_paid || 0;
    if (!isLendingSettled(l)) {
      g.remaining += remainingOf(l);
      g.openCount += 1;
    }
    g.latest = Math.max(g.latest, l.created_at || 0);
  }
  for (const g of map.values()) {
    g.loans.sort((a, b) => b.created_at - a.created_at);
    g.lent = Math.round(g.lent * 100) / 100;
    g.paid = Math.round(g.paid * 100) / 100;
    g.remaining = Math.round(g.remaining * 100) / 100;
  }
  return Array.from(map.values());
}

type LoanHandlers = Omit<LendingCardProps, 'item' | 'compact'>;

export interface BorrowerGroupCardProps extends LoanHandlers {
  group: BorrowerGroup;
  onRemindPerson?: (group: BorrowerGroup) => void;
  onPersonPayment?: (group: BorrowerGroup) => void;
  onSettleAll?: (group: BorrowerGroup) => void;
}

export const BorrowerGroupCard: React.FC<BorrowerGroupCardProps> = React.memo(
  ({ group, onRemindPerson, onPersonPayment, onSettleAll, ...loanHandlers }) => {
    const [expanded, setExpanded] = useState(false);
    const [visible, setVisible] = useState(20);
    const allSettled = group.openCount === 0;
    const shown = allSettled ? group.lent : group.remaining;
    const pct = group.lent > 0 ? Math.min(100, Math.round(((group.lent - group.remaining) / group.lent) * 100)) : 0;
    const count = group.loans.length;

    const menuItems = useMemo(
      () => [
        {
          id: 'profile',
          label: 'Profile',
          icon: <User size={16} weight="regular" />,
          disabled: !loanHandlers.onOpenProfile || !group.borrowerId,
          onSelect: () => loanHandlers.onOpenProfile?.(group.borrowerId),
        },
        {
          id: 'statement',
          label: 'Statement',
          icon: <FileText size={16} weight="regular" />,
          // A statement lists what they owe you, so there's none for money you borrowed.
          disabled: !loanHandlers.onOpenStatement || !group.borrowerId || group.type === 'borrowed',
          onSelect: () => loanHandlers.onOpenStatement?.(group.borrowerId),
        },
        {
          id: 'settle-all',
          label: 'Mark all as paid',
          icon: <Check size={16} weight="regular" />,
          disabled: allSettled || !onSettleAll,
          onSelect: () => onSettleAll?.(group),
        },
      ],
      [group, allSettled, onSettleAll, loanHandlers.onOpenProfile, loanHandlers.onOpenStatement]
    );

    // The most urgent open due date speaks for the whole person.
    const due = useMemo(() => {
      let best: ReturnType<typeof getDueInfo> = null;
      for (const l of group.loans) {
        const d = getDueInfo(l.due_date, isLendingSettled(l));
        if (d && (!best || d.daysLeft < best.daysLeft)) best = d;
      }
      return best;
    }, [group.loans]);

    const lastOn = new Date(group.latest).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

    return (
      <div data-borrower-group={group.key} className={cn('rounded-[22px] select-none', allSettled && 'opacity-80')}>
        <div className="glass-flat flex w-full flex-col gap-1.5 rounded-[22px] px-3 py-2.5">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              aria-label={`${group.name}, ${count} loans. ${expanded ? 'Hide loans' : 'Show loans'}`}
              className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 rounded-[14px] text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <span aria-hidden="true" className="shrink-0">
                <Avatar name={group.name} size="sm" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1 type-subhead font-semibold text-[var(--text-primary)]">
                  <span className="truncate">{group.name}</span>
                  <CaretDown size={12} weight="bold" className={cn('shrink-0 text-[var(--text-tertiary)] transition-transform duration-150', expanded && 'rotate-180')} />
                </span>
                <span className="block truncate type-caption text-[var(--text-tertiary)]">
                  {due ? <span className={cn('font-semibold', DUE_TONE_CLASS[due.tone])}>{due.label}</span> : `${count} loans · last ${lastOn}`}
                  {due ? ` · ${count} loans` : ''}
                </span>
              </span>
            </button>
            <div className="shrink-0 pl-1 text-right">
              <div className="type-subhead font-bold font-tabular text-[var(--text-primary)] whitespace-nowrap">
                <Money amount={shown} formatter={formatFit} />
              </div>
              <div
                className={cn(
                  'type-caption font-medium',
                  allSettled
                    ? 'text-[var(--semantic-success-fg)]'
                    : due?.tone === 'danger'
                    ? DUE_TONE_CLASS.danger
                    : 'text-[var(--text-tertiary)]'
                )}
              >
                {allSettled ? 'All paid' : due?.tone === 'danger' ? 'Overdue' : group.type === 'borrowed' ? 'You owe' : 'Owes you'}
              </div>
            </div>
            <RowActionMenu items={menuItems} ariaLabel={`Actions for ${group.name}`} />
          </div>

          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1 space-y-1">
              <div
                role="progressbar"
                aria-valuenow={pct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`Paid back: ${pct}%`}
                className="relative h-1 w-full overflow-hidden rounded-full bg-[var(--accent-subtle)]"
              >
                <div
                  style={{ width: `${pct}%` }}
                  className={cn(
                    'h-full rounded-full transition-[width]',
                    allSettled
                      ? 'bg-[var(--semantic-success-fg)]'
                      : due?.tone === 'danger'
                      ? 'bg-[var(--semantic-expense-fg)]'
                      : 'bg-[var(--accent)]'
                  )}
                />
              </div>
              <div className="truncate type-caption text-[var(--text-tertiary)] font-tabular">
                <Money amount={group.lent - group.remaining} formatter={formatFitShort} /> of{' '}
                <Money amount={group.lent} formatter={formatFitShort} /> back
              </div>
            </div>

            {!allSettled && (
              <div className="flex shrink-0 items-center gap-1.5">
                {group.type === 'lent' && (
                  <button
                    type="button"
                    onClick={() => onRemindPerson?.(group)}
                    aria-label={`Remind ${group.name}`}
                    className="glass-flat flex h-11 w-11 items-center justify-center rounded-full text-[var(--text-secondary)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:scale-95"
                  >
                    <Bell size={18} weight="regular" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onPersonPayment?.(group)}
                  aria-label={`Record payment ${group.type === 'borrowed' ? 'to' : 'from'} ${group.name}`}
                  className="flex min-h-[44px] items-center gap-1 rounded-full bg-[var(--accent)] px-3.5 type-footnote font-semibold text-[var(--accent-foreground)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 active:scale-95"
                >
                  <Plus size={14} weight="bold" />
                  Payment
                </button>
              </div>
            )}
          </div>

          {expanded && (
            <div className="space-y-1.5 border-t border-[var(--border-hairline)] pt-2">
              {group.loans.slice(0, visible).map((loan) => (
                <LendingCard key={loan.id} item={loan} compact {...loanHandlers} />
              ))}
              {count > visible && (
                <button
                  type="button"
                  onClick={() => setVisible((v) => v + 20)}
                  className="glass-flat w-full min-h-[44px] rounded-full type-footnote font-medium text-[var(--text-primary)]"
                >
                  Show more ({count - visible})
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }
);

BorrowerGroupCard.displayName = 'BorrowerGroupCard';
