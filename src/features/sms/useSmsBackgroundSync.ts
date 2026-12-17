/**
 * SpendSense v2 - Background SMS sync
 *
 * Drains the native SMS queue (messages received while the app was closed) and
 * scans the inbox on app open and every time the app returns to the foreground,
 * so detected debits are auto-added (when enabled) without opening the SMS inbox.
 */

import { useEffect } from 'react';
import { logPluginError } from '@/core/logging';
import { syncNativeSms } from './smsQueueSync';
import { DEFAULT_SYNC_DEPS } from './useSmsInbox';

export function useSmsBackgroundSync(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    let active = true;

    const run = () => {
      if (!active) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      syncNativeSms(DEFAULT_SYNC_DEPS, { forceFullWindow: false }).catch((err) => {
        logPluginError('SMS', err, { context: 'backgroundSync' });
      });
    };

    run();

    document.addEventListener('visibilitychange', run);
    document.addEventListener('resume', run);

    let handle: { remove?: () => Promise<void> | void } | null = null;
    const capApp = (globalThis as any)?.Capacitor?.Plugins?.App;
    if (capApp && typeof capApp.addListener === 'function') {
      Promise.resolve(
        capApp.addListener('appStateChange', (state: { isActive?: boolean }) => {
          if (state?.isActive) run();
        })
      )
        .then((h) => {
          if (!active && h?.remove) void h.remove();
          else handle = h;
        })
        .catch(() => {});
    }

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', run);
      document.removeEventListener('resume', run);
      if (handle?.remove) void handle.remove();
    };
  }, [enabled]);
}
