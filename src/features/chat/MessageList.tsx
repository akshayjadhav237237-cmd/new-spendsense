/**
 * SpendSense v2.2.0 - MessageList
 * Message scroll container rendering message bubbles, welcome card,
 * and liquid-glass typing indicator.
 * Tokens ONLY, Phosphor icons, minimalist copy diet.
 */

import React from 'react';
import { MessageBubble } from './MessageBubble';
import { TypingIndicator } from './TypingIndicator';
import { cn } from '../../ui/utils';
import { ChartPieSlice, Receipt, TrendUp, HandCoins, PiggyBank, Target } from '@/ui/icons';

/** Questions the on-device assistant can answer, shown on an empty chat. */
const STARTERS = [
  { q: 'How much did I spend this month?', hint: 'Total and where it went', Icon: ChartPieSlice },
  { q: "What's my biggest expense?", hint: 'Largest single spend', Icon: Receipt },
  { q: 'Compare with last month', hint: 'More or less than before', Icon: TrendUp },
  { q: 'Who owes me money?', hint: 'Totals for each person', Icon: HandCoins },
  { q: 'How can I save more?', hint: 'Where to cut back', Icon: PiggyBank },
  { q: 'How are my goals doing?', hint: 'Progress and what is left', Icon: Target },
] as const;

export interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  created_at: number;
}

export interface MessageListProps {
  messages: ChatMessageItem[];
  loading: boolean;
  isTyping: boolean;
  onSelectSuggestion: (suggestion: string) => void;
  messagesEndRef: React.RefObject<HTMLDivElement>;
  className?: string;
}

export const MessageList: React.FC<MessageListProps> = ({
  messages,
  loading,
  isTyping,
  onSelectSuggestion,
  messagesEndRef,
  className,
}) => {
  return (
    <div
      className={cn('flex-1 overflow-y-auto px-4 py-4 space-y-3.5 min-h-0', className)}
      role="log"
      aria-live="polite"
      aria-label="Conversation messages"
    >
      {/* Loading state indicator */}
      {loading && messages.length === 0 && (
        <div
          className="flex flex-col items-center justify-center py-16 gap-2 type-caption text-[var(--text-muted)]"
          role="status"
          aria-live="polite"
        >
          <div className="w-5 h-5 border-2 border-[var(--border-hairline)] border-t-[var(--accent)] rounded-full animate-spin" />
          <span>Loading messages...</span>
        </div>
      )}

      {/* Empty State */}
      {!loading && messages.length === 0 && (
        <div className="pt-4 pb-2 space-y-4">
          <div className="px-1">
            <p className="type-headline text-[var(--text-primary)]">Ask about your money</p>
            <p className="type-footnote text-[var(--text-secondary)]">
              Answers come from your own data, right on this phone. Try one of these:
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {STARTERS.map(({ q, hint, Icon }) => (
              <button
                key={q}
                type="button"
                onClick={() => onSelectSuggestion(q)}
                className="glass-flat min-h-[96px] rounded-[20px] p-3 text-left flex flex-col gap-2 active:scale-[0.98] transition-transform outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <span className="w-8 h-8 rounded-full bg-[var(--accent-subtle)] text-[var(--accent)] flex items-center justify-center shrink-0">
                  <Icon size={16} weight="regular" />
                </span>
                <span className="type-footnote font-semibold text-[var(--text-primary)] leading-snug">{q}</span>
                <span className="type-caption text-[var(--text-tertiary)] -mt-1">{hint}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Persisted Messages List */}
      {messages.map((msg) => (
        <MessageBubble
          key={msg.id}
          id={msg.id}
          role={msg.role}
          content={msg.content}
          createdAt={msg.created_at}
          onSelectSuggestion={onSelectSuggestion}
        />
      ))}

      {/* Natural Typing Indicator */}
      {isTyping && <TypingIndicator />}

      {/* Scroll anchor target */}
      <div ref={messagesEndRef} className="h-2" aria-hidden="true" />
    </div>
  );
};
