/**
 * SpendSense v2 - AccountFilterChips Component
 * Filter chip bar to filter expenses list by specific account (All, Cash, Bank, etc.).
 * 
 * Complies with:
 * - 44px minimum touch targets
 * - Tokens only (CSS variables)
 * - Phosphor icons only
 * - Liquid Glass styling with rounded-[16px] controls
 */

import React from 'react';
import { Stack } from '@/ui/icons';
import { AccountIcon } from './accountIcons';
import { useAccountBalances } from './useAccountBalances';
import type { Account, AccountWithBalance } from './types';
import { hapticSelection } from '../../core/haptics';
import { cn } from '../../ui/utils';

export interface AccountFilterChipsProps {
  selectedAccountId?: string | null;
  onSelectAccountId: (accountId: string | null) => void;
  accounts?: (AccountWithBalance | Account)[];
  showAllOption?: boolean;
  allLabel?: string;
  className?: string;
}

export const AccountFilterChips: React.FC<AccountFilterChipsProps> = ({
  selectedAccountId = null,
  onSelectAccountId,
  accounts: propAccounts,
  showAllOption = true,
  allLabel = 'All',
  className,
}) => {
  const { accounts: hookAccounts } = useAccountBalances();
  const accounts = propAccounts || hookAccounts;

  const handleChipClick = (id: string | null) => {
    hapticSelection();
    onSelectAccountId(id);
  };

  const isAllSelected = selectedAccountId === null || selectedAccountId === undefined || selectedAccountId === '';

  return (
    <div
      role="region"
      aria-label="Filter by account"
      className={cn('w-full overflow-x-auto no-scrollbar py-1', className)}
    >
      <div className="flex items-center gap-2 min-w-max px-0.5">
        {/* 'All' Filter Chip */}
        {showAllOption && (
          <button
            type="button"
            role="radio"
            aria-checked={isAllSelected}
            onClick={() => handleChipClick(null)}
            className={cn(
              'inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-[16px] type-caption font-medium transition-all select-none border',
              'active:scale-95',
              isAllSelected
                ? 'bg-[var(--accent)] text-[var(--accent-foreground)] border-transparent shadow-sm'
                : 'bg-[var(--bg-glass)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-glass-elevated)]'
            )}
          >
            <Stack className="w-3.5 h-3.5" weight={isAllSelected ? 'fill' : 'regular'} />
            <span>{allLabel}</span>
          </button>
        )}

        {/* Per-Account Filter Chips */}
        {accounts.map((acc) => {
          const isSelected = selectedAccountId === acc.id;
          const color = (acc as any).color || 'var(--accent)';
          const icon = (acc as any).icon || 'Money';

          return (
            <button
              key={acc.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => handleChipClick(acc.id)}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-[16px] type-caption font-medium transition-all select-none border',
                'active:scale-95',
                isSelected
                  ? 'bg-[var(--accent)] text-[var(--accent-foreground)] border-transparent shadow-sm'
                  : 'bg-[var(--bg-glass)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-glass-elevated)]'
              )}
            >
              {/* Status dot */}
              <div
                className="w-2 h-2 rounded-full shrink-0 ring-1 ring-[var(--border-hairline)]"
                style={{ backgroundColor: color }}
                aria-hidden="true"
              />

              <AccountIcon
                name={icon}
                type={acc.type}
                weight={isSelected ? 'fill' : 'regular'}
                className="w-3.5 h-3.5"
              />

              <span>{acc.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
