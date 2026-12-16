/**
 * SpendSense v2.2.0 - ChatInput
 * Keyboard-aware pinned bottom input dock with liquid-glass backdrop blur,
 * rounded-full input field, and 44px send button.
 * Tokens ONLY, Phosphor icons (Regular inactive, Fill active), strict typography scale.
 */

import React, { useRef } from 'react';
import { PaperPlaneRight } from '@/ui/icons';
import { cn } from '../../ui/utils';

export interface ChatInputProps {
  value: string;
  onChange: (val: string) => void;
  onSubmit: (val: string) => void;
  placeholder?: string;
  className?: string;
}

export const ChatInput: React.FC<ChatInputProps> = ({
  value,
  onChange,
  onSubmit,
  placeholder = 'Ask about spending, loans, budgets...',
  className,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const trimmed = value.trim();
  const canSend = Boolean(trimmed);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSend) return;
    onSubmit(trimmed);
  };

  return (
    <div
      className={cn(
        'sticky bottom-0 z-20 w-full',
        'bg-[var(--bg-base)]',
        'border-t border-[var(--border-hairline)]',
        'px-4 pt-2.5 pb-[calc(0.75rem+var(--ss-inset-bottom,env(safe-area-inset-bottom,0px)))]',
        'space-y-2 shrink-0 transition-colors',
        className
      )}
    >
      <form onSubmit={handleSubmit} className="flex items-center gap-2.5">
        {/* Rounded-full Input Field (44px min height for touch target) */}
        <div className="relative flex-1 flex items-center">
          <input
            ref={inputRef}
            type="text"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            // CRITICAL: Input is NEVER disabled during typing or processing to prevent UI freezing
            disabled={false}
            className={cn(
              'w-full min-h-[44px] h-11 px-5 pr-10 rounded-full',
              'bg-[var(--bg-surface)] focus:bg-[var(--bg-surface-elevated)]',
              'border border-[var(--border-hairline)] focus:border-[var(--accent)]',
              'type-subhead text-[var(--text-primary)] placeholder-[var(--text-muted)]',
              'focus:outline-none focus:ring-1 focus:ring-[var(--accent)]',
              'transition-all duration-150 shadow-xs'
            )}
            aria-label="Type your financial question or query"
          />
        </div>

        {/* 44px Send Button */}
        <button
          type="submit"
          disabled={!canSend}
          className={cn(
            'w-11 h-11 min-w-[44px] min-h-[44px] rounded-full shrink-0',
            'flex items-center justify-center',
            'bg-[var(--accent)] text-white',
            'border border-[var(--border-hairline)]',
            'hover:opacity-95',
            'disabled:opacity-30 disabled:pointer-events-none',
            'transition-colors select-none'
          )}
          aria-label="Send message"
        >
          <PaperPlaneRight
            size={20}
            weight={canSend ? 'fill' : 'regular'}
          />
        </button>
      </form>
    </div>
  );
};
