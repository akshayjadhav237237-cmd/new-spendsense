/**
 * SpendSense v2 - Accounts Feature Types
 * Pure TypeScript types for multi-account balance engine, transfers, and UI components.
 */

import type { Account, AccountType } from '../../db/types';

export type { Account, AccountType };

export type ExtendedAccountType = AccountType | 'savings' | 'investment' | 'other';

export interface AccountMetadata {
  color: string;
  icon: string;
  opening_balance?: number;
  institution_name?: string;
  account_number_last4?: string;
  notes?: string;
}

export interface AccountWithBalance extends Account {
  opening_balance: number;
  total_income: number;
  total_expenses: number;
  total_transfers_out: number;
  total_transfers_in: number;
  live_balance: number;
  color: string;
  icon: string;
}

export type TransferStatus = 'completed' | 'reversed';

export interface AccountTransferRecord {
  id: string;
  from_account_id: string;
  to_account_id: string;
  amount: number;
  date: number;
  note?: string | null;
  status: TransferStatus;
  created_at: number;
  updated_at: number;
  reversed_at?: number | null;
}

export interface TransferFundsInput {
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  date?: number;
  note?: string | null;
}

export interface ReverseTransferInput {
  transferId: string;
  reason?: string;
}

export interface BalanceBreakdown {
  opening_balance: number;
  total_income: number;
  total_expenses: number;
  total_transfers_out: number;
  total_transfers_in: number;
  live_balance: number;
}

export interface TransactionSummaryInput {
  accountId: string;
  type: 'income' | 'expense';
  amount: number;
}

export interface TransferSummaryInput {
  id: string;
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  status: TransferStatus;
}

/**
 * Standard palette tokens for accounts.
 * Strictly uses CSS variable tokens (zero color literals).
 */
export const ACCOUNT_PALETTE_COLORS = [
  { name: 'Accent', hex: 'var(--accent)', bgToken: 'bg-[var(--accent-subtle)]', textToken: 'text-[var(--accent)]', borderToken: 'border-[var(--accent)]' },
  { name: 'Success', hex: 'var(--semantic-success)', bgToken: 'bg-[var(--semantic-success-subtle)]', textToken: 'text-[var(--semantic-success)]', borderToken: 'border-[var(--semantic-success)]' },
  { name: 'Warning', hex: 'var(--semantic-warning)', bgToken: 'bg-[var(--semantic-warning-subtle)]', textToken: 'text-[var(--semantic-warning)]', borderToken: 'border-[var(--semantic-warning)]' },
  { name: 'Expense', hex: 'var(--semantic-expense)', bgToken: 'bg-[var(--semantic-expense-subtle)]', textToken: 'text-[var(--semantic-expense)]', borderToken: 'border-[var(--semantic-expense)]' },
  { name: 'Primary', hex: 'var(--text-primary)', bgToken: 'bg-[var(--bg-glass-elevated)]', textToken: 'text-[var(--text-primary)]', borderToken: 'border-[var(--border-hairline)]' },
  { name: 'Secondary', hex: 'var(--text-secondary)', bgToken: 'bg-[var(--bg-glass)]', textToken: 'text-[var(--text-secondary)]', borderToken: 'border-[var(--border-hairline)]' },
] as const;

export type AccountPaletteColor = (typeof ACCOUNT_PALETTE_COLORS)[number]['hex'];

/**
 * Account types configuration with default visual stroke icon and colors.
 * All colors strictly use CSS variable tokens.
 */
export const ACCOUNT_TYPE_CONFIG: Record<
  string,
  {
    label: string;
    defaultIcon: string;
    defaultColor: string;
    description: string;
  }
> = {
  cash: {
    label: 'Cash Wallet',
    defaultIcon: 'Money',
    defaultColor: 'var(--semantic-success)',
    description: 'Physical cash, paper bills & coins',
  },
  bank: {
    label: 'Bank Account',
    defaultIcon: 'Bank',
    defaultColor: 'var(--accent)',
    description: 'Checking or salary account with debit card / net banking',
  },
  wallet: {
    label: 'Digital Wallet',
    defaultIcon: 'Wallet',
    defaultColor: 'var(--accent)',
    description: 'Paytm, PhonePe, Amazon Pay, UPI balance',
  },
  credit: {
    label: 'Credit Card',
    defaultIcon: 'CreditCard',
    defaultColor: 'var(--semantic-warning)',
    description: 'Revolving line of credit or credit card',
  },
  savings: {
    label: 'Savings / FD',
    defaultIcon: 'PiggyBank',
    defaultColor: 'var(--semantic-success)',
    description: 'High-yield savings or fixed deposit reserve',
  },
  investment: {
    label: 'Investment',
    defaultIcon: 'TrendUp',
    defaultColor: 'var(--accent)',
    description: 'Stocks, mutual funds, or crypto holdings',
  },
  other: {
    label: 'Other',
    defaultIcon: 'CurrencyInr',
    defaultColor: 'var(--text-secondary)',
    description: 'Custom financial reserve or miscellaneous',
  },
};
