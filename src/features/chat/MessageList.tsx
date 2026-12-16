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
        <div className="py-12 text-center">
          <p className="type-footnote text-[var(--text-muted)]">
            Ask about spending, budgets, or loans.
          </p>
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
