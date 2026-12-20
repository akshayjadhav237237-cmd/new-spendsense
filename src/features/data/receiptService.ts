/**
 * SpendSense v2 - Receipt & Storage Service
 * 
 * Provides storage utilities for receipt management:
 * - Orphan receipt cleanup: deletes physical receipt files without matching rows in SQLite
 * - Storage audit metrics: measures SQLite DB, active receipts, and backup snapshot sizes vs 100 MB budget
 * - Backup pool garbage collection integration
 */

import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { getDb } from '@/db/connection';
import { backupsRepo } from '@/db/repositories/backups';
import {
  getAllFilesFromWebStore,
  deleteFileFromWebStore,
} from '@/core/files/webStore';
import {
  listReceiptPoolFiles,
} from './receiptPool';
import {
  runReceiptPoolGarbageCollection,
} from './backupsEngine';
import { logWarn } from '@/core/logging';

export interface CleanupOrphansResult {
  cleanedCount: number;
  bytesFreed: number;
  deletedFiles: string[];
}

export interface StorageAudit {
  sqliteDatabaseBytes: number;
  activeReceiptsCount: number;
  activeReceiptsBytes: number;
  backupSnapshotsCount: number;
  backupSnapshotsBytes: number;
  backupPoolFilesCount: number;
  backupPoolBytes: number;
  totalFootprintBytes: number;
  budgetBytes: number; // 100 MB = 104,857,600 bytes
  budgetPercent: number;
  isUnderBudget: boolean;
}

export const STORAGE_BUDGET_BYTES = 100 * 1024 * 1024; // 100 MB

/**
 * Normalizes an arbitrary stored receipt file path or identifier into a clean base filename.
 */
export function extractReceiptFileName(filePath: string): string {
  if (!filePath) return '';
  const withoutQuery = filePath.split('?')[0].split('#')[0];
  const cleaned = withoutQuery.replace(/^idb:\/\/(receipts|backups)\//, '');
  const base = cleaned.split('/').pop() || cleaned;
  try {
    return decodeURIComponent(base);
  } catch {
    return base;
  }
}

/**
 * Scans the receipts storage directory and removes any physical receipt files
 * that do not have a corresponding entry in the SQLite `receipts` table.
 * 
 * Works across Native Capacitor Filesystem (`Directory.Data/receipts`) and
 * Web IndexedDB store.
 * 
 * Returns count of cleaned files and total bytes freed.
 */
export async function cleanupOrphanReceipts(): Promise<CleanupOrphansResult> {
  const db = await getDb();
  const rowsRes = await db.query('SELECT file_path FROM receipts;');
  const rows = (rowsRes.values || []) as Array<{ file_path: string }>;

  // Build a lookup set of all referenced active filenames
  const activeFileNames = new Set<string>();
  for (const row of rows) {
    if (!row.file_path) continue;
    const fileName = extractReceiptFileName(row.file_path);
    activeFileNames.add(fileName);
    activeFileNames.add(row.file_path);
    activeFileNames.add(`receipts/${fileName}`);
    activeFileNames.add(`idb://receipts/${fileName}`);
  }

  let cleanedCount = 0;
  let bytesFreed = 0;
  const deletedFiles: string[] = [];

  const isNative = Capacitor.isNativePlatform();

  // 1. Native platform receipts directory cleanup
  if (isNative) {
    try {
      const dirRes = await Filesystem.readdir({
        path: 'receipts',
        directory: Directory.Data,
      });

      for (const entry of dirRes.files) {
        const name = typeof entry === 'string' ? entry : entry.name;
        // If this physical file in receipts/ is not referenced in the SQLite receipts table
        if (!activeFileNames.has(name) && !activeFileNames.has(`receipts/${name}`)) {
          let fileSize = typeof entry !== 'string' && entry.size ? entry.size : 0;
          if (fileSize === 0) {
            try {
              const stat = await Filesystem.stat({
                path: `receipts/${name}`,
                directory: Directory.Data,
              });
              fileSize = stat.size || 0;
            } catch {
              // Ignore stat fallback
            }
          }

          try {
            await Filesystem.deleteFile({
              path: `receipts/${name}`,
              directory: Directory.Data,
            });
            cleanedCount++;
            bytesFreed += fileSize;
            deletedFiles.push(name);
          } catch (delErr) {
            void logWarn('APP', `[receiptService] Failed to delete native orphan file "${name}":`, { where: 'receiptService.cleanupOrphanReceipts' });
          }
        }
      }
    } catch (err) {
      // Directory may not exist yet if no receipts saved
      void logWarn('APP', '[receiptService] Native readdir error in receipts folder:', { where: 'receiptService.cleanupOrphanReceipts' });
    }
  }

  // 2. Web Store / Fallback IndexedDB receipts cleanup
  const allWebFiles = await getAllFilesFromWebStore();
  for (const file of allWebFiles) {
    // Only check active receipt files (prefixed with rcpt_ or not belonging to backups/pool)
    const isPoolOrBackup = file.id.startsWith('pool_') || file.id.startsWith('bkp_');
    if (!isPoolOrBackup) {
      const name = file.name || file.id;
      if (!activeFileNames.has(file.id) && !activeFileNames.has(name)) {
        try {
          const deleted = await deleteFileFromWebStore(file.id);
          if (deleted) {
            cleanedCount++;
            bytesFreed += file.size || 0;
            deletedFiles.push(file.id);
          }
        } catch (delErr) {
          void logWarn('APP', `[receiptService] Failed to delete web store orphan "${file.id}":`, { where: 'receiptService.cleanupOrphanReceipts' });
        }
      }
    }
  }

  if (cleanedCount > 0) {
  }

  return { cleanedCount, bytesFreed, deletedFiles };
}

/**
 * Re-exports backup pool garbage collection under the standard name.
 */
export const garbageCollectBackupPool = runReceiptPoolGarbageCollection;

/**
 * Runs a full storage cleanup:
 * 1. Cleans orphan active receipt files.
 * 2. Prunes old auto-backups and garbage-collects unreferenced backup pool chunks.
 */
export async function runFullStorageCleanup(): Promise<{
  orphanResult: CleanupOrphansResult;
  poolResult: { deletedCount: number; freedBytes: number };
  totalBytesFreed: number;
}> {
  const orphanResult = await cleanupOrphanReceipts();
  const poolResult = await runReceiptPoolGarbageCollection();
  const totalBytesFreed = orphanResult.bytesFreed + poolResult.freedBytes;

  return {
    orphanResult,
    poolResult,
    totalBytesFreed,
  };
}

/**
 * Audits actual disk footprint across:
 * 1. SQLite database file size (via page count * page size).
 * 2. Active receipts directory total size & count.
 * 3. Backup snapshot manifests total size & count.
 * 4. Deduplicated backup receipt pool total size & count.
 * 
 * Verifies that total storage footprint remains well under the 100 MB budget.
 */
export async function getStorageAudit(): Promise<StorageAudit> {
  const db = await getDb();

  // 1. SQLite Database footprint
  let sqliteDatabaseBytes = 0;
  try {
    const pageCountRes = await db.query('PRAGMA page_count;');
    const pageSizeRes = await db.query('PRAGMA page_size;');
    const pageCount = Number(pageCountRes.values?.[0]?.page_count || 0);
    const pageSize = Number(pageSizeRes.values?.[0]?.page_size || 4096);
    sqliteDatabaseBytes = pageCount * pageSize;
  } catch (err) {
    void logWarn('APP', '[receiptService] Error reading SQLite page count:', { where: 'receiptService.getStorageAudit' });
    sqliteDatabaseBytes = 512 * 1024; // Fallback ~512 KB
  }

  // 2. Active receipts directory footprint
  let activeReceiptsBytes = 0;
  let activeReceiptsCount = 0;

  if (Capacitor.isNativePlatform()) {
    try {
      const dirRes = await Filesystem.readdir({
        path: 'receipts',
        directory: Directory.Data,
      });
      for (const entry of dirRes.files) {
        let size = typeof entry !== 'string' && entry.size ? entry.size : 0;
        if (size === 0) {
          try {
            const name = typeof entry === 'string' ? entry : entry.name;
            const stat = await Filesystem.stat({
              path: `receipts/${name}`,
              directory: Directory.Data,
            });
            size = stat.size || 0;
          } catch { /* best effort: receipt file may have been removed */ }
        }
        activeReceiptsBytes += size;
        activeReceiptsCount++;
      }
    } catch {
      // Directory empty or not created yet
    }
  } else {
    // Web store active receipts
    const allWebFiles = await getAllFilesFromWebStore();
    for (const f of allWebFiles) {
      if (!f.id.startsWith('pool_') && !f.id.startsWith('bkp_')) {
        activeReceiptsBytes += f.size || 0;
        activeReceiptsCount++;
      }
    }
  }

  // 3. Backup snapshots footprint
  let backupSnapshotsBytes = 0;
  let backupSnapshotsCount = 0;
  try {
    const allBackups = await backupsRepo.getAll();
    backupSnapshotsCount = allBackups.length;
    backupSnapshotsBytes = allBackups.reduce((sum, b) => sum + (b.size || 0), 0);
  } catch (err) {
    void logWarn('APP', '[receiptService] Error querying backups table:', { where: 'receiptService.getStorageAudit' });
  }

  // 4. Deduplicated backup receipt pool footprint
  const poolFiles = await listReceiptPoolFiles();
  const backupPoolFilesCount = poolFiles.length;
  const backupPoolBytes = poolFiles.reduce((sum, f) => sum + (f.size || 0), 0);

  // Total footprint calculation
  const totalFootprintBytes =
    sqliteDatabaseBytes + activeReceiptsBytes + backupSnapshotsBytes + backupPoolBytes;

  const budgetBytes = STORAGE_BUDGET_BYTES;
  const budgetPercent = Math.min(100, (totalFootprintBytes / budgetBytes) * 100);
  const isUnderBudget = totalFootprintBytes < budgetBytes;

  return {
    sqliteDatabaseBytes,
    activeReceiptsCount,
    activeReceiptsBytes,
    backupSnapshotsCount,
    backupSnapshotsBytes,
    backupPoolFilesCount,
    backupPoolBytes,
    totalFootprintBytes,
    budgetBytes,
    budgetPercent,
    isUnderBudget,
  };
}
