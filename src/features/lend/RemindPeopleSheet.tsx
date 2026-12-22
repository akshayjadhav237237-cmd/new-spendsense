/**
 * The bell on Lend: everyone who owes money, one row per person with their
 * total. Tap a person to write their reminder.
 */

import React, { useMemo } from 'react';
import { CaretRight } from '@/ui/icons';
import { BottomSheet } from '../../ui/BottomSheet';
import { Avatar } from '../../ui/Avatar';
import { formatFit, roundMoney } from '../../core/format/currency';
import { Money } from '../../ui/Money';
import type { LendingWithDetails } from '../../db/types';
import { openLentLoans, remainingOf } from './personReminder';

export interface RemindPeopleSheetProps {
  isOpen: boolean;
  onClose: () => void;
  lendings: LendingWithDetails[];
  onPick: (borrowerId: string) => void;
}

export const RemindPeopleSheet: React.FC<RemindPeopleSheetProps> = ({ isOpen, onClose, lendings, onPick }) => {
  const people = useMemo(() => {
    const map = new Map<string, { id: string; name: string; total: number; count: number; oldest: number }>();
    for (const l of openLentLoans(lendings)) {
      const id = l.borrower_id;
      const cur = map.get(id) || { id, name: l.borrower_name || 'Someone', total: 0, count: 0, oldest: l.created_at };
      cur.total = roundMoney(cur.total + remainingOf(l));
      cur.count += 1;
      cur.oldest = Math.min(cur.oldest, l.created_at);
      map.set(id, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [lendings]);

  return (
    <BottomSheet isOpen={isOpen} onClose={onClose} title="Who to remind" maxHeight="85vh">
      <div className="pb-4">
        {people.length === 0 ? (
          <p className="py-8 text-center type-subhead text-[var(--text-secondary)]">Nobody owes you anything right now.</p>
        ) : (
          <ul className="glass-flat divide-y divide-[var(--border-hairline)] rounded-[24px]">
            {people.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => onPick(p.id)}
                  className="flex w-full min-h-[64px] items-center gap-3 px-4 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-[24px]"
                >
                  <Avatar name={p.name} size="md" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate type-subhead font-semibold text-[var(--text-primary)]">{p.name}</span>
                    <span className="block truncate type-caption text-[var(--text-tertiary)]">
                      {p.count === 1 ? '1 loan' : `${p.count} loans`}
                    </span>
                  </span>
                  <span className="shrink-0 type-subhead font-semibold font-tabular text-[var(--text-primary)]">
                    <Money amount={p.total} formatter={formatFit} />
                  </span>
                  <CaretRight size={16} className="shrink-0 text-[var(--text-tertiary)]" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </BottomSheet>
  );
};

export default RemindPeopleSheet;
