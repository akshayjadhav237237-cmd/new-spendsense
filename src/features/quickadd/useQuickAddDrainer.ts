/**
 * SpendSense v2 - Quick-Add Drainer Hook
 * 
 * Auto-triggers quick-add queue draining on component mount and on application resume
 * (listening to Capacitor 'appStateChange', document 'visibilitychange', and window 'focus').
 */

import { useEffect, useState, useCallback, useRef } from 'react';
import { drainQuickAddQueue } from './quickAddDrainer';
import type { DrainResult, DrainOptions } from './types';
import { logWarn } from '@/core/logging';

export interface UseQuickAddDrainerOptions extends DrainOptions {
  autoDrainOnMount?: boolean;
  autoDrainOnResume?: boolean;
}

export interface UseQuickAddDrainerReturn {
  isDraining: boolean;
  lastResult: DrainResult | null;
  drain: (opts?: DrainOptions) => Promise<DrainResult>;
}

export interface ResumeListenerTargets {
  capacitorApp?: {
    addListener?: (
      event: string,
      cb: (state: { isActive: boolean }) => void
    ) => Promise<{ remove: () => void }> | { remove: () => void };
  };
  doc?: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;
  win?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
}

/**
 * Registers Capacitor appStateChange, document visibilitychange, and window focus
 * listeners for resume-triggered draining, and guarantees clean teardown even if
 * unmounted before Capacitor's addListener promise resolves.
 */
export function attachQuickAddResumeListeners(
  onResume: () => void,
  targets?: ResumeListenerTargets
): () => void {
  let disposed = false;
  let capacitorListenerHandle: { remove: () => void } | null = null;

  const win = targets?.win ?? (typeof window !== 'undefined' ? window : undefined);
  const doc = targets?.doc ?? (typeof document !== 'undefined' ? document : undefined);
  const appPlugin =
    targets?.capacitorApp ?? (win as any)?.Capacitor?.Plugins?.App;

  try {
    if (appPlugin && typeof appPlugin.addListener === 'function') {
      const promiseOrHandle = appPlugin.addListener(
        'appStateChange',
        (state: { isActive: boolean }) => {
          if (!disposed && state && state.isActive) {
            onResume();
          }
        }
      );

      if (promiseOrHandle && typeof (promiseOrHandle as Promise<any>).then === 'function') {
        (promiseOrHandle as Promise<{ remove: () => void }>)
          .then((handle) => {
            if (disposed) {
              try {
                handle?.remove?.();
              } catch {
                // ignore
              }
            } else {
              capacitorListenerHandle = handle;
            }
          })
          .catch(() => {
            // ignore registration failure
          });
      } else {
        capacitorListenerHandle = promiseOrHandle as { remove: () => void };
      }
    }
  } catch {
    // Capacitor App plugin not available
  }

  const handleVisibilityChange = () => {
    if (!disposed && doc && doc.visibilityState === 'visible') {
      onResume();
    }
  };

  const handleWindowFocus = () => {
    if (!disposed) {
      onResume();
    }
  };

  if (doc) {
    doc.addEventListener('visibilitychange', handleVisibilityChange);
  }
  if (win) {
    win.addEventListener('focus', handleWindowFocus);
  }

  return () => {
    disposed = true;
    if (capacitorListenerHandle && typeof capacitorListenerHandle.remove === 'function') {
      try {
        capacitorListenerHandle.remove();
      } catch {
        // ignore
      }
      capacitorListenerHandle = null;
    }
    if (doc) {
      doc.removeEventListener('visibilitychange', handleVisibilityChange);
    }
    if (win) {
      win.removeEventListener('focus', handleWindowFocus);
    }
  };
}

export function useQuickAddDrainer(
  options?: UseQuickAddDrainerOptions
): UseQuickAddDrainerReturn {
  const [isDraining, setIsDraining] = useState<boolean>(false);
  const [lastResult, setLastResult] = useState<DrainResult | null>(null);

  const optionsRef = useRef(options);
  optionsRef.current = options;

  const isMountedRef = useRef<boolean>(true);
  const activeDrainsRef = useRef<number>(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const drain = useCallback(
    async (overrideOpts?: DrainOptions): Promise<DrainResult> => {
      const wasAlreadyActive = activeDrainsRef.current > 0;
      activeDrainsRef.current += 1;
      if (isMountedRef.current) {
        setIsDraining(true);
      }

      try {
        const mergedOpts: DrainOptions = {
          ...optionsRef.current,
          ...overrideOpts,
        };
        const result = await drainQuickAddQueue(mergedOpts);
        // Do not let a simultaneous short-circuited resume call erase an in-flight/recent result.
        const isShortCircuitedConcurrentCall =
          wasAlreadyActive && result.drainedCount === 0 && !result.error;
        if (isMountedRef.current && !isShortCircuitedConcurrentCall) {
          setLastResult(result);
        }
        return result;
      } finally {
        activeDrainsRef.current = Math.max(0, activeDrainsRef.current - 1);
        if (isMountedRef.current && activeDrainsRef.current === 0) {
          setIsDraining(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    const shouldMountDrain = optionsRef.current?.autoDrainOnMount !== false;
    const shouldResumeDrain = optionsRef.current?.autoDrainOnResume !== false;

    let idleId: number | null = null;
    let fallbackTimer: number | null = null;
    const win = typeof window !== 'undefined' ? (window as any) : null;
    if (shouldMountDrain) {
      const startDrain = () => {
        drain().catch(() => {
          void logWarn('PLUGIN_QUICKADD', '[useQuickAddDrainer] Initial mount drain error:', { where: 'useQuickAddDrainer.useQuickAddDrainer' });
        });
      };
      if (win && typeof win.requestIdleCallback === 'function') {
        idleId = win.requestIdleCallback(startDrain, { timeout: 1200 });
      } else if (typeof window !== 'undefined') {
        fallbackTimer = window.setTimeout(startDrain, 800);
      }
    }

    const detachResume = shouldResumeDrain
      ? attachQuickAddResumeListeners(() => {
          drain().catch(() => {
            void logWarn('PLUGIN_QUICKADD', '[useQuickAddDrainer] Resume drain error:', { where: 'useQuickAddDrainer.useQuickAddDrainer' });
          });
        })
      : undefined;

    return () => {
      if (idleId !== null && win && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
      if (fallbackTimer !== null && typeof window !== 'undefined') {
        window.clearTimeout(fallbackTimer);
      }
      detachResume?.();
    };
  }, [drain]);

  return {
    isDraining,
    lastResult,
    drain,
  };
}
