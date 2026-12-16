/**
 * SpendSense v2.2.0 - SuggestionChips
 * Quick prompt pills: neutral chips with [var(--border-hairline)].
 * Fully token-driven, Phosphor icons, accessible 44px touch targets.
 */

import React, { useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import {
  ChartPieSlice,
  PiggyBank,
  Lightning,
  TrendUp,
  Tag,
  ArrowUpRight,
} from '@/ui/icons';
import { cn } from '../../ui/utils';

export interface SuggestionChipsProps {
  suggestions?: readonly string[] | string[];
  onSelectSuggestion: (suggestion: string) => void;
  className?: string;
  title?: string;
}

const CHIP_ICON_COMPONENTS = [
  ChartPieSlice,
  PiggyBank,
  Lightning,
  TrendUp,
];

export const DEFAULT_SUGGESTIONS = [
  "Summarize this month's spending",
  'How can I save more money?',
  "What is my biggest expense?",
  'Compare spending with last month',
] as const;

export const SuggestionChips: React.FC<SuggestionChipsProps> = ({
  suggestions = DEFAULT_SUGGESTIONS,
  onSelectSuggestion,
  className,
  title = 'Suggested Prompts',
}) => {
  const shouldReduceMotion = useReducedMotion();
  const [activeTapped, setActiveTapped] = useState<string | null>(null);

  const handleChipClick = (suggestion: string) => {
    setActiveTapped(suggestion);
    setTimeout(() => {
      onSelectSuggestion(suggestion);
      setActiveTapped(null);
    }, shouldReduceMotion ? 0 : 120);
  };

  return (
    <div className={cn('w-full', className)}>
      <div className="flex items-center justify-between px-4 mb-2 type-caption font-medium text-[var(--text-muted)] uppercase tracking-wider select-none">
        <div className="flex items-center gap-1.5">
          <Tag size={20} weight="regular" className="text-[var(--accent)]" />
          <span>{title || 'Suggested Prompts'}</span>
        </div>
        <span className="type-caption text-[var(--text-muted)] normal-case">Quick Questions</span>
      </div>

      <div
        className="flex items-center gap-2 overflow-x-auto no-scrollbar px-4 py-1.5 scroll-smooth"
        role="group"
        aria-label="Suggested quick financial prompts"
      >
        <AnimatePresence>
          {suggestions.map((suggestion, index) => {
            const isTapped = activeTapped === suggestion;
            const IconComponent = CHIP_ICON_COMPONENTS[index % CHIP_ICON_COMPONENTS.length];

            return (
              <motion.button
                key={suggestion}
                type="button"
                onClick={() => handleChipClick(suggestion)}
                initial={
                  shouldReduceMotion
                    ? { opacity: 0 }
                    : { opacity: 0, scale: 0.85, y: 6 }
                }
                animate={
                  shouldReduceMotion
                    ? { opacity: 1 }
                    : isTapped
                    ? { scale: 0.94, opacity: 0.7 }
                    : { opacity: 1, scale: 1, y: 0 }
                }
                exit={
                  shouldReduceMotion
                    ? { opacity: 0 }
                    : { opacity: 0, scale: 0.8, y: -4 }
                }
                whileHover={shouldReduceMotion ? undefined : { scale: 1.02 }}
                whileTap={shouldReduceMotion ? undefined : { scale: 0.95 }}
                transition={
                  shouldReduceMotion
                    ? { duration: 0.15 }
                    : {
                        type: 'spring',
                        stiffness: 450,
                        damping: 24,
                        delay: index * 0.04,
                      }
                }
                className={cn(
                  'group min-h-[44px] px-3.5 py-2 rounded-full shrink-0',
                  'flex items-center gap-2',
                  'bg-[var(--bg-surface)] hover:bg-[var(--accent-subtle)] active:bg-[var(--accent-subtle)]',
                  'border border-[var(--border-hairline)] hover:border-[var(--accent)]',
                  'type-footnote font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  'transition-colors duration-150 select-none'
                )}
                role="button"
                aria-label={`Ask: ${suggestion}`}
              >
                <div className="w-5 h-5 rounded-full bg-[var(--bg-surface)] flex items-center justify-center shrink-0 border border-[var(--border-hairline)]">
                  <IconComponent
                    size={13}
                    weight={isTapped ? 'fill' : 'regular'}
                    className="text-[var(--accent)]"
                  />
                </div>
                <span className="truncate max-w-[200px] sm:max-w-[260px]">
                  {suggestion}
                </span>
                <ArrowUpRight
                  size={14}
                  weight="regular"
                  className="opacity-60 group-hover:opacity-100 group-hover:text-[var(--accent)] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all shrink-0"
                />
              </motion.button>
            );
          })}
        </AnimatePresence>
      </div>
    </div>
  );
};
