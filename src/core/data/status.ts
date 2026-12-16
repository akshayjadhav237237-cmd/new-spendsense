/**
 * SpendSense v2 - Lending Status Canonical Definitions & Mappers
 * 
 * Formalizes canonical database enum ('pending' | 'settled' | 'overdue')
 * and canonical UI display status ('pending' | 'partial' | 'returned' | 'overdue').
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
