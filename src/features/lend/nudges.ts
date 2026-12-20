/**
 * "Nudge me weekly": a phone notification on the day and time the user picks,
 * telling them it's time to remind someone. The notification only reminds the
 * user. Nothing is ever sent to the borrower without the user tapping Send.
 *
 * Settings live on this device (localStorage). They are re-applied each time
 * the app opens, and dropped once the person has paid everything back.
 */

import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { logWarn } from '@/core/logging';

export interface PersonNudge {
  borrowerId: string;
  name: string;
  /** ISO weekday: 1 = Monday ... 7 = Sunday */
  weekday: number;
  /** "HH:mm", 24-hour */
  time: string;
}

const STORE_KEY = 'spendsense:person-nudges';
let listenerInstalled = false;

function readAll(): Record<string, PersonNudge> {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeAll(all: Record<string, PersonNudge>): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(all));
  } catch {
    // ignore
  }
}

export function getNudge(borrowerId: string): PersonNudge | null {
  return readAll()[borrowerId] || null;
}

/** Stable positive 31-bit id for a borrower, as Android notification ids are ints. */
export function nudgeNotificationId(borrowerId: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < borrowerId.length; i++) {
    h ^= borrowerId.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 1) || 1;
}

/** ISO weekday (1 = Mon) to the plugin's weekday (1 = Sunday). */
export function toPluginWeekday(isoWeekday: number): number {
  return (isoWeekday % 7) + 1;
}

function parseTime(time: string): { hour: number; minute: number } {
  const [h, m] = time.split(':').map((n) => parseInt(n, 10));
  return {
    hour: Number.isFinite(h) ? Math.min(23, Math.max(0, h)) : 10,
    minute: Number.isFinite(m) ? Math.min(59, Math.max(0, m)) : 0,
  };
}

function isNative(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

async function ensurePermission(): Promise<boolean> {
  if (!isNative()) return true;
  const current = await LocalNotifications.checkPermissions();
  if (current.display === 'granted') return true;
  const asked = await LocalNotifications.requestPermissions();
  return asked.display === 'granted';
}

async function schedule(n: PersonNudge): Promise<void> {
  if (!isNative()) return;
  const id = nudgeNotificationId(n.borrowerId);
  const { hour, minute } = parseTime(n.time);
  await LocalNotifications.cancel({ notifications: [{ id }] }).catch(() => undefined);
  await LocalNotifications.schedule({
    notifications: [
      {
        id,
        title: `Time to remind ${n.name}`,
        body: 'Open SpendSense to send them a reminder.',
        schedule: {
          on: { weekday: toPluginWeekday(n.weekday), hour, minute },
          allowWhileIdle: true,
        },
        extra: { tab: 'lend', borrowerId: n.borrowerId },
      },
    ],
  });
}

export type SaveNudgeResult = 'saved' | 'no-permission';

export async function saveNudge(n: PersonNudge): Promise<SaveNudgeResult> {
  if (!(await ensurePermission())) return 'no-permission';
  await schedule(n);
  const all = readAll();
  all[n.borrowerId] = n;
  writeAll(all);
  return 'saved';
}

export async function removeNudge(borrowerId: string): Promise<void> {
  const all = readAll();
  delete all[borrowerId];
  writeAll(all);
  if (isNative()) {
    await LocalNotifications.cancel({
      notifications: [{ id: nudgeNotificationId(borrowerId) }],
    }).catch(() => undefined);
  }
}

/**
 * Re-applies saved nudges on app start and drops those for people who no
 * longer owe anything. `stillOwes` gets the borrower id.
 */
export async function syncNudges(stillOwes: (borrowerId: string) => boolean): Promise<void> {
  installTapListener();
  const all = readAll();
  for (const n of Object.values(all)) {
    try {
      if (!stillOwes(n.borrowerId)) {
        await removeNudge(n.borrowerId);
      } else if (isNative()) {
        const perm = await LocalNotifications.checkPermissions();
        if (perm.display === 'granted') await schedule(n);
      }
    } catch (err) {
      void logWarn('APP', '[nudges] sync failed for', { where: 'nudges.syncNudges' });
    }
  }
}

/** Tapping a nudge opens the Lend tab. */
export function installTapListener(): void {
  if (listenerInstalled || !isNative()) return;
  listenerInstalled = true;
  LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
    const tab = (event.notification?.extra as { tab?: string } | undefined)?.tab || 'lend';
    window.dispatchEvent(new CustomEvent('spendsense:open-tab', { detail: { tab } }));
  }).catch(() => undefined);
}
