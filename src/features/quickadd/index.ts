/**
 * SpendSense v2 - Quick-Add Feature Module
 * Public interface for quick-add queue draining, widgets, and settings.
 */

// Types
export * from './types';

// Plugin Bridge & Widget Spend Helper
export {
  QuickAddPlugin,
  QuickAddPluginWeb,
  updateWidgetSpend,
  enqueueQuickAddWeb,
  getWebQueue,
  clearWebQueue,
  QUEUE_STORAGE_KEY,
  NOTIFICATION_PREF_KEY,
  WIDGET_SPEND_PREF_KEY,
} from './quickAddPlugin';

// Categorizer
export { categorizeNote } from './categorizer';

// Queue Drainer & Toast
export {
  drainQuickAddQueue,
  showToast,
} from './quickAddDrainer';

// Reactive Hook
export {
  useQuickAddDrainer,
} from './useQuickAddDrainer';
export type {
  UseQuickAddDrainerOptions,
  UseQuickAddDrainerReturn,
} from './useQuickAddDrainer';

// Settings Toggle Component
export {
  QuickAddNotificationToggle,
} from './QuickAddNotificationToggle';
export type {
  QuickAddNotificationToggleProps,
} from './QuickAddNotificationToggle';
