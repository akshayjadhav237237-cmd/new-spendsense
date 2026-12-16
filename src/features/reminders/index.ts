/**
 * SpendSense v2 - Lending Reminders Feature Module
 * 
 * Public exports for reminder rules, audit log viewer, per-lending schedule sheets,
 * global settings section, reactive hooks, and reminder engine utilities.
 */

// UI Components
export { LendingReminderSheet } from './LendingReminderSheet';
export { RemindersSettingsSection } from './RemindersSettingsSection';
export { ReminderLogModal } from './ReminderLogModal';

// Hooks
export { useReminders } from './useReminders';
export type { UseRemindersResult } from './useReminders';

// Engine & Repositories
export {
  reminderRulesRepo,
  reminderLogRepo,
  isQuietHours,
  isCooldownActive,
  getCooldownRemainingDays,
  checkBorrowerCooldown,
  canSendReminder,
  formatReminderTemplate,
  buildItemizedReminderMessage,
  cleanPhoneNumber,
  formatWhatsAppNumber,
  getWhatsAppReminderUrl,
  copyToClipboard,
  sendViaSms,
  sendReminder,
  evaluateDueReminders,
  isGlobalRemindersEnabled,
  setGlobalRemindersEnabled,
  getReminderStats,
  ensureReminderTables,
  getIsoWeekday,
  SmsSender,
  DEFAULT_REMINDER_TEMPLATE,
  WEEKDAYS,
  SEVEN_DAYS_MS,
  QUIET_HOURS_START,
  QUIET_HOURS_END,
  SETTINGS_GLOBAL_KILL_SWITCH_KEY,
} from './reminderEngine';
export type { SmsSenderPlugin } from './reminderEngine';

// Types
export * from './types';
