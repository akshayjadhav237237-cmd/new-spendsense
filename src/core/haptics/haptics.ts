/**
 * SpendSense v2 - Unified Haptics Engine (W3-15)
 * Bridges Native Capacitor Haptics with Browser navigator.vibrate fallback.
 * Strictly guarantees silent no-op when disabled or unsupported. Zero haptic spam.
 */

import { settingsRepo } from '../../db/repositories/settings';
import { subscribeDataChange } from '../data/dataEvents';

export type HapticImpactStyle = 'light' | 'medium' | 'heavy';
export type HapticNotificationType = 'success' | 'warning' | 'error';

const STORAGE_KEY_HAPTICS = 'spendsense_haptics';
const SETTING_KEY_HAPTICS = 'haptics_on';

// Internal setting state initialized synchronously from localStorage
let hapticsEnabled = (() => {
  if (typeof window === 'undefined') return true;
  try {
    const val = localStorage.getItem(STORAGE_KEY_HAPTICS);
    return val !== '0' && val !== 'false';
  } catch {
    return true;
  }
})();

// Anti-spam rate-limiting state
let lastHapticTimestamp = 0;
let lastSliderTickTimestamp = 0;
const GENERAL_COOLDOWN_MS = 25;
const SLIDER_COOLDOWN_MS = 45;

/**
 * Configure whether haptic feedback is globally active in the app
 */
export function setHapticsEnabled(enabled: boolean): void {
  hapticsEnabled = enabled;
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY_HAPTICS, enabled ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
  }
}

/**
 * Check whether haptic feedback is currently enabled
 */
export function isHapticsEnabled(): boolean {
  return hapticsEnabled;
}

/**
 * Check if the current device/browser supports any form of haptic feedback
 */
export function isHapticsSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as any;
  if (win.Capacitor?.isPluginAvailable?.('Haptics')) return true;
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') return true;
  return false;
}

/**
 * Helper to safely get the Capacitor Haptics plugin if registered
 */
function getCapacitorHaptics(): any {
  if (typeof window === 'undefined') return null;
  const win = window as any;
  if (win.Capacitor?.isPluginAvailable?.('Haptics')) {
    return win.Capacitor.Plugins?.Haptics ?? null;
  }
  return null;
}

/**
 * Helper to safely trigger browser vibration with anti-queue cancellation
 */
function triggerBrowserVibrate(pattern: number | number[]): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return false;
  }
  try {
    // Reset any running pattern to prevent queue build-up / lag
    navigator.vibrate(0);
    return navigator.vibrate(pattern);
  } catch {
    return false;
  }
}

/**
 * Check spam guard: ensures rapid events don't overwhelm hardware
 */
function canFireHaptic(minIntervalMs: number = GENERAL_COOLDOWN_MS): boolean {
  if (!hapticsEnabled || !isHapticsSupported()) return false;
  const now = Date.now();
  if (now - lastHapticTimestamp < minIntervalMs) {
    return false;
  }
  lastHapticTimestamp = now;
  return true;
}

// -----------------------------------------------------------------------------
// Standardized Semantic Events (W3-15)
// -----------------------------------------------------------------------------

/**
 * Standard selection tick: For button clicks, tab switches, list selections.
 */
export async function hapticSelect(): Promise<void> {
  if (!canFireHaptic(20)) return;

  try {
    const capHaptics = getCapacitorHaptics();
    if (capHaptics) {
      if (typeof capHaptics.selectionChanged === 'function') {
        await capHaptics.selectionChanged();
        return;
      }
      if (typeof capHaptics.selectionStart === 'function') {
        await capHaptics.selectionStart();
        return;
      }
      if (typeof capHaptics.impact === 'function') {
        await capHaptics.impact({ style: 'LIGHT' });
        return;
      }
    }

    triggerBrowserVibrate(10);
  } catch {
    // Silent fail
  }
}

/**
 * Success event: For completed operations, saved transactions, budget targets met.
 */
export async function hapticSuccess(): Promise<void> {
  if (!canFireHaptic(50)) return;

  try {
    const capHaptics = getCapacitorHaptics();
    if (capHaptics && typeof capHaptics.notification === 'function') {
      await capHaptics.notification({ type: 'SUCCESS' });
      return;
    }

    // Crisp double-pulse
    triggerBrowserVibrate([15, 60, 20]);
  } catch {
    // Silent fail
  }
}

/**
 * Warning event: For budget thresholds, validation warnings, cautionary prompts.
 */
export async function hapticWarning(): Promise<void> {
  if (!canFireHaptic(50)) return;

  try {
    const capHaptics = getCapacitorHaptics();
    if (capHaptics && typeof capHaptics.notification === 'function') {
      await capHaptics.notification({ type: 'WARNING' });
      return;
    }

    triggerBrowserVibrate([30, 80, 40]);
  } catch {
    // Silent fail
  }
}

/**
 * Delete / Destructive event: Heavy, firm tactile feedback for deletion or data wipes.
 */
export async function hapticDelete(): Promise<void> {
  if (!canFireHaptic(60)) return;

  try {
    const capHaptics = getCapacitorHaptics();
    if (capHaptics) {
      if (typeof capHaptics.impact === 'function') {
        await capHaptics.impact({ style: 'HEAVY' });
        return;
      }
      if (typeof capHaptics.notification === 'function') {
        await capHaptics.notification({ type: 'ERROR' });
        return;
      }
    }

    // Firm, distinct tactile feedback
    triggerBrowserVibrate([40, 70, 30]);
  } catch {
    // Silent fail
  }
}

/**
 * Slider tick: Ultra-short micro-tick for continuous scrubbing and range sliders.
 * Strictly throttled to 45ms to eliminate motor spam.
 */
export async function hapticSliderTick(): Promise<void> {
  if (!hapticsEnabled || !isHapticsSupported()) return;

  const now = Date.now();
  if (now - lastSliderTickTimestamp < SLIDER_COOLDOWN_MS) {
    return;
  }
  lastSliderTickTimestamp = now;
  lastHapticTimestamp = now;

  try {
    const capHaptics = getCapacitorHaptics();
    if (capHaptics && typeof capHaptics.selectionChanged === 'function') {
      await capHaptics.selectionChanged();
      return;
    }

    // Ultra-light 6ms tap
    triggerBrowserVibrate(6);
  } catch {
    // Silent fail
  }
}

/**
 * Bottom sheet snap: Tactile snap when sheets settle into snap points or dismiss.
 */
export async function hapticSheetSnap(): Promise<void> {
  if (!canFireHaptic(40)) return;

  try {
    const capHaptics = getCapacitorHaptics();
    if (capHaptics && typeof capHaptics.impact === 'function') {
      await capHaptics.impact({ style: 'MEDIUM' });
      return;
    }

    triggerBrowserVibrate(22);
  } catch {
    // Silent fail
  }
}

// -----------------------------------------------------------------------------
// Legacy & Direct Primitives
// -----------------------------------------------------------------------------

/**
 * Trigger an impact haptic pulse (light, medium, or heavy)
 */
export async function hapticImpact(style: HapticImpactStyle = 'light'): Promise<void> {
  if (!canFireHaptic(20)) return;

  try {
    const capHaptics = getCapacitorHaptics();
    if (capHaptics && typeof capHaptics.impact === 'function') {
      const capStyleMap: Record<HapticImpactStyle, string> = {
        light: 'LIGHT',
        medium: 'MEDIUM',
        heavy: 'HEAVY',
      };
      await capHaptics.impact({ style: capStyleMap[style] || 'LIGHT' });
      return;
    }

    const durationMap: Record<HapticImpactStyle, number> = {
      light: 10,
      medium: 25,
      heavy: 50,
    };
    triggerBrowserVibrate(durationMap[style] || 10);
  } catch {
    // Silent fail
  }
}

/**
 * Trigger a notification haptic pulse sequence (success, warning, or error)
 */
export async function hapticNotification(type: HapticNotificationType = 'success'): Promise<void> {
  if (!canFireHaptic(40)) return;

  try {
    const capHaptics = getCapacitorHaptics();
    if (capHaptics && typeof capHaptics.notification === 'function') {
      const capTypeMap: Record<HapticNotificationType, string> = {
        success: 'SUCCESS',
        warning: 'WARNING',
        error: 'ERROR',
      };
      await capHaptics.notification({ type: capTypeMap[type] || 'SUCCESS' });
      return;
    }

    const patternMap: Record<HapticNotificationType, number[]> = {
      success: [15, 60, 20],
      warning: [30, 80, 40],
      error: [40, 60, 40, 60, 60],
    };
    triggerBrowserVibrate(patternMap[type] || [15, 60, 20]);
  } catch {
    // Silent fail
  }
}

/**
 * Alias for backward compatibility
 */
export const hapticSelection = hapticSelect;

/**
 * Unified Haptics Object
 */
export const haptics = {
  select: hapticSelect,
  success: hapticSuccess,
  warning: hapticWarning,
  delete: hapticDelete,
  sliderTick: hapticSliderTick,
  sheetSnap: hapticSheetSnap,
  impact: hapticImpact,
  notification: hapticNotification,
  selection: hapticSelect,
  setEnabled: setHapticsEnabled,
  isEnabled: isHapticsEnabled,
  isSupported: isHapticsSupported,
};

// Auto-sync setting with SQLite database (deferred past first paint so import doesn't start DB early)
if (typeof window !== 'undefined') {
  const syncHapticsSetting = () => {
    settingsRepo
      .get(SETTING_KEY_HAPTICS)
      .then((val) => {
        if (val !== null) {
          setHapticsEnabled(val === '1');
        }
      })
      .catch(() => {});
  };
  const win = window as any;
  if (typeof win.requestIdleCallback === 'function') {
    win.requestIdleCallback(syncHapticsSetting, { timeout: 1500 });
  } else {
    window.setTimeout(syncHapticsSetting, 1000);
  }

  subscribeDataChange('settings:changed', (payload) => {
    const data = payload?.data;
    if (data && typeof data === 'object' && SETTING_KEY_HAPTICS in data) {
      setHapticsEnabled((data as Record<string, unknown>)[SETTING_KEY_HAPTICS] === '1');
    }
  });
}
