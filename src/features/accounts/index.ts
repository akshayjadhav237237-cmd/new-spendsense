/**
 * SpendSense v2 - Accounts Feature Module
 * Public API for multi-account balance engine, UI components, and hooks.
 */

// Types & Config
export * from './types';

// Stroke Icons
export * from './accountIcons';

// Multi-Account Balance Engine
export {
  roundCurrency,
  calculateLiveBalance,
  computeAccountBalances,
  resolveAccountVisuals,
  getAllTransfers,
  saveTransfers,
  getAllAccountsMetadata,
  setAccountMetadata,
  validateTransferInput,
  executeTransfer,
  reverseTransfer,
  getAccountsWithLiveBalances,
  generateTransferId,
  TRANSFERS_SETTINGS_KEY,
  ACCOUNTS_METADATA_KEY,
} from './accountsEngine';

// Reactive Hook
export { useAccountBalances } from './useAccountBalances';
export type { UseAccountBalancesResult } from './useAccountBalances';

// UI Components
export { AccountSelector } from './AccountSelector';
export type { AccountSelectorProps } from './AccountSelector';

export { AccountFilterChips } from './AccountFilterChips';
export type { AccountFilterChipsProps } from './AccountFilterChips';

export { AccountTransferModal } from './AccountTransferModal';
export type { AccountTransferModalProps } from './AccountTransferModal';

export { ManageAccountsSheet } from './ManageAccountsSheet';
export type { ManageAccountsSheetProps } from './ManageAccountsSheet';
