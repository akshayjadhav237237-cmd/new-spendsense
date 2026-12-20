/**
 * SpendSense v2 - useChat Reactive Hook
 * Listens to 'chat:changed' events, auto-refreshes, and manages AI advisor chat history.
 */

import { useState, useEffect, useCallback } from 'react';
import {
  chatRepo,
  runInTransaction,
  type ChatMessage,
  type ChatRole,
} from '../../db';
import { emitDataChange, subscribeDataChange } from './dataEvents';
import { getCachedData, coalesceQuery, isCacheFresh } from './queryCache';
import { logError } from '@/core/logging';

export interface UseChatResult {
  messages: ChatMessage[];
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
  addMessage: (
    role: ChatRole,
    content: string,
    metadata?: string | null
  ) => Promise<ChatMessage>;
  clearChat: () => Promise<void>;
}

export function useChat(limit: number = 50): UseChatResult {
  const cacheKey = `chat:${limit}`;
  const initialCached = getCachedData<ChatMessage[]>(cacheKey);

  const [messages, setMessages] = useState<ChatMessage[]>(() => initialCached ?? []);
  const [loading, setLoading] = useState<boolean>(() => initialCached === undefined);
  const [error, setError] = useState<Error | null>(null);

  const refresh = useCallback(async () => {
    try {
      if (getCachedData(cacheKey) === undefined) {
        setLoading(true);
      }
      setError(null);
      const data = await coalesceQuery(cacheKey, () => chatRepo.getRecent(limit));
      setMessages(data);
    } catch (err) {
      void logError('APP', err, { where: 'useChat.useChat' });
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setLoading(false);
    }
  }, [limit, cacheKey]);

  useEffect(() => {
    let active = true;
    const cached = getCachedData<ChatMessage[]>(cacheKey);
    let bgTimer: ReturnType<typeof setTimeout> | null = null;

    if (cached !== undefined) {
      setMessages(cached);
      setLoading(false);
      if (!isCacheFresh(cacheKey)) {
        bgTimer = setTimeout(() => {
          if (active) void refresh();
        }, 90);
      }
    } else {
      void refresh();
    }

    let queued = false;
    const unsubscribe = subscribeDataChange('chat:changed', () => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (active) void refresh();
      });
    });

    return () => {
      active = false;
      if (bgTimer) clearTimeout(bgTimer);
      unsubscribe();
    };
  }, [refresh, cacheKey]);

  const addMessage = useCallback(
    async (
      role: ChatRole,
      content: string,
      metadata?: string | null
    ): Promise<ChatMessage> => {
      const created = await runInTransaction(async (txDb) => {
        return await chatRepo.addMessage(role, content, metadata, txDb);
      });
      emitDataChange('chat:changed', created);
      return created;
    },
    []
  );

  const clearChat = useCallback(async (): Promise<void> => {
    await runInTransaction(async (txDb) => {
      await chatRepo.clear(txDb);
    });
    emitDataChange('chat:changed');
  }, []);

  return {
    messages,
    loading,
    error,
    refresh,
    addMessage,
    clearChat,
  };
}
