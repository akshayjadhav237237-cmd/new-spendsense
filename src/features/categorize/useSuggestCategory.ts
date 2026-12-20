/**
 * SpendSense v2 - useSuggestCategory Hook
 * 
 * Provides debounced real-time category predictions with category metadata (name, icon).
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { suggestCategory } from './categorizerEngine';
import type { CategorySuggestion } from './types';
import { CATEGORY_MAP } from './types';
import { logWarn } from '@/core/logging';

export interface UseSuggestCategoryOptions {
  debounceMs?: number;
  enabled?: boolean;
}

export interface UseSuggestCategoryResult {
  suggestions: CategorySuggestion[];
  topSuggestion: CategorySuggestion | null;
  isLoading: boolean;
  refresh: () => Promise<void>;
}

export function useSuggestCategory(
  description: string,
  options: UseSuggestCategoryOptions = {}
): UseSuggestCategoryResult {
  const { debounceMs = 150, enabled = true } = options;

  const [suggestions, setSuggestions] = useState<CategorySuggestion[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const currentReqRef = useRef<number>(0);

  const fetchSuggestions = useCallback(async (text: string) => {
    if (!enabled) {
      setSuggestions([]);
      setIsLoading(false);
      return;
    }

    const reqId = ++currentReqRef.current;
    setIsLoading(true);

    try {
      const candidates = await suggestCategory(text);

      // Avoid state updates if a newer request has started
      if (reqId === currentReqRef.current) {
        const enriched: CategorySuggestion[] = candidates.map((cand) => {
          const meta = CATEGORY_MAP[cand.categoryId] || {
            id: cand.categoryId,
            name: 'Other',
            icon: 'Coins',
          };
          return {
            ...cand,
            categoryName: meta.name,
            categoryIcon: meta.icon,
          };
        });

        setSuggestions(enriched);
        setIsLoading(false);
      }
    } catch (err) {
      if (reqId === currentReqRef.current) {
        void logWarn('APP', '[useSuggestCategory] Error predicting category:', { where: 'useSuggestCategory.useSuggestCategory' });
        setIsLoading(false);
      }
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !description?.trim()) {
      setSuggestions([]);
      setIsLoading(false);
      return;
    }

    const timer = setTimeout(() => {
      fetchSuggestions(description);
    }, debounceMs);

    return () => {
      clearTimeout(timer);
    };
  }, [description, debounceMs, enabled, fetchSuggestions]);

  const refresh = useCallback(async () => {
    await fetchSuggestions(description);
  }, [description, fetchSuggestions]);

  const topSuggestion = suggestions.length > 0 ? suggestions[0] : null;

  return {
    suggestions,
    topSuggestion,
    isLoading,
    refresh,
  };
}
