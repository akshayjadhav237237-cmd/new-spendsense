/**
 * SpendSense v2.2.0 - Chat Message Bubble
 * Liquid-glass message bubbles with strict token design.
 * User bubbles: desaturated graphite-blue accent bg ([var(--accent)]), white text.
 * Assistant bubbles: subtle glass card ([var(--bg-glass)] with [var(--border-hairline)]).
 * Fully token-driven, Phosphor icons, strict typography scale, tabular numerals for currency.
 */

import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ChatCircleDots, User, ArrowUpRight } from '@/ui/icons';
import { cn } from '../../ui/utils';

export interface MessageBubbleProps {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: number;
  onSelectSuggestion?: (suggestion: string) => void;
}

function formatMessageTime(timestamp: number): string {
  if (!timestamp) return 'Just now';
  const date = new Date(timestamp);
  if (isNaN(date.getTime())) return 'Just now';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/**
 * Wraps currency, percentages, and numbers with .font-tabular
 */
function wrapTabularNumbers(text: string): React.ReactNode {
  // Matches ₹ amounts, percentages, and formatted numbers
  const numberRegex = /(₹[\d,]+(?:\.\d+)?|\b\d+(?:\.\d+)?%|\b\d{1,3}(?:,\d{3})+(?:\.\d+)?|\b\d+\/\w+)/g;
  const tokens = text.split(numberRegex);

  return tokens.map((token, idx) => {
    if (numberRegex.test(token)) {
      return (
        <span key={idx} className="font-tabular">
          {token}
        </span>
      );
    }
    return token;
  });
}

/**
 * Format markdown-like inline bolding and italics safely with token colors & tabular numbers
 */
function renderInlineText(text: string, isAi: boolean): React.ReactNode {
  // Split by bold (**text**) or italics (*text*)
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      const inner = part.slice(2, -2);
      const hasNumber = /[\d₹%]/.test(inner);
      return (
        <strong
          key={idx}
          className={cn(
            'font-semibold',
            hasNumber && 'font-tabular',
            isAi ? 'text-[var(--text-primary)]' : 'text-white font-bold'
          )}
        >
          {wrapTabularNumbers(inner)}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*')) {
      const inner = part.slice(1, -1);
      return (
        <em
          key={idx}
          className={cn(
            'italic',
            isAi ? 'text-[var(--text-secondary)]' : 'text-white/90'
          )}
        >
          {wrapTabularNumbers(inner)}
        </em>
      );
    }
    return <React.Fragment key={idx}>{wrapTabularNumbers(part)}</React.Fragment>;
  });
}

export const MessageBubble: React.FC<MessageBubbleProps> = ({
  role,
  content,
  createdAt,
  onSelectSuggestion,
}) => {
  const shouldReduceMotion = useReducedMotion();
  const isAi = role === 'assistant' || role === 'system';
  const lines = content.split('\n');

  return (
    <motion.article
      initial={
        shouldReduceMotion
          ? { opacity: 0 }
          : { opacity: 0, y: 8, scale: 0.98 }
      }
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={
        shouldReduceMotion
          ? { duration: 0.15 }
          : { type: 'spring', stiffness: 450, damping: 28 }
      }
      className={cn(
        'flex items-start gap-2.5 w-full my-1',
        isAi ? 'justify-start' : 'justify-end'
      )}
      aria-label={`Message from ${isAi ? 'SpendSense' : 'You'}`}
    >
      {/* AI Liquid Glass Avatar */}
      {isAi && (
        <div
          className="w-8 h-8 rounded-xl bg-[var(--accent-subtle)] border border-[var(--border-hairline)] flex items-center justify-center text-[var(--accent)] shrink-0 mt-0.5"
          aria-hidden="true"
        >
          <ChatCircleDots size={20} weight="regular" />
        </div>
      )}

      {/* Message Bubble */}
      <div
        className={cn(
          'relative max-w-[86%] sm:max-w-[80%] px-4 py-3 type-subhead leading-relaxed transition-colors flex flex-col',
          isAi
            ? [
                'rounded-2xl rounded-tl-sm',
                'bg-[var(--bg-surface)]',
                'border border-[var(--border-hairline)]',
                'text-[var(--text-primary)]',
              ]
            : [
                'rounded-2xl rounded-tr-sm',
                'bg-[var(--accent)] dark:bg-[oklch(0.32_0.04_250)]',
                'border border-[var(--border-hairline)] dark:border-[oklch(0.42_0.04_250)]',
                'text-white',
              ]
        )}
      >
        {/* Render text lines with rich formatting */}
        <div className="space-y-1.5 break-words">
          {lines.map((line, idx) => {
            const trimmed = line.trim();

            if (!trimmed) {
              return <div key={idx} className="h-1.5" />;
            }

            // Check if this line is an interactive suggestion (e.g., • **"Summarize this month's spending"**)
            const suggestionMatch = trimmed.match(/^•\s*\*\*"([^"]+)"\*\*(.*)$/);
            if (isAi && suggestionMatch && onSelectSuggestion) {
              const suggestionText = suggestionMatch[1];
              const rest = suggestionMatch[2];
              return (
                <div key={idx} className="my-1.5 pt-0.5">
                  <button
                    type="button"
                    onClick={() => onSelectSuggestion(suggestionText)}
                    className={cn(
                      'group inline-flex items-center gap-2 min-h-[44px] px-3.5 py-2 rounded-xl',
                      'bg-[var(--bg-surface)] hover:bg-[var(--accent-subtle)]',
                      'border border-[var(--border-hairline)] hover:border-[var(--accent)]',
                      'text-[var(--text-primary)] hover:text-[var(--accent)]',
                      'type-footnote font-medium text-left transition-colors'
                    )}
                    aria-label={`Ask: ${suggestionText}`}
                  >
                    <span>{suggestionText}</span>
                    <ArrowUpRight
                      size={14}
                      weight="regular"
                      className="opacity-70 group-hover:opacity-100 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform shrink-0"
                    />
                  </button>
                  {rest && (
                    <span className="type-caption text-[var(--text-muted)] ml-2">
                      {rest}
                    </span>
                  )}
                </div>
              );
            }

            // Bullet points
            if (trimmed.startsWith('•') || trimmed.startsWith('-')) {
              return (
                <div key={idx} className="flex items-start gap-2 pl-0.5">
                  <span
                    className={cn(
                      'shrink-0 font-bold',
                      isAi ? 'text-[var(--accent)]' : 'text-white/95'
                    )}
                    aria-hidden="true"
                  >
                    •
                  </span>
                  <span className="flex-1">
                    {renderInlineText(trimmed.replace(/^[•-]\s*/, ''), isAi)}
                  </span>
                </div>
              );
            }

            return <div key={idx}>{renderInlineText(line, isAi)}</div>;
          })}
        </div>

        {/* Message Timestamp */}
        <div
          className={cn(
            'type-caption font-tabular mt-2 select-none tracking-tight',
            isAi
              ? 'text-[var(--text-muted)] text-right'
              : 'text-white/95 text-right'
          )}
        >
          {formatMessageTime(createdAt)}
        </div>
      </div>

      {/* User Liquid Glass Avatar */}
      {!isAi && (
        <div
          className="w-8 h-8 rounded-xl bg-[var(--accent)] border border-[var(--border-hairline)] text-white flex items-center justify-center shrink-0 mt-0.5"
          aria-hidden="true"
        >
          <User size={18} weight="regular" />
        </div>
      )}
    </motion.article>
  );
};
