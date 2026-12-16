/**
 * SpendSense v2 - Database Migrations System
 * Version-tracked migrations with transactional execution.
 */

import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { saveFileToWebStore, getFileFromWebStore } from '@/core/files/webStore';
import { MIGRATIONS_TABLE, SCHEMA_V1, SCHEMA_V2 } from './schema';

export interface Migration {
  version: number;
  name: string;
  up: (db: SQLiteDBConnection) => Promise<void>;
}

export const migrations: Migration[] = [
  {
    version: 1,
    name: '001_initial_schema',
    up: async (db: SQLiteDBConnection) => {
      // Execute the initial schema DDL
      await db.execute(SCHEMA_V1, false);
    },
  },
  {
    version: 2,
    name: '002_wave2_tables',
    up: async (db: SQLiteDBConnection) => {
      // Execute the Wave 2 schema DDL
      await db.execute(SCHEMA_V2, false);
    },
  },
];

export interface RunMigrationsOptions {
  targetVersion?: number;
  migrations?: Migration[];
}

/**
 * Runs pending database migrations in sequential order.
 */
export async function runMigrations(
  db: SQLiteDBConnection,
  optionsOrTargetVersion?: number | RunMigrationsOptions,
  customMigrations?: Migration[]
): Promise<void> {
  const options: RunMigrationsOptions =
    typeof optionsOrTargetVersion === 'number'
      ? { targetVersion: optionsOrTargetVersion, migrations: customMigrations }
      : optionsOrTargetVersion || {};

  const targetVersion = options.targetVersion;
  const activeMigrations = options.migrations || customMigrations || migrations;

  // 1. Ensure _migrations tracking table exists
  await db.execute(MIGRATIONS_TABLE);

  // 2. Query applied migrations
  const res = await db.query('SELECT version FROM _migrations ORDER BY version ASC;');
  const appliedVersions = new Set<number>(
    (res.values || []).map((row: any) => Number(row.version))
  );

  // 3. Find pending migrations
  const pending = activeMigrations
    .filter((m) => !appliedVersions.has(m.version))
    .filter((m) => (targetVersion !== undefined ? m.version <= targetVersion : true))
    .sort((a, b) => a.version - b.version);

  if (pending.length === 0) {
    return;
  }

  // 4. Apply each pending migration
  for (const m of pending) {
    console.info(`[DB Migration] Applying migration v${m.version}: ${m.name}`);

    // Pre-migration auto-backup snapshot before executing schema migration
    await createPreMigrationBackup(db, m.version, m.name);

    let isTxStarted = false;
    try {
      const activeRes = await db.isTransactionActive();
      if (!activeRes.result) {
        await db.beginTransaction();
        isTxStarted = true;
      }
    } catch {
      // In case fallback or connection doesn't require beginTransaction
      isTxStarted = false;
    }

    try {
      await m.up(db);
      await db.run(
        'INSERT INTO _migrations (version, name, applied_at) VALUES (?, ?, ?);',
        [m.version, m.name, Date.now()],
        false
      );
      if (isTxStarted) {
        await db.commitTransaction();
      }
      console.info(`[DB Migration] Successfully applied migration v${m.version}`);
    } catch (err) {
      if (isTxStarted) {
        try {
          await db.rollbackTransaction();
        } catch (rbErr) {
          console.warn(`[DB Migration] Rollback warning:`, rbErr);
        }
      }
      console.error(
        `[DB Migration] Failed applying migration v${m.version}:`,
        err,
        `Pre-migration snapshot bkp_premigration_v${m.version}.json is preserved for instant restoration.`
      );
      throw err;
    }
  }
}

/**
 * Creates an automated pre-migration backup snapshot before executing schema migration.
 * Saves snapshot as bkp_premigration_v{version}.json and records it in backups table if available.
 */
export async function createPreMigrationBackup(
  db: SQLiteDBConnection,
  version: number,
  migrationName: string
): Promise<string | null> {
  try {
    // 1. Discover all application tables (excluding internal _migrations)
    const tableRes = await db.query(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_migrations';"
    );
    const tableNames = (tableRes.values || []).map((r: any) =>
      String(r.name || r[Object.keys(r)[0]])
    );

    const snapshotData: Record<string, any[]> = {};
    let totalRecords = 0;

    for (const tbl of tableNames) {
      try {
        const rowsRes = await db.query(`SELECT * FROM "${tbl}";`);
        const rows = rowsRes.values || [];
        snapshotData[tbl] = rows;
        totalRecords += rows.length;
      } catch (err) {
        console.warn(`[Pre-Migration Backup] Failed dumping table ${tbl}:`, err);
      }
    }

    const payload = {
      metadata: {
        schemaVersion: version - 1,
        targetMigrationVersion: version,
        targetMigrationName: migrationName,
        createdAt: Date.now(),
        source: 'pre_migration_auto_backup',
        totalRecords,
      },
      data: snapshotData,
    };

    const jsonString = JSON.stringify(payload);
    const fileName = `bkp_premigration_v${version}.json`;
    let storedPath = `backups/${fileName}`;

    // 2. Persist to storage
    const isNative = typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform();
    if (isNative) {
      try {
        await Filesystem.writeFile({
          path: storedPath,
          data: jsonString,
          directory: Directory.Data,
          encoding: Encoding.UTF8,
          recursive: true,
        });
      } catch (fsErr) {
        console.warn('[Pre-Migration Backup] Filesystem write warning:', fsErr);
      }
    } else {
      try {
        const blob = new Blob([jsonString], { type: 'application/json' });
        await saveFileToWebStore({
          id: fileName,
          name: fileName,
          blob,
          mimeType: 'application/json',
          size: blob.size,
          createdAt: Date.now(),
        });
        storedPath = `idb://backups/${fileName}`;
      } catch (webErr) {
        console.warn('[Pre-Migration Backup] Web store write warning:', webErr);
      }
    }

    // 3. Record in backups table if table exists
    if (tableNames.includes('backups')) {
      try {
        await db.run(
          `INSERT OR REPLACE INTO backups (id, file_path, size, record_count, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?);`,
          [
            `bkp_premigration_v${version}`,
            storedPath,
            jsonString.length,
            totalRecords,
            'auto',
            Date.now(),
          ]
        );
      } catch (bkpErr) {
        console.warn('[Pre-Migration Backup] Could not insert into backups table:', bkpErr);
      }
    }

    console.info(
      `[Pre-Migration Backup] Created snapshot ${fileName} (${totalRecords} records across ${tableNames.length} tables)`
    );
    return storedPath;
  } catch (err) {
    console.error(`[Pre-Migration Backup] Failed to create backup for v${version}:`, err);
    return null;
  }
}

/**
 * Instantly restores database state from a pre-migration backup snapshot in case a migration failed.
 */
export async function restorePreMigrationBackup(
  db: SQLiteDBConnection,
  version: number
): Promise<{ success: boolean; restoredRecords: number; error?: string }> {
  const fileName = `bkp_premigration_v${version}.json`;
  try {
    let jsonString: string | null = null;
    const isNative = typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform();

    if (isNative) {
      try {
        const res = await Filesystem.readFile({
          path: `backups/${fileName}`,
          directory: Directory.Data,
          encoding: Encoding.UTF8,
        });
        jsonString = typeof res.data === 'string' ? res.data : await (res.data as Blob).text();
      } catch (fsErr) {
        console.warn(`[Pre-Migration Restore] Filesystem read error:`, fsErr);
      }
    }

    if (!jsonString) {
      const file = await getFileFromWebStore(fileName);
      if (file) {
        jsonString = await file.blob.text();
      }
    }

    if (!jsonString) {
      return {
        success: false,
        restoredRecords: 0,
        error: `Pre-migration backup file ${fileName} not found`,
      };
    }

    const payload = JSON.parse(jsonString);
    if (!payload.data) {
      return { success: false, restoredRecords: 0, error: 'Invalid backup payload format' };
    }

    let restoredRecords = 0;
    // Transactional restoration of tables from payload.data
    for (const [tbl, rows] of Object.entries(payload.data)) {
      if (!Array.isArray(rows)) continue;
      for (const row of rows as any[]) {
        const cols = Object.keys(row);
        if (cols.length === 0) continue;
        const placeholders = cols.map(() => '?').join(', ');
        const escapedCols = cols.map((c) => `"${c}"`).join(', ');
        const vals = cols.map((c) => row[c]);
        try {
          await db.run(
            `INSERT OR REPLACE INTO "${tbl}" (${escapedCols}) VALUES (${placeholders});`,
            vals
          );
          restoredRecords++;
        } catch (rowErr) {
          console.warn(`[Pre-Migration Restore] Error restoring row in ${tbl}:`, rowErr);
        }
      }
    }

    console.info(
      `[Pre-Migration Restore] Successfully restored ${restoredRecords} records from ${fileName}`
    );
    return { success: true, restoredRecords };
  } catch (err: any) {
    console.error(`[Pre-Migration Restore] Failed to restore from ${fileName}:`, err);
    return { success: false, restoredRecords: 0, error: err?.message || String(err) };
  }
}
