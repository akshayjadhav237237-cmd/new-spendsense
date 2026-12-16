/**
 * SpendSense v2 - Lending Feature Types & Canonical Status Definitions
 */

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
} from '../../db/types';

export type LendTab = 'pending' | 'returned' | 'all';
export type LendTypeFilter = 'all' | 'lent' | 'borrowed';

export type DebtRecord = {
  id: string;
  name: string;
  initials: string;
  note: string;
  amount: number;
  dueDate: string;
  status: 'pending' | 'overdue' | 'settled';
  createdAt: string;
};
