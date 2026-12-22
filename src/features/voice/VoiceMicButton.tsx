/**
 * SpendSense v2 - VoiceMicButton Component
 * Accessible microphone control button with concentric animated audio ripples,
 * 44px+ touch target, Phosphor icons, and design tokens.
 */

import React from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { Microphone, MicrophoneSlash, Square, CircleNotch } from '@/ui/icons';
import { hapticImpact } from '../../core/haptics';

export interface VoiceMicButtonProps {
  /** Whether the microphone is currently actively recording */
  isListening: boolean;
  /** Whether recognition is initializing or processing */
  isLoading?: boolean;
  /** Whether the microphone is disabled or unsupported */
  disabled?: boolean;
  /** Callback triggered when button is pressed */
  onClick: () => void;
  /** Optional size variant (default: 'lg') */
  size?: 'md' | 'lg' | 'xl';
  /** Accessible label (defaults based on listening state) */
  'aria-label'?: string;
  className?: string;
}

export const VoiceMicButton: React.FC<VoiceMicButtonProps> = ({
  isListening,
  isLoading = false,
  disabled = false,
  onClick,
  size = 'lg',
  'aria-label': customAriaLabel,
  className = '',
}) => {
  const prefersReducedMotion = useReducedMotion();

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (disabled || isLoading) return;
    hapticImpact('light');
    onClick();
  };

  // Dimensions adhering strictly to >= 44px target
  const dimensions = {
    md: 'w-12 h-12 min-w-[48px] min-h-[48px]',
    lg: 'w-16 h-16 min-w-[64px] min-h-[64px]',
    xl: 'w-20 h-20 min-w-[80px] min-h-[80px]',
  }[size];

  const ariaLabel =
    customAriaLabel ||
    (disabled
      ? 'Microphone unavailable'
      : isLoading
      ? 'Processing speech recognition'
      : isListening
      ? 'Stop listening'
      : 'Start voice expense input');

  return (
    <div className={`relative inline-flex items-center justify-center select-none ${className}`}>
      {/* Concentric Animated Ripple Waves while Listening */}
      <AnimatePresence>
        {isListening && !disabled && !prefersReducedMotion && (
          <>
            <motion.div
              initial={{ scale: 0.8, opacity: 0.8 }}
              animate={{ scale: 1.6, opacity: 0 }}
              exit={{ opacity: 0 }}
              transition={{
                duration: 1.6,
                repeat: Infinity,
                ease: 'easeOut',
              }}
              className="absolute inset-0 rounded-full bg-[color-mix(in_oklab,var(--accent)_30%,transparent)] pointer-events-none"
            />
            <motion.div
              initial={{ scale: 0.8, opacity: 0.7 }}
              animate={{ scale: 2.1, opacity: 0 }}
              exit={{ opacity: 0 }}
              transition={{
                duration: 1.6,
                repeat: Infinity,
                delay: 0.5,
                ease: 'easeOut',
              }}
              className="absolute inset-0 rounded-full bg-[color-mix(in_oklab,var(--accent)_20%,transparent)] pointer-events-none"
            />
          </>
        )}
      </AnimatePresence>

      {/* Main Touch Button (Strictly >= 44px) */}
      <motion.button
        type="button"
        role="button"
        aria-label={ariaLabel}
        aria-pressed={isListening}
        disabled={disabled || isLoading}
        onClick={handleClick}
        whileTap={{ scale: disabled || isLoading || prefersReducedMotion ? 1 : 0.92 }}
        className={`relative z-10 flex items-center justify-center rounded-full transition-colors outline-none
          focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2
          disabled:cursor-not-allowed disabled:opacity-50 ${dimensions} ${
          disabled
            ? 'bg-[var(--bg-glass-elevated)] text-[var(--text-secondary)] border border-[var(--border-hairline)]'
            : isListening
            ? 'bg-[var(--accent)] text-[var(--accent-foreground)]'
            : 'bg-[var(--accent-subtle)] text-[var(--accent)] border border-[var(--border-hairline)] hover:opacity-90'
        }`}
      >
        {isLoading ? (
          <CircleNotch
            size={24}
            weight="bold"
            className="animate-spin text-current"
          />
        ) : disabled ? (
          <MicrophoneSlash size={24} weight="regular" className="text-current" />
        ) : isListening ? (
          <Square
            size={20}
            weight="fill"
            className="text-current"
          />
        ) : (
          <Microphone size={24} weight="regular" className="text-current" />
        )}
      </motion.button>
    </div>
  );
};
