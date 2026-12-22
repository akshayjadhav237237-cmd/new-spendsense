/**
 * Erases everything Sovane keeps on this phone. Every "Erase" button goes through here.
 *
 * Files the user saved to Documents or Downloads are theirs and stay.
 */

import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import {
  runInTransaction,
  getDb,
  seedDatabase,
  initDatabase,
  isUsingNativeFallback,
  resetDatabaseConnection,
  EXTRA_USER_DATA_TABLES,
} from '@/db';
import { emitDataChange, type DataChangeEvent } from '@/core/data/dataEvents';
import { clearWebStore, sweepCapturedPhotos } from '@/core/files';
import { clearAllLogs, logWarn } from '@/core/logging';

const V1_TABLES = [
  'receipts',
  'expenses',
  'payments',
  'lendings',
  'borrowers',
  'goals',
  'recurring',
  'chat',
  'backups',
  'accounts',
  'categories',
  'settings',
];

const APP_FOLDERS = [
  { path: 'receipts', directory: Directory.Data },
  { path: 'backups', directory: Directory.Data },
  { path: 'statements', directory: Directory.Data },
  { path: 'shares', directory: Directory.Data },
  { path: 'share_cache', directory: Directory.Cache },
  { path: 'statements', directory: Directory.External },
  { path: 'Pictures', directory: Directory.External },
];

const ALL_EVENTS: DataChangeEvent[] = [
  'expenses:changed',
  'lendings:changed',
  'payments:changed',
  'goals:changed',
  'settings:changed',
  'recurring:changed',
  'accounts:changed',
  'chat:changed',
];

async function eraseDatabase(): Promise<void> {
  if (isUsingNativeFallback()) {
    // The real database can't be opened, so its file has to go as a whole
    await resetDatabaseConnection();
    await initDatabase();
    return;
  }
  await runInTransaction(async (txDb) => {
    for (const table of [...EXTRA_USER_DATA_TABLES, ...V1_TABLES]) {
      await txDb.run(`DELETE FROM ${table};`);
    }
    await seedDatabase(txDb);
  });
  try {
    // Deleted rows stay readable in the file until it is rewritten
    await (await getDb()).execute('VACUUM;', false);
  } catch {
    void logWarn('APP', '[Erase] Could not compact the database:', { where: 'eraseEverything.eraseDatabase' });
  }
}

function eraseBrowserStorage(): void {
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i);
    if (!key || !/^(spendsense|ss_|widget_spent)/.test(key)) continue;
    // In a browser this entry is the database, which has just been emptied
    if (key.startsWith('spendsense_fallback_db_') && !Capacitor.isNativePlatform()) continue;
    localStorage.removeItem(key);
  }
  sessionStorage.clear();
}

async function eraseFolder(path: string, directory: Directory): Promise<void> {
  try {
    await Filesystem.stat({ path, directory });
  } catch {
    return; // Never created
  }
  await Filesystem.rmdir({ path, directory, recursive: true });
}

async function eraseMessageQueue(): Promise<void> {
  const { capacitorSmsBridge } = await import('@/features/sms/smsQueueSync');
  const items = await capacitorSmsBridge.getPendingQueue();
  const strings = (key: string) => items.map((i) => i[key]).filter((v): v is string => typeof v === 'string' && v !== '');
  await capacitorSmsBridge.ackPendingQueue(strings('queue_id'), strings('hash'));
}

async function eraseNotifications(): Promise<void> {
  const { LocalNotifications } = await import('@capacitor/local-notifications');
  const { notifications } = await LocalNotifications.getPending();
  if (notifications.length > 0) {
    await LocalNotifications.cancel({ notifications: notifications.map(({ id }) => ({ id })) });
  }
  await LocalNotifications.removeAllDeliveredNotifications();
}

/**
 * Erases all data, then puts the default categories, Cash wallet and settings back.
 * Throws when the database could not be erased, or when files with the user's data are left over.
 */
export async function eraseEverything(): Promise<void> {
  await eraseDatabase();

  let filesLeft = false;
  const attempt = async (what: string, isUserData: boolean, fn: () => unknown) => {
    try {
      await fn();
    } catch {
      if (isUserData) filesLeft = true;
      void logWarn('APP', `[Erase] Could not clear ${what}:`, { where: 'eraseEverything.eraseEverything' });
    }
  };

  await attempt('app storage', true, clearWebStore);
  await attempt('browser storage', false, eraseBrowserStorage);
  await attempt('wallet cache', false, async () => {
    (await import('@/features/accounts/accountsEngine'))._resetInMemoryStore();
  });

  if (Capacitor.isNativePlatform()) {
    for (const { path, directory } of APP_FOLDERS) {
      await attempt(`${directory}/${path}`, true, () => eraseFolder(path, directory));
    }
    await attempt('damaged database copy', true, async () => {
      const file = { path: 'damaged_database.bin', directory: Directory.Data };
      const exists = await Filesystem.stat(file).then(() => true, () => false);
      if (exists) await Filesystem.deleteFile(file);
    });
    await attempt('photo cache', false, () => sweepCapturedPhotos(Number.POSITIVE_INFINITY));
    await attempt('message queue', true, eraseMessageQueue);
    await attempt('notifications', false, eraseNotifications);
  }
  await attempt('quick add', true, async () => {
    const { QuickAddPlugin } = await import('@/features/quickadd/quickAddPlugin');
    await QuickAddPlugin.clearQueue();
    await QuickAddPlugin.togglePersistentNotification({ enabled: false });
    const totals = { spentToday: 0, spentMonth: 0 };
    await QuickAddPlugin.updateWidgetSpentToday(totals);
  });
  await attempt('logs', false, clearAllLogs);

  for (const event of ALL_EVENTS) emitDataChange(event);

  if (filesLeft) {
    throw new Error("Your entries are erased, but some files couldn't be removed. Try again.");
  }
}
