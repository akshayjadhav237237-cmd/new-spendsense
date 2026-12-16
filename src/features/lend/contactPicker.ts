/**
 * SpendSense Contact Picker bridge & normalization helpers.
 * Supports native Android Capacitor ContactPickerPlugin (with READ_CONTACTS
 * permission flow, multi-number disambiguation, and no-number handling)
 * as well as the W3C Web Contact Picker API fallback.
 */

import { Capacitor, registerPlugin } from '@capacitor/core';

export type ContactPermissionState =
  | 'granted'
  | 'prompt'
  | 'prompt-with-rationale'
  | 'denied';

export interface ContactPermissionStatus {
  contacts: ContactPermissionState;
  permanentlyDenied?: boolean;
}

export interface ContactNumberDetail {
  number: string;
  label?: string;
}

export interface NativePickedContactResult {
  cancelled?: boolean;
  name?: string;
  numbers?: string[];
  numberDetails?: ContactNumberDetail[];
}

export interface ContactPickerPlugin {
  checkPermission(): Promise<ContactPermissionStatus>;
  requestPermission(): Promise<ContactPermissionStatus>;
  pickContact(): Promise<NativePickedContactResult>;
  openAppSettings(): Promise<void>;
}

export interface WebContactEntry {
  name?: string[];
  tel?: string[];
}

export interface WebContactsManager {
  select(
    properties: Array<'name' | 'tel' | 'email' | 'address' | 'icon'>,
    options?: { multiple?: boolean }
  ): Promise<WebContactEntry[]>;
}

export interface ContactPickerEnvironment {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  isPluginAvailable?: (name: string) => boolean;
  hasWebContactPicker?: () => boolean;
}

export interface ContactPickerDependencies extends ContactPickerEnvironment {
  nativePlugin?: Pick<
    ContactPickerPlugin,
    'checkPermission' | 'requestPermission' | 'pickContact'
  > &
    Partial<Pick<ContactPickerPlugin, 'openAppSettings'>>;
  getWebContactsManager?: () => WebContactsManager | null;
}

export type PickContactOutcome =
  | {
      status: 'picked';
      name: string;
      phone: string;
      numbers: string[];
      details: ContactNumberDetail[];
    }
  | {
      status: 'multiple_numbers';
      name: string;
      numbers: string[];
      details: ContactNumberDetail[];
    }
  | {
      status: 'no_number';
      name: string;
      numbers: [];
      message: string;
    }
  | {
      status: 'permission_denied';
      permanentlyDenied: boolean;
      message: string;
    }
  | {
      status: 'cancelled';
    }
  | {
      status: 'unavailable';
      message: string;
    }
  | {
      status: 'error';
      message: string;
    };

export const NO_NUMBER_MESSAGE =
  'Selected contact has no phone number — enter one manually';

export const PERMISSION_DENIED_MESSAGE =
  'Contacts permission was denied. Allow Contacts access when prompted to pick a contact.';

export const PERMISSION_PERMANENTLY_DENIED_MESSAGE =
  'Contacts permission is permanently denied. Enable Contacts access in App Settings to pick a contact.';

export const ContactPicker = registerPlugin<ContactPickerPlugin>('ContactPicker');

/**
 * Normalizes a phone number string for Indian mobile equivalence and deduping:
 * strips formatting, collapses +91 / 0091 / 91 (12-digit) / leading 0 (11-digit)
 * to 10 digits, and preserves +<digits> for non-Indian international numbers.
 */
export function normalizeContactPhone(raw: string | null | undefined): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 3) return '';

  if (hasPlus) {
    if (digits.startsWith('91') && digits.length === 12) {
      return digits.slice(2);
    }
    if (digits.startsWith('910') && digits.length === 13) {
      return digits.slice(3);
    }
    return `+${digits}`;
  }

  if (digits.startsWith('0091') && digits.length === 14) {
    return digits.slice(4);
  }
  if (digits.startsWith('91') && digits.length === 12) {
    return digits.slice(2);
  }
  if (digits.startsWith('0') && digits.length === 11) {
    return digits.slice(1);
  }

  return digits;
}

/**
 * Normalizes and deduplicates phone numbers while preserving first-seen order
 * and any Android number type labels.
 */
export function dedupeContactNumbers(
  rawNumbers: Array<string | null | undefined>,
  rawDetails?: ContactNumberDetail[]
): { numbers: string[]; details: ContactNumberDetail[] } {
  const seen = new Set<string>();
  const numbers: string[] = [];
  const details: ContactNumberDetail[] = [];

  if (rawDetails && rawDetails.length > 0) {
    for (const entry of rawDetails) {
      const normalized = normalizeContactPhone(entry?.number);
      if (!normalized || seen.has(normalized)) continue;
      seen.add(normalized);
      numbers.push(normalized);
      details.push({
        number: normalized,
        ...(entry.label?.trim() ? { label: entry.label.trim() } : {}),
      });
    }
  }

  for (const raw of rawNumbers) {
    const normalized = normalizeContactPhone(raw);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    numbers.push(normalized);
    details.push({ number: normalized });
  }

  return { numbers, details };
}

export function defaultHasWebContactPicker(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    'contacts' in navigator &&
    'ContactsManager' in window
  );
}

/**
 * Returns true if contact picking is supported via Capacitor Android native plugin
 * or via the browser's Web Contact Picker API.
 */
export function isContactPickerAvailable(env: ContactPickerEnvironment = {}): boolean {
  const isNative = env.isNativePlatform ?? (() => Capacitor.isNativePlatform());
  const getPlatform = env.getPlatform ?? (() => Capacitor.getPlatform());
  const isPluginAvailable =
    env.isPluginAvailable ?? ((name: string) => Capacitor.isPluginAvailable(name));
  const hasWeb = env.hasWebContactPicker ?? defaultHasWebContactPicker;

  if (isNative()) {
    const platform = getPlatform();
    return platform !== 'ios' || isPluginAvailable('ContactPicker') || hasWeb();
  }

  return hasWeb();
}

function buildOutcomeFromContact(
  rawName: string | undefined,
  rawNumbers: Array<string | null | undefined>,
  rawDetails?: ContactNumberDetail[]
): PickContactOutcome {
  const name = rawName?.trim() || '';
  const { numbers, details } = dedupeContactNumbers(rawNumbers, rawDetails);

  if (numbers.length === 0) {
    return {
      status: 'no_number',
      name,
      numbers: [],
      message: NO_NUMBER_MESSAGE,
    };
  }

  if (numbers.length === 1) {
    return {
      status: 'picked',
      name,
      phone: numbers[0],
      numbers,
      details,
    };
  }

  return {
    status: 'multiple_numbers',
    name,
    numbers,
    details,
  };
}

function classifyNativeError(err: unknown): PickContactOutcome {
  const anyErr = err as { code?: string; message?: string; name?: string } | null;
  const code = (anyErr?.code || '').toUpperCase();
  const message = anyErr?.message || 'Could not access contacts';
  const lowerMsg = message.toLowerCase();

  if (anyErr?.name === 'AbortError' || code === 'CANCELLED' || code === 'CANCELED') {
    return { status: 'cancelled' };
  }

  if (code === 'PERMISSION_PERMANENTLY_DENIED' || lowerMsg.includes('permanently denied')) {
    return {
      status: 'permission_denied',
      permanentlyDenied: true,
      message: PERMISSION_PERMANENTLY_DENIED_MESSAGE,
    };
  }

  if (code === 'PERMISSION_DENIED' || lowerMsg.includes('permission')) {
    return {
      status: 'permission_denied',
      permanentlyDenied: false,
      message: PERMISSION_DENIED_MESSAGE,
    };
  }

  if (code === 'UNIMPLEMENTED' || code === 'CONTACTS_UNAVAILABLE') {
    return {
      status: 'unavailable',
      message: 'Contacts picker is unavailable on this device.',
    };
  }

  return {
    status: 'error',
    message,
  };
}

function isPermanentlyDeniedStatus(perm: ContactPermissionStatus): boolean {
  if (perm.permanentlyDenied !== undefined) {
    return perm.permanentlyDenied;
  }
  return perm.contacts === 'denied';
}

/**
 * Executes the full contact picking flow:
 * - Native Capacitor: checks READ_CONTACTS permission, requests if needed,
 *   handles temporary vs permanent denial, launches picker, dedupes numbers,
 *   and distinguishes 0 / 1 / N numbers.
 * - Web fallback: uses navigator.contacts.select(['name', 'tel'], { multiple: false }).
 */
export async function pickContactWithFlow(
  deps: ContactPickerDependencies = {}
): Promise<PickContactOutcome> {
  const isNative = deps.isNativePlatform ?? (() => Capacitor.isNativePlatform());
  const getPlatform = deps.getPlatform ?? (() => Capacitor.getPlatform());
  const isPluginAvailable =
    deps.isPluginAvailable ?? ((name: string) => Capacitor.isPluginAvailable(name));
  const hasWeb = deps.hasWebContactPicker ?? defaultHasWebContactPicker;

  const useNative =
    isNative() && (getPlatform() !== 'ios' || isPluginAvailable('ContactPicker'));

  if (useNative) {
    const plugin = deps.nativePlugin ?? ContactPicker;
    try {
      let perm = await plugin.checkPermission();

      if (perm.contacts !== 'granted') {
        if (perm.contacts === 'denied' && isPermanentlyDeniedStatus(perm)) {
          return {
            status: 'permission_denied',
            permanentlyDenied: true,
            message: PERMISSION_PERMANENTLY_DENIED_MESSAGE,
          };
        }

        perm = await plugin.requestPermission();
        if (perm.contacts !== 'granted') {
          const permanent = isPermanentlyDeniedStatus(perm);
          return {
            status: 'permission_denied',
            permanentlyDenied: permanent,
            message: permanent
              ? PERMISSION_PERMANENTLY_DENIED_MESSAGE
              : PERMISSION_DENIED_MESSAGE,
          };
        }
      }

      const result = await plugin.pickContact();
      if (result.cancelled) {
        return { status: 'cancelled' };
      }

      return buildOutcomeFromContact(
        result.name,
        result.numbers ?? [],
        result.numberDetails
      );
    } catch (err) {
      return classifyNativeError(err);
    }
  }

  if (!hasWeb()) {
    return {
      status: 'unavailable',
      message: 'Contacts unavailable',
    };
  }

  const webContacts =
    deps.getWebContactsManager?.() ??
    (typeof navigator !== 'undefined'
      ? ((navigator as unknown as { contacts?: WebContactsManager }).contacts ?? null)
      : null);

  if (!webContacts || typeof webContacts.select !== 'function') {
    return {
      status: 'unavailable',
      message: 'Contacts unavailable',
    };
  }

  try {
    const contacts = await webContacts.select(['name', 'tel'], {
      multiple: false,
    });
    if (!contacts || contacts.length === 0) {
      return { status: 'cancelled' };
    }
    const contact = contacts[0];
    return buildOutcomeFromContact(contact.name?.[0], contact.tel ?? []);
  } catch (err: unknown) {
    const anyErr = err as { name?: string } | null;
    if (anyErr?.name === 'AbortError') {
      return { status: 'cancelled' };
    }
    return {
      status: 'error',
      message: 'Could not access contacts',
    };
  }
}

export async function openContactPickerAppSettings(
  plugin: Pick<ContactPickerPlugin, 'openAppSettings'> = ContactPicker
): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    await plugin.openAppSettings();
    return true;
  } catch {
    return false;
  }
}
