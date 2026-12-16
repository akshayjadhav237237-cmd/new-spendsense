/**
 * SpendSense v2 - Heatmap Feature Module
 * 
 * Public exports for Spend Heatmap engine, React components, and custom hooks.
 */

export { SpendHeatmap, type SpendHeatmapProps } from './SpendHeatmap';
export { DayTransactionsSheet, type DayTransactionsSheetProps } from './DayTransactionsSheet';
export { useHeatmap, type UseHeatmapOptions, type UseHeatmapResult } from './useHeatmap';

export {
  // Core Engine & Calendar Computations
  generateMonthGrid,
  computeDailySpendAggregates,
  computeIntensityQuantiles,
  getIntensityLevel,
  quantile,
  generateHeatmapSummary,

  // Date & Calendar Math Helpers
  isLeapYear,
  getDaysInMonth,
  getMondayFirstWeekday,
  formatDateKey,
  dateToKey,
  parseExpenseDate,

  // Navigation & Clamping Helpers
  getPreviousMonth,
  getNextMonth,
  isNextMonthDisabled,
  clampToMaxMonth,

  // Constants
  MONTH_NAMES,
  SHORT_MONTH_NAMES,
  WEEKDAY_LABELS,

  // Types
  type HeatmapIntensity,
  type HeatmapDay,
  type IntensityThresholds,
  type WeeklySummary,
  type PeakSpendDay,
  type HeatmapAccessibleSummary,
  type MonthGridResult,
  type GenerateMonthGridOptions,
} from './heatmapEngine';
