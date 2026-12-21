/**
 * SpendSense v2 - Stage 1 Suspect 4 Voice Sweep Tests
 * Covers:
 * - Permission denied state mapping (Android RECORD_AUDIO + Web Speech not-allowed)
 * - Recognizer unavailable handling (!isSupported + Android recognition-unavailable)
 * - Missing offline speech pack mapping for en-IN and hi-IN
 * - Native Capacitor VoiceInput bridge detection & RMS level normalization
 * - Manual text / paste fallback phrase parsing ("200 chai", "Starbucks 320 via UPI", etc.)
 */

import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert';
import { parseVoiceExpense } from '../voiceParser';
import {
  androidErrorCodeToName,
  getLanguageDisplayName,
  getNativeVoiceInputPlugin,
  hasWebSpeechRecognitionSupport,
  mapVoiceRecognitionError,
  normalizeRmsToAudioLevel,
  resolveInitialPreferOffline,
  shouldRetryOfflineForVoiceError,
} from '../voiceRecognitionHelpers';

const REF_TIMESTAMP = new Date('2026-11-18T12:00:00Z').getTime();

describe('Voice Sweep Tests (Permission, Availability, Offline Packs, Fallback)', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  });

  // -------------------------------------------------------------------------
  // 1. Mic Permission Denied State
  // -------------------------------------------------------------------------
  describe('1. Mic Permission Denied Mapping', () => {
    it('maps Android ERROR_INSUFFICIENT_PERMISSIONS (9) to isPermissionDenied=true', () => {
      const mapped = mapVoiceRecognitionError(
        {
          errorCode: 9,
          errorName: 'not-allowed',
          isPermissionDenied: true,
          message: 'Insufficient microphone permissions',
          language: 'en-IN',
        },
        'en-IN'
      );
      assert.strictEqual(mapped.code, 'not-allowed');
      assert.strictEqual(mapped.isPermissionDenied, true);
      assert.strictEqual(mapped.isSpeechPackMissing, false);
      assert.strictEqual(mapped.isRecognizerUnavailable, false);
      assert.match(mapped.message, /settings/i);
    });

    it('maps numeric errorCode 9 without errorName to isPermissionDenied=true', () => {
      const mapped = mapVoiceRecognitionError({ errorCode: 9 }, 'hi-IN');
      assert.strictEqual(mapped.code, 'not-allowed');
      assert.strictEqual(mapped.isPermissionDenied, true);
      assert.strictEqual(mapped.isSpeechPackMissing, false);
    });

    it('maps Web Speech "not-allowed" and "permission-denied" strings', () => {
      for (const code of ['not-allowed', 'insufficient-permissions', 'permission-denied']) {
        const mapped = mapVoiceRecognitionError(code, 'en-IN');
        assert.strictEqual(mapped.isPermissionDenied, true, `Expected denied for ${code}`);
        assert.strictEqual(mapped.isSpeechPackMissing, false);
      }
    });

    it('maps rejected RECORD_AUDIO native plugin error to isPermissionDenied=true', () => {
      const err = new Error('RECORD_AUDIO permission not granted');
      const mapped = mapVoiceRecognitionError(err, 'en-IN');
      assert.strictEqual(mapped.code, 'not-allowed');
      assert.strictEqual(mapped.isPermissionDenied, true);
      assert.strictEqual(mapped.isRecoverable, true);
    });
  });

  // -------------------------------------------------------------------------
  // 2. Recognizer Unavailable Handling (!isSupported)
  // -------------------------------------------------------------------------
  describe('2. Recognizer Unavailable Handling', () => {
    it('detects missing Web Speech API when SpeechRecognition is absent', () => {
      (globalThis as { window?: unknown }).window = {};
      assert.strictEqual(hasWebSpeechRecognitionSupport(), false);
      assert.strictEqual(getNativeVoiceInputPlugin(), null);
    });

    it('detects Web Speech API when webkitSpeechRecognition is present', () => {
      (globalThis as { window?: unknown }).window = {
        webkitSpeechRecognition: function MockSpeechRecognition() {},
      };
      assert.strictEqual(hasWebSpeechRecognitionSupport(), true);
    });

    it('detects injected Capacitor VoiceInput native plugin bridge', () => {
      const mockPlugin = {
        checkPermission: async () => ({ granted: true }),
        isAvailable: async () => ({ available: true }),
        startListening: async () => ({ listening: true }),
        stopListening: async () => ({ stopped: true }),
        addListener: async () => ({ remove: async () => {} }),
      };
      (globalThis as { window?: unknown }).window = {
        Capacitor: {
          isNativePlatform: () => true,
          Plugins: { VoiceInput: mockPlugin },
        },
      };
      assert.strictEqual(getNativeVoiceInputPlugin(), mockPlugin);
    });

    it('maps Android ERROR_RECOGNITION_UNAVAILABLE (-1) and RECOGNITION_UNAVAILABLE', () => {
      const mappedFromEvent = mapVoiceRecognitionError(
        {
          errorCode: -1,
          errorName: 'recognition-unavailable',
          isRecognizerUnavailable: true,
        },
        'en-IN'
      );
      assert.strictEqual(mappedFromEvent.code, 'recognition-unavailable');
      assert.strictEqual(mappedFromEvent.isRecognizerUnavailable, true);
      assert.strictEqual(mappedFromEvent.isSpeechPackMissing, false);
      assert.strictEqual(mappedFromEvent.isPermissionDenied, false);

      const mappedFromError = mapVoiceRecognitionError(
        Object.assign(new Error('Speech recognition service unavailable on this device'), {
          code: 'RECOGNITION_UNAVAILABLE',
        }),
        'hi-IN'
      );
      assert.strictEqual(mappedFromError.isRecognizerUnavailable, true);
      assert.match(mappedFromError.message, /Type or paste/i);
    });
  });

  // -------------------------------------------------------------------------
  // 3. Missing Offline Speech Pack Mapping (en-IN & hi-IN)
  // -------------------------------------------------------------------------
  describe('3. Missing Offline Speech Pack (en-IN, hi-IN)', () => {
    it('maps Android SpeechRecognizer error codes cleanly', () => {
      assert.strictEqual(androidErrorCodeToName(1), 'network-timeout');
      assert.strictEqual(androidErrorCodeToName(2), 'network');
      assert.strictEqual(androidErrorCodeToName(4), 'server');
      assert.strictEqual(androidErrorCodeToName(11), 'server-disconnected');
      assert.strictEqual(androidErrorCodeToName(12), 'language-not-supported');
      assert.strictEqual(androidErrorCodeToName(13), 'language-unavailable');
    });

    it('flags isSpeechPackMissing for en-IN only on language errors', () => {
      const enInPackCodes = [12, 13, 'language-not-supported', 'language-unavailable'];
      for (const code of enInPackCodes) {
        const mapped = mapVoiceRecognitionError(code, 'en-IN');
        assert.strictEqual(mapped.isSpeechPackMissing, true, `Expected pack missing for ${String(code)}`);
        assert.strictEqual(mapped.isPermissionDenied, false);
        assert.strictEqual(mapped.isRecognizerUnavailable, false);
        assert.match(mapped.message, /English \(India\) voice isn't downloaded/);
      }
    });

    it('maps network errors to connectivity guidance and service-not-allowed to unavailable', () => {
      for (const code of [1, 2, 'network', 'network-timeout']) {
        const mapped = mapVoiceRecognitionError(code, 'hi-IN');
        assert.strictEqual(mapped.isSpeechPackMissing, false, `Unexpected pack flag for ${String(code)}`);
        assert.strictEqual(mapped.isRecognizerUnavailable, false);
        assert.strictEqual(mapped.message, 'No internet. Connect or type it below.');
      }
      const serviceDenied = mapVoiceRecognitionError('service-not-allowed', 'hi-IN');
      assert.strictEqual(serviceDenied.isSpeechPackMissing, false);
      assert.strictEqual(serviceDenied.isRecognizerUnavailable, true);
    });

    it('flags isSpeechPackMissing for hi-IN with the exact Hindi guidance', () => {
      const hiInCodes = [
        { errorCode: 12, errorName: 'language-not-supported', isSpeechPackMissing: true },
        { errorCode: 13, errorName: 'language-unavailable', isSpeechPackMissing: true },
        { errorCode: 4, errorName: 'server', isSpeechPackMissing: true },
      ];
      for (const ev of hiInCodes) {
        const mapped = mapVoiceRecognitionError(ev, 'hi-IN');
        assert.strictEqual(mapped.isSpeechPackMissing, true);
        assert.strictEqual(
          mapped.message,
          "Hindi voice isn't downloaded on this phone. Open Speech settings to download it, or type below."
        );
      }
    });

    it('prefers online when connected and retries once offline on language error', () => {
      assert.strictEqual(resolveInitialPreferOffline(true), false);
      assert.strictEqual(resolveInitialPreferOffline(false), true);
      assert.strictEqual(shouldRetryOfflineForVoiceError('language-unavailable', false, 'hi-IN'), true);
      assert.strictEqual(shouldRetryOfflineForVoiceError('language-not-supported', false, 'hi-IN'), true);
      assert.strictEqual(shouldRetryOfflineForVoiceError('language-unavailable', true, 'hi-IN'), false);
      assert.strictEqual(shouldRetryOfflineForVoiceError('network', false, 'hi-IN'), false);
      assert.strictEqual(shouldRetryOfflineForVoiceError('service-not-allowed', false, 'hi-IN'), false);
    });

    it('does NOT misclassify no-speech, no-match, audio-capture, or recognizer-busy as missing speech pack', () => {
      for (const code of [3, 4, 5, 6, 7, 8, 11, 'no-speech', 'no-match', 'audio-capture', 'recognizer-busy', 'server', 'server-disconnected', 'client']) {
        const mapped = mapVoiceRecognitionError(code, 'en-IN');
        assert.strictEqual(mapped.isSpeechPackMissing, false, `Unexpected pack flag for ${String(code)}`);
        assert.strictEqual(mapped.isPermissionDenied, false);
      }
    });

    it('returns readable language labels and normalizes RMS dB', () => {
      assert.strictEqual(getLanguageDisplayName('en-IN'), 'English (India)');
      assert.strictEqual(getLanguageDisplayName('hi-IN'), 'Hindi');
      assert.strictEqual(normalizeRmsToAudioLevel(-2), 0);
      assert.strictEqual(normalizeRmsToAudioLevel(10), 1);
      assert.strictEqual(normalizeRmsToAudioLevel(4), 0.5);
      assert.strictEqual(normalizeRmsToAudioLevel(Number.NaN), 0);
    });
  });

  // -------------------------------------------------------------------------
  // 4. Offline Manual Text / Paste Fallback Phrase Parsing
  // -------------------------------------------------------------------------
  describe('4. Fallback Phrase Parsing (Manual Input / Paste)', () => {
    it('parses "200 chai" cleanly offline', () => {
      const parsed = parseVoiceExpense('200 chai', REF_TIMESTAMP);
      assert.strictEqual(parsed.amount, 200);
      assert.strictEqual(parsed.description.toLowerCase(), 'chai');
      assert.strictEqual(parsed.category, 'Food');
      assert.strictEqual(parsed.categoryId, 'cat_food');
    });

    it('parses "Starbucks 320 via UPI" extracting amount, clean merchant, coffee category, and upi mode', () => {
      const parsed = parseVoiceExpense('Starbucks 320 via UPI', REF_TIMESTAMP);
      assert.strictEqual(parsed.amount, 320);
      assert.strictEqual(parsed.description, 'Starbucks');
      assert.strictEqual(parsed.category, 'Coffee');
      assert.strictEqual(parsed.categoryId, 'cat_coffee');
      assert.strictEqual(parsed.paymentMode, 'upi');
    });

    it('parses "Auto 80 by cash" extracting transport category and cash mode', () => {
      const parsed = parseVoiceExpense('Auto 80 by cash', REF_TIMESTAMP);
      assert.strictEqual(parsed.amount, 80);
      assert.strictEqual(parsed.description, 'Auto');
      assert.strictEqual(parsed.category, 'Transport');
      assert.strictEqual(parsed.paymentMode, 'cash');
    });

    it('parses "Dinner 650 credit card" and "Chai 30 via GPay kal"', () => {
      const cardParsed = parseVoiceExpense('Dinner 650 credit card', REF_TIMESTAMP);
      assert.strictEqual(cardParsed.amount, 650);
      assert.strictEqual(cardParsed.description, 'Dinner');
      assert.strictEqual(cardParsed.category, 'Food');
      assert.strictEqual(cardParsed.paymentMode, 'card');

      const gpayParsed = parseVoiceExpense('Chai 30 via GPay kal', REF_TIMESTAMP);
      assert.strictEqual(gpayParsed.amount, 30);
      assert.strictEqual(gpayParsed.description, 'Chai');
      assert.strictEqual(gpayParsed.paymentMode, 'upi');
      const expectedYesterday = new Date(REF_TIMESTAMP);
      expectedYesterday.setDate(expectedYesterday.getDate() - 1);
      assert.strictEqual(gpayParsed.date, expectedYesterday.getTime());
    });

    it('does not strip "card" when it is part of a description like "Metro card 200"', () => {
      const parsed = parseVoiceExpense('Metro card 200', REF_TIMESTAMP);
      assert.strictEqual(parsed.amount, 200);
      assert.strictEqual(parsed.description, 'Metro card');
      assert.strictEqual(parsed.category, 'Transport');
      assert.strictEqual(parsed.paymentMode, undefined);
    });
  });
});
