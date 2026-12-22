/**
 * SpendSense v2 - WaveformIndicator Component
 * Dynamic audio waveform visualizer responding to speech audio level (RMS dB)
 * with animated frequency bars and organic SVG wave curves.
 * Styled with CSS variable tokens.
 */

import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';

export interface WaveformIndicatorProps {
  /** Normalized audio level between 0.0 and 1.0 */
  audioLevel?: number;
  /** Whether microphone is currently capturing speech */
  isListening?: boolean;
  /** Optional custom class name */
  className?: string;
  /** Height in pixels of the visualizer (default: 64) */
  height?: number;
}

const FLAT_WAVE = 'M0 16 Q 100 16, 200 16 T 400 16';

export const WaveformIndicator: React.FC<WaveformIndicatorProps> = ({
  audioLevel = 0,
  isListening = false,
  className = '',
  height = 64,
}) => {
  const prefersReducedMotion = useReducedMotion();
  // With reduced motion the bars take one steady shape while listening instead of following the sound.
  const level = prefersReducedMotion ? 0.5 : audioLevel;

  // 9 visualizer frequency bars with staggered height factors
  const barFactors = [0.35, 0.65, 0.85, 1.0, 0.9, 0.75, 0.95, 0.6, 0.4];

  // Baseline minimum height percentage when idle or quiet
  const baseScale = isListening ? Math.max(0.15, level) : 0.08;

  return (
    <div
      role="presentation"
      aria-hidden="true"
      className={`relative w-full flex flex-col items-center justify-center overflow-hidden py-2 ${className}`}
      style={{ height: `${height}px` }}
    >
      {/* Frequency audio equalizer bars */}
      <div className="flex items-center justify-center gap-1.5 h-full z-10 px-4">
        {barFactors.map((factor, index) => {
          // Dynamic scale based on individual factor, audioLevel, and index symmetry
          const dynamicHeight = isListening
            ? Math.min(100, Math.max(12, (baseScale * factor + 0.1) * 100))
            : 8;

          return (
            <motion.div
              key={index}
              initial={false}
              animate={{
                height: `${dynamicHeight}%`,
                opacity: isListening ? 0.75 + (level * 0.25) : 0.35,
              }}
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { type: 'spring', stiffness: 300, damping: 20, mass: 0.5 }
              }
              className="w-1.5 min-h-[4px] rounded-full bg-[var(--accent)] transition-colors"
            />
          );
        })}
      </div>

      {/* Subtle organic SVG baseline wave underneath */}
      <svg
        className="absolute bottom-0 w-full h-8 opacity-25 text-[var(--accent)] pointer-events-none"
        viewBox="0 0 400 32"
        fill="none"
        preserveAspectRatio="none"
      >
        <motion.path
          initial={{ d: FLAT_WAVE }}
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          animate={
            isListening && !prefersReducedMotion
              ? {
                  d: [
                    'M0 16 Q 100 6, 200 16 T 400 16',
                    `M0 16 Q 100 ${16 - level * 14}, 200 16 T 400 16`,
                    'M0 16 Q 100 24, 200 16 T 400 16',
                    'M0 16 Q 100 16, 200 16 T 400 16',
                  ],
                }
              : { d: FLAT_WAVE }
          }
          transition={
            isListening && !prefersReducedMotion
              ? { duration: 1.4, repeat: Infinity, ease: 'easeInOut' }
              : { duration: prefersReducedMotion ? 0 : 0.2 }
          }
        />
      </svg>
    </div>
  );
};
