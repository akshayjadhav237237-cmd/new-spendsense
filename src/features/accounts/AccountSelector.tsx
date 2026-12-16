/**
 * SpendSense v2 - AccountSelector Component
 * Dropdown / pill selector for Add Expense and Add Lending forms.
 * Displays account name, stroke icon, color indicator, and live balance.
 * 
 * Complies with:
 * - Liquid Glass look with Light and Dark mode
 * - Tokens only (CSS variables)
 * - Phosphor icons only
 * - 7-step typography scale + .font-tabular
 */

import React, { useState, useRef, useEffect, useId } from 'react';
import { CaretDown, Check } from '@/ui/icons';
import { AccountIcon } from './accountIcons';
import { useAccountBalances } from './useAccountBalances';
import type { Account, AccountWithBalance } from './types';
import { formatINR } from '../../core/format';
import { hapticSelection } from '../../core/haptics';
import { cn } from '../../ui/utils';

export interface AccountSelectorProps {
  value?: string;
  onChange?: (accountId: string) => void;
  label?: string;
  error?: string;
  helperText?: string;
  accounts?: (AccountWithBalance | Account)[];
  disabled?: boolean;
  showBalance?: boolean;
  variant?: 'dropdown' | 'pills';
  className?: string;
  id?: string;
  required?: boolean;
}

export const AccountSelector: React.FC<AccountSelectorProps> = ({
  value,
  onChange,
  label = 'Account',
  error,
  helperText,
  accounts: propAccounts,
  disabled = false,
  showBalance = true,
  variant = 'dropdown',
  className,
  id: customId,
  required = false,
}) => {
  const generatedId = useId();
  const inputId = customId || generatedId;
  const menuRef = useRef<HTMLDivElement>(null);

  const { accounts: hookAccounts, loading } = useAccountBalances();
  const accounts = propAccounts || hookAccounts;

  const [isOpen, setIsOpen] = useState(false);

  // Determine currently selected account
  const selectedAccount = accounts.find((a) => a.id === value) || accounts.find((a) => a.is_default === 1) || accounts[0];

  // Auto-select default account if no value set
  useEffect(() => {
    if (!value && selectedAccount && onChange) {
      onChange(selectedAccount.id);
    }
  }, [value, selectedAccount, onChange]);

  // Close dropdown on click outside
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const handleSelect = (accId: string) => {
    if (disabled) return;
    hapticSelection();
    onChange?.(accId);
    setIsOpen(false);
  };

  const getLiveBalance = (acc: Account | AccountWithBalance): number => {
    return (acc as AccountWithBalance).live_balance ?? acc.balance ?? 0;
  };

  const getAccountColor = (acc: any): string => {
    return acc.color || 'var(--accent)';
  };

  const getAccountIcon = (acc: any): string => {
    return acc.icon || 'Money';
  };

  return (
    <div className={cn('w-full flex flex-col gap-1.5', className)} ref={menuRef}>
      {label && (
        <label
          htmlFor={inputId}
          className="type-caption uppercase tracking-wider text-[var(--text-secondary)] select-none flex items-center justify-between"
        >
          <span>
            {label}
            {required && <span className="text-[var(--semantic-expense)] ml-0.5">*</span>}
          </span>
          {error && (
            <span className="text-[var(--semantic-expense)] font-normal normal-case type-caption">
              {error}
            </span>
          )}
        </label>
      )}

      {variant === 'pills' ? (
        // Pill Bar Layout
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
          {accounts.map((acc) => {
            const isSelected = selectedAccount?.id === acc.id;
            const balance = getLiveBalance(acc);
            const color = getAccountColor(acc);
            const icon = getAccountIcon(acc);

            return (
              <button
                key={acc.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                disabled={disabled}
                onClick={() => handleSelect(acc.id)}
                className={cn(
                  'min-h-[40px] px-3.5 py-1.5 rounded-xl type-caption font-medium border flex items-center gap-2 transition-all select-none',
                  isSelected
                    ? 'bg-[var(--accent)] text-[var(--accent-foreground)] border-transparent shadow-sm'
                    : 'bg-[var(--bg-glass)] text-[var(--text-primary)] border-[var(--border-hairline)] hover:bg-[var(--bg-glass-elevated)]',
                  disabled && 'opacity-50 pointer-events-none'
                )}
              >
                <div
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: color }}
                />
                <AccountIcon name={icon} type={acc.type} className="w-4 h-4 shrink-0" weight={isSelected ? 'fill' : 'regular'} />
                <span className="font-semibold">{acc.name}</span>
                {showBalance && (
                  <span
                    className={cn(
                      'type-caption font-tabular opacity-80 pl-1',
                      isSelected ? 'text-[var(--accent-foreground)]' : 'text-[var(--text-secondary)]'
                    )}
                  >
                    ({formatINR(balance, { showDecimals: false })})
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ) : (
        // Modern Accessible Dropdown Selector
        <div className="relative w-full">
          <button
            id={inputId}
            type="button"
            role="combobox"
            aria-expanded={isOpen}
            aria-haspopup="listbox"
            aria-controls={`${inputId}-listbox`}
            disabled={disabled || accounts.length === 0}
            onClick={() => {
              if (!disabled) {
                hapticSelection();
                setIsOpen((prev) => !prev);
              }
            }}
            className={cn(
              'w-full min-h-[44px] h-11 px-3.5 py-2 type-subhead rounded-xl bg-[var(--bg-glass)] text-[var(--text-primary)] border transition-all select-none',
              'flex items-center justify-between gap-2.5 text-left',
              error ? 'border-[var(--semantic-expense)]' : 'border-[var(--border-glass)] hover:border-[var(--border-hairline)]',
              disabled && 'opacity-50 cursor-not-allowed'
            )}
          >
            {selectedAccount ? (
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div
                  className="w-2.5 h-2.5 rounded-full shrink-0 ring-1 ring-[var(--border-hairline)]"
                  style={{ backgroundColor: getAccountColor(selectedAccount) }}
                  aria-hidden="true"
                />
                <AccountIcon
                  name={getAccountIcon(selectedAccount)}
                  type={selectedAccount.type}
                  className="w-4 h-4 shrink-0 text-[var(--text-primary)]"
                />
                <span className="font-medium truncate text-[var(--text-primary)]">
                  {selectedAccount.name}
                </span>
                {showBalance && (
                  <span className="ml-auto shrink-0 type-footnote font-tabular text-[var(--text-secondary)]">
                    {formatINR(getLiveBalance(selectedAccount), { showDecimals: false })}
                  </span>
                )}
              </div>
            ) : (
              <span className="text-[var(--text-tertiary)]">
                {loading ? 'Loading...' : 'Select account'}
              </span>
            )}
            <CaretDown
              className={cn(
                'w-4 h-4 shrink-0 text-[var(--text-secondary)] transition-transform duration-200',
                isOpen && 'transform rotate-180'
              )}
            />
          </button>

          {/* Dropdown Menu */}
          {isOpen && (
            <div
              id={`${inputId}-listbox`}
              role="listbox"
              aria-label={label}
              className={cn(
                'absolute left-0 right-0 top-full mt-1.5 z-50',
                'glass-card-elevated rounded-2xl border border-[var(--border-glass)] shadow-[var(--shadow-glass)] overflow-hidden',
                'max-h-60 overflow-y-auto divide-y divide-[var(--border-hairline)] py-1'
              )}
            >
              {accounts.map((acc) => {
                const isSelected = selectedAccount?.id === acc.id;
                const balance = getLiveBalance(acc);
                const color = getAccountColor(acc);
                const icon = getAccountIcon(acc);

                return (
                  <button
                    key={acc.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => handleSelect(acc.id)}
                    className={cn(
                      'w-full min-h-[44px] px-3.5 py-2.5 type-subhead flex items-center justify-between gap-3 transition-colors text-left',
                      isSelected
                        ? 'bg-[var(--accent-subtle)] text-[var(--accent)] font-medium'
                        : 'hover:bg-[var(--bg-glass-elevated)] text-[var(--text-primary)]'
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div
                        className="w-2.5 h-2.5 rounded-full shrink-0 ring-1 ring-[var(--border-hairline)]"
                        style={{ backgroundColor: color }}
                        aria-hidden="true"
                      />
                      <AccountIcon
                        name={icon}
                        type={acc.type}
                        weight={isSelected ? 'fill' : 'regular'}
                        className={cn(
                          'w-4 h-4 shrink-0',
                          isSelected ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'
                        )}
                      />
                      <span className="truncate">{acc.name}</span>
                      {acc.is_default === 1 && (
                        <span className="type-caption px-1.5 py-0.5 rounded-md bg-[var(--bg-glass)] text-[var(--text-tertiary)] uppercase tracking-wider">
                          Default
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {showBalance && (
                        <span className="type-footnote font-tabular text-[var(--text-secondary)]">
                          {formatINR(balance, { showDecimals: false })}
                        </span>
                      )}
                      {isSelected && (
                        <Check className="w-4 h-4 text-[var(--accent)]" weight="bold" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {helperText && !error && (
        <span className="type-caption text-[var(--text-tertiary)]">{helperText}</span>
      )}
    </div>
  );
};
