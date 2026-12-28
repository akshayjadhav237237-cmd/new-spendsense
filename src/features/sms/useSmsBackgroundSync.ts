/**
 * SpendSense v2 - Background SMS sync
 *
 * Drains the native SMS queue (messages received while the app was closed) and
 * scans the inbox on app open and every time the app returns to the foreground,
 * so detected debits are auto-added (when enabled) without opening the SMS inbox.
 */

import { useEffect } from 'react';
import { logPluginError } from '@/core/logging';
import { toast } from '@/ui/useToast';
import type { SmsAutoAddedDetail } from './smsQueueSync';

const SMS_AUTO_ADDED_EVENT = 'spendsense:sms-auto-added';

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "Added from SMS: 2 spends, 1 repayment", pointing to the SMS activity view. */
export function autoAddedMessage({ expenses, repayments }: SmsAutoAddedDetail): {
  text: string;
  tab: 'expenses';
  subView: 'sms';
  section: 'auto';
} {
  const parts: string[] = [];
  if (expenses > 0) parts.push(plural(expenses, 'spend', 'spends'));
  if (repayments > 0) parts.push(plural(repayments, 'repayment', 'repayments'));
  return { text: `Added from SMS: ${parts.join(', ')}`, tab: 'expenses', subView: 'sms', section: 'auto' };
}

/** Tells you when SMS were added on their own, wherever you are in the app. */
export function useSmsAutoAddedNotice(): void {
  useEffect(() => {
    const onAdded = (e: Event) => {
      const detail = (e as CustomEvent<SmsAutoAddedDetail>).detail;
      if (!detail || detail.expenses + detail.repayments <= 0) return;
      const { text, tab, subView, section } = autoAddedMessage(detail);
      const highlightIds = Array.isArray(detail.highlightIds) ? detail.highlightIds : [];
      toast.show(text, {
        variant: 'success',
        duration: 6000,
        action: {
          label: 'View',
          onClick: () =>
            window.dispatchEvent(
              new CustomEvent('spendsense:open-tab', {
                detail: { tab, subView, section, highlightIds, closeOverlays: true },
              })
            ),
        },
      });
    };
    window.addEventListener(SMS_AUTO_ADDED_EVENT, onAdded);
    return () => window.removeEventListener(SMS_AUTO_ADDED_EVENT, onAdded);
  }, []);
}

export function useSmsBackgroundSync(enabled: boolean): void {
  useSmsAutoAddedNotice();
  useEffect(() => {
    if (!enabled) return;
    let active = true;

    const run = () => {
      if (!active) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      Promise.all([import('./smsQueueSync'), import('./useSmsInbox')])
        .then(([{ syncNativeSmsAfterResume }, { DEFAULT_SYNC_DEPS }]) => {
          if (!active) return;
          return syncNativeSmsAfterResume(DEFAULT_SYNC_DEPS);
        })
        .catch((err) => {
          logPluginError('SMS', err, { context: 'backgroundSync' });
        });
    };

    let idleId: number | null = null;
    let fallbackTimer: number | null = null;
    const win = typeof window !== 'undefined' ? (window as any) : null;
    if (win && typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(() => run(), { timeout: 1500 });
    } else if (typeof window !== 'undefined') {
      fallbackTimer = window.setTimeout(run, 1200);
    }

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
      if (idleId !== null && win && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
      if (fallbackTimer !== null && typeof window !== 'undefined') {
        window.clearTimeout(fallbackTimer);
      }
      document.removeEventListener('visibilitychange', run);
      document.removeEventListener('resume', run);
      if (handle?.remove) void handle.remove();
    };
  }, [enabled]);
}
