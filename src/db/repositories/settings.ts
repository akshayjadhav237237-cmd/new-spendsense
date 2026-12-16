/**
 * SpendSense v2 - Settings Repository
 */

import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { getDb, saveStoreIfWeb } from '../connection';

export const settingsRepo = {
  async get(key: string, db?: SQLiteDBConnection): Promise<string | null> {
    const conn = db || (await getDb());
    const res = await conn.query('SELECT value FROM settings WHERE key = ?;', [key]);
    if (res.values && res.values.length > 0) {
      return res.values[0].value ?? null;
    }
    return null;
  },

  async set(key: string, value: string, db?: SQLiteDBConnection): Promise<void> {
    const conn = db || (await getDb());
    const now = Date.now();
    await conn.run(
      `INSERT INTO settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
      [key, value, now]
    );
    if (!db) {
      await saveStoreIfWeb();
    }
  },

  async getAll(db?: SQLiteDBConnection): Promise<Record<string, string>> {
    const conn = db || (await getDb());
    const res = await conn.query('SELECT key, value FROM settings;');
    const result: Record<string, string> = {};
    if (res.values) {
      for (const row of res.values) {
        result[row.key] = row.value;
      }
    }
    return result;
  },
};
