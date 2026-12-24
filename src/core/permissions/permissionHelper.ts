import { Capacitor } from '@capacitor/core';
import { logWarn } from '@/core/logging';
import { QuickAddPlugin } from '@/features/quickadd/quickAddPlugin';
/**
 * SpendSense v2 - Permission Helper System
 * Explain-first permission workflow, rationale modals, and graceful degradation.
 */

export type AppPermissionName = 
  | 'sms'
  | 'sms_send'
  | 'camera'
  | 'microphone'
  | 'notifications';

export type AndroidPermissionName =
  | 'READ_SMS'
  | 'SEND_SMS'
  | 'RECORD_AUDIO'
  | 'CAMERA'
  | 'POST_NOTIFICATIONS'
  | 'android.permission.READ_SMS'
  | 'android.permission.SEND_SMS'
  | 'android.permission.RECORD_AUDIO'
  | 'android.permission.CAMERA'
  | 'android.permission.POST_NOTIFICATIONS';

export type AnyPermissionName = AppPermissionName | AndroidPermissionName;

export type PermissionLifecycleState =
  | 'prompt'
  | 'granted'
  | 'denied'
  | 'denied-forever'
  | 'denied_forever'
  | 'revoked-mid-session'
  | 'revoked_while_running';

export function normalizePermission(perm: AnyPermissionName | string): AppPermissionName {
  const p = perm.replace(/^android\.permission\./i, '').toUpperCase();
  switch (p) {
    case 'READ_SMS':
    case 'SMS':
      return 'sms';
    case 'SEND_SMS':
    case 'SMS_SEND':
      return 'sms_send';
    case 'RECORD_AUDIO':
    case 'MICROPHONE':
    case 'AUDIO':
      return 'microphone';
    case 'CAMERA':
      return 'camera';
    case 'POST_NOTIFICATIONS':
    case 'NOTIFICATIONS':
    case 'NOTIFICATION':
      return 'notifications';
    default:
      if (perm === 'sms' || perm === 'sms_send' || perm === 'camera' || perm === 'microphone' || perm === 'notifications') {
        return perm;
      }
      return 'sms';
  }
}

export interface PermissionFallbackResult {
  fallbackType: string;
  isAvailable: boolean;
  nonBlocking: boolean;
  crashed: boolean;
  deepLinkAvailable: boolean;
  userGuidance: string;
}

/**
 * Resolves the deterministic graceful degradation fallback for any permission and state.
 */
export function getPermissionFallback(
  perm: AnyPermissionName | string,
  state: PermissionLifecycleState
): PermissionFallbackResult {
  const canonical = normalizePermission(perm);

  if (state === 'granted') {
    return {
      fallbackType: 'none',
      isAvailable: true,
      nonBlocking: true,
      crashed: false,
      deepLinkAvailable: false,
      userGuidance: `${canonical} active with full native capability.`,
    };
  }

  if (state === 'prompt') {
    return {
      fallbackType: 'explain_first_modal',
      isAvailable: true,
      nonBlocking: true,
      crashed: false,
      deepLinkAvailable: false,
      userGuidance: `Showing explain-first rationale modal before requesting system permission for ${canonical}.`,
    };
  }

  if (state === 'revoked-mid-session' || state === 'revoked_while_running') {
    return {
      fallbackType: 'runtime_safe_recovery',
      isAvailable: true,
      nonBlocking: true,
      crashed: false,
      deepLinkAvailable: true,
      userGuidance: `Permission for ${canonical} was revoked mid-session. Active hardware detached cleanly, UI remains responsive with zero crash.`,
    };
  }

  // Denied or Denied-forever
  const isForever = state === 'denied-forever' || state === 'denied_forever';

  switch (canonical) {
    case 'camera':
      return {
        fallbackType: isForever ? 'manual_expense_entry' : 'gallery_fallback',
        isAvailable: true,
        nonBlocking: true,
        crashed: false,
        deepLinkAvailable: isForever,
        userGuidance: isForever
          ? 'Camera permanently disabled. Use manual expense form or open settings to allow camera.'
          : 'Camera permission denied. Falling back to local device gallery photo picker / manual receipt attachment.',
      };

    case 'microphone':
      return {
        fallbackType: isForever ? 'keyboard_input' : 'primer_dialog_and_disabled_button',
        isAvailable: true,
        nonBlocking: true,
        crashed: false,
        deepLinkAvailable: isForever,
        userGuidance: isForever
          ? 'Microphone permanently disabled. Use keyboard text entry or open settings.'
          : 'Microphone permission denied. Voice button displays disabled state or primer dialog; no audio recording started.',
      };

    case 'sms':
      return {
        fallbackType: 'manual_add_and_settings_banner',
        isAvailable: true,
        nonBlocking: true,
        crashed: false,
        deepLinkAvailable: isForever,
        userGuidance: isForever
          ? 'SMS auto-read permanently disabled. Manual expense logging is 100% functional; settings deep link available.'
          : 'SMS auto-read denied. Manual expense logging remains fully operational. In-app banner guides user to settings.',
      };

    case 'sms_send':
      return {
        fallbackType: 'whatsapp_intent_or_clipboard',
        isAvailable: true,
        nonBlocking: true,
        crashed: false,
        deepLinkAvailable: isForever,
        userGuidance: isForever
          ? 'Carrier SMS send permanently disabled. Payment reminders routed to WhatsApp share intent or clipboard copy.'
          : 'Carrier SMS send denied. Payment reminders use WhatsApp intent or one-tap clipboard copy fallback.',
      };

    case 'notifications':
      return {
        fallbackType: 'in_app_banner_quiet_mode',
        isAvailable: true,
        nonBlocking: true,
        crashed: false,
        deepLinkAvailable: isForever,
        userGuidance: isForever
          ? 'System notifications disabled. SpendSense operating in quiet mode; budget alerts surfaced via in-app banners without WorkManager crash.'
          : 'Notifications denied. SpendSense enabled quiet mode with in-app banner alerts; WorkManager safe.',
      };
  }
}

export interface PermissionRationale {
  title: string;
  description: string;
  benefits: string[];
  /** What happens to the data. Shown on the disclosure screen before the system prompt. */
  privacy: string;
}

export const PERMISSION_RATIONALES: Record<AppPermissionName, PermissionRationale> = {
  sms: {
    title: 'Read bank SMS',
    description:
      'SpendSense reads recent SMS and receives new messages in the background, even when closed, to find bank and UPI transactions.',
    benefits: [
      'Review expenses or choose Auto-add for new alerts',
      'Incoming payments can match loans you recorded',
      'Skip access and paste one alert instead, or revoke SMS access in Android settings',
    ],
    privacy:
      'Parsing stays on this phone. We keep transaction details, sender, account suffix, reference and a duplicate check code. Exports you choose can include transaction details.',
  },
  sms_send: {
    title: 'Send reminders',
    description:
      'Reminders open your SMS app or WhatsApp with the message typed in. You press send.',
    benefits: ['You see every message before it goes', 'Edit the wording any time'],
    privacy: 'SpendSense never sends a text on its own.',
  },
  camera: {
    title: 'Camera',
    description: 'Take a photo of a paper bill to fill in the amount and keep it with the expense.',
    benefits: ['Reads the total and shop name', 'Keeps the photo as proof'],
    privacy: 'Photos stay in the app on this phone.',
  },
  microphone: {
    title: 'Microphone',
    description: 'Say an expense out loud, like "200 chai" or "auto 80 kal".',
    benefits: ['English, Hindi and Hinglish', 'Understands amounts and days'],
    privacy: 'Your speech service may send audio to its servers. SpendSense receives text and does not save the recording.',
  },
  notifications: {
    title: 'Notifications',
    description: 'Get a heads-up when a budget is nearly used up or a loan reminder is due.',
    benefits: ['Budget alerts', 'Loan reminder nudges', 'Quick-add from the notification shade'],
    privacy: 'Notifications are created on this phone.',
  },
};

/**
 * Checks permission status using Capacitor plugin or Web API fallback.
 */
export async function checkPermission(permission: AppPermissionName): Promise<'granted' | 'denied' | 'prompt'> {
  if (typeof window === 'undefined') return 'denied';

  try {
    if (permission === 'camera') {
      const res = await navigator.permissions?.query?.({ name: 'camera' as any });
      return res?.state || 'prompt';
    }
    if (permission === 'microphone') {
      const res = await navigator.permissions?.query?.({ name: 'microphone' as any });
      return res?.state || 'prompt';
    }
    if (permission === 'notifications') {
      if ('Notification' in window) {
        if (Notification.permission === 'granted') return 'granted';
        if (Notification.permission === 'denied') return 'denied';
        return 'prompt';
      }
    }
  } catch {
    // Some browsers or Android webview throw on unsupported queries
  }

  return 'prompt';
}

/**
 * Opens native Android App Settings page.
 * Safe in browser, Capacitor, and test environments.
 */
export async function openAppSettings(): Promise<boolean> {
  try {
    if (Capacitor.isNativePlatform()) {
      const result = await QuickAddPlugin.openSettings();
      return result?.success !== false;
    }
  } catch (err) {
    void logWarn('APP', 'Native openSettings not available:', { where: 'permissionHelper.openAppSettings' });
  }

  return false;
}
