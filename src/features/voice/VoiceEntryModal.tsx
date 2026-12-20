/**
 * SpendSense v2 - VoiceEntryModal Component
 * Full-featured voice expense input modal with live waveform,
 * real-time transcript, editable confirmation card, language selector,
 * offline speech pack guidance, permission-denied recovery,
 * unavailable-recognizer handling, and an always-available manual text/paste fallback.
 * Liquid Glass styling with design tokens and Phosphor icons.
 */

import { getActiveCurrencySymbol } from '@/core/format/currency';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Microphone,
  Globe,
  Keyboard,
  MicrophoneSlash,
  GearSix,
  ArrowClockwise,
  PaperPlaneRight,
} from '@/ui/icons';
import { BottomSheet } from '../../ui/BottomSheet';
import { VoiceMicButton } from './VoiceMicButton';
import { WaveformIndicator } from './WaveformIndicator';
import { OfflineSpeechPackBanner } from './OfflineSpeechPackBanner';
import { VoiceConfirmationCard } from './VoiceConfirmationCard';
import { useVoiceRecognition } from './useVoiceRecognition';
import { parseVoiceExpense } from './voiceParser';
import { parseMultipleVoiceExpenses } from './multiExpenseParser';
import { MultiExpenseReview } from './MultiExpenseReview';
import { hapticImpact } from '../../core/haptics';
import type {
  SpeechLanguage,
  VoiceConfirmationData,
} from './types';

export interface VoiceEntryModalProps {
  /** Controls open/close state of modal */
  isOpen: boolean;
  /** Callback to close modal */
  onClose: () => void;
  /** Optional callback invoked when expense is confirmed */
  onSaveExpense?: (expense: VoiceConfirmationData) => void | Promise<void>;
  /** When several expenses are spoken at once, saves them all. */
  onSaveMany?: (expenses: VoiceConfirmationData[]) => void | Promise<void>;
  /** Auto-start microphone on open (default: true) */
  autoStart?: boolean;
  /** Default language for voice recognition (default: 'en-IN') */
  defaultLanguage?: SpeechLanguage;
}

export const VoiceEntryModal: React.FC<VoiceEntryModalProps> = ({
  isOpen,
  onClose,
  onSaveExpense,
  onSaveMany,
  autoStart = true,
  defaultLanguage = 'en-IN',
}) => {
  const [selectedLang, setSelectedLang] = useState<SpeechLanguage>(defaultLanguage);
  const [manualText, setManualText] = useState<string>('');
  const [manualSubmitted, setManualSubmitted] = useState<boolean>(false);
  const [isBannerDismissed, setIsBannerDismissed] = useState<boolean>(false);
  const [settingsHint, setSettingsHint] = useState<string | null>(null);

  const manualInputRef = useRef<HTMLInputElement | null>(null);
  const langChangeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const {
    isListening,
    transcript,
    interimTranscript,
    audioLevel,
    parsedExpense,
    error,
    isSpeechPackMissing,
    isPermissionDenied,
    isRecognizerUnavailable,
    canOpenNativeSettings,
    isSupported,
    setLanguage,
    startListening,
    stopListening,
    resetTranscript,
    parseTranscript,
    requestPermission,
    openSpeechSettings,
    openAppSettings,
  } = useVoiceRecognition({
    language: selectedLang,
  });

  const voiceUnavailable = !isSupported || isRecognizerUnavailable;

  // Auto-start listening when modal opens (skip if recognizer is unavailable or permission already denied)
  useEffect(() => {
    if (isOpen) {
      resetTranscript();
      setManualText('');
      setManualSubmitted(false);
      setIsBannerDismissed(false);
      setSettingsHint(null);

      if (autoStart && !voiceUnavailable && !isPermissionDenied) {
        const timer = setTimeout(() => {
          startListening(selectedLang);
        }, 200);
        return () => clearTimeout(timer);
      }
    } else {
      if (langChangeTimerRef.current) {
        clearTimeout(langChangeTimerRef.current);
        langChangeTimerRef.current = null;
      }
      stopListening();
    }
  }, [isOpen]);

  // Focus manual fallback input when voice is unavailable or mic permission is denied
  useEffect(() => {
    if (isOpen && (voiceUnavailable || isPermissionDenied || isSpeechPackMissing)) {
      const t = setTimeout(() => {
        manualInputRef.current?.focus();
      }, 150);
      return () => clearTimeout(t);
    }
  }, [isOpen, voiceUnavailable, isPermissionDenied, isSpeechPackMissing]);

  const handleToggleListening = () => {
    if (voiceUnavailable) return;
    setIsBannerDismissed(false);
    setSettingsHint(null);
    if (isListening) {
      stopListening();
    } else {
      resetTranscript();
      setManualSubmitted(false);
      startListening(selectedLang);
    }
  };

  const handleLanguageChange = (lang: SpeechLanguage) => {
    hapticImpact('light');
    setSelectedLang(lang);
    setLanguage(lang);
    setIsBannerDismissed(false);
    if (langChangeTimerRef.current) {
      clearTimeout(langChangeTimerRef.current);
      langChangeTimerRef.current = null;
    }
    if (isListening && !voiceUnavailable) {
      stopListening();
      langChangeTimerRef.current = setTimeout(() => {
        startListening(lang);
      }, 150);
    }
  };

  const handleConfirmSave = async (data: VoiceConfirmationData) => {
    if (onSaveExpense) {
      await onSaveExpense(data);
    }
    setManualText('');
    setManualSubmitted(false);
    resetTranscript();
    onClose();
  };

  const handleRetry = () => {
    setIsBannerDismissed(false);
    setSettingsHint(null);
    setManualSubmitted(false);
    resetTranscript();
    if (voiceUnavailable) {
      setManualText('');
      manualInputRef.current?.focus();
      return;
    }
    startListening(selectedLang);
  };

  const handleGrantPermission = async () => {
    hapticImpact('light');
    setSettingsHint(null);
    const granted = await requestPermission();
    if (granted) {
      startListening(selectedLang);
    } else {
      setSettingsHint(
        canOpenNativeSettings
          ? 'Microphone permission is blocked. Tap "Open settings" to enable it, or type below.'
          : 'Allow microphone access in your browser address bar site settings, or type your expense below.'
      );
    }
  };

  const handleOpenAppSettings = async () => {
    hapticImpact('light');
    const opened = await openAppSettings();
    if (!opened) {
      setSettingsHint(
        'Open your device or browser Settings and grant Microphone permission to SpendSense, or type your expense below.'
      );
    }
  };

  const handleManualParseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = manualText.trim();
    if (!trimmed) return;
    hapticImpact('light');
    setManualSubmitted(true);
    parseTranscript(trimmed);
  };

  // Live lightweight preview while typing/pasting
  const liveManualPreview = manualText.trim() ? parseVoiceExpense(manualText) : null;
  const liveManualMulti = manualText.trim() && onSaveMany ? parseMultipleVoiceExpenses(manualText) : [];

  // Determine active display text
  const hasSpokenContent = Boolean(transcript || interimTranscript);
  const showConfirmationCard = Boolean(
    parsedExpense && (parsedExpense.amount !== null || manualSubmitted) && !isListening
  );
  const multiItems = useMemo(
    () => (parsedExpense && !isListening && onSaveMany ? parseMultipleVoiceExpenses(parsedExpense.raw) : []),
    [parsedExpense, isListening, onSaveMany]
  );
  const showMulti = multiItems.length >= 2;

  const handleSaveMany = async (items: VoiceConfirmationData[]) => {
    if (onSaveMany) await onSaveMany(items);
    setManualText('');
    setManualSubmitted(false);
    resetTranscript();
    onClose();
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-[16px] bg-[var(--accent-subtle)] text-[var(--accent)] border border-[var(--border-hairline)]">
            <Microphone size={20} />
          </div>
          <div>
            <h3 className="type-headline font-bold text-[var(--text-primary)] tracking-tight leading-tight">
              Voice expense
            </h3>
            <p className="type-caption text-[var(--text-secondary)]">
              English, Hindi, or Hinglish
            </p>
          </div>
        </div>
      }
      maxHeight="92vh"
    >
      <div className="space-y-4 pb-4">
        {/* Language Selection Bar (44px min targets) */}
        <div className="flex items-center justify-between rounded-[24px] bg-[var(--bg-glass)] p-1.5 border border-[var(--border-hairline)]">
          <div className="flex items-center gap-1.5 px-2 type-caption font-medium text-[var(--text-secondary)]">
            <Globe size={14} weight="regular" />
            <span>Language:</span>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => handleLanguageChange('en-IN')}
              className={`min-h-[44px] px-3 rounded-[16px] type-footnote font-semibold transition-all select-none border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                selectedLang === 'en-IN'
                  ? 'bg-[var(--accent)] text-[var(--accent-foreground)] border-transparent shadow-xs'
                  : 'text-[var(--text-secondary)] border-transparent hover:text-[var(--text-primary)]'
              }`}
            >
              Hinglish / EN
            </button>

            <button
              type="button"
              onClick={() => handleLanguageChange('hi-IN')}
              className={`min-h-[44px] px-3 rounded-[16px] type-footnote font-semibold transition-all select-none border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                selectedLang === 'hi-IN'
                  ? 'bg-[var(--accent)] text-[var(--accent-foreground)] border-transparent shadow-xs'
                  : 'text-[var(--text-secondary)] border-transparent hover:text-[var(--text-primary)]'
              }`}
            >
              हिंदी (Hindi)
            </button>
          </div>
        </div>

        {/* Recognizer Unavailable Graceful Fallback Banner */}
        {voiceUnavailable && (
          <aside
            role="status"
            aria-live="polite"
            className="rounded-[24px] border border-[var(--border-hairline)] bg-[var(--bg-glass)] p-3.5 text-[var(--text-primary)]"
          >
            <div className="flex items-start gap-3">
              <div className="flex-shrink-0 mt-0.5 text-[var(--text-secondary)]">
                <MicrophoneSlash size={20} weight="regular" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h4 className="type-subhead font-semibold text-[var(--text-primary)]">
                  Voice isn't available
                </h4>
                <p className="type-caption text-[var(--text-secondary)] leading-relaxed">
                  Speech recognition isn&apos;t available on this device or browser. Type or paste
                  any phrase below (e.g. &ldquo;200 chai&rdquo; or &ldquo;Starbucks 320 via UPI&rdquo;).
                </p>
              </div>
            </div>
          </aside>
        )}

        {/* Microphone is off Inline Recovery Banner */}
        {!voiceUnavailable && isPermissionDenied && (
          <aside
            role="alert"
            aria-live="polite"
            className="rounded-[24px] border border-[color:color-mix(in_oklab,var(--semantic-expense)_25%,transparent)] bg-[var(--semantic-expense-subtle)] p-4 text-[var(--text-primary)] space-y-2.5"
          >
            <div className="flex items-start gap-3">
              <div className="flex-shrink-0 mt-0.5 text-[var(--semantic-expense)]">
                <MicrophoneSlash size={20} weight="fill" aria-hidden="true" />
              </div>
              <div className="flex-1 space-y-1.5">
                <h4 className="type-subhead font-semibold text-[var(--text-primary)]">
                  Microphone is off
                </h4>
                <p className="type-caption text-[var(--text-secondary)] leading-relaxed">
                  Allow the microphone, or type it below.
                </p>
                {settingsHint && (
                  <p className="type-caption font-medium text-[var(--semantic-expense)]">
                    {settingsHint}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canOpenNativeSettings && (
                <button
                  type="button"
                  onClick={handleOpenAppSettings}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[44px] rounded-[16px] type-footnote font-semibold bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] border border-[var(--border-hairline)] hover:bg-[var(--bg-glass)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] transition-all active:scale-95"
                >
                  <GearSix size={14} weight="bold" />
                  <span>Open settings</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleGrantPermission}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[44px] rounded-[16px] type-footnote font-semibold bg-[var(--accent)] text-[var(--accent-foreground)] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] transition-all active:scale-95"
              >
                <ArrowClockwise size={14} weight="bold" />
                <span>Allow microphone</span>
              </button>
            </div>
          </aside>
        )}

        {/* Offline Speech Pack Guidance Banner */}
        {!voiceUnavailable && !isPermissionDenied && isSpeechPackMissing && !isBannerDismissed && (
          <OfflineSpeechPackBanner
            language={selectedLang}
            message={error || undefined}
            onRetry={handleRetry}
            onOpenSettings={canOpenNativeSettings ? openSpeechSettings : undefined}
            onDismiss={() => setIsBannerDismissed(true)}
          />
        )}

        {/* General Error notice */}
        {error &&
          !voiceUnavailable &&
          !isPermissionDenied &&
          !isSpeechPackMissing && (
            <div
              role="alert"
              className="rounded-[24px] border border-[color:color-mix(in_oklab,var(--semantic-expense)_25%,transparent)] bg-[var(--semantic-expense-subtle)] p-3 type-footnote text-[var(--semantic-expense)] text-center"
            >
              <p>{error}</p>
              <button
                type="button"
                onClick={handleRetry}
                className="mt-2 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[16px] bg-[var(--accent)] px-4 type-footnote font-semibold text-[var(--accent-foreground)] active:scale-95"
              >
                <ArrowClockwise size={14} weight="bold" />
                <span>Try again</span>
              </button>
            </div>
          )}

        {/* Voice Waveform & Transcript (Only shown when speech recognition is supported) */}
        {!voiceUnavailable && (
          <>
            <div className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-glass)] p-2">
              <WaveformIndicator
                audioLevel={audioLevel}
                isListening={isListening}
                height={68}
              />
            </div>

            <div
              role="region"
              aria-live="polite"
              className="min-h-[80px] rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-glass)] p-4 text-[var(--text-primary)] flex flex-col justify-center text-center shadow-xs"
            >
              {hasSpokenContent ? (
                <p className="type-body font-medium leading-relaxed">
                  <span className="text-[var(--text-primary)]">{transcript} </span>
                  {interimTranscript && (
                    <span className="text-[var(--text-secondary)] italic animate-pulse">
                      {interimTranscript}
                    </span>
                  )}
                </p>
              ) : (
                <div className="space-y-1 py-1">
                  <p className="type-subhead font-semibold text-[var(--text-primary)]">
                    {isListening
                      ? 'Listening... Speak now'
                      : isPermissionDenied
                      ? 'Microphone permission needed'
                      : 'Tap microphone to speak'}
                  </p>
                  <p className="type-caption text-[var(--text-secondary)]">
                    Try: &ldquo;200 chai&rdquo; &bull; &ldquo;auto 80 yesterday&rdquo; &bull; or all at once: &ldquo;50 chai, 20 auto and 300 books&rdquo;
                  </p>
                </div>
              )}
            </div>
          </>
        )}

        {/* Always-Available Manual Text / Paste Offline Fallback */}
        <form
          onSubmit={handleManualParseSubmit}
          className="rounded-[24px] border border-[var(--border-hairline)] bg-[var(--bg-glass)] p-3 space-y-2"
        >
          <label
            htmlFor="voice-manual-input"
            className="type-caption font-semibold text-[var(--text-secondary)] flex items-center gap-1.5"
          >
            <Keyboard size={20} weight="regular" />
            <span>Or type it</span>
          </label>

          <div className="flex items-center gap-2">
            <input
              ref={manualInputRef}
              id="voice-manual-input"
              type="text"
              value={manualText}
              onChange={(e) => setManualText(e.target.value)}
              placeholder='e.g. "200 chai" or "Starbucks 320 via UPI"'
              className="min-w-0 flex-1 min-h-[44px] rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-glass-elevated)] px-3.5 type-body text-[var(--text-primary)] placeholder:text-[color:color-mix(in_oklab,var(--text-secondary)_60%,transparent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] transition-all"
            />
            <button
              type="submit"
              disabled={!manualText.trim()}
              aria-label="Read this"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-foreground)] hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] transition-all active:scale-95"
            >
              <PaperPlaneRight size={18} weight="bold" />
            </button>
          </div>

          {liveManualMulti.length >= 2 ? (
            <p className="type-caption text-[var(--text-secondary)] px-1">
              Preview: <span className="font-semibold text-[var(--text-primary)]">{liveManualMulti.length} expenses</span>
              {` · ${getActiveCurrencySymbol()}`}
              {liveManualMulti.reduce((s, p) => s + (p.amount || 0), 0)}
            </p>
          ) : liveManualPreview && liveManualPreview.amount !== null && (
            <p className="type-caption text-[var(--text-secondary)] px-1">
              Preview: <span className="font-semibold text-[var(--text-primary)]">{getActiveCurrencySymbol()}{liveManualPreview.amount}</span>
              {liveManualPreview.description ? ` • ${liveManualPreview.description}` : ''}
              {liveManualPreview.category ? ` • ${liveManualPreview.category}` : ''}
              {liveManualPreview.paymentMode ? ` • ${liveManualPreview.paymentMode.toUpperCase()}` : ''}
            </p>
          )}
        </form>

        {/* Editable Confirmation Card (Shown when parsed) */}
        {showMulti && (
          <MultiExpenseReview items={multiItems} onConfirm={handleSaveMany} onRetry={handleRetry} />
        )}
        {showConfirmationCard && !showMulti && parsedExpense && (
          <VoiceConfirmationCard
            parsed={parsedExpense}
            onConfirm={handleConfirmSave}
            onRetry={handleRetry}
            retryLabel={voiceUnavailable ? 'Clear' : 'Re-record'}
          />
        )}

        {/* Main Microphone Button Controls (Hidden when recognizer is unavailable so there is no dead mic button) */}
        {!voiceUnavailable && (
          <div className="flex flex-col items-center justify-center pt-1 space-y-2">
            <VoiceMicButton
              isListening={isListening}
              disabled={voiceUnavailable}
              onClick={handleToggleListening}
              size="lg"
            />
            <span className="type-caption font-medium text-[var(--text-secondary)]">
              {isListening
                ? 'Tap to finish'
                : isPermissionDenied
                ? 'Allow mic or type above'
                : 'Tap to record'}
            </span>
          </div>
        )}
      </div>
    </BottomSheet>
  );
};
