/**
 * SpendSense v2.2.0 - Lending Reminders Engine (W1-9)
 * Formats WhatsApp reminder messages and links with itemized loan breakdown,
 * native Capacitor/Android handling, clipboard fallback, and staggered batch reminders.
 */

import { formatIndianDate } from '../../core/format/date';
import { formatINR } from '../../core/format/currency';
import { toast } from '../../ui/useToast';
import type { LendingWithDetails } from '../../db/types';
import { isLendingSettled } from './types';
import { logWarn } from '@/core/logging';

interface ParsedPhoneNumber {
  /** Digits without +91 / trunk 0 for Indian numbers, or E.164 digits for international numbers. */
  cleaned: string;
  /** E.164 digits without '+' ready for wa.me / whatsapp://send. */
  whatsapp: string;
  /** True when the number represents a non-Indian international number. */
  isInternational: boolean;
}

const INVISIBLE_FORMAT_CHARS_RE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const SEPARATORS_RE = /[\s\-\(\)\.\/]/g;
const TRUNK_ZERO_PAREN_RE = /^((?:\+|00)[1-9]\d{0,2}\s*)\(0\)/;

/**
 * Parses and validates an Indian or international phone number.
 * Returns null for empty, short, malformed, or non-phone strings.
 */
function parsePhoneNumber(rawPhone?: string | null): ParsedPhoneNumber | null {
  if (!rawPhone || typeof rawPhone !== 'string') return null;

  const trimmed = rawPhone
    .replace(INVISIBLE_FORMAT_CHARS_RE, '')
    .trim()
    .replace(/^tel:\s*/i, '')
    .replace(TRUNK_ZERO_PAREN_RE, '$1');

  if (!trimmed) return null;

  const compact = trimmed.replace(SEPARATORS_RE, '');
  if (!/^\+?\d+$/.test(compact) || /^\+?0+$/.test(compact)) {
    return null;
  }

  // Explicit international prefix: +CC... or 00CC...
  if (compact.startsWith('+') || compact.startsWith('00')) {
    const rest = compact.startsWith('+') ? compact.slice(1) : compact.slice(2);
    if (!rest || rest.startsWith('0')) return null;

    if (rest.startsWith('91')) {
      let national = rest.slice(2);
      if (national.startsWith('0') && national.length === 11) {
        national = national.slice(1);
      }
      if (national.length !== 10 || national.startsWith('0')) return null;
      return {
        cleaned: national,
        whatsapp: `91${national}`,
        isInternational: false,
      };
    }

    // E.164 international numbers are 7..15 digits including country code
    if (rest.length < 7 || rest.length > 15) return null;
    return {
      cleaned: rest,
      whatsapp: rest,
      isInternational: true,
    };
  }

  // Single leading trunk zero formats (Indian 09876543210, (091) 98765 43210, 091 09876543210)
  if (compact.startsWith('0')) {
    if (compact.startsWith('091') && compact.length === 13) {
      const national = compact.slice(3);
      if (national.startsWith('0')) return null;
      return {
        cleaned: national,
        whatsapp: `91${national}`,
        isInternational: false,
      };
    }
    if (compact.startsWith('0910') && compact.length === 14) {
      const national = compact.slice(4);
      if (national.startsWith('0')) return null;
      return {
        cleaned: national,
        whatsapp: `91${national}`,
        isInternational: false,
      };
    }
    if (compact.length === 11) {
      const national = compact.slice(1);
      if (national.startsWith('0')) return null;
      return {
        cleaned: national,
        whatsapp: `91${national}`,
        isInternational: false,
      };
    }
    return null;
  }

  // Bare 10-digit Indian number (including numbers starting with 91, e.g. 9112345678)
  if (compact.length === 10) {
    return {
      cleaned: compact,
      whatsapp: `91${compact}`,
      isInternational: false,
    };
  }

  // India country code 91 without '+' (91 + 10 digits, or 91 + 0 + 10 digits)
  if (compact.startsWith('91')) {
    if (compact.length === 12 && compact[2] !== '0') {
      const national = compact.slice(2);
      return {
        cleaned: national,
        whatsapp: `91${national}`,
        isInternational: false,
      };
    }
    if (compact.startsWith('910') && compact.length === 13 && compact[3] !== '0') {
      const national = compact.slice(3);
      return {
        cleaned: national,
        whatsapp: `91${national}`,
        isInternational: false,
      };
    }
    return null;
  }

  // Pre-cleaned international digits without '+' (11..15 digits, e.g. 14155550199, 447911123456)
  if (compact.length >= 11 && compact.length <= 15) {
    return {
      cleaned: compact,
      whatsapp: compact,
      isInternational: true,
    };
  }

  return null;
}

/**
 * Cleans a phone number by stripping '+91', '0091', '091', leading trunk '0',
 * spaces, dashes, parentheses, dots, and invisible Unicode formatting marks.
 * Returns only the validated digit string (or '' if invalid/short).
 */
export function cleanPhoneNumber(rawPhone?: string | null): string {
  return parsePhoneNumber(rawPhone)?.cleaned ?? '';
}

/**
 * Normalizes a phone number for persistent borrower storage:
 * keeps 10-digit Indian numbers as digits and preserves '+' on non-Indian international numbers.
 */
export function normalizeStoredPhone(rawPhone?: string | null): string {
  const parsed = parsePhoneNumber(rawPhone);
  if (!parsed) return '';
  return parsed.isInternational ? `+${parsed.whatsapp}` : parsed.cleaned;
}

/**
 * Formats the number for WhatsApp links (E.164 digits without '+'),
 * ensuring Indian '91' country code when a 10-digit local number is provided.
 */
export function formatWhatsAppNumber(phone?: string | null): string {
  return parsePhoneNumber(phone)?.whatsapp ?? '';
}

/**
 * Builds the reminder text a user sends to a borrower. It reads like a normal
 * message from a friend: what it was for, what's been paid, what's left.
 */
export function buildReminderMessage(lending: LendingWithDetails): string {
  const name = lending.borrower_name?.trim().split(/\s+/)[0] || 'friend';
  const originalVal = lending.amount || 0;
  const original = formatINR(originalVal, { showDecimals: !Number.isInteger(originalVal) });
  const reason = lending.note?.trim() || 'the loan';
  const date = formatIndianDate(lending.created_at, 'medium');
  const repaidVal = lending.total_paid || 0;
  const repaid = formatINR(repaidVal, { showDecimals: !Number.isInteger(repaidVal) });
  const remainingVal =
    lending.remaining_amount !== undefined ? lending.remaining_amount : lending.amount || 0;
  const remaining = formatINR(remainingVal, { showDecimals: !Number.isInteger(remainingVal) });

  if (!lending.total_paid || lending.total_paid <= 0) {
    return `Hi ${name}, quick reminder about the ${original} for ${reason} (${date}). Send it whenever you can. Thanks.`;
  }
  return `Hi ${name}, quick reminder about the ${original} for ${reason} (${date}). You've paid back ${repaid} so far, so ${remaining} is left. Send it whenever you can. Thanks.`;
}

/**
 * Builds both the HTTPS wa.me URL and the native whatsapp:// deep link for a formatted E.164 phone number.
 */
export function buildWhatsAppUrls(
  waPhone: string,
  message: string
): { url: string; nativeUrl: string } {
  const encodedMessage = encodeURIComponent(message);
  return {
    url: `https://wa.me/${waPhone}?text=${encodedMessage}`,
    nativeUrl: `whatsapp://send?phone=${waPhone}&text=${encodedMessage}`,
  };
}

/**
 * Generates the full WhatsApp URLs for a given lending item.
 */
export function getWhatsAppReminderUrl(lending: LendingWithDetails): {
  url: string | null;
  nativeUrl: string | null;
  message: string;
  phone: string;
} {
  const message = buildReminderMessage(lending);
  const waPhone = formatWhatsAppNumber(lending.borrower_phone);

  if (!waPhone) {
    return { url: null, nativeUrl: null, message, phone: '' };
  }

  const { url, nativeUrl } = buildWhatsAppUrls(waPhone, message);
  return {
    url,
    nativeUrl,
    message,
    phone: waPhone,
  };
}

/**
 * Safely copies text to clipboard using navigator.clipboard.writeText,
 * falling back to a temporary readonly textarea + document.execCommand('copy')
 * on older WebViews or restricted contexts.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (err) {
    void logWarn('APP', '[Reminders] Clipboard API failed, attempting execCommand fallback:', { where: 'reminders.copyToClipboard' });
  }

  if (typeof document === 'undefined' || !document.body) {
    return false;
  }

  const textarea = document.createElement('textarea');
  const previousActive = document.activeElement as { focus?: () => void } | null;

  try {
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '0';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    textarea.style.fontSize = '16px';

    document.body.appendChild(textarea);
    textarea.focus?.();
    textarea.select?.();
    textarea.setSelectionRange?.(0, text.length);

    if (typeof document.execCommand !== 'function') {
      return false;
    }
    return Boolean(document.execCommand('copy'));
  } catch {
    return false;
  } finally {
    if (textarea.parentNode) {
      textarea.parentNode.removeChild(textarea);
    }
    try {
      previousActive?.focus?.();
    } catch {
      // Ignore focus restoration errors
    }
  }
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: {
    AppLauncher?: {
      canOpenUrl?: (opts: { url: string }) => Promise<{ value: boolean }>;
      openUrl?: (opts: { url: string }) => Promise<{ completed?: boolean }>;
    };
    Browser?: {
      open?: (opts: { url: string }) => Promise<void>;
    };
  };
}

function getCapacitor(): CapacitorGlobal | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
}

function isCapacitorNative(): boolean {
  const cap = getCapacitor();
  if (!cap) return false;
  if (typeof cap.isNativePlatform === 'function') return Boolean(cap.isNativePlatform());
  if (typeof cap.getPlatform === 'function') return cap.getPlatform() !== 'web';
  return false;
}

function isAndroidDevice(): boolean {
  const cap = getCapacitor();
  if (typeof cap?.getPlatform === 'function') {
    return cap.getPlatform() === 'android';
  }
  return typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent || '');
}

/**
 * Waits briefly to verify whether a native WebView window.open('whatsapp://...') call
 * actually backgrounded the app into WhatsApp rather than failing silently.
 */
async function didBackgroundWithin(timeoutMs = 350): Promise<boolean> {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false;
  if (document.hidden) return true;

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => finish(Boolean(document.hidden)), timeoutMs);

    const onBackground = () => {
      if (document.hidden !== false) {
        finish(true);
      }
    };
    const onBlur = () => finish(true);

    const finish = (result: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      document.removeEventListener?.('visibilitychange', onBackground);
      window.removeEventListener?.('pagehide', onBlur);
      window.removeEventListener?.('blur', onBlur);
      resolve(result);
    };

    document.addEventListener?.('visibilitychange', onBackground);
    window.addEventListener?.('pagehide', onBlur);
    window.addEventListener?.('blur', onBlur);
  });
}

/**
 * Attempts to open WhatsApp via Capacitor native plugins (AppLauncher / Browser) or window.open.
 * Never passes 'noopener,noreferrer' to window.open (which forces return null per HTML spec)
 * and never hijacks window.location.href on failure.
 */
async function tryOpenWhatsApp(webUrl: string, nativeUrl: string): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  const cap = getCapacitor();
  const isNative = isCapacitorNative();
  const isAndroid = isAndroidDevice();

  if (isNative) {
    const appLauncher = cap?.Plugins?.AppLauncher;
    if (appLauncher?.openUrl) {
      let canLaunch = true;
      if (typeof appLauncher.canOpenUrl === 'function') {
        canLaunch = false;
        const probes = isAndroid
          ? ['whatsapp://send', 'com.whatsapp', 'com.whatsapp.w4b']
          : ['whatsapp://send'];
        for (const probe of probes) {
          try {
            const res = await appLauncher.canOpenUrl({ url: probe });
            if (res?.value) {
              canLaunch = true;
              break;
            }
          } catch {
            // Try next probe
          }
        }
      }

      if (!canLaunch) {
        return false;
      }

      try {
        const result = await appLauncher.openUrl({ url: nativeUrl });
        if (result && result.completed === false) {
          return false;
        }
        return true;
      } catch {
        return false;
      }
    }

    const browserPlugin = cap?.Plugins?.Browser;
    if (browserPlugin?.open) {
      try {
        await browserPlugin.open({ url: webUrl });
        return true;
      } catch {
        return false;
      }
    }

    if (typeof window.open !== 'function') {
      return false;
    }

    try {
      const targetUrl = isAndroid ? nativeUrl : webUrl;
      const opened = window.open(targetUrl, '_blank');
      if (opened && !opened.closed) {
        try {
          opened.opener = null;
        } catch {
          // Ignore cross-origin opener errors
        }
        return true;
      }
      return await didBackgroundWithin(350);
    } catch {
      return false;
    }
  }

  if (typeof window.open !== 'function') {
    return false;
  }

  try {
    // Omit 'noopener,noreferrer' from windowFeatures so browsers return a WindowProxy
    // when allowed instead of unconditionally returning null per the WHATWG HTML spec.
    const opened = window.open(webUrl, '_blank');
    if (opened && !opened.closed) {
      try {
        opened.opener = null;
      } catch {
        // Ignore cross-origin opener errors
      }
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Opens a WhatsApp chat with the message filled in, without navigating the app away.
 * Returns false when there is no valid number or WhatsApp could not be opened.
 */
export async function openWhatsAppChat(phone: string | null | undefined, message: string): Promise<boolean> {
  const waPhone = formatWhatsAppNumber(phone);
  if (!waPhone) return false;
  const { url, nativeUrl } = buildWhatsAppUrls(waPhone, message);
  return tryOpenWhatsApp(url, nativeUrl);
}

export interface SendWhatsAppOptions {
  phone?: string | null;
  message: string;
  successToast?: string;
  fallbackToast?: string;
  noPhoneToast?: string;
}

/**
 * Shared WhatsApp launcher with automatic clipboard fallback and user-facing toast feedback.
 * Used by single reminders, borrower quick reminders, and borrower statement sharing.
 */
export async function sendWhatsAppMessage(
  options: SendWhatsAppOptions
): Promise<{ success: boolean; method: 'whatsapp' | 'clipboard' }> {
  const {
    phone,
    message,
    successToast = 'Opening WhatsApp',
    fallbackToast = 'WhatsApp unavailable — copied reminder to clipboard',
    noPhoneToast = 'Copied reminder',
  } = options;

  const waPhone = formatWhatsAppNumber(phone);

  if (waPhone) {
    const { url, nativeUrl } = buildWhatsAppUrls(waPhone, message);
    const opened = await tryOpenWhatsApp(url, nativeUrl);

    if (opened) {
      // Best-effort backup copy in case WhatsApp Web fails to prefill message text
      await copyToClipboard(message);
      toast.success(successToast);
      return { success: true, method: 'whatsapp' };
    }

    const copied = await copyToClipboard(message);
    if (copied) {
      toast.show(fallbackToast, { variant: 'info' });
    } else {
      toast.error('Copy failed');
    }
    return { success: copied, method: 'clipboard' };
  }

  const copied = await copyToClipboard(message);
  if (copied) {
    toast.show(noPhoneToast, { variant: 'info' });
  } else {
    toast.error('Copy failed');
  }
  return { success: copied, method: 'clipboard' };
}

/**
 * Sends a single WhatsApp reminder for a loan item.
 * If a valid phone number exists, opens WhatsApp (wa.me or whatsapp:// on Android Capacitor).
 * If no valid phone number is provided, window.open is blocked/null, or WhatsApp is unavailable,
 * copies the message to clipboard and shows a fallback toast.
 */
export async function sendWhatsAppReminder(
  lending: LendingWithDetails
): Promise<{ success: boolean; method: 'whatsapp' | 'clipboard' }> {
  const message = buildReminderMessage(lending);
  return sendWhatsAppMessage({
    phone: lending.borrower_phone,
    message,
    successToast: 'Opening WhatsApp',
    fallbackToast: 'WhatsApp unavailable — reminder copied to clipboard',
    noPhoneToast: 'Copied reminder',
  });
}

/**
 * Remind All: Iterates over all pending borrowers, opening WhatsApp or copying to clipboard
 * when a phone is missing or popups/WhatsApp are blocked, with staggered per-person delay.
 */
export async function sendBatchReminders(
  lendings: LendingWithDetails[],
  onProgress?: (current: number, total: number) => void
): Promise<{ total: number; sent: number; copied: number }> {
  const pendingLoans = lendings.filter(
    (l) => !isLendingSettled(l) && (l.remaining_amount ?? l.amount) > 0
  );

  if (pendingLoans.length === 0) {
    toast.info('No loans');
    return { total: 0, sent: 0, copied: 0 };
  }

  let sent = 0;
  let copied = 0;
  const copiedMessages: string[] = [];

  toast.info('Opening...');

  for (let i = 0; i < pendingLoans.length; i++) {
    const loan = pendingLoans[i];
    onProgress?.(i + 1, pendingLoans.length);

    const { url, nativeUrl, phone, message } = getWhatsAppReminderUrl(loan);
    let opened = false;
    if (url && nativeUrl && phone) {
      opened = await tryOpenWhatsApp(url, nativeUrl);
    }

    if (opened) {
      sent++;
    } else {
      const ok = await copyToClipboard(message);
      if (ok) {
        copiedMessages.push(message);
      }
      copied++;
    }

    // Staggered per-person delay between items to avoid browser popup blocks
    if (i < pendingLoans.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, 800));
    }
  }

  // Ensure all skipped/blocked reminder messages remain available together in clipboard
  if (copiedMessages.length > 1) {
    await copyToClipboard(copiedMessages.join('\n\n'));
  }

  if (sent > 0 && copied > 0) {
    toast.success(`Sent ${sent}, copied ${copied}`);
  } else if (sent > 0) {
    toast.success(`Sent ${sent}`);
  } else {
    toast.success(`Copied ${copied}`);
  }

  return { total: pendingLoans.length, sent, copied };
}
