/**
 * SpendSense v2 - useVoiceRecognition Hook
 * Offline-first voice recognition supporting both Android Capacitor VoiceInputPlugin
 * (with android.speech.SpeechRecognizer + EXTRA_PREFER_OFFLINE) and Web Speech API,
 * plus missing speech pack detection, mic permission recovery, and manual transcript parsing.
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { parseVoiceExpense } from './voiceParser';
import {
  getNativeVoiceInputPlugin,
  hasWebSpeechRecognitionSupport,
  mapVoiceRecognitionError,
  normalizeRmsToAudioLevel,
  resolveInitialPreferOffline,
  shouldRetryOfflineForVoiceError,
} from './voiceRecognitionHelpers';
import { hapticImpact, hapticNotification } from '../../core/haptics';
import { logPluginError } from '../../core/logging';
import type {
  ParsedVoiceExpense,
  SpeechLanguage,
  UseVoiceRecognitionOptions,
  UseVoiceRecognitionResult,
  VoiceInputPluginListenerHandle,
  VoicePermissionStatus,
} from './types';

// Web Speech API interface declarations for TypeScript
interface IWindowSpeech extends Window {
  SpeechRecognition?: any;
  webkitSpeechRecognition?: any;
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

// Set once recognition has produced text, so later network-type errors in the
// same app session aren't mistaken for a missing offline language pack.
let voiceWorkedThisSession = false;

export function useVoiceRecognition(
  options: UseVoiceRecognitionOptions = {}
): UseVoiceRecognitionResult {
  const {
    language: initialLanguage = 'en-IN',
    continuous = false,
    interimResults = true,
    onResult,
    onError,
  } = options;

  const nativePlugin = getNativeVoiceInputPlugin();
  const hasWebSpeech = hasWebSpeechRecognitionSupport();

  const [isListening, setIsListening] = useState<boolean>(false);
  const [transcript, setTranscript] = useState<string>('');
  const [interimTranscript, setInterimTranscript] = useState<string>('');
  const [audioLevel, setAudioLevel] = useState<number>(0);
  const [parsedExpense, setParsedExpense] = useState<ParsedVoiceExpense | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSpeechPackMissing, setIsSpeechPackMissing] = useState<boolean>(false);
  const [isPermissionDenied, setIsPermissionDenied] = useState<boolean>(false);
  const [isRecognizerUnavailable, setIsRecognizerUnavailable] = useState<boolean>(
    () => !nativePlugin && typeof window !== 'undefined' && !hasWebSpeech
  );
  const [permissionStatus, setPermissionStatus] = useState<VoicePermissionStatus>('unknown');
  const [nativeAvailable, setNativeAvailable] = useState<boolean | null>(null);
  const [language, setLanguageState] = useState<SpeechLanguage>(initialLanguage);

  const recognitionRef = useRef<any>(null);
  const nativeListenersRef = useRef<VoiceInputPluginListenerHandle[]>([]);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const isComponentMounted = useRef<boolean>(true);
  const simulationIntervalRef = useRef<any>(null);
  const transcriptRef = useRef<string>('');
  const languageRef = useRef<SpeechLanguage>(initialLanguage);
  const autoRetryRef = useRef<number>(0);
  const usedOfflineRef = useRef<boolean>(false);
  const offlineRetryRef = useRef<number>(0);
  const startRef = useRef<
    ((lang?: SpeechLanguage, opts?: { isRetry?: boolean; forceOffline?: boolean }) => Promise<void>) | null
  >(null);

  // Sync external language option changes
  useEffect(() => {
    languageRef.current = initialLanguage;
    setLanguageState(initialLanguage);
  }, [initialLanguage]);

  const isSupported = nativePlugin
    ? nativeAvailable !== false
    : typeof window !== 'undefined' && hasWebSpeech && !isRecognizerUnavailable;

  const canOpenNativeSettings = Boolean(
    nativePlugin?.openSpeechSettings || nativePlugin?.openAppSettings
  );

  // ---------------------------------------------------------------------------
  // Native Listener Cleanup & Audio Metering (Web Audio API RMS dB)
  // ---------------------------------------------------------------------------

  const clearNativeListeners = useCallback(async () => {
    const handles = nativeListenersRef.current;
    nativeListenersRef.current = [];
    for (const handle of handles) {
      try {
        await handle?.remove?.();
      } catch {
        // Safe ignore
      }
    }
  }, []);

  const stopAudioMetering = useCallback(() => {
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    if (simulationIntervalRef.current) {
      clearInterval(simulationIntervalRef.current);
      simulationIntervalRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      try {
        audioContextRef.current.close();
      } catch {
        // Safe ignore
      }
      audioContextRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const startAudioMetering = useCallback(async () => {
    try {
      if (typeof window === 'undefined') return;

      const AudioCtx =
        (window as unknown as IWindowSpeech).AudioContext ||
        (window as unknown as IWindowSpeech).webkitAudioContext;

      if (!AudioCtx || !navigator.mediaDevices?.getUserMedia) {
        simulationIntervalRef.current = setInterval(() => {
          if (!isComponentMounted.current) return;
          const jitter = 0.2 + Math.random() * 0.4;
          setAudioLevel(jitter);
        }, 120);
        return;
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      mediaStreamRef.current = stream;
      const audioCtx = new AudioCtx();
      audioContextRef.current = audioCtx;

      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.8;
      source.connect(analyser);
      analyserRef.current = analyser;

      const dataArray = new Uint8Array(analyser.frequencyBinCount);

      const updateLevel = () => {
        if (!analyserRef.current || !isComponentMounted.current) return;

        analyserRef.current.getByteFrequencyData(dataArray);

        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) {
          const normalized = dataArray[i] / 255;
          sum += normalized * normalized;
        }
        const rms = Math.sqrt(sum / dataArray.length);
        const normalizedLevel = Math.min(1, Math.max(0, rms * 1.8));
        setAudioLevel(normalizedLevel);

        animationFrameRef.current = requestAnimationFrame(updateLevel);
      };

      updateLevel();
    } catch {
      simulationIntervalRef.current = setInterval(() => {
        if (!isComponentMounted.current) return;
        setAudioLevel(0.25 + Math.random() * 0.35);
      }, 100);
    }
  }, []);

  // Probe native availability and permission status on mount
  useEffect(() => {
    let active = true;

    if (nativePlugin) {
      (async () => {
        try {
          const avail = await nativePlugin.isAvailable();
          if (!active || !isComponentMounted.current) return;
          const available = Boolean(avail?.available);
          setNativeAvailable(available);
          if (!available) {
            setIsRecognizerUnavailable(true);
            const mapped = mapVoiceRecognitionError(
              'recognition-unavailable',
              languageRef.current
            );
            setError(mapped.message);
          } else {
            setIsRecognizerUnavailable(false);
          }
        } catch (err) {
          if (!active || !isComponentMounted.current) return;
          logPluginError('VOICE', err, { context: 'native.isAvailable' });
        }

        try {
          const perm = await nativePlugin.checkPermission();
          if (!active || !isComponentMounted.current) return;
          if (perm?.granted) {
            setPermissionStatus('granted');
            setIsPermissionDenied(false);
          } else if (perm?.permanentlyDenied || perm?.status === 'denied') {
            setPermissionStatus('denied');
            setIsPermissionDenied(true);
          } else {
            setPermissionStatus(perm?.status || 'prompt');
          }
        } catch {
          // Ignore passive permission check errors
        }
      })();
    } else if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'microphone' as PermissionName })
        .then((status) => {
          if (!active || !isComponentMounted.current) return;
          if (status.state === 'denied') {
            setPermissionStatus('denied');
            setIsPermissionDenied(true);
          } else if (status.state === 'granted') {
            setPermissionStatus('granted');
            setIsPermissionDenied(false);
          } else {
            setPermissionStatus('prompt');
          }
        })
        .catch(() => {
          // Browser doesn't support querying microphone permission
        });
    }

    return () => {
      active = false;
    };
  }, [nativePlugin]);

  // ---------------------------------------------------------------------------
  // Transcript & Manual Fallback Parsing
  // ---------------------------------------------------------------------------

  const finalizeParsedTranscript = useCallback(
    (finalText: string) => {
      const clean = finalText.trim();
      if (clean) {
        voiceWorkedThisSession = true;
        autoRetryRef.current = 0;
      }
      transcriptRef.current = clean;
      setTranscript(clean);
      setInterimTranscript('');

      const parsed = parseVoiceExpense(clean);
      setParsedExpense(parsed);

      if (parsed.amount !== null && parsed.amount > 0) {
        hapticNotification('success');
      }

      if (onResult) {
        onResult(parsed);
      }

      return parsed;
    },
    [onResult]
  );

  // ---------------------------------------------------------------------------
  // Speech Recognition Control
  // ---------------------------------------------------------------------------

  const stopListening = useCallback(() => {
    setIsListening(false);
    stopAudioMetering();

    if (nativePlugin) {
      nativePlugin.stopListening().catch(() => {
        // Ignore errors when already stopped
      });
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore errors when already stopped
      }
    }
  }, [nativePlugin, stopAudioMetering]);

  const parseTranscript = useCallback(
    (text: string): ParsedVoiceExpense => {
      if (isListening) {
        stopListening();
      }
      setError(null);
      return finalizeParsedTranscript(text);
    },
    [finalizeParsedTranscript, isListening, stopListening]
  );

  const applyMappedError = useCallback(
    (rawError: unknown, targetLang: SpeechLanguage) => {
      // If the online attempt failed with a language error, retry once offline before
      // surfacing the missing speech-pack guidance.
      if (
        nativePlugin &&
        offlineRetryRef.current < 1 &&
        startRef.current &&
        shouldRetryOfflineForVoiceError(rawError, usedOfflineRef.current, targetLang)
      ) {
        offlineRetryRef.current += 1;
        setIsListening(false);
        stopAudioMetering();
        const retry = startRef.current;
        setTimeout(() => {
          if (isComponentMounted.current) retry(targetLang, { isRetry: true, forceOffline: true });
        }, 150);
        return;
      }

      let mapped = mapVoiceRecognitionError(rawError, targetLang);

      // The recognizer often reports a hiccup when a new try starts right after
      // the last one. Retry once quietly before showing anything.
      const networkish = ['network', 'network-timeout', 'server', 'server-disconnected'].includes(mapped.code);
      const transient =
        ['server', 'server-error', 'server-disconnected', 'client', 'recognizer-busy'].includes(mapped.code) ||
        (voiceWorkedThisSession && networkish);
      if (transient && autoRetryRef.current < 1 && startRef.current) {
        autoRetryRef.current += 1;
        setIsListening(false);
        stopAudioMetering();
        const retry = startRef.current;
        setTimeout(() => {
          if (isComponentMounted.current) retry(targetLang, { isRetry: true });
        }, 600);
        return;
      }
      // Voice already worked in this session, so the language pack is there.
      if (voiceWorkedThisSession && mapped.isSpeechPackMissing && networkish) {
        mapped = {
          ...mapped,
          isSpeechPackMissing: false,
          message: "Couldn't hear that. Tap Try again to speak once more.",
        };
      }
      if (mapped.code !== 'no-speech' && mapped.code !== 'no-match') {
        logPluginError('VOICE', `Voice recognition error: ${mapped.code}`, {
          language: targetLang,
          message: mapped.message,
        });
      }

      setIsSpeechPackMissing(mapped.isSpeechPackMissing);
      setIsPermissionDenied(mapped.isPermissionDenied);
      setIsRecognizerUnavailable(mapped.isRecognizerUnavailable);
      if (mapped.isPermissionDenied) {
        setPermissionStatus('denied');
      }
      setError(mapped.message);
      setIsListening(false);
      stopAudioMetering();

      if (onError) {
        onError(mapped.code);
      }
    },
    [nativePlugin, onError, stopAudioMetering]
  );

  const startListening = useCallback(
    async (langOverride?: SpeechLanguage, opts?: { isRetry?: boolean; forceOffline?: boolean }) => {
      if (typeof window === 'undefined') return;
      if (!opts?.isRetry) {
        autoRetryRef.current = 0;
        offlineRetryRef.current = 0;
      }

      const targetLang = langOverride || languageRef.current;
      setError(null);
      setIsSpeechPackMissing(false);
      setInterimTranscript('');
      transcriptRef.current = '';

      // -----------------------------------------------------------------------
      // Path A: Native Android Capacitor VoiceInputPlugin
      // -----------------------------------------------------------------------
      if (nativePlugin) {
        try {
          const avail = await nativePlugin.isAvailable();
          if (!isComponentMounted.current) return;

          if (!avail?.available) {
            setNativeAvailable(false);
            applyMappedError('recognition-unavailable', targetLang);
            return;
          }
          setNativeAvailable(true);
          setIsRecognizerUnavailable(false);

          const perm = await nativePlugin.checkPermission();
          if (!isComponentMounted.current) return;

          if (!perm?.granted) {
            if (nativePlugin.requestPermission) {
              const req = await nativePlugin.requestPermission();
              if (!isComponentMounted.current) return;
              if (!req?.granted) {
                setPermissionStatus(req?.permanentlyDenied ? 'denied' : req?.status || 'denied');
                applyMappedError('not-allowed', targetLang);
                return;
              }
            } else {
              setPermissionStatus('denied');
              applyMappedError('not-allowed', targetLang);
              return;
            }
          }

          setPermissionStatus('granted');
          setIsPermissionDenied(false);

          await clearNativeListeners();
          if (!isComponentMounted.current) return;

          const register = async (
            eventName:
              | 'onVoiceReady'
              | 'onVoiceStart'
              | 'onRmsChanged'
              | 'onVoiceEnd'
              | 'onVoiceError'
              | 'onVoiceResult'
              | 'onVoicePartial',
            handler: (ev: any) => void
          ) => {
            const handle = await nativePlugin.addListener(eventName, handler);
            nativeListenersRef.current.push(handle);
          };

          await register('onVoiceReady', () => {
            if (!isComponentMounted.current) return;
            setIsListening(true);
            setError(null);
            hapticImpact('light');
          });

          await register('onVoiceStart', () => {
            if (!isComponentMounted.current) return;
            setIsListening(true);
          });

          await register('onRmsChanged', (ev: { rms?: number; level?: number }) => {
            if (!isComponentMounted.current) return;
            const nextLevel =
              typeof ev?.level === 'number'
                ? ev.level
                : normalizeRmsToAudioLevel(ev?.rms ?? 0);
            setAudioLevel(nextLevel);
          });

          await register('onVoicePartial', (ev: { partial?: string }) => {
            if (!isComponentMounted.current) return;
            if (typeof ev?.partial === 'string') {
              setInterimTranscript(ev.partial);
            }
          });

          await register('onVoiceEnd', () => {
            if (!isComponentMounted.current) return;
            setAudioLevel(0.12);
          });

          await register('onVoiceResult', (ev: { transcript?: string }) => {
            if (!isComponentMounted.current) return;
            const chunk = (ev?.transcript || '').trim();
            if (chunk) {
              const combined = (transcriptRef.current ? `${transcriptRef.current} ` : '') + chunk;
              finalizeParsedTranscript(combined);
            }
            setIsListening(false);
            setAudioLevel(0);
            clearNativeListeners();
          });

          await register('onVoiceError', (ev: any) => {
            if (!isComponentMounted.current) return;
            applyMappedError(ev, targetLang);
            clearNativeListeners();
          });

          const preferOffline = opts?.forceOffline ? true : resolveInitialPreferOffline();
          usedOfflineRef.current = preferOffline;
          await nativePlugin.startListening({
            language: targetLang,
            preferOffline,
            maxResults: 3,
          });
          if (!isComponentMounted.current) return;
          setIsListening(true);
        } catch (err) {
          if (!isComponentMounted.current) return;
          await clearNativeListeners();
          applyMappedError(err, targetLang);
        }
        return;
      }

      // -----------------------------------------------------------------------
      // Path B: Web Speech API Fallback
      // -----------------------------------------------------------------------
      const win = window as unknown as IWindowSpeech;
      const SpeechRecognitionConstructor =
        win.SpeechRecognition || win.webkitSpeechRecognition;

      if (!SpeechRecognitionConstructor) {
        applyMappedError('recognition-unavailable', targetLang);
        return;
      }

      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore
        }
      }

      try {
        const recognition = new SpeechRecognitionConstructor();
        recognition.lang = targetLang;
        recognition.continuous = continuous;
        recognition.interimResults = interimResults;
        recognition.maxAlternatives = 1;

        recognition.onstart = () => {
          if (!isComponentMounted.current) return;
          setIsListening(true);
          setIsPermissionDenied(false);
          setIsRecognizerUnavailable(false);
          setPermissionStatus('granted');
          setError(null);
          startAudioMetering();
          hapticImpact('light');
        };

        recognition.onresult = (event: any) => {
          if (!isComponentMounted.current) return;

          let interim = '';
          let final = '';

          for (let i = event.resultIndex; i < event.results.length; ++i) {
            const item = event.results[i];
            const transcriptChunk = item[0]?.transcript || '';
            if (item.isFinal) {
              final += transcriptChunk;
            } else {
              interim += transcriptChunk;
            }
          }

          if (interim) {
            setInterimTranscript(interim);
          }

          if (final) {
            const fullTranscript =
              (transcriptRef.current ? `${transcriptRef.current} ` : '') + final.trim();
            finalizeParsedTranscript(fullTranscript);
          }
        };

        recognition.onerror = (event: any) => {
          if (!isComponentMounted.current) return;
          applyMappedError(event, targetLang);
        };

        recognition.onend = () => {
          if (!isComponentMounted.current) return;
          setIsListening(false);
          stopAudioMetering();
        };

        recognitionRef.current = recognition;
        recognition.start();
      } catch (err) {
        logPluginError('VOICE', err, { context: 'recognition.start', language: targetLang });
        applyMappedError(err, targetLang);
      }
    },
    [
      applyMappedError,
      clearNativeListeners,
      continuous,
      finalizeParsedTranscript,
      interimResults,
      nativePlugin,
      startAudioMetering,
      stopAudioMetering,
    ]
  );
  startRef.current = startListening;

  const resetTranscript = useCallback(() => {
    transcriptRef.current = '';
    setTranscript('');
    setInterimTranscript('');
    setParsedExpense(null);
    setError(null);
  }, []);

  const setLanguage = useCallback((lang: SpeechLanguage) => {
    if (languageRef.current !== lang) {
      // An error from the previous language (e.g. its speech pack) no longer applies.
      setError(null);
      setIsSpeechPackMissing(false);
    }
    languageRef.current = lang;
    setLanguageState(lang);
  }, []);

  const requestPermission = useCallback(async (): Promise<boolean> => {
    if (nativePlugin?.requestPermission) {
      try {
        const res = await nativePlugin.requestPermission();
        if (res?.granted) {
          setPermissionStatus('granted');
          setIsPermissionDenied(false);
          setError(null);
          return true;
        }
        setPermissionStatus(res?.permanentlyDenied ? 'denied' : res?.status || 'denied');
        setIsPermissionDenied(true);
        return false;
      } catch {
        setPermissionStatus('denied');
        setIsPermissionDenied(true);
        return false;
      }
    }

    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
        setPermissionStatus('granted');
        setIsPermissionDenied(false);
        setError(null);
        return true;
      } catch {
        setPermissionStatus('denied');
        setIsPermissionDenied(true);
        return false;
      }
    }

    return false;
  }, [nativePlugin]);

  const openSpeechSettings = useCallback(async (): Promise<boolean> => {
    if (nativePlugin?.openSpeechSettings) {
      try {
        const res = await nativePlugin.openSpeechSettings();
        return Boolean(res?.opened);
      } catch {
        return false;
      }
    }
    return false;
  }, [nativePlugin]);

  const openAppSettings = useCallback(async (): Promise<boolean> => {
    if (nativePlugin?.openAppSettings) {
      try {
        const res = await nativePlugin.openAppSettings();
        return Boolean(res?.opened);
      } catch {
        return false;
      }
    }
    return false;
  }, [nativePlugin]);

  // Lifecycle cleanup on unmount
  useEffect(() => {
    isComponentMounted.current = true;
    return () => {
      isComponentMounted.current = false;
      stopAudioMetering();
      clearNativeListeners();
      if (nativePlugin?.cancelListening) {
        nativePlugin.cancelListening().catch(() => {
          // Ignore
        });
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore
        }
      }
    };
  }, [clearNativeListeners, nativePlugin, stopAudioMetering]);

  return {
    isListening,
    transcript,
    interimTranscript,
    audioLevel,
    parsedExpense,
    error,
    isSpeechPackMissing,
    isPermissionDenied,
    isRecognizerUnavailable,
    permissionStatus,
    canOpenNativeSettings,
    isSupported,
    language,
    setLanguage,
    startListening,
    stopListening,
    resetTranscript,
    parseTranscript,
    requestPermission,
    openSpeechSettings,
    openAppSettings,
  };
}
