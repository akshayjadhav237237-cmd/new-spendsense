import { useContext, useState, useEffect, useCallback } from 'react';
import { PrivacyContext, PrivacyContextValue } from './PrivacyContext';
import { settingsRepo } from '../../db/repositories/settings';
import { emitDataChange, subscribeDataChange } from '../data/dataEvents';
import { hapticSelect } from '../haptics/haptics';

const STORAGE_KEY_HIDE_AMOUNTS = 'spendsense_hide_amounts';
const STORAGE_KEY_SCREENSHOT_SAFE = 'spendsense_screenshot_safe';
const SETTING_KEY_HIDE_AMOUNTS = 'hide_amounts';
const SETTING_KEY_SCREENSHOT_SAFE = 'screenshot_safe';

/**
 * Hook to access and control SpendSense Privacy settings.
 * Works seamlessly within <PrivacyProvider />, but also provides a safe
 * standalone fallback if used outside of the provider tree.
 */
export function usePrivacy(): PrivacyContextValue {
  const context = useContext(PrivacyContext);

  // Standalone fallback state if PrivacyProvider is not mounted above
  const [standaloneHideAmounts, setStandaloneHideAmounts] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      const val = localStorage.getItem(STORAGE_KEY_HIDE_AMOUNTS);
      return val === '1' || val === 'true';
    } catch {
      return false;
    }
  });

  const [standaloneScreenshotSafe, setStandaloneScreenshotSafe] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      const val = localStorage.getItem(STORAGE_KEY_SCREENSHOT_SAFE);
      return val === '1' || val === 'true';
    } catch {
      return false;
    }
  });

  const [standalonePeeking, setStandalonePeeking] = useState<boolean>(false);

  useEffect(() => {
    // If context is present, don't run fallback synchronization
    if (context) return;

    let mounted = true;

    async function syncDb() {
      try {
        const [hideVal, safeVal] = await Promise.all([
          settingsRepo.get(SETTING_KEY_HIDE_AMOUNTS),
          settingsRepo.get(SETTING_KEY_SCREENSHOT_SAFE),
        ]);
        if (!mounted) return;
        if (hideVal !== null) setStandaloneHideAmounts(hideVal === '1');
        if (safeVal !== null) setStandaloneScreenshotSafe(safeVal === '1');
      } catch {
        // Fallback gracefully
      }
    }

    syncDb();

    const unsubscribe = subscribeDataChange('settings:changed', (payload) => {
      const data = payload?.data;
      if (data && typeof data === 'object') {
        const map = data as Record<string, unknown>;
        if (SETTING_KEY_HIDE_AMOUNTS in map) {
          setStandaloneHideAmounts(map[SETTING_KEY_HIDE_AMOUNTS] === '1');
        }
        if (SETTING_KEY_SCREENSHOT_SAFE in map) {
          setStandaloneScreenshotSafe(map[SETTING_KEY_SCREENSHOT_SAFE] === '1');
        }
      }
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [context]);

  const fallbackSetAmountsHidden = useCallback(async (hidden: boolean): Promise<void> => {
    setStandaloneHideAmounts(hidden);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY_HIDE_AMOUNTS, hidden ? '1' : '0');
      } catch { /* best effort: localStorage may be unavailable or full */ }
    }
    try {
      await settingsRepo.set(SETTING_KEY_HIDE_AMOUNTS, hidden ? '1' : '0');
      emitDataChange('settings:changed', { [SETTING_KEY_HIDE_AMOUNTS]: hidden ? '1' : '0' });
    } catch { /* best effort: settings DB may not be initialized yet */ }
  }, []);

  const fallbackToggleAmountsHidden = useCallback(async (): Promise<void> => {
    hapticSelect();
    await fallbackSetAmountsHidden(!standaloneHideAmounts);
  }, [standaloneHideAmounts, fallbackSetAmountsHidden]);

  const fallbackSetScreenshotSafe = useCallback(async (safe: boolean): Promise<void> => {
    setStandaloneScreenshotSafe(safe);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY_SCREENSHOT_SAFE, safe ? '1' : '0');
      } catch { /* best effort: localStorage may be unavailable or full */ }
    }
    try {
      await settingsRepo.set(SETTING_KEY_SCREENSHOT_SAFE, safe ? '1' : '0');
      emitDataChange('settings:changed', { [SETTING_KEY_SCREENSHOT_SAFE]: safe ? '1' : '0' });
    } catch { /* best effort: settings DB may not be initialized yet */ }
  }, []);

  const fallbackToggleScreenshotSafe = useCallback(async (): Promise<void> => {
    hapticSelect();
    await fallbackSetScreenshotSafe(!standaloneScreenshotSafe);
  }, [standaloneScreenshotSafe, fallbackSetScreenshotSafe]);

  const fallbackPeekAmounts = useCallback((durationMs: number = 2000): void => {
    setStandalonePeeking(true);
    hapticSelect();
    setTimeout(() => {
      setStandalonePeeking(false);
    }, durationMs);
  }, []);

  if (context) {
    return context;
  }

  return {
    isAmountsHidden: standaloneHideAmounts,
    toggleAmountsHidden: fallbackToggleAmountsHidden,
    setAmountsHidden: fallbackSetAmountsHidden,
    isScreenshotSafe: standaloneScreenshotSafe,
    toggleScreenshotSafe: fallbackToggleScreenshotSafe,
    setScreenshotSafe: fallbackSetScreenshotSafe,
    isScreenshotSafeSupported: typeof document !== 'undefined',
    peekAmounts: fallbackPeekAmounts,
    isPeeking: standalonePeeking,
  };
}
