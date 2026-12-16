/**
 * SpendSense v2 - Recap Feature Module
 * Public API exports for Safe-to-Spend & Weekly Recap Engine, UI Components, and Hooks.
 */

// Types & Interfaces
export * from './types';

// Mathematical & Business Logic Engine
export {
  calculateSafeToSpend,
  calculateWeeklyRecap,
  calculatePercentageChange,
  calculateStreak,
  getDaysInMonth,
  getDaysRemainingInMonth,
  isLeapYear,
  normalizeDate,
  formatLocalDateString,
  SHORT_DAYS,
  FULL_DAYS,
  MONTH_NAMES,
} from './recapEngine';

// Reactive Data Hook
export { useRecap, type UseRecapResult } from './useRecap';

// UI Components
export { SafeToSpendCard, type SafeToSpendCardProps } from './SafeToSpendCard';
export { WeeklyRecapModal, type WeeklyRecapModalProps } from './WeeklyRecapModal';

// Canvas Graphic Rendering & Native/Web Sharing
export {
  renderRecapToCanvas,
  exportCanvasToBlob,
  shareRecapImage,
} from './canvasShare';
