/**
 * SpendSense v2 - Data Contracts & Reactive Layer
 * 
 * Event-bus driven reactive hooks over SQLite repositories with transaction safety.
 */

// Event Bus
export {
  dataEvents,
  emitDataChange,
  subscribeDataChange,
} from './dataEvents';
export type {
  DataChangeEvent,
  DataChangePayload,
  DataChangeListener,
} from './dataEvents';

// Reactive SQLite Hooks
export { useExpenses } from './useExpenses';
export type { UseExpensesResult } from './useExpenses';

// Canonical Status Mappings & Helpers
export {
  LENDING_DB_STATUS,
  type LendingDbStatus,
  type LendingStatus,
  LENDING_UI_STATUS,
  type LendingUiStatus,
  isLendingSettled,
  getLendingUiStatus,
  formatLendingStatusLabel,
  mapUiStatusToDbStatus,
  mapDbStatusToUiStatus,
} from './status';

export { useLendings } from './useLendings';
export type { UseLendingsResult } from './useLendings';

export { usePayments } from './usePayments';
export type { UsePaymentsResult } from './usePayments';

export { useGoals } from './useGoals';
export type { UseGoalsResult } from './useGoals';

export { useSettings } from './useSettings';
export type { UseSettingsResult } from './useSettings';

export { useRecurring } from './useRecurring';
export type { UseRecurringResult, ProcessRecurringResult } from './useRecurring';

export { useAccounts } from './useAccounts';
export type { UseAccountsResult } from './useAccounts';

export { useChat } from './useChat';
export type { UseChatResult } from './useChat';
