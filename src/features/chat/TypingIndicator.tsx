/**
 * SpendSense v2.2.0 - TypingIndicator
 * Liquid-glass typing indicator bubble with 3-dot typing pulse animation
 * and staggered vertical sine-bounce.
 * Fully token-driven, Phosphor icons, WCAG AA compliant, and respects prefers-reduced-motion.
 */

import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ChatCircleDots } from '@/ui/icons';
import { cn } from '../../ui/utils';

export interface TypingIndicatorProps {
  statusText?: string;
  className?: string;
}

export const TypingIndicator: React.FC<TypingIndicatorProps> = ({
  statusText = 'Thinking...',
  className,
}) => {
  const shouldReduceMotion = useReducedMotion();

  // 3-dot staggered vertical sine-bounce animation
  const dotAnimation = shouldReduceMotion
    ? {
        opacity: [0.35, 1, 0.35],
      }
    : {
        y: [0, -5, 0],
        opacity: [0.35, 1, 0.35],
        scale: [0.85, 1.15, 0.85],
      };

  const getDotTransition = (index: number) => ({
    duration: 0.9,
    repeat: Infinity,
    ease: 'easeInOut' as const, // Pure harmonic sine-bounce curve
    delay: shouldReduceMotion ? index * 0.15 : index * 0.16,
  });

  return (
    <motion.div
      initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.96 }}
      transition={
        shouldReduceMotion
          ? { duration: 0.15 }
          : { type: 'spring', stiffness: 450, damping: 28 }
      }
      className={cn('flex items-start gap-2.5 justify-start w-full my-1', className)}
      role="status"
      aria-live="polite"
      aria-label="Preparing response"
    >
      {/* Liquid Glass Assistant Avatar */}
      <div
        className="w-8 h-8 rounded-[16px] bg-[var(--accent-subtle)] border border-[var(--border-hairline)] flex items-center justify-center text-[var(--accent)] shrink-0 mt-0.5"
        aria-hidden="true"
      >
        <ChatCircleDots size={20} weight="regular" />
      </div>

      {/* Subtle Bubble */}
      <div
        className={cn(
          'relative rounded-[24px] rounded-tl-sm px-4 py-3',
          'bg-[var(--bg-surface)]',
          'border border-[var(--border-hairline)]',
          'flex items-center gap-3'
        )}
      >
        {/* 3 Animated Sine-Bounce Dots */}
        <div className="flex items-center gap-1.5 py-0.5" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <motion.span
              key={i}
              className="w-2 h-2 rounded-full bg-[var(--accent)] inline-block"
              animate={dotAnimation}
              transition={getDotTransition(i)}
            />
          ))}
        </div>

        {/* Calm Status Indicator */}
        <div className="pl-1 border-l border-[var(--border-hairline)]">
          <span className="type-caption text-[var(--text-muted)] tracking-tight select-none">
            {statusText}
          </span>
        </div>
      </div>
    </motion.div>
  );
};
