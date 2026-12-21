import React, { createContext, useEffect, useState, useCallback, useRef } from 'react';
import { settingsRepo } from '../../db/repositories/settings';
import { emitDataChange, subscribeDataChange } from '../data/dataEvents';
import { hapticSelect } from '../haptics/haptics';
import { logWarn } from '@/core/logging';

export interface PrivacyContextValue {
  /** Whether balance and transaction amounts are blurred/hidden globally */
  isAmountsHidden: boolean;
  /** Toggle amounts hidden mode on or off */
  toggleAmountsHidden: () => Promise<void>;
  /** Explicitly set amounts hidden mode */
  setAmountsHidden: (hidden: boolean) => Promise<void>;

  /** Whether screenshot protection / app switcher masking is enabled */
  isScreenshotSafe: boolean;
  /** Toggle screenshot safe mode */
  toggleScreenshotSafe: () => Promise<void>;
  /** Explicitly set screenshot safe mode */
  setScreenshotSafe: (safe: boolean) => Promise<void>;
  /** Whether the current platform supports native screenshot or window blurring */
  isScreenshotSafeSupported: boolean;

  /** Global temporary reveal for amounts (e.g. 2 seconds peek) */
  peekAmounts: (durationMs?: number) => void;
  /** Whether amounts are currently in global peek state */
  isPeeking: boolean;
}

const STORAGE_KEY_HIDE_AMOUNTS = 'spendsense_hide_amounts';
const STORAGE_KEY_SCREENSHOT_SAFE = 'spendsense_screenshot_safe';
const SETTING_KEY_HIDE_AMOUNTS = 'hide_amounts';
const SETTING_KEY_SCREENSHOT_SAFE = 'screenshot_safe';

export const PrivacyContext = createContext<PrivacyContextValue | null>(null);

/**
 * Checks if running in browser / window environment
 */
const isBrowser = typeof window !== 'undefined';

/**
 * Safely read initial boolean state from localStorage
 */
function getInitialLocalState(key: string, defaultValue: boolean): boolean {
  if (!isBrowser) return defaultValue;
  try {
    const val = localStorage.getItem(key);
    if (val === '1' || val === 'true') return true;
    if (val === '0' || val === 'false') return false;
    return defaultValue;
  } catch {
    return defaultValue;
  }
}

/**
 * Safely write boolean state to localStorage
 */
function setLocalState(key: string, value: boolean): void {
  if (!isBrowser) return;
  try {
    localStorage.setItem(key, value ? '1' : '0');
  } catch {
    // Ignore storage quota/permission issues
  }
}

/**
 * Check if native Capacitor PrivacyScreen or modern Document visibility protection is supported
 */
function checkScreenshotProtectionSupported(): boolean {
  if (!isBrowser) return false;
  const cap = (window as any).Capacitor;
  if (cap?.Plugins?.PrivacyScreen) return true;
  if (typeof document !== 'undefined' && 'hidden' in document) return true;
  return false;
}

export interface PrivacyProviderProps {
  children: React.ReactNode;
}

export const PrivacyProvider: React.FC<PrivacyProviderProps> = ({ children }) => {
  const [isAmountsHidden, setIsAmountsHiddenState] = useState<boolean>(() =>
    getInitialLocalState(STORAGE_KEY_HIDE_AMOUNTS, false)
  );

  const [isScreenshotSafe, setIsScreenshotSafeState] = useState<boolean>(() =>
    getInitialLocalState(STORAGE_KEY_SCREENSHOT_SAFE, false)
  );

  const [isPeeking, setIsPeeking] = useState<boolean>(false);
  const peekTimerRef = useRef<number | null>(null);

  const isScreenshotSafeSupported = checkScreenshotProtectionSupported();

  // Synchronize state with SQLite on mount
  useEffect(() => {
    let mounted = true;

    async function loadSettings() {
      try {
        const [hideVal, safeVal] = await Promise.all([
          settingsRepo.get(SETTING_KEY_HIDE_AMOUNTS),
          settingsRepo.get(SETTING_KEY_SCREENSHOT_SAFE),
        ]);

        if (!mounted) return;

        if (hideVal !== null) {
          const isHidden = hideVal === '1';
          setIsAmountsHiddenState(isHidden);
          setLocalState(STORAGE_KEY_HIDE_AMOUNTS, isHidden);
        }

        if (safeVal !== null) {
          const isSafe = safeVal === '1';
          setIsScreenshotSafeState(isSafe);
          setLocalState(STORAGE_KEY_SCREENSHOT_SAFE, isSafe);
        }
      } catch (err) {
        // Fallback to localStorage if SQLite is initializing
        void logWarn('APP', '[PrivacyContext] Failed to load settings from SQLite:', { where: 'PrivacyContext.loadSettings' });
      }
    }

    loadSettings();

    // Subscribe to external settings changes
    const unsubscribe = subscribeDataChange('settings:changed', (payload) => {
      const data = payload?.data;
      if (data && typeof data === 'object') {
        const map = data as Record<string, unknown>;
        if (SETTING_KEY_HIDE_AMOUNTS in map) {
          const val = map[SETTING_KEY_HIDE_AMOUNTS] === '1';
          setIsAmountsHiddenState(val);
          setLocalState(STORAGE_KEY_HIDE_AMOUNTS, val);
        }
        if (SETTING_KEY_SCREENSHOT_SAFE in map) {
          const val = map[SETTING_KEY_SCREENSHOT_SAFE] === '1';
          setIsScreenshotSafeState(val);
          setLocalState(STORAGE_KEY_SCREENSHOT_SAFE, val);
        }
      }
    });

    return () => {
      mounted = false;
      unsubscribe();
      if (peekTimerRef.current !== null) {
        clearTimeout(peekTimerRef.current);
      }
    };
  }, []);


  const setAmountsHidden = useCallback(async (hidden: boolean): Promise<void> => {
    setIsAmountsHiddenState(hidden);
    setLocalState(STORAGE_KEY_HIDE_AMOUNTS, hidden);

    try {
      await settingsRepo.set(SETTING_KEY_HIDE_AMOUNTS, hidden ? '1' : '0');
      emitDataChange('settings:changed', { [SETTING_KEY_HIDE_AMOUNTS]: hidden ? '1' : '0' });
    } catch (err) {
      void logWarn('APP', '[PrivacyContext] Failed to persist hide_amounts to DB:', { where: 'PrivacyContext.PrivacyProvider' });
    }
  }, []);

  const toggleAmountsHidden = useCallback(async (): Promise<void> => {
    hapticSelect();
    const next = !isAmountsHidden;
    await setAmountsHidden(next);
  }, [isAmountsHidden, setAmountsHidden]);

  // Apply or remove screenshot safe DOM hooks / native plugins
  useEffect(() => {
    if (!isBrowser) return;

    const root = document.documentElement;
    if (isScreenshotSafe) {
      root.classList.add('screenshot-safe');
    } else {
      root.classList.remove('screenshot-safe');
    }

    // Attempt native Capacitor PrivacyScreen plugin or AndroidSecurityBridge
    const cap = (window as any).Capacitor;
    if (cap?.Plugins?.PrivacyScreen) {
      if (isScreenshotSafe) {
        cap.Plugins.PrivacyScreen.enable?.().catch(() => {});
      } else {
        cap.Plugins.PrivacyScreen.disable?.().catch(() => {});
      }
    }
    if ((window as any).AndroidSecurityBridge?.setFlagSecure) {
      try {
        (window as any).AndroidSecurityBridge.setFlagSecure(isScreenshotSafe);
      } catch (bridgeErr) {
        void logWarn('APP', '[PrivacyContext] AndroidSecurityBridge error:', { where: 'PrivacyContext.PrivacyProvider' });
      }
    }

    // Web fallback: Blur content when window loses focus or document becomes hidden
    const handleVisibilityOrBlur = () => {
      if (!isScreenshotSafe) return;
      if (document.hidden) {
        document.body.classList.add('app-privacy-blurred');
      } else {
        document.body.classList.remove('app-privacy-blurred');
      }
    };

    const handleFocus = () => {
      document.body.classList.remove('app-privacy-blurred');
    };

    // Note: there used to be a 3-finger-tap shortcut here that toggled hidden
    // amounts. Phones that take screenshots with a 3-finger swipe triggered it
    // by accident, so amounts are now hidden only from Settings.

    document.addEventListener('visibilitychange', handleVisibilityOrBlur);
    window.addEventListener('blur', handleVisibilityOrBlur);
    window.addEventListener('focus', handleFocus);

    return () => {
      root.classList.remove('screenshot-safe');
      document.body.classList.remove('app-privacy-blurred');
      document.removeEventListener('visibilitychange', handleVisibilityOrBlur);
      window.removeEventListener('blur', handleVisibilityOrBlur);
      window.removeEventListener('focus', handleFocus);
    };
  }, [isScreenshotSafe]);


  const setScreenshotSafe = useCallback(async (safe: boolean): Promise<void> => {
    setIsScreenshotSafeState(safe);
    setLocalState(STORAGE_KEY_SCREENSHOT_SAFE, safe);

    try {
      await settingsRepo.set(SETTING_KEY_SCREENSHOT_SAFE, safe ? '1' : '0');
      emitDataChange('settings:changed', { [SETTING_KEY_SCREENSHOT_SAFE]: safe ? '1' : '0' });
    } catch (err) {
      void logWarn('APP', '[PrivacyContext] Failed to persist screenshot_safe to DB:', { where: 'PrivacyContext.PrivacyProvider' });
    }
  }, []);

  const toggleScreenshotSafe = useCallback(async (): Promise<void> => {
    hapticSelect();
    const next = !isScreenshotSafe;
    await setScreenshotSafe(next);
  }, [isScreenshotSafe, setScreenshotSafe]);

  const peekAmounts = useCallback((durationMs: number = 2000): void => {
    if (peekTimerRef.current !== null) {
      clearTimeout(peekTimerRef.current);
    }
    setIsPeeking(true);
    hapticSelect();

    peekTimerRef.current = window.setTimeout(() => {
      setIsPeeking(false);
      peekTimerRef.current = null;
    }, durationMs);
  }, []);

  const contextValue: PrivacyContextValue = {
    isAmountsHidden,
    toggleAmountsHidden,
    setAmountsHidden,
    isScreenshotSafe,
    toggleScreenshotSafe,
    setScreenshotSafe,
    isScreenshotSafeSupported,
    peekAmounts,
    isPeeking,
  };

  return (
    <PrivacyContext.Provider value={contextValue}>
      {children}
    </PrivacyContext.Provider>
  );
};
