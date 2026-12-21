/**
 * SpendSense v2 - Voice Recognition Helpers
 * Pure helper utilities for native Capacitor VoiceInput bridge detection,
 * Android SpeechRecognizer / Web Speech API error mapping, and RMS metering normalization.
 */

import { Capacitor, registerPlugin } from '@capacitor/core';
import type {
  MappedVoiceError,
  SpeechLanguage,
  VoiceInputPluginErrorEvent,
  VoiceInputPluginInterface,
} from './types';

let cachedRegisteredPlugin: VoiceInputPluginInterface | null = null;

/**
 * Human-readable language label for user-facing banners and error guidance.
 */
export function getLanguageDisplayName(language: SpeechLanguage): string {
  switch (language) {
    case 'hi-IN':
      return 'Hindi';
    case 'en-US':
      return 'English (US)';
    case 'en-IN':
    default:
      return 'English (India)';
  }
}

/**
 * Normalize Android SpeechRecognizer RMS dB (typically -2 to 10 dB) into 0.0 - 1.0.
 */
export function normalizeRmsToAudioLevel(rmsDb: number): number {
  if (!Number.isFinite(rmsDb)) return 0;
  return Math.min(1, Math.max(0, (rmsDb + 2) / 12));
}

/**
 * Map Android SpeechRecognizer numeric error codes to canonical error strings.
 */
export function androidErrorCodeToName(errorCode: number): string {
  switch (errorCode) {
    case -1:
      return 'recognition-unavailable';
    case 1:
      return 'network-timeout';
    case 2:
      return 'network';
    case 3:
      return 'audio-capture';
    case 4:
      return 'server';
    case 5:
      return 'client';
    case 6:
      return 'no-speech';
    case 7:
      return 'no-match';
    case 8:
      return 'recognizer-busy';
    case 9:
      return 'not-allowed';
    case 10:
      return 'too-many-requests';
    case 11:
      return 'server-disconnected';
    case 12:
      return 'language-not-supported';
    case 13:
      return 'language-unavailable';
    default:
      return 'unknown';
  }
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Map any Web Speech API error code, Android SpeechRecognizer error event,
 * or rejected plugin promise into structured recovery flags and clear guidance.
 */
export function mapVoiceRecognitionError(
  rawError: unknown,
  language: SpeechLanguage = 'en-IN'
): MappedVoiceError {
  const langLabel = getLanguageDisplayName(language);

  let code = 'unknown';
  let rawMessage = '';
  let explicitPackMissing = false;
  let explicitPermissionDenied = false;
  let explicitUnavailable = false;

  if (typeof rawError === 'string') {
    code = rawError.trim().toLowerCase();
    rawMessage = rawError;
  } else if (typeof rawError === 'number') {
    code = androidErrorCodeToName(rawError);
  } else if (rawError instanceof Error) {
    rawMessage = rawError.message || '';
    const errWithCode = rawError as Error & { code?: string };
    code = (errWithCode.code || rawError.name || 'unknown').toLowerCase();
  } else if (isObjectRecord(rawError)) {
    const ev = rawError as VoiceInputPluginErrorEvent & { error?: string; code?: string };
    if (typeof ev.errorName === 'string' && ev.errorName) {
      code = ev.errorName.toLowerCase();
    } else if (typeof ev.error === 'string' && ev.error) {
      code = ev.error.toLowerCase();
    } else if (typeof ev.code === 'string' && ev.code) {
      code = ev.code.toLowerCase();
    } else if (typeof ev.errorCode === 'number') {
      code = androidErrorCodeToName(ev.errorCode);
    }

    if (typeof ev.message === 'string') {
      rawMessage = ev.message;
    }

    explicitPackMissing = Boolean(ev.isSpeechPackMissing);
    explicitPermissionDenied = Boolean(ev.isPermissionDenied);
    explicitUnavailable = Boolean(ev.isRecognizerUnavailable);
  }

  const msgLower = rawMessage.toLowerCase();

  // 1. Permission denied (Android RECORD_AUDIO / Web Speech not-allowed / DOMException)
  if (
    explicitPermissionDenied ||
    code === 'not-allowed' ||
    code === 'permission_denied' ||
    code === 'permission-denied' ||
    code === 'insufficient-permissions' ||
    code === 'notallowederror' ||
    msgLower.includes('record_audio') ||
    msgLower.includes('permission not granted') ||
    msgLower.includes('permission denied')
  ) {
    return {
      code: 'not-allowed',
      message:
        'The microphone is off. Turn it on in settings, or type it below.',
      isSpeechPackMissing: false,
      isPermissionDenied: true,
      isRecognizerUnavailable: false,
      isRecoverable: true,
    };
  }

  // 2. Recognizer unavailable / unsupported (missing RecognitionService / Android 11+ <queries> / Web API missing)
  if (
    explicitUnavailable ||
    code === 'recognition_unavailable' ||
    code === 'recognition-unavailable' ||
    code === 'service-not-allowed' ||
    code === 'not-supported' ||
    code === 'unavailable' ||
    msgLower.includes('recognition service unavailable') ||
    msgLower.includes('not supported')
  ) {
    return {
      code: code === 'service-not-allowed' ? 'service-not-allowed' : 'recognition-unavailable',
      message:
        "Voice doesn't work on this phone. Type or paste it below instead.",
      isSpeechPackMissing: false,
      isPermissionDenied: false,
      isRecognizerUnavailable: true,
      isRecoverable: true,
    };
  }

  // 3. Network errors (distinct from missing speech packs)
  if (code === 'network' || code === 'network-timeout') {
    return {
      code,
      message: 'No internet. Connect or type it below.',
      isSpeechPackMissing: false,
      isPermissionDenied: false,
      isRecognizerUnavailable: false,
      isRecoverable: true,
    };
  }

  // 4. Offline speech pack missing or language unavailable
  if (
    explicitPackMissing ||
    code === 'language-not-supported' ||
    code === 'language-unavailable' ||
    msgLower.includes('speech pack')
  ) {
    const message =
      language === 'hi-IN'
        ? "Hindi voice isn't downloaded on this phone. Open Speech settings to download it, or type below."
        : `${langLabel} voice isn't downloaded on this phone. Open Speech settings to download it, or type below.`;
    return {
      code,
      message,
      isSpeechPackMissing: true,
      isPermissionDenied: false,
      isRecognizerUnavailable: false,
      isRecoverable: true,
    };
  }

  // 4. Mild non-fatal recognition notices
  if (code === 'no-speech' || code === 'no-match') {
    return {
      code,
      message: "Didn't catch that. Tap the mic and try again.",
      isSpeechPackMissing: false,
      isPermissionDenied: false,
      isRecognizerUnavailable: false,
      isRecoverable: true,
    };
  }

  if (code === 'audio-capture') {
    return {
      code,
      message:
        'The mic is busy. Close other apps using it, or type below.',
      isSpeechPackMissing: false,
      isPermissionDenied: false,
      isRecognizerUnavailable: false,
      isRecoverable: true,
    };
  }

  if (
    code === 'recognizer-busy' ||
    code === 'too-many-requests' ||
    code === 'server' ||
    code === 'server-error' ||
    code === 'server-disconnected' ||
    code === 'client'
  ) {
    return {
      code,
      message: 'Busy. Try again in a second.',
      isSpeechPackMissing: false,
      isPermissionDenied: false,
      isRecognizerUnavailable: false,
      isRecoverable: true,
    };
  }

  return {
    code: code || 'unknown',
    message:
      rawMessage ||
      `Voice recognition could not complete (${code || 'unknown'}). Type or paste your expense below.`,
    isSpeechPackMissing: false,
    isPermissionDenied: false,
    isRecognizerUnavailable: false,
    isRecoverable: true,
  };
}

/**
 * Retrieve the native Capacitor VoiceInput plugin when running in a Capacitor native shell
 * (or when a test/runtime injects window.Capacitor.Plugins.VoiceInput).
 * Returns null on standard web browsers so Web Speech API is used cleanly.
 */
export function getNativeVoiceInputPlugin(): VoiceInputPluginInterface | null {
  if (typeof window === 'undefined') return null;

  const winCap = (window as unknown as {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      Plugins?: { VoiceInput?: VoiceInputPluginInterface };
    };
  }).Capacitor;

  if (winCap?.Plugins?.VoiceInput) {
    return winCap.Plugins.VoiceInput;
  }

  try {
    if (Capacitor.isNativePlatform()) {
      if (!cachedRegisteredPlugin) {
        cachedRegisteredPlugin = registerPlugin<VoiceInputPluginInterface>('VoiceInput');
      }
      return cachedRegisteredPlugin;
    }
  } catch {
    // Safe fallback for non-browser / mocked environments
  }

  return null;
}

/**
 * Choose preferOffline based on connectivity: prefer online recognition when
 * connected so languages without a downloaded pack still work.
 */
export function resolveInitialPreferOffline(isOnline?: boolean): boolean {
  const online =
    typeof isOnline === 'boolean'
      ? isOnline
      : typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean'
      ? navigator.onLine
      : true;
  return !online;
}

/**
 * Returns true when an online recognition attempt failed with a language error
 * and should be retried once in offline mode before showing the pack banner.
 */
export function shouldRetryOfflineForVoiceError(
  rawError: unknown,
  alreadyTriedOffline: boolean,
  language: SpeechLanguage = 'en-IN'
): boolean {
  if (alreadyTriedOffline) return false;
  const mapped = mapVoiceRecognitionError(rawError, language);
  return mapped.isSpeechPackMissing;
}

/**
 * Check if the Web Speech API constructor exists in the current window.
 */
export function hasWebSpeechRecognitionSupport(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    SpeechRecognition?: unknown;
    webkitSpeechRecognition?: unknown;
  };
  return Boolean(win.SpeechRecognition || win.webkitSpeechRecognition);
}
