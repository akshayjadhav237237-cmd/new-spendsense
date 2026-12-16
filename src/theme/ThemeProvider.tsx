/**
 * SpendSense v2.2.0 - ThemeProvider
 *
 * Exclusively supports Light and Dark modes with Liquid Glass.
 * Persists user choice to 'spendsense_appearance'.
 * First boot follows system scheme, subsequent launches persist user choice.
 */

import React, {
  createContext,
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
} from 'react';

import { applyThemeTokens, resolveMode } from './engine';
import {
  benchmarkFramePerformance,
  detectSystemColorScheme,
  getInitialCapabilities,
  subscribeToReducedMotion,
  subscribeToReducedTransparency,
  subscribeToSystemColorScheme,
} from './performance';
import { loadStoredAppearance, mapLegacyAppearance, saveStoredAppearance } from './storage';
import {
  DEFAULT_THEME_STATE,
  ModeType,
  ResolvedModeType,
  ThemeContextValue,
  ThemeState,
} from './types';

export const THEME_CHANGE_EVENT = 'theme:change';
export const THEME_CHANGED_EVENT = 'spendsense:theme-changed';
const THEME_PROVIDER_EVENT_SOURCE = 'spendsense-theme-provider';

/**
 * Extracts and normalizes a ModeType from a programmatic theme custom event.
 * Returns null for provider-originated notifications (preventing loops) or empty details.
 */
export function extractThemeEventMode(event: Event): ModeType | null {
  const customEvt = event as CustomEvent<unknown>;
  const detail = customEvt.detail;
  if (!detail) return null;
  if (
    typeof detail === 'object' &&
    !Array.isArray(detail) &&
    (detail as Record<string, unknown>).source === THEME_PROVIDER_EVENT_SOURCE
  ) {
    return null;
  }
  return mapLegacyAppearance(detail, { allowObjectFallback: false });
}

export const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

function getInitialThemeState(): ThemeState {
  const caps = getInitialCapabilities();
  const storedMode = loadStoredAppearance();
  const mode: ModeType = storedMode ?? DEFAULT_THEME_STATE.mode;
  const resolvedMode: ResolvedModeType = resolveMode(mode, caps.systemScheme);

  const initial: ThemeState = {
    mode,
    resolvedMode,
    reducedMotion: caps.reducedMotion,
    reducedTransparency: caps.reducedTransparency || caps.lowPerfFallback,
  };

  if (typeof document !== 'undefined') {
    applyThemeTokens(initial);
  }

  return initial;
}

export interface ThemeProviderProps {
  children: React.ReactNode;
}

export const ThemeProvider: React.FC<ThemeProviderProps> = ({ children }) => {
  const [theme, setTheme] = useState<ThemeState>(getInitialThemeState);

  // Apply CSS tokens immediately on theme state change before paint
  useLayoutEffect(() => {
    applyThemeTokens(theme);
    if (theme.mode !== 'system') {
      saveStoredAppearance(theme.mode);
    }
    if (typeof window !== 'undefined') {
      try {
        (window as any).AndroidThemeBridge?.onThemeChanged?.(theme.resolvedMode);
        window.dispatchEvent(
          new CustomEvent(THEME_CHANGED_EVENT, {
            detail: {
              mode: theme.mode,
              resolvedMode: theme.resolvedMode,
              reducedMotion: theme.reducedMotion,
              reducedTransparency: theme.reducedTransparency,
              source: THEME_PROVIDER_EVENT_SOURCE,
            },
          })
        );
      } catch {
        // Ignore custom event dispatch failures in restricted environments
      }
    }
  }, [theme]);

  // Subscribe to OS color scheme changes (active when mode === 'system')
  useEffect(() => {
    const unsubscribe = subscribeToSystemColorScheme((scheme) => {
      setTheme((prev) => {
        if (prev.mode === 'system') {
          const resolved = resolveMode('system', scheme);
          if (resolved !== prev.resolvedMode) {
            return { ...prev, resolvedMode: resolved };
          }
        }
        return prev;
      });
    });
    return unsubscribe;
  }, []);

  // Subscribe to OS accessibility preferences
  useEffect(() => {
    const unsubMotion = subscribeToReducedMotion((reducedMotion) => {
      setTheme((prev) =>
        prev.reducedMotion !== reducedMotion ? { ...prev, reducedMotion } : prev
      );
    });

    const unsubTrans = subscribeToReducedTransparency((reducedTransparency) => {
      setTheme((prev) =>
        prev.reducedTransparency !== reducedTransparency
          ? { ...prev, reducedTransparency }
          : prev
      );
    });

    return () => {
      unsubMotion();
      unsubTrans();
    };
  }, []);

  // Heuristic & dynamic frame budget benchmark for low-end device fallback
  useEffect(() => {
    benchmarkFramePerformance().then((isLowPerf) => {
      if (isLowPerf) {
        setTheme((prev) => {
          if (!prev.reducedTransparency) {
            return { ...prev, reducedTransparency: true };
          }
          return prev;
        });
      }
    });
  }, []);

  const setMode = useCallback((newMode: ModeType) => {
    const normalizedMode =
      mapLegacyAppearance(newMode, { allowObjectFallback: false }) ?? newMode;
    const resolved = resolveMode(normalizedMode, detectSystemColorScheme());
    setTheme((prev) => {
      if (prev.mode === normalizedMode && prev.resolvedMode === resolved) {
        return prev;
      }
      return {
        ...prev,
        mode: normalizedMode,
        resolvedMode: resolved,
      };
    });
    saveStoredAppearance(normalizedMode);
  }, []);

  // Listen for programmatic theme changes (e.g. tests or external commands)
  useEffect(() => {
    const handleThemeEvent = (e: Event) => {
      const nextMode = extractThemeEventMode(e);
      if (nextMode) {
        setMode(nextMode);
      }
    };
    window.addEventListener(THEME_CHANGE_EVENT, handleThemeEvent);
    window.addEventListener(THEME_CHANGED_EVENT, handleThemeEvent);
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, handleThemeEvent);
      window.removeEventListener(THEME_CHANGED_EVENT, handleThemeEvent);
    };
  }, [setMode]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const nextResolved: ResolvedModeType = prev.resolvedMode === 'dark' ? 'light' : 'dark';
      saveStoredAppearance(nextResolved);
      return {
        ...prev,
        mode: nextResolved,
        resolvedMode: nextResolved,
      };
    });
  }, []);

  const value: ThemeContextValue = {
    theme,
    setMode,
    toggleTheme,
    resolvedTheme: theme.resolvedMode,
  };

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export default ThemeProvider;
