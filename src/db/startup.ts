import { initDatabase, type DatabaseInitResult } from './connection';

/** How long opening the database may take before the user is told something is wrong. */
export const SLOW_START_MS = 10_000;

/**
 * Opens the database and calls `onSlow` once if it is still not open after `ms`.
 * Opening carries on: a long upgrade must be able to finish.
 */
export async function openDatabase(onSlow: () => void, ms: number = SLOW_START_MS): Promise<DatabaseInitResult> {
  const timer = setTimeout(onSlow, ms);
  try {
    return await initDatabase();
  } finally {
    clearTimeout(timer);
  }
}
