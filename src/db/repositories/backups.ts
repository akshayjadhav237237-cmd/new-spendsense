/**
 * SpendSense v2 - Backups Repository
 */

import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { getDb, saveStoreIfWeb } from '../connection';
import type { BackupRecord, CreateBackupInput } from '../types';
import { generateId } from '../utils';

export const backupsRepo = {
  async getAll(db?: SQLiteDBConnection): Promise<BackupRecord[]> {
    const conn = db || (await getDb());
    const res = await conn.query('SELECT * FROM backups ORDER BY created_at DESC;');
    return (res.values || []) as BackupRecord[];
  },

  async getById(id: string, db?: SQLiteDBConnection): Promise<BackupRecord | null> {
    const conn = db || (await getDb());
    const res = await conn.query('SELECT * FROM backups WHERE id = ?;', [id]);
    if (res.values && res.values.length > 0) {
      return res.values[0] as BackupRecord;
    }
    return null;
  },

  async recordBackup(
    input: CreateBackupInput,
    db?: SQLiteDBConnection
  ): Promise<BackupRecord> {
    const conn = db || (await getDb());
    const now = Date.now();
    const id = input.id || generateId('bkp');

    const backup: BackupRecord = {
      id,
      file_path: input.file_path,
      size: input.size,
      record_count: input.record_count,
      status: input.status || 'completed',
      created_at: input.created_at || now,
    };

    await conn.run(
      `INSERT INTO backups (id, file_path, size, record_count, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?);`,
      [
        backup.id,
        backup.file_path,
        backup.size,
        backup.record_count,
        backup.status,
        backup.created_at,
      ]
    );

    if (!db) await saveStoreIfWeb();
    return backup;
  },

  async delete(id: string, db?: SQLiteDBConnection): Promise<void> {
    const conn = db || (await getDb());
    await conn.run('DELETE FROM backups WHERE id = ?;', [id]);
    if (!db) await saveStoreIfWeb();
  },
};
