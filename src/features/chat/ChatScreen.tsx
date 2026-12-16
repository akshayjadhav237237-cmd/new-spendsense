/**
 * SpendSense v2.2.0 - ChatScreen
 * Offline Rule-based AI Engine & Private Financial Intelligence UI.
 * 100% On-device, SQLite-driven, zero latency, zero cloud reliance.
 * Liquid Glass styling with Tokens ONLY, Phosphor icons, strict typography scale.
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Trash } from '@/ui/icons';
import { useChat } from '../../core/data';
import { ConfirmDialog } from '../../ui';
import { MessageList } from './MessageList';
import { ChatInput } from './ChatInput';
import { processUserQuery } from './chatEngine';
import { useErrorInjection } from '../../core/test/errorInjection';

export const ChatScreen: React.FC = () => {
  useErrorInjection('chat');
  const { messages, loading, addMessage, clearChat } = useChat(100);
  const [inputValue, setInputValue] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [isClearDialogOpen, setIsClearDialogOpen] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom whenever messages or typing state change
  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    messagesEndRef.current?.scrollIntoView({ behavior });
  }, []);

  useEffect(() => {
    scrollToBottom('smooth');
  }, [messages, isTyping, scrollToBottom]);

  // Handle sending a user query
  const handleSendMessage = useCallback(
    async (queryText: string) => {
      const trimmed = queryText.trim();
      if (!trimmed) return;

      // CRITICAL: Input is cleared immediately and NEVER disabled to prevent freezing
      setInputValue('');

      try {
        // 1. Add user message to SQLite chat table
        await addMessage('user', trimmed);

        // 2. Trigger typing indicator with minimum 1.2s delay for natural conversational rhythm
        setIsTyping(true);

        const startTime = Date.now();
        const aiResponse = await processUserQuery(trimmed);
        const elapsed = Date.now() - startTime;
        const remainingDelay = Math.max(0, 1200 - elapsed);

        setTimeout(async () => {
          try {
            await addMessage('assistant', aiResponse);
          } catch (err) {
            console.error('[ChatScreen] Error saving assistant message:', err);
          } finally {
            setIsTyping(false);
          }
        }, remainingDelay);
      } catch (err) {
        console.error('[ChatScreen] Error saving user message:', err);
        setIsTyping(false);
      }
    },
    [addMessage]
  );

  const handleClearChatConfirm = async () => {
    try {
      await clearChat();
    } catch (err) {
      console.error('[ChatScreen] Error clearing chat history:', err);
    } finally {
      setIsClearDialogOpen(false);
    }
  };

  return (
    <div className="flex flex-col flex-1 h-full min-h-0 overflow-hidden w-full bg-[var(--bg-base)] text-[var(--text-primary)] select-none">
      {/* Header */}
      <header className="px-4 pt-[calc(var(--ss-inset-top,env(safe-area-inset-top,0px))+1rem)] pb-3 border-b border-[var(--border-hairline)] bg-[var(--bg-base)] shrink-0 z-10">
        <div className="flex items-center justify-between gap-2">
          <h1 className="type-headline font-semibold tracking-tight text-[var(--text-primary)] truncate">
            Chat
          </h1>

          <button
            type="button"
            onClick={() => setIsClearDialogOpen(true)}
            disabled={messages.length === 0}
            title="Clear chat history"
            aria-label="Clear chat history"
            className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-xl flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--semantic-expense)] hover:bg-[var(--semantic-expense-bg)] border border-[var(--border-hairline)] disabled:opacity-30 disabled:pointer-events-none transition-colors shrink-0"
          >
            <Trash size={20} weight="regular" />
          </button>
        </div>
      </header>

      {/* Main Message List */}
      <MessageList
        messages={messages}
        loading={loading}
        isTyping={isTyping}
        onSelectSuggestion={handleSendMessage}
        messagesEndRef={messagesEndRef}
      />

      {/* Input Dock */}
      <ChatInput
        value={inputValue}
        onChange={setInputValue}
        onSubmit={handleSendMessage}
      />

      {/* Confirm Clear Chat Dialog */}
      <ConfirmDialog
        isOpen={isClearDialogOpen}
        onClose={() => setIsClearDialogOpen(false)}
        onConfirm={handleClearChatConfirm}
        title="Clear Conversation?"
        description="All messages in this conversation will be permanently deleted from this device."
        confirmText="Clear"
        cancelText="Cancel"
        isDestructive={true}
      />
    </div>
  );
};

export default ChatScreen;
