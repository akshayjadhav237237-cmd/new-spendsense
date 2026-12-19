/**
 * One card per person. Lending to the same person again adds to their card
 * instead of stacking a new one; expand it to see each loan on its own.
 */

import React, { useMemo, useState } from 'react';
import { Bell, CaretDown, Check, FileText, Plus, User } from '@/ui/icons';
import { Avatar } from '../../ui/Avatar';
import { Button } from '../../ui/button';
import { RowActionMenu } from '../../ui/RowActionMenu';
import { formatINR } from '../../core/format/currency';
import { cn } from '../../ui/utils';
import type { LendingWithDetails } from '../../db/types';
import { LendingCard, type LendingCardProps } from './LendingCard';
import { isLendingSettled } from './types';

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
        name: l.borrower_name || 'Borrower',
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
          disabled: !loanHandlers.onOpenStatement || !group.borrowerId,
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

    return (
      <div data-borrower-group={group.key} className={cn('rounded-[24px] select-none', allSettled && 'opacity-80')}>
        <div className="glass-flat flex w-full flex-col gap-3 rounded-[24px] p-4">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              className="flex min-h-[48px] min-w-0 flex-1 items-center gap-3 rounded-[16px] text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <span aria-hidden="true" className="shrink-0">
                <Avatar name={group.name} size="md" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate type-headline font-semibold text-[var(--text-primary)]">{group.name}</span>
                <span className="block truncate type-footnote text-[var(--text-tertiary)]">
                  {count} loans · last on{' '}
                  {new Date(group.latest).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                </span>
              </span>
            </button>
            <div className="shrink-0 pl-1 text-right">
              <div className="type-headline font-bold font-tabular text-[var(--text-primary)] whitespace-nowrap">
                {formatINR(shown, { showDecimals: !Number.isInteger(shown) })}
              </div>
              <div
                className={cn(
                  'type-caption font-semibold',
                  allSettled ? 'text-[var(--semantic-success-fg)]' : 'text-[var(--semantic-warning-fg)]'
                )}
              >
                {allSettled ? 'All paid' : group.type === 'borrowed' ? 'You owe' : 'Owes you'}
              </div>
            </div>
            <RowActionMenu items={menuItems} ariaLabel={`Actions for ${group.name}`} />
          </div>

          <div className="space-y-1.5">
            <div
              role="progressbar"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`Paid back: ${pct}%`}
              className="relative h-1.5 w-full overflow-hidden rounded-full bg-[var(--accent-subtle)]"
            >
              <div
                style={{ width: `${pct}%` }}
                className={cn(
                  'h-full rounded-full transition-[width]',
                  allSettled ? 'bg-[var(--semantic-success-fg)]' : 'bg-[var(--accent)]'
                )}
              />
            </div>
            <div className="flex items-center justify-between type-caption text-[var(--text-tertiary)] font-tabular">
              <span className="truncate">
                {formatINR(group.lent - group.remaining, { showDecimals: false })} back of{' '}
                {formatINR(group.lent, { showDecimals: false })}
              </span>
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                aria-expanded={expanded}
                className="-mr-2 flex min-h-[44px] shrink-0 items-center gap-1 rounded-full px-2 type-caption font-medium text-[var(--text-secondary)] outline-none hover:text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <span>{expanded ? 'Hide loans' : `Show ${count} loans`}</span>
                <CaretDown size={12} weight="bold" className={cn('transition-transform duration-150', expanded && 'rotate-180')} />
              </button>
            </div>
          </div>

          {!allSettled && (
            <div className={cn('grid gap-2', group.type === 'lent' ? 'grid-cols-2' : 'grid-cols-1')}>
              {group.type === 'lent' && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => onRemindPerson?.(group)}
                  aria-label={`Remind ${group.name}`}
                  className="gap-1.5 type-footnote font-semibold"
                  leftIcon={<Bell size={14} weight="regular" />}
                >
                  Remind
                </Button>
              )}
              <Button
                size="sm"
                onClick={() => onPersonPayment?.(group)}
                aria-label={`Record payment from ${group.name}`}
                className="gap-1 type-footnote font-semibold"
                leftIcon={<Plus size={14} weight="bold" />}
              >
                Payment
              </Button>
            </div>
          )}

          {expanded && (
            <div className="space-y-2 border-t border-[var(--border-hairline)] pt-3">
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
