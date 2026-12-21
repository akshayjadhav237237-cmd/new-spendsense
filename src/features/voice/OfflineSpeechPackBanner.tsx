/**
 * SpendSense v2 - OfflineSpeechPackBanner Component
 * Clear guidance banner displayed when offline speech recognition lacks
 * the downloaded voice recognition models (en-IN / hi-IN) on Android or other platforms.
 * Liquid Glass styling with design tokens and Phosphor icons.
 */

import React, { useState } from 'react';
import {
  WarningCircle,
  CloudArrowDown,
  ArrowClockwise,
  GearSix,
  X,
} from '@/ui/icons';
import { hapticImpact } from '../../core/haptics';
import { getLanguageDisplayName } from './voiceRecognitionHelpers';
import type { SpeechLanguage } from './types';

export interface OfflineSpeechPackBannerProps {
  /** Selected speech recognition language */
  language?: SpeechLanguage;
  /** Optional callback to retry starting speech recognition */
  onRetry?: () => void;
  /** Optional callback to open system speech/voice recognition settings */
  onOpenSettings?: () => Promise<boolean> | void;
  /** Optional callback to dismiss the banner */
  onDismiss?: () => void;
  /** Optional custom message */
  message?: string;
  className?: string;
}

export const OfflineSpeechPackBanner: React.FC<OfflineSpeechPackBannerProps> = ({
  language = 'en-IN',
  onRetry,
  onOpenSettings,
  onDismiss,
  message,
  className = '',
}) => {
  const [settingsFeedback, setSettingsFeedback] = useState<string | null>(null);
  const langLabel = getLanguageDisplayName(language);

  const handleRetry = () => {
    hapticImpact('light');
    setSettingsFeedback(null);
    onRetry?.();
  };

  const handleOpenSettings = async () => {
    hapticImpact('light');
    setSettingsFeedback(null);
    if (!onOpenSettings) return;
    const opened = await onOpenSettings();
    if (opened === false) {
      setSettingsFeedback(
        "Couldn't open system settings directly — open Settings manually using the steps above."
      );
    }
  };

  const handleDismiss = () => {
    hapticImpact('light');
    onDismiss?.();
  };

  return (
    <aside
      role="alert"
      aria-live="polite"
      className={`rounded-[24px] border border-[color:color-mix(in_oklab,var(--semantic-expense)_25%,transparent)] bg-[var(--semantic-expense-subtle)] p-4 text-[var(--text-primary)] transition-all ${className}`}
    >
      <div className="flex items-start gap-3">
        <div className="flex-shrink-0 mt-0.5 text-[var(--semantic-expense)]">
          <WarningCircle size={22} weight="fill" aria-hidden="true" />
        </div>

        <div className="flex-1 space-y-2 type-footnote">
          <h4 className="type-subhead font-semibold text-[var(--text-primary)] tracking-tight">
            Speech pack needed ({langLabel})
          </h4>

          <p className="type-caption text-[var(--text-secondary)] leading-relaxed">
            {message ||
              `Download the ${langLabel} (${language}) voice pack for speech recognition, or type below.`}
          </p>

          <div className="type-caption text-[var(--text-secondary)] space-y-1 bg-[var(--bg-glass)] rounded-[16px] p-2.5 border border-[var(--border-hairline)]">
            <p className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
              <CloudArrowDown size={20} weight="regular" />
              Setup:
            </p>
            <p className="leading-normal">
              Android: <span className="font-medium text-[var(--text-primary)]">Settings → system → languages → speech recognition</span> → Download{' '}
              <span className="font-medium text-[var(--text-primary)]">English (India)</span> or{' '}
              <span className="font-medium text-[var(--text-primary)]">Hindi</span>.
            </p>
            <p className="leading-normal opacity-90">
              Older Android: <span className="font-medium text-[var(--text-primary)]">Google app → Settings → voice → speech recognition</span>.
            </p>
          </div>

          {settingsFeedback && (
            <p className="type-caption text-[var(--semantic-expense)] font-medium">
              {settingsFeedback}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {onOpenSettings && (
              <button
                type="button"
                onClick={handleOpenSettings}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[44px] min-w-[44px] rounded-[16px] type-footnote font-semibold bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] border border-[var(--border-hairline)] hover:bg-[var(--bg-glass)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] transition-all active:scale-95"
              >
                <GearSix size={20} weight="regular" />
                <span>Open Speech settings</span>
              </button>
            )}

            {onRetry && (
              <button
                type="button"
                onClick={handleRetry}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[44px] min-w-[44px] rounded-[16px] type-footnote font-semibold bg-[var(--accent)] text-[var(--accent-foreground)] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] transition-all active:scale-95"
              >
                <ArrowClockwise size={20} weight="regular" />
                <span>Retry</span>
              </button>
            )}

            {onDismiss && (
              <button
                type="button"
                onClick={handleDismiss}
                className="inline-flex items-center justify-center px-3 py-2 min-h-[44px] min-w-[44px] rounded-[16px] type-footnote font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-glass-elevated)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] transition-colors"
                aria-label="Dismiss speech pack notice"
              >
                <span>Dismiss</span>
              </button>
            )}
          </div>
        </div>

        {onDismiss && (
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Close speech banner"
            className="flex-shrink-0 flex items-center justify-center w-11 h-11 min-w-[44px] min-h-[44px] -mr-1 -mt-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] transition-colors"
          >
            <X size={20} weight="regular" />
          </button>
        )}
      </div>
    </aside>
  );
};
