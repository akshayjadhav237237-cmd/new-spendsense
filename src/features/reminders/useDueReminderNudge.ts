import { useEffect } from 'react';
import { toast } from '../../ui/useToast';
import { logWarn } from '@/core/logging';

const LAST_CHECK_KEY = 'spendsense:reminder-nudge-day';

/**
 * Once a day, when the app opens, tells the user if any loan reminder they
 * scheduled is due. It never sends anything; the user opens the loan and
 * sends the message from their own SMS app or WhatsApp.
 */
export function useDueReminderNudge(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    const today = new Date().toDateString();
    try {
      if (localStorage.getItem(LAST_CHECK_KEY) === today) return;
    } catch {
      // storage unavailable; fall through and check anyway
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const { evaluateDueReminders } = await import('./reminderEngine');
        const results = await evaluateDueReminders();
        if (cancelled) return;
        const due = results.filter((r) => r.actionTaken === 'due');
        try {
          localStorage.setItem(LAST_CHECK_KEY, today);
        } catch {
          // ignore
        }
        if (due.length === 0) return;
        const others = due.length - 1;
        toast.show(
          others > 0
            ? `Time to remind ${due[0].borrowerName} and ${others} ${others === 1 ? 'other' : 'others'}. Open Lend to send.`
            : `Time to remind ${due[0].borrowerName}. Open the loan in Lend to send it.`,
          { variant: 'info' }
        );
      } catch (err) {
        void logWarn('APP', '[useDueReminderNudge] check failed:', { where: 'useDueReminderNudge.useDueReminderNudge' });
      }
    }, 2500);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [enabled]);
}
