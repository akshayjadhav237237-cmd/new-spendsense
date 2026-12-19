import { Capacitor } from '@capacitor/core';
/**
 * SpendSense v2.2.2 - Error Injection Test Harness
 * Used for testing ErrorBoundary resilience and recovery across tabs and sheets.
 */

import { useState, useEffect } from 'react';

export type InjectTarget =
  | 'home'
  | 'expenses'
  | 'lend'
  | 'summary'
  | 'chat'
  | 'ExpenseFormSheet'
  | 'LendingFormSheet'
  | 'SettingsScreen';

// Internal registry of injected faults
const activeFaults: Partial<Record<InjectTarget, string>> = {};

/**
 * Injects a deliberate fault/error into a target screen or sheet component.
 * Dispatches a window event so mounted components immediately re-render and throw.
 */
export function injectError(target: InjectTarget, message?: string): void {
  activeFaults[target] = message || `Injected test fault in ${target}`;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('spendsense:error-injected', { detail: { target } })
    );
  }
}

/**
 * Clears an injected fault from a specific target or all targets.
 */
export function clearInjectedError(target?: InjectTarget): void {
  if (target) {
    delete activeFaults[target];
  } else {
    for (const key of Object.keys(activeFaults) as InjectTarget[]) {
      delete activeFaults[key];
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('spendsense:error-cleared', { detail: { target } })
    );
  }
}

/**
 * Checks if a fault is currently active for this target, and throws if present.
 */
export function checkInjectedError(target: InjectTarget): void {
  const faultMessage = activeFaults[target];
  if (faultMessage) {
    throw new Error(faultMessage);
  }
}

/**
 * React hook to listen for error injection events and trigger component re-render.
 * If active is false (e.g. sheet is currently closed), error check is deferred until active.
 */
// Fault injection only exists for browser tests; the Android app never listens for it
const ERROR_INJECTION_ENABLED = typeof window !== 'undefined' && !Capacitor.isNativePlatform();

export function useErrorInjection(target: InjectTarget, active: boolean = true): void {
  const [, setTick] = useState<number>(0);

  useEffect(() => {
    if (!ERROR_INJECTION_ENABLED) return;
    const handler = (e: any) => {
      if (!e?.detail?.target || e.detail.target === target) {
        setTick((t) => t + 1);
      }
    };

    window.addEventListener('spendsense:error-injected', handler);
    window.addEventListener('spendsense:error-cleared', handler);

    return () => {
      window.removeEventListener('spendsense:error-injected', handler);
      window.removeEventListener('spendsense:error-cleared', handler);
    };
  }, [target]);

  if (active && ERROR_INJECTION_ENABLED) {
    checkInjectedError(target);
  }
}

// Expose on global window object for Playwright automation (browser builds only, never in the Android app)
if (typeof window !== 'undefined' && !Capacitor.isNativePlatform()) {
  (window as any).__SpendSenseErrorInjection__ = {
    injectError,
    clearInjectedError,
    checkInjectedError,
    activeFaults,
  };
}
