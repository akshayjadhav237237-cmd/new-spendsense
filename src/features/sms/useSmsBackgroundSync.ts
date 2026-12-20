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
import { syncNativeSmsAfterResume, SMS_AUTO_ADDED_EVENT, type SmsAutoAddedDetail } from './smsQueueSync';
import { DEFAULT_SYNC_DEPS } from './useSmsInbox';

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "Added from SMS: 2 spends, 1 repayment", with a button to the right screen. */
export function autoAddedMessage({ expenses, repayments }: SmsAutoAddedDetail): { text: string; tab: 'expenses' | 'lend' } {
  const parts: string[] = [];
  if (expenses > 0) parts.push(plural(expenses, 'spend', 'spends'));
  if (repayments > 0) parts.push(plural(repayments, 'repayment', 'repayments'));
  return { text: `Added from SMS: ${parts.join(', ')}`, tab: expenses > 0 ? 'expenses' : 'lend' };
}

/** Tells you when SMS were added on their own, wherever you are in the app. */
export function useSmsAutoAddedNotice(): void {
  useEffect(() => {
    const onAdded = (e: Event) => {
      const detail = (e as CustomEvent<SmsAutoAddedDetail>).detail;
      if (!detail || detail.expenses + detail.repayments <= 0) return;
      const { text, tab } = autoAddedMessage(detail);
      toast.show(text, {
        variant: 'success',
        duration: 5000,
        action: {
          label: 'View',
          onClick: () => window.dispatchEvent(new CustomEvent('spendsense:open-tab', { detail: { tab } })),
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
      syncNativeSmsAfterResume(DEFAULT_SYNC_DEPS).catch((err) => {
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
