export const SMS_CARD_DISMISSED_KEY = 'home_sms_card_dismissed';

export interface SmsSetupState {
  isAndroid: boolean;
  settingsLoading: boolean;
  getSetting: (key: string) => string | undefined;
  /** SMS permission; null while it hasn't been checked yet */
  hasPermission: boolean | null;
}

/**
 * Whether Home should mention SMS import: only on Android, only while it has
 * never been set up, and never again once dismissed.
 */
export function shouldOfferSmsImport({ isAndroid, settingsLoading, getSetting, hasPermission }: SmsSetupState): boolean {
  if (!isAndroid || settingsLoading || hasPermission !== false) return false;
  if (getSetting(SMS_CARD_DISMISSED_KEY) === '1') return false;
  if (getSetting('sms_auto_add') === '1') return false;
  return !getSetting('sms_last_scan_ts');
}
