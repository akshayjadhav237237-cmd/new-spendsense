/**
 * SpendSense v2 - Backups Engine
 * 
 * Manages automated & manual SQLite snapshots, retention pruning (last 5 auto-backups),
 * snapshot file storage across native Filesystem (`Directory.Data`, `Directory.Documents`)
 * and web IndexedDB, SHA-256 payload checksum verification, scoped-storage device folder
 * export/discovery, and atomic backup restoration.
 */

import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { backupsRepo } from '@/db/repositories/backups';
import { getDb, isUsingNativeFallback } from '@/db/connection';
import type { Receipt } from '@/db/types';
import {
  saveFileToWebStore,
  getFileFromWebStore,
  deleteFileFromWebStore,
  getAllFilesFromWebStore,
  LOW_STORAGE_THRESHOLD_BYTES,
  LOW_STORAGE_WARNING_MESSAGE,
  checkFreeStorage,
  getAvailableStorageBytes,
  exportToDevice,
} from '@/core/files';
import { toast } from '@/ui/useToast';
import {
  generateBackupPayload,
  generateManifestPayload,
  validateBackupPayload,
  importDataFromString,
  countUserRecords,
  readBackupFileText,
  unreadableReceiptsNote,
  formatBytes,
} from './exportImport';
import {
  garbageCollectReceiptPool,
  computeSha256,
  getActiveReceiptBytes,
  getReceiptFromPool,
  uint8ArrayToBase64,
  inferExtension,
} from './receiptPool';
import type {
  BackupRecord,
  ImportResult,
  SpendSenseExportPayload,
  ChecksumVerificationResult,
  BackupProgress,
  DeviceFolderBackupEntry,
  DeviceFolderBackupsListResult,
  ExportPayloadReceiptAttachment,
} from './types';
import { logError, logWarn } from '@/core/logging';

export { getReceiptPoolStorageSize } from './receiptPool';
export {
  cleanupOrphanReceipts,
  garbageCollectBackupPool,
  getStorageAudit,
  runFullStorageCleanup,
  STORAGE_BUDGET_BYTES,
} from './receiptService';
export type { CleanupOrphansResult, StorageAudit } from './receiptService';
export {
  LOW_STORAGE_THRESHOLD_BYTES,
  LOW_STORAGE_WARNING_MESSAGE,
  checkFreeStorage,
  getAvailableStorageBytes,
};

export const MAX_AUTO_BACKUPS = 5;
export const DEVICE_BACKUP_FOLDER = 'SovaneBackups';
export const AUTO_BACKUP_FREQUENCY_SETTING_KEY = 'auto_backup_frequency';
export type AutoBackupFrequency = 'off' | 'daily' | 'weekly';
const DEVICE_FOLDER_WEBSTORE_PREFIX = 'bkp_devfolder_';

const RESERVED_WINDOWS_FILENAMES = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'COM1',
  'COM2',
  'COM3',
  'COM4',
  'COM5',
  'COM6',
  'COM7',
  'COM8',
  'COM9',
  'LPT1',
  'LPT2',
  'LPT3',
  'LPT4',
  'LPT5',
  'LPT6',
  'LPT7',
  'LPT8',
  'LPT9',
]);

let hasAutoBackupRunInSession = false;

/**
 * Checks whether an error represents a storage exhaustion / quota exceeded error.
 */
export function isStorageExhaustedError(err: any): boolean {
  if (!err) return false;
  const name = String(err.name || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    err.code === 22 ||
    err.code === 1014 ||
    msg.includes('quota') ||
    msg.includes('storage full') ||
    msg.includes('insufficient space') ||
    msg.includes('no space left on device') ||
    msg.includes('enospc')
  );
}

/**
 * Checks whether an error indicates Android Scoped Storage / permission restriction.
 */
export function isScopedStorageAccessError(err: any): boolean {
  if (!err) return false;
  const msg = String(err.message || err.code || '').toLowerCase();
  return (
    msg.includes('permission') ||
    msg.includes('eacces') ||
    msg.includes('eperm') ||
    msg.includes('denied') ||
    msg.includes('securityexception') ||
    msg.includes('scoped storage')
  );
}

/**
 * Returns true if the path string contains directory traversal segments (`..`).
 */
export function hasPathTraversal(rawPath: string): boolean {
  if (!rawPath) return false;
  const normalized = rawPath.replace(/\\/g, '/');
  return normalized.split('/').some((seg) => seg === '..');
}

/**
 * Sanitizes a backup filename for safe cross-platform filesystem storage (Android FAT32/exFAT/ext4 & Web).
 * Strips path traversal, replaces unsafe characters, avoids Windows reserved names, and enforces `.json`.
 */
export function sanitizeBackupFilename(rawName: string, defaultName: string = 'sovane_backup.json'): string {
  const input = String(rawName || '').trim();
  if (!input) return defaultName;

  // Strip known public Documents/SovaneBackups prefixes if supplied
  const strippedPrefix = input
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/^(?:documents\/)?(?:sovane|spendsense)backups\//i, '');

  // Remove traversal segments (`.`, `..`, empty) and flatten subpaths safely
  const safeSegments = strippedPrefix
    .split('/')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== '.' && s !== '..');

  let cleaned = safeSegments.join('_');

  // Replace filesystem-unsafe characters and control characters with underscores
  cleaned = cleaned
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+/, '')
    .replace(/[._]+$/, '');

  if (!cleaned) {
    return defaultName;
  }

  // Ensure .json extension
  const hasJsonExt = /\.json$/i.test(cleaned);
  let stem = hasJsonExt ? cleaned.slice(0, -5) : cleaned;
  stem = stem.replace(/[._]+$/, '');

  if (!stem) {
    return defaultName;
  }

  if (RESERVED_WINDOWS_FILENAMES.has(stem.toUpperCase())) {
    stem = `backup_${stem}`;
  }

  // Limit stem length so full filename fits comfortably within 255-byte filesystem limits
  if (stem.length > 160) {
    stem = stem.slice(0, 160);
  }

  return `${stem}.json`;
}

/**
 * Produces deterministic canonical JSON serialization (sorted object keys recursively, omitting undefined values).
 * Ensures SHA-256 checksums remain identical regardless of whitespace formatting or property insertion order.
 */
export function canonicalJsonStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    const items = value.map((item) => (item === undefined ? 'null' : canonicalJsonStringify(item)));
    return `[${items.join(',')}]`;
  }

  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  const entries = keys.map((k) => `${JSON.stringify(k)}:${canonicalJsonStringify(obj[k])}`);
  return `{${entries.join(',')}}`;
}

function stripChecksumFields(payload: SpendSenseExportPayload): Omit<SpendSenseExportPayload, 'checksum' | 'checksumAlgorithm'> {
  const { checksum: _checksum, checksumAlgorithm: _alg, ...rest } = payload as SpendSenseExportPayload & Record<string, unknown>;
  return rest;
}

/**
 * Computes a deterministic SHA-256 hex digest over the canonical JSON of a SpendSense backup payload.
 */
export async function computePayloadChecksum(payload: SpendSenseExportPayload): Promise<string> {
  const canonical = canonicalJsonStringify(stripChecksumFields(payload));
  const bytes = new TextEncoder().encode(canonical);
  return await computeSha256(bytes);
}

/**
 * Attaches a SHA-256 verification checksum to a SpendSense backup payload.
 */
export async function attachBackupChecksum(
  payload: SpendSenseExportPayload
): Promise<SpendSenseExportPayload> {
  const checksum = await computePayloadChecksum(payload);
  return {
    ...payload,
    checksumAlgorithm: 'SHA-256',
    checksum,
  };
}

/**
 * Verifies the SHA-256 checksum on a parsed backup payload object.
 * Backwards compatible with legacy backups that lack a checksum unless `requireChecksum` is true.
 */
export async function verifyBackupChecksum(
  rawPayload: unknown,
  options?: { requireChecksum?: boolean }
): Promise<ChecksumVerificationResult> {
  if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
    return {
      hasChecksum: false,
      valid: false,
      reason: 'Payload is not a valid JSON backup object.',
    };
  }

  const payload = rawPayload as Partial<SpendSenseExportPayload>;
  const rawChecksum = typeof payload.checksum === 'string' ? payload.checksum.trim().toLowerCase() : '';

  if (!rawChecksum) {
    if (options?.requireChecksum) {
      return {
        hasChecksum: false,
        valid: false,
        reason: 'Backup file is missing required SHA-256 checksum.',
      };
    }
    return {
      hasChecksum: false,
      valid: true,
    };
  }

  if (payload.checksumAlgorithm && payload.checksumAlgorithm !== 'SHA-256') {
    return {
      hasChecksum: true,
      valid: false,
      expected: rawChecksum,
      reason: `Unsupported checksum algorithm "${payload.checksumAlgorithm}".`,
    };
  }

  if (!/^[0-9a-f]{64}$/.test(rawChecksum)) {
    return {
      hasChecksum: true,
      valid: false,
      algorithm: 'SHA-256',
      expected: rawChecksum,
      reason: 'Malformed SHA-256 checksum in backup file.',
    };
  }

  const actual = await computePayloadChecksum(payload as SpendSenseExportPayload);
  if (actual !== rawChecksum) {
    return {
      hasChecksum: true,
      valid: false,
      algorithm: 'SHA-256',
      expected: rawChecksum,
      actual,
      reason: 'Checksum mismatch: backup file may be corrupted or modified.',
    };
  }

  return {
    hasChecksum: true,
    valid: true,
    algorithm: 'SHA-256',
    expected: rawChecksum,
    actual,
  };
}

/**
 * Generates a lightweight manifest backup payload with a SHA-256 verification checksum.
 */
export async function generateChecksummedManifestPayload(): Promise<SpendSenseExportPayload> {
  const manifest = await generateManifestPayload();
  return await attachBackupChecksum(manifest);
}

/**
 * Generates a backup payload ('manifest' or self-contained 'bundle') with a SHA-256 verification checksum.
 */
export async function generateChecksummedBackupPayload(options?: {
  mode?: 'manifest' | 'bundle';
}): Promise<SpendSenseExportPayload> {
  const payload = await generateBackupPayload(options);
  return await attachBackupChecksum(payload);
}

/**
 * Checks device storage availability and returns structured readiness info for UI warnings (< 200 MB).
 */
export async function checkBackupStorageReadiness(emitToast: boolean = false): Promise<{
  isLow: boolean;
  freeBytes: number | null;
  thresholdBytes: number;
  warningMessage: string;
}> {
  const status = await checkFreeStorage(emitToast);
  return {
    ...status,
    thresholdBytes: LOW_STORAGE_THRESHOLD_BYTES,
    warningMessage: LOW_STORAGE_WARNING_MESSAGE,
  };
}

function getDeviceFolderWebStoreId(safeFileName: string): string {
  return `${DEVICE_FOLDER_WEBSTORE_PREFIX}${safeFileName}`;
}

function getBackupTimestampFromName(fileName: string): number | undefined {
  const match = fileName.match(/(\d{13})/);
  if (match) {
    const num = Number(match[1]);
    if (Number.isFinite(num)) return num;
  }
  return undefined;
}

/**
 * Saves a backup snapshot JSON string to device storage (Native Filesystem or Web IndexedDB).
 * Returns the stored file path identifier.
 */
export async function saveBackupSnapshot(fileName: string, jsonString: string): Promise<string> {
  if (hasPathTraversal(fileName)) {
    throw new Error('Invalid backup filename: directory traversal is not allowed.');
  }
  const safeName = sanitizeBackupFilename(fileName);
  const isNative = Capacitor.isNativePlatform();

  if (isNative) {
    try {
      const relativePath = `backups/${safeName}`;
      await Filesystem.writeFile({
        path: relativePath,
        data: jsonString,
        directory: Directory.Data,
        encoding: Encoding.UTF8,
        recursive: true,
      });
      return relativePath;
    } catch (err) {
      if (isStorageExhaustedError(err)) {
        throw new Error('Storage quota exceeded: insufficient space to save backup snapshot.');
      }
      void logWarn('APP', '[Backups Native] Filesystem save failed, falling back to web store:', { where: 'backupsEngine.saveBackupSnapshot' });
    }
  }

  // Web Browser / Fallback: Persist in IndexedDB
  try {
    const blob = new Blob([jsonString], { type: 'application/json' });
    await saveFileToWebStore({
      id: safeName,
      name: safeName,
      blob,
      mimeType: 'application/json',
      size: blob.size,
      createdAt: Date.now(),
    });

    return `idb://backups/${safeName}`;
  } catch (err) {
    if (isStorageExhaustedError(err)) {
      throw new Error('Storage quota exceeded: insufficient space to save backup snapshot.');
    }
    throw err;
  }
}

/**
 * Reads a backup snapshot JSON string from storage by its recorded file path.
 */
export async function readBackupSnapshot(filePath: string): Promise<string> {
  if (!filePath) {
    throw new Error('Empty backup file path specified.');
  }
  if (hasPathTraversal(filePath)) {
    throw new Error('Invalid backup path: directory traversal is not allowed.');
  }

  // IndexedDB stored snapshot
  if (filePath.startsWith('idb://backups/') || filePath.startsWith('idb://receipts/')) {
    const fileId = filePath.replace(/^idb:\/\/(backups|receipts)\//, '');
    const file = await getFileFromWebStore(fileId);
    if (!file) {
      throw new Error(`Backup snapshot "${fileId}" not found in web storage.`);
    }
    return await file.blob.text();
  }

  // Native Capacitor platform
  if (Capacitor.isNativePlatform()) {
    try {
      const baseName = filePath.startsWith('backups/')
        ? filePath.slice('backups/'.length)
        : filePath;
      const relativePath = `backups/${sanitizeBackupFilename(baseName)}`;
      const result = await Filesystem.readFile({
        path: relativePath,
        directory: Directory.Data,
        encoding: Encoding.UTF8,
      });

      if (typeof result.data === 'string') {
        return result.data;
      } else if (result.data instanceof Blob) {
        return await result.data.text();
      }
    } catch (err) {
      void logWarn('APP', '[Backups Native] Filesystem read error, trying web store fallback:', { where: 'backupsEngine.readBackupSnapshot' });
    }
  }

  // Fallback: check IndexedDB directly using filename
  const cleanId = filePath.split('/').pop() || filePath;
  const webFile = await getFileFromWebStore(cleanId);
  if (webFile) {
    return await webFile.blob.text();
  }

  throw new Error(`Couldn't read backup snapshot from path: ${filePath}`);
}

/**
 * Deletes a physical backup snapshot file from storage.
 */
export async function deleteBackupSnapshot(filePath: string): Promise<boolean> {
  if (!filePath || hasPathTraversal(filePath)) return false;

  // Web IndexedDB delete
  if (filePath.startsWith('idb://')) {
    const fileId = filePath.replace(/^idb:\/\/(backups|receipts)\//, '');
    return await deleteFileFromWebStore(fileId);
  }

  // Native platform delete
  if (Capacitor.isNativePlatform()) {
    try {
      const baseName = filePath.startsWith('backups/')
        ? filePath.slice('backups/'.length)
        : filePath;
      const relativePath = `backups/${sanitizeBackupFilename(baseName)}`;
      await Filesystem.deleteFile({
        path: relativePath,
        directory: Directory.Data,
      });
      return true;
    } catch (err) {
      void logWarn('APP', '[Backups Native] Delete file warning:', { where: 'backupsEngine.deleteBackupSnapshot' });
    }
  }

  // Fallback web store
  try {
    const cleanId = filePath.split('/').pop() || filePath;
    return await deleteFileFromWebStore(cleanId);
  } catch {
    return false;
  }
}

interface StoredSnapshotFile {
  name: string;
  path: string;
  size: number;
  modifiedAt: number;
}

function isMissingPathError(err: unknown): boolean {
  return /not exist|no such file|enoent|not found/i.test(String((err as any)?.message ?? err ?? ''));
}

/**
 * Lists the snapshot files the app keeps for itself. A folder that was never created is an empty
 * list; any other failure throws, so callers never mistake "could not look" for "nothing there".
 */
async function listStoredSnapshotFiles(): Promise<StoredSnapshotFile[]> {
  const files: StoredSnapshotFile[] = [];
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await Filesystem.readdir({ path: 'backups', directory: Directory.Data });
      for (const entry of res.files || []) {
        const name = typeof entry === 'string' ? entry : entry.name;
        if (!name || !name.toLowerCase().endsWith('.json')) continue;
        files.push({
          name,
          path: `backups/${name}`,
          size: typeof entry === 'string' ? 0 : entry.size || 0,
          modifiedAt: typeof entry === 'string' ? 0 : entry.mtime || 0,
        });
      }
    } catch (err) {
      if (!isMissingPathError(err)) throw err;
    }
  }
  // Also used on a phone when a file could not be written to disk
  for (const f of await getAllFilesFromWebStore()) {
    if (!f.id.startsWith('bkp_') || f.id.startsWith(DEVICE_FOLDER_WEBSTORE_PREFIX)) continue;
    files.push({ name: f.id, path: `idb://backups/${f.id}`, size: f.size || 0, modifiedAt: f.createdAt || 0 });
  }
  return files;
}

/** Snapshots written before a schema change are for undoing that change, not for restoring data. */
function isMigrationSnapshotName(nameOrId: string): boolean {
  return nameOrId.startsWith('bkp_premigration_');
}

function snapshotIdFromName(name: string): string {
  return name.replace(/\.json$/i, '');
}

const SHARE_COPY_MAX_AGE_MS = 60 * 60 * 1000;

/** Deletes the temporary copies made for the share sheet once no other app can still be reading them. */
export async function pruneShareCopies(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  const places = [
    { path: 'backups', directory: Directory.Data, isCopy: (n: string) => n.startsWith('share_') },
    { path: 'share_cache', directory: Directory.Cache, isCopy: (n: string) => /\.(json|csv)$/i.test(n) },
  ];
  for (const place of places) {
    try {
      const res = await Filesystem.readdir({ path: place.path, directory: place.directory });
      for (const f of res.files || []) {
        if (!place.isCopy(f.name) || Date.now() - (f.mtime || 0) < SHARE_COPY_MAX_AGE_MS) continue;
        await Filesystem.deleteFile({ path: `${place.path}/${f.name}`, directory: place.directory });
      }
    } catch {
      // The folder may not exist yet
    }
  }
}

/**
 * Collects all SHA-256 hashes referenced across active backup manifests and current database,
 * and garbage collects unreferenced receipt files from the receipt pool.
 */
export async function runReceiptPoolGarbageCollection(): Promise<{ deletedCount: number; freedBytes: number }> {
  // The temporary database knows nothing about the user's receipts, so everything would look unused
  if (isUsingNativeFallback()) return { deletedCount: 0, freedBytes: 0 };

  try {
    const activeReferencedSha256s = new Set<string>();

    // 1. Collect SHA-256 hashes referenced by every snapshot in storage, recorded or not.
    // Any snapshot that is there but cannot be read stops the clean-up: its receipts would be lost.
    for (const file of await listStoredSnapshotFiles()) {
      const payload = JSON.parse(await readBackupSnapshot(file.path));
      for (const ref of Array.isArray(payload.receiptRefs) ? payload.receiptRefs : []) {
        if (ref?.sha256) activeReferencedSha256s.add(ref.sha256);
      }
    }

    // 2. Collect SHA-256 hashes from receipts in the current active database
    const db = await getDb();
    const receiptsRes = await db.query('SELECT * FROM receipts;');
    for (const rcpt of (receiptsRes.values || []) as Receipt[]) {
      if (!rcpt.file_path) continue;
      const bytesInfo = await getActiveReceiptBytes(rcpt.file_path);
      if (bytesInfo) activeReferencedSha256s.add(await computeSha256(bytesInfo.data));
    }

    // 3. Run garbage collection on the receipt pool
    return await garbageCollectReceiptPool(activeReferencedSha256s);
  } catch (err) {
    void logError('APP', err, { where: 'backupsEngine.runReceiptPoolGarbageCollection' });
    return { deletedCount: 0, freedBytes: 0 };
  }
}

function isAutoBackupRecord(b: BackupRecord): boolean {
  return (b.status === 'auto' || b.id.startsWith('bkp_auto_')) && !isMigrationSnapshotName(b.id);
}

/**
 * Prunes older auto-backups beyond the retention limit (MAX_AUTO_BACKUPS = 5).
 * Removes physical snapshots from storage, records from SQLite, and garbage-collects
 * unreferenced receipts from the receipt pool.
 */
export async function pruneOldAutoBackups(): Promise<number> {
  if (isUsingNativeFallback()) return 0;
  try {
    const allBackups = await backupsRepo.getAll();
    const autoBackups = allBackups
      .filter(isAutoBackupRecord)
      .sort((a, b) => b.created_at - a.created_at);

    let prunedCount = 0;

    if (autoBackups.length > MAX_AUTO_BACKUPS) {
      const toPrune = autoBackups.slice(MAX_AUTO_BACKUPS);

      for (const bkp of toPrune) {
        try {
          if (bkp.file_path) {
            await deleteBackupSnapshot(bkp.file_path);
          }
          await backupsRepo.delete(bkp.id);
          prunedCount++;
        } catch (err) {
          void logWarn('APP', `[Backups] Failed to prune auto-backup ${bkp.id}:`, { where: 'backupsEngine.pruneOldAutoBackups' });
        }
      }
    }

    // Verify physical files on native storage to strictly guarantee at most MAX_AUTO_BACKUPS
    if (Capacitor.isNativePlatform()) {
      try {
        const listRes = await Filesystem.readdir({
          path: 'backups',
          directory: Directory.Data,
        });
        const autoFiles = (listRes.files || [])
          .map((f) => (typeof f === 'string' ? f : (f as any).name))
          .filter((name: string) => name && name.startsWith('bkp_auto_') && name.endsWith('.json'))
          .sort(
            (a: string, b: string) =>
              (getBackupTimestampFromName(b) || 0) - (getBackupTimestampFromName(a) || 0)
          );

        if (autoFiles.length > MAX_AUTO_BACKUPS) {
          const filesToDelete = autoFiles.slice(MAX_AUTO_BACKUPS);
          for (const fname of filesToDelete) {
            try {
              await Filesystem.deleteFile({
                path: `backups/${fname}`,
                directory: Directory.Data,
              });
              prunedCount++;
            } catch { /* best effort: old backup file may already be deleted */ }
          }
        }
      } catch {
        // readdir may fail if directory does not exist yet
      }
    }

    if (prunedCount > 0) {
      // Run garbage collection on the receipt pool to reclaim storage
      await runReceiptPoolGarbageCollection();
    }

    return prunedCount;
  } catch (err) {
    void logError('APP', err, { where: 'backupsEngine.pruneOldAutoBackups' });
    return 0;
  }
}

/**
 * W1-18: Auto-backup on app open.
 * Creates an automated checksummed snapshot and applies the 5-snapshot pruning policy.
 * Throttles to run at most once per app session unless force=true.
 */
export async function runAutoBackup(force: boolean = false): Promise<BackupRecord | null> {
  if (hasAutoBackupRunInSession && !force) {
    return null;
  }
  // A backup of the temporary database would push out the real ones
  if (isUsingNativeFallback()) return null;
  void pruneShareCopies();

  if (!force) {
    try {
      const db = await getDb();
      const freqRes = await db.query(
        'SELECT value FROM settings WHERE key = ? LIMIT 1;',
        [AUTO_BACKUP_FREQUENCY_SETTING_KEY]
      );
      const rawFreq = String(freqRes.values?.[0]?.value || 'daily').toLowerCase();
      if (rawFreq === 'off') {
        hasAutoBackupRunInSession = true;
        return null;
      }
      const intervalMs =
        rawFreq === 'weekly' ? 7 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
      const existing = await backupsRepo.getAll();
      const latestAuto = existing.find((b) => isAutoBackupRecord(b) && b.record_count > 0);
      if (latestAuto && Date.now() - latestAuto.created_at < intervalMs) {
        hasAutoBackupRunInSession = true;
        return null;
      }
    } catch {
      // Proceed with backup if reading frequency setting fails
    }
  }

  // Pre-backup storage space verification (<200MB warning)
  await checkFreeStorage(true);

  try {
    hasAutoBackupRunInSession = true;
    const timestamp = Date.now();
    // Creates lightweight checksummed manifest snapshot; active receipts stored deduplicated in receipt pool
    const payload = await generateChecksummedManifestPayload();
    // An empty backup protects nothing and would use up one of the places kept for real ones
    if (countUserRecords(payload.data) === 0) return null;
    const jsonString = JSON.stringify(payload);
    const sizeInBytes = new Blob([jsonString]).size;
    const totalRecords = payload.metadata.totalRecords;

    const fileName = `bkp_auto_${timestamp}.json`;
    const snapshotPath = await saveBackupSnapshot(fileName, jsonString);

    const record = await backupsRepo.recordBackup({
      id: `bkp_auto_${timestamp}`,
      file_path: snapshotPath,
      size: sizeInBytes,
      record_count: totalRecords,
      status: 'auto',
      created_at: timestamp,
    });

    // Enforce 5-snapshot pruning policy & GC pool
    await pruneOldAutoBackups();

    return record;
  } catch (err) {
    void logError('APP', err, { where: 'backupsEngine.runAutoBackup' });
    return null;
  }
}

/**
 * W1-18: Manual Backup.
 * Generates an instant checksummed snapshot on user request and records an entry in the SQLite backups table.
 */
export async function createManualBackup(): Promise<BackupRecord> {
  if (isUsingNativeFallback()) {
    const message = "Your data couldn't be opened, so there is nothing to back up.";
    toast.error(message);
    throw new Error(message);
  }
  // Pre-backup storage space verification (<200MB warning)
  await checkFreeStorage(true);

  try {
    const timestamp = Date.now();
    // Creates lightweight checksummed manifest snapshot; active receipts stored deduplicated in receipt pool
    const payload = await generateChecksummedManifestPayload();
    const jsonString = JSON.stringify(payload);
    const sizeInBytes = new Blob([jsonString]).size;
    const totalRecords = payload.metadata.totalRecords;

    const fileName = `bkp_manual_${timestamp}.json`;
    const snapshotPath = await saveBackupSnapshot(fileName, jsonString);

    const record = await backupsRepo.recordBackup({
      id: `bkp_manual_${timestamp}`,
      file_path: snapshotPath,
      size: sizeInBytes,
      record_count: totalRecords,
      status: 'manual',
      created_at: timestamp,
    });

    toast.success(`Manual backup created (${formatBytes(sizeInBytes)})${unreadableReceiptsNote(payload)}`);

    return record;
  } catch (err: any) {
    let errorMsg = err?.message || "Couldn't create manual backup.";
    if (isStorageExhaustedError(err)) {
      errorMsg = 'Storage quota exceeded. Please free up space on your device or delete older backups.';
    }
    toast.error(`Backup failed: ${errorMsg}`);
    throw err;
  }
}

/**
 * Hydrates a manifest snapshot (converting any deduplicated receiptRefs from local pool
 * into self-contained base64 attachments) and attaches a fresh SHA-256 checksum so the
 * exported file remains portable across app uninstall/reinstall.
 */
export async function preparePortableBackupJson(
  jsonString: string,
  options?: { pretty?: boolean }
): Promise<string> {
  const parsed = JSON.parse(jsonString);
  const checksumResult = await verifyBackupChecksum(parsed);
  if (!checksumResult.valid) {
    throw new Error(checksumResult.reason || 'Backup checksum verification failed.');
  }

  const validation = validateBackupPayload(parsed);
  if (!validation.isValid || !validation.payload) {
    throw new Error(validation.error || 'Invalid backup payload structure.');
  }

  const payload = validation.payload;
  const existingAttachments = Array.isArray(payload.attachments?.receipts)
    ? [...payload.attachments!.receipts]
    : [];
  const attachedIds = new Set(existingAttachments.map((a) => a.id));

  if (Array.isArray(payload.receiptRefs) && payload.receiptRefs.length > 0) {
    for (const ref of payload.receiptRefs) {
      if (attachedIds.has(ref.id)) continue;
      try {
        const ext = inferExtension(ref.mime_type, ref.file_name || ref.file_path);
        const poolEntry = await getReceiptFromPool(ref.sha256, ext);
        if (poolEntry) {
          const base64 = uint8ArrayToBase64(poolEntry.data);
          const mime = ref.mime_type || poolEntry.mimeType || 'image/jpeg';
          const attachment: ExportPayloadReceiptAttachment = {
            id: ref.id,
            expense_id: ref.expense_id,
            file_path: ref.file_path,
            mime_type: mime,
            file_size: poolEntry.data.byteLength,
            data: `data:${mime};base64,${base64}`,
          };
          existingAttachments.push(attachment);
          attachedIds.add(ref.id);
        }
      } catch (err) {
        void logWarn('APP', `[Backups Export] Could not hydrate receipt "${ref.id}" from pool:`, { where: 'backupsEngine.preparePortableBackupJson' });
      }
    }
  }

  const portablePayload: SpendSenseExportPayload = {
    ...payload,
    attachments: {
      receipts: existingAttachments,
    },
  };

  const checksummed = await attachBackupChecksum(portablePayload);
  return options?.pretty ? JSON.stringify(checksummed, null, 2) : JSON.stringify(checksummed);
}

/**
 * Shares a backup `.json` file via the OS Share sheet (`@capacitor/share`), writing a temporary
 * copy in `Directory.Cache/share_cache/` (configured in `file_paths.xml`) on native platforms.
 */
export async function shareBackupToDevice(fileName: string, jsonString: string): Promise<boolean> {
  const safeName = sanitizeBackupFilename(fileName);

  if (Capacitor.isNativePlatform()) {
    await pruneShareCopies();
    const writeRes = await Filesystem.writeFile({
      path: `share_cache/${safeName}`,
      data: jsonString,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
      recursive: true,
    });

    const { Share } = await import('@capacitor/share');
    const canShareRes = await Share.canShare();
    if (!canShareRes.value) {
      throw new Error('System Share sheet is unavailable on this device.');
    }

    await Share.share({
      title: `Sovane Backup (${safeName})`,
      text: 'Sovane JSON backup file',
      files: [writeRes.uri],
      dialogTitle: 'Save or Share Sovane Backup',
    });
    return true;
  }

  // Web fallback: trigger browser download
  await exportToDevice(safeName, jsonString, 'application/json');
  return true;
}

/**
 * Exports a backup snapshot directly to the accessible device folder (`Documents/SovaneBackups/`).
 * On Android 11–15 (API 30–35), writes directly via `Directory.Documents` (which automatically
 * triggers MediaScanner indexing so the file appears in the Android Files app) without needing
 * `WRITE_EXTERNAL_STORAGE`. Generates a self-contained checksummed bundle when `payloadString` is omitted.
 */
export async function exportBackupToDeviceFolder(
  fileName: string = 'test_backup.json',
  payloadString?: string,
  options?: {
    onProgress?: (progress: BackupProgress) => void;
    pretty?: boolean;
    allowShareFallback?: boolean;
  }
): Promise<string> {
  const onProgress = options?.onProgress;
  onProgress?.({
    stage: 'checking_storage',
    percent: 10,
    message: 'Checking space...',
  });

  await checkFreeStorage(true);

  const safeName = sanitizeBackupFilename(fileName);
  const relativePath = `${DEVICE_BACKUP_FOLDER}/${safeName}`;

  let jsonString: string;
  if (payloadString !== undefined) {
    jsonString = payloadString;
  } else {
    onProgress?.({
      stage: 'preparing',
      percent: 35,
      message: 'Packing your data...',
    });
    const bundlePayload = await generateBackupPayload({ mode: 'bundle' });
    onProgress?.({
      stage: 'checksum',
      percent: 55,
      message: 'Checking the file...',
    });
    const checksummed = await attachBackupChecksum(bundlePayload);
    jsonString = options?.pretty ? JSON.stringify(checksummed, null, 2) : JSON.stringify(checksummed);
  }

  onProgress?.({
    stage: 'writing',
    percent: 78,
    message: `Writing ${safeName} to Documents/${DEVICE_BACKUP_FOLDER}/...`,
  });

  if (Capacitor.isNativePlatform()) {
    try {
      const writeResult = await Filesystem.writeFile({
        path: relativePath,
        data: jsonString,
        directory: Directory.Documents,
        encoding: Encoding.UTF8,
        recursive: true,
      });

      onProgress?.({
        stage: 'complete',
        percent: 100,
        message: `Saved to Documents/${relativePath}`,
      });
      return writeResult.uri;
    } catch (err: any) {
      if (isStorageExhaustedError(err)) {
        throw new Error('Storage quota exceeded: insufficient space to save backup to Documents.');
      }

      if (options?.allowShareFallback) {
        try {
          await shareBackupToDevice(safeName, jsonString);
          onProgress?.({
            stage: 'complete',
            percent: 100,
            message: `Shared ${safeName} via system share sheet`,
          });
          return `shared://${safeName}`;
        } catch (shareErr) {
          void logWarn('APP', '[Backups Native] Share fallback also failed:', { where: 'backupsEngine.exportBackupToDeviceFolder' });
        }
      }

      const reason = isScopedStorageAccessError(err)
        ? `Permission or scoped storage blocked writing to Documents/${relativePath}. Use Share Backup or system file picker instead.`
        : err?.message || `Couldn't write backup to Documents/${relativePath}.`;
      throw new Error(reason);
    }
  }

  // Web / Node fallback: persist in webStore (with bkp_ prefix so receipt GC ignores it)
  // and trigger browser download when running inside a DOM.
  try {
    const blob = new Blob([jsonString], { type: 'application/json' });
    await saveFileToWebStore({
      id: getDeviceFolderWebStoreId(safeName),
      name: safeName,
      blob,
      mimeType: 'application/json',
      size: blob.size,
      createdAt: Date.now(),
    });
  } catch (err) {
    if (isStorageExhaustedError(err)) {
      throw new Error('Storage quota exceeded: insufficient space to save device backup.');
    }
    throw err;
  }

  if (typeof document !== 'undefined') {
    await exportToDevice(safeName, jsonString, 'application/json');
  }

  onProgress?.({
    stage: 'complete',
    percent: 100,
    message: `Saved ${safeName} to ${DEVICE_BACKUP_FOLDER}`,
  });

  return relativePath;
}

/**
 * Exports a recorded SQLite backup snapshot as a self-contained, checksummed JSON file
 * into `Documents/SovaneBackups/`.
 */
export async function shareBackupRecord(backup: BackupRecord): Promise<boolean> {
  const rawJson = await readBackupSnapshot(backup.file_path);
  const portableJson = await preparePortableBackupJson(rawJson, { pretty: true });
  const fileName = sanitizeBackupFilename(`sovane_${backup.id}.json`);
  return await shareBackupToDevice(fileName, portableJson);
}

export async function exportBackupRecordToDeviceFolder(
  backup: BackupRecord,
  options?: {
    onProgress?: (progress: BackupProgress) => void;
  }
): Promise<{ uri: string; fileName: string; size: number }> {
  options?.onProgress?.({
    stage: 'preparing',
    percent: 20,
    message: 'Reading backup...',
  });

  const rawJson = await readBackupSnapshot(backup.file_path);
  const portableJson = await preparePortableBackupJson(rawJson, { pretty: true });
  const fileName = sanitizeBackupFilename(`sovane_${backup.id}.json`);
  const size = new Blob([portableJson]).size;

  const uri = await exportBackupToDeviceFolder(fileName, portableJson, {
    onProgress: options?.onProgress,
    allowShareFallback: true,
  });

  return { uri, fileName, size };
}

/**
 * Lists backup `.json` files discoverable in `Documents/SovaneBackups/` (for the current app UID
 * on Android 11–15 scoped storage, or webStore on non-native platforms).
 *
 * Note: On Android 11+ (API 30–35), after an uninstall & reinstall, files created by a previous
 * install UID are hidden from `Directory.Documents` listing by Scoped Storage. Users must use
 * the system file picker (`<input type="file">`) to grant SAF read access to prior-install files.
 */
export async function listDeviceFolderBackups(): Promise<DeviceFolderBackupsListResult> {
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await Filesystem.readdir({
        path: DEVICE_BACKUP_FOLDER,
        directory: Directory.Documents,
      });

      const files: DeviceFolderBackupEntry[] = [];
      for (const entry of res.files || []) {
        const name = typeof entry === 'string' ? entry : entry.name;
        if (!name || !name.toLowerCase().endsWith('.json')) continue;
        const size = typeof entry !== 'string' && typeof entry.size === 'number' ? entry.size : 0;
        const mtime =
          typeof entry !== 'string' && typeof entry.mtime === 'number'
            ? entry.mtime
            : getBackupTimestampFromName(name);
        const uri = typeof entry !== 'string' ? entry.uri : undefined;
        files.push({
          fileName: name,
          relativePath: `${DEVICE_BACKUP_FOLDER}/${name}`,
          uri,
          size,
          modifiedAt: mtime,
          source: 'documents',
        });
      }

      files.sort((a, b) => (b.modifiedAt || 0) - (a.modifiedAt || 0) || b.fileName.localeCompare(a.fileName));
      return {
        accessible: true,
        scopedStorageRestricted: false,
        files,
      };
    } catch (err: any) {
      const msg = String(err?.message || err || '');
      const lower = msg.toLowerCase();
      if (lower.includes('does not exist') || lower.includes('not exist') || lower.includes('enoent')) {
        return {
          accessible: true,
          scopedStorageRestricted: false,
          files: [],
        };
      }
      if (isScopedStorageAccessError(err)) {
        return {
          accessible: false,
          scopedStorageRestricted: true,
          files: [],
          error: msg,
        };
      }
      return {
        accessible: false,
        scopedStorageRestricted: false,
        files: [],
        error: msg || "Couldn't inspect Documents/SovaneBackups folder.",
      };
    }
  }

  // Non-native (Web / Node): return persisted device-folder exports from webStore
  const allWebFiles = await getAllFilesFromWebStore();
  const files: DeviceFolderBackupEntry[] = allWebFiles
    .filter((f) => f.id.startsWith(DEVICE_FOLDER_WEBSTORE_PREFIX))
    .map((f) => {
      const fileName = f.name || f.id.slice(DEVICE_FOLDER_WEBSTORE_PREFIX.length);
      return {
        fileName,
        relativePath: `${DEVICE_BACKUP_FOLDER}/${fileName}`,
        uri: `idb://device-backups/${fileName}`,
        size: f.size || 0,
        modifiedAt: f.createdAt || getBackupTimestampFromName(fileName),
        source: 'webstore' as const,
      };
    })
    .sort((a, b) => (b.modifiedAt || 0) - (a.modifiedAt || 0) || b.fileName.localeCompare(a.fileName));

  return {
    accessible: true,
    scopedStorageRestricted: false,
    files,
  };
}

/**
 * Reads a backup JSON string from accessible device storage (`Documents/SovaneBackups/`),
 * a SAF `content://` URI, or web fallback store.
 */
export async function readBackupFromDeviceFolder(filePathOrName: string): Promise<string> {
  const raw = String(filePathOrName || '').trim();
  if (!raw) {
    throw new Error('Backup filename or path cannot be empty.');
  }
  if (hasPathTraversal(raw)) {
    throw new Error('Invalid backup path: directory traversal is not allowed.');
  }

  if (raw.startsWith('idb://device-backups/')) {
    const fileName = sanitizeBackupFilename(raw.slice('idb://device-backups/'.length));
    const stored = await getFileFromWebStore(getDeviceFolderWebStoreId(fileName));
    if (!stored) {
      throw new Error(`Device backup "${fileName}" not found in web storage.`);
    }
    return await stored.blob.text();
  }

  const folderMarker = `${DEVICE_BACKUP_FOLDER}/`;
  let extractedName = raw;
  if (raw.includes(folderMarker)) {
    extractedName = raw.slice(raw.indexOf(folderMarker) + folderMarker.length);
  }
  const safeName = sanitizeBackupFilename(extractedName);
  const relativePath = `${DEVICE_BACKUP_FOLDER}/${safeName}`;

  if (Capacitor.isNativePlatform()) {
    // 1. Direct SAF content:// URI (returned by document/file pickers)
    if (raw.startsWith('content://')) {
      const res = await Filesystem.readFile({
        path: raw,
        encoding: Encoding.UTF8,
      });
      if (typeof res.data === 'string') return res.data;
      if (res.data instanceof Blob) return await res.data.text();
      throw new Error('Empty content returned from SAF backup URI.');
    }

    // 2. Public Documents/SovaneBackups/<file>
    try {
      const res = await Filesystem.readFile({
        path: relativePath,
        directory: Directory.Documents,
        encoding: Encoding.UTF8,
      });
      if (typeof res.data === 'string') return res.data;
      if (res.data instanceof Blob) return await res.data.text();
    } catch (docErr: any) {
      // 3. If caller supplied a full file:// URI outside SovaneBackups, try reading directly
      if (raw.startsWith('file://')) {
        try {
          const directRes = await Filesystem.readFile({
            path: raw,
            encoding: Encoding.UTF8,
          });
          if (typeof directRes.data === 'string') return directRes.data;
          if (directRes.data instanceof Blob) return await directRes.data.text();
        } catch {
          // fall through to scoped storage error / fallback
        }
      }

      void logWarn('APP', '[Backups Native] Error reading from Directory.Documents:', { where: 'backupsEngine.readBackupFromDeviceFolder' });

      // Check internal snapshot fallback only if it exists there
      try {
        return await readBackupSnapshot(safeName);
      } catch {
        const msg = isScopedStorageAccessError(docErr)
          ? `Android won't let the app open "${relativePath}" directly. Tap Restore from a file and pick it yourself.`
          : `Couldn't open "${relativePath}". If you made it before reinstalling, tap Restore from a file and pick it yourself.`;
        throw new Error(msg);
      }
    }
  }

  // Non-native: check device-folder webStore entry first, then internal backup snapshot fallback
  const deviceStored = await getFileFromWebStore(getDeviceFolderWebStoreId(safeName));
  if (deviceStored) {
    return await deviceStored.blob.text();
  }

  return await readBackupSnapshot(raw);
}

/**
 * Lists all recorded backups from SQLite ordered by creation time descending.
 */
export async function listBackups(): Promise<BackupRecord[]> {
  return await backupsRepo.getAll();
}

/**
 * Parses, validates schema & SHA-256 checksum, atomically merges into SQLite (via `runInTransaction`
 * with automatic rollback on failure), and runs `PRAGMA quick_check` integrity verification.
 */
export async function restoreBackupFromJsonString(
  jsonString: string,
  options?: {
    requireChecksum?: boolean;
    onProgress?: (progress: BackupProgress) => void;
    verifyIntegrity?: boolean;
  }
): Promise<ImportResult> {
  const onProgress = options?.onProgress;

  onProgress?.({
    stage: 'parsing',
    percent: 15,
    message: 'Reading backup...',
  });

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonString);
  } catch {
    throw new Error("Couldn't parse JSON backup: Invalid file format.");
  }

  onProgress?.({
    stage: 'validating',
    percent: 35,
    message: 'Checking the file...',
  });

  const validation = validateBackupPayload(parsed);
  if (!validation.isValid || !validation.payload || !validation.summary) {
    throw new Error(validation.error || 'Invalid backup payload format.');
  }

  const checksumResult = await verifyBackupChecksum(parsed, {
    requireChecksum: options?.requireChecksum,
  });
  if (!checksumResult.valid) {
    throw new Error(checksumResult.reason || 'Backup checksum verification failed.');
  }

  onProgress?.({
    stage: 'restoring',
    percent: 65,
    message: `Restoring ${validation.summary.totalRecords} records into SQLite...`,
  });

  const result = await importDataFromString(jsonString);

  if (options?.verifyIntegrity !== false) {
    onProgress?.({
      stage: 'verifying',
      percent: 90,
      message: 'Almost done...',
    });
    const { checkDatabaseIntegrity } = await import('@/db');
    const integrity = await checkDatabaseIntegrity();
    if (!integrity.ok) {
      throw new Error(`Integrity check failed post-restoration: ${integrity.error}`);
    }
  }

  onProgress?.({
    stage: 'complete',
    percent: 100,
    message: `Restored ${result.summary.totalRecords} ${result.summary.totalRecords === 1 ? 'item' : 'items'}`,
  });

  return result;
}

/**
 * Restores a backup from a user-selected `File` (via `<input type="file">`, Android SAF picker).
 * Works across uninstall/reinstall even when Scoped Storage blocks direct `Directory.Documents` access.
 */
export async function restoreBackupFromPickedFile(
  file: File,
  options?: {
    requireChecksum?: boolean;
    onProgress?: (progress: BackupProgress) => void;
  }
): Promise<ImportResult> {
  if (!file) {
    throw new Error('No backup file selected.');
  }
  const jsonString = await readBackupFileText(file);
  return await restoreBackupFromJsonString(jsonString, options);
}

/**
 * Restores a backup directly from a file path or filename in `Documents/SovaneBackups/`.
 */
export async function restoreBackupFromDeviceFolder(
  filePathOrName: string,
  options?: {
    requireChecksum?: boolean;
    onProgress?: (progress: BackupProgress) => void;
  }
): Promise<ImportResult> {
  options?.onProgress?.({
    stage: 'parsing',
    percent: 5,
    message: 'Reading backup...',
  });
  const jsonString = await readBackupFromDeviceFolder(filePathOrName);
  return await restoreBackupFromJsonString(jsonString, options);
}

/**
 * W1-18: Restores a backup by its ID.
 * Reads the snapshot file, validates schema & SHA-256 checksum, merges records into SQLite,
 * restores receipt image files from the deduplicated pool, and emits event bus notifications.
 */
export async function restoreBackup(
  backupId: string,
  options?: {
    onProgress?: (progress: BackupProgress) => void;
  }
): Promise<ImportResult> {
  const backup = await backupsRepo.getById(backupId);
  if (!backup) {
    const errorMsg = `Backup with ID "${backupId}" does not exist.`;
    toast.error(errorMsg);
    throw new Error(errorMsg);
  }

  try {
    const jsonString = await readBackupSnapshot(backup.file_path);
    return await restoreBackupFromJsonString(jsonString, {
      onProgress: options?.onProgress,
      verifyIntegrity: true,
    });
  } catch (err: any) {
    const errorMsg = err?.message || "Couldn't restore backup snapshot.";
    toast.error(`Restore failed: ${errorMsg}`);
    throw err;
  }
}

/**
 * Deletes a backup from storage and removes its database record.
 * Also triggers garbage collection to clean up receipts that are no longer referenced.
 */
export async function deleteBackup(backupId: string): Promise<boolean> {
  const backup = await backupsRepo.getById(backupId);
  if (!backup) {
    return false;
  }

  try {
    if (backup.file_path) {
      await deleteBackupSnapshot(backup.file_path);
    }
    await backupsRepo.delete(backupId);
    // Garbage-collect receipt pool to free any unreferenced files
    await runReceiptPoolGarbageCollection();
    toast.info('Backup deleted');
    return true;
  } catch (err: any) {
    const errorMsg = err?.message || "Couldn't delete backup.";
    toast.error(errorMsg);
    throw err;
  }
}

/**
 * Erases everything Sovane keeps on this phone and starts over with the default categories.
 */
export async function factoryResetDatabase(): Promise<void> {
  const { eraseEverything } = await import('./eraseEverything');
  await eraseEverything();
}

export interface LatestBackupSnapshotInfo {
  id: string;
  path: string;
  jsonString: string;
  /** When the snapshot was made. */
  createdAt: number;
  /** Things the user entered (default categories and settings are not counted). */
  userRecordCount: number;
}

export interface RecoveryResult {
  success: boolean;
  backupId: string;
  recordCount: number;
  integrityOk: boolean;
  message?: string;
}

/**
 * Reads a snapshot that is safe to restore without asking: valid, holding something the user
 * entered, and with a checksum that matches. Returns null for anything else.
 */
async function inspectRestorableSnapshot(
  jsonString: string
): Promise<{ createdAt: number; userRecordCount: number } | null> {
  try {
    const parsed = JSON.parse(jsonString);
    if (parsed?.metadata?.source === 'pre_migration_auto_backup') return null;
    const validation = validateBackupPayload(parsed);
    if (!validation.isValid || !validation.payload || !validation.summary) return null;
    const userRecordCount = countUserRecords(validation.payload.data);
    if (userRecordCount === 0) return null;
    const checksum = await verifyBackupChecksum(parsed, { requireChecksum: true });
    if (!checksum.valid) return null;
    return { createdAt: validation.summary.exportedAt, userRecordCount };
  } catch {
    return null;
  }
}

/**
 * Finds the most recent backup that can really be restored, looking at the recorded backups, the
 * files in the app's own storage, and the user's Documents folder together, newest first.
 */
export async function findLatestBackupSnapshot(): Promise<LatestBackupSnapshotInfo | null> {
  interface Candidate {
    id: string;
    path: string;
    timestamp: number;
    read: () => Promise<string>;
  }
  const candidates = new Map<string, Candidate>();
  const add = (name: string, path: string, timestamp: number, read: () => Promise<string>) => {
    const id = snapshotIdFromName(name);
    if (isMigrationSnapshotName(id) || candidates.has(path)) return;
    candidates.set(path, { id, path, timestamp: getBackupTimestampFromName(name) || timestamp, read });
  };

  try {
    for (const rec of await backupsRepo.getAll()) {
      if (rec.file_path && !isMigrationSnapshotName(rec.id)) {
        add(rec.id, rec.file_path, rec.created_at, () => readBackupSnapshot(rec.file_path));
      }
    }
  } catch {
    void logWarn('APP', '[Backups] Could not read backups table, using the files only:', { where: 'backupsEngine.findLatestBackupSnapshot' });
  }

  try {
    for (const f of await listStoredSnapshotFiles()) {
      add(f.name, f.path, f.modifiedAt, () => readBackupSnapshot(f.path));
    }
  } catch {
    void logWarn('APP', '[Backups] Could not read the backups folder:', { where: 'backupsEngine.findLatestBackupSnapshot' });
  }

  for (const entry of (await listDeviceFolderBackups()).files) {
    add(entry.fileName, entry.relativePath, entry.modifiedAt || 0, () =>
      readBackupFromDeviceFolder(entry.relativePath)
    );
  }

  const newestFirst = [...candidates.values()].sort((a, b) => b.timestamp - a.timestamp);
  for (const candidate of newestFirst) {
    try {
      const jsonString = await candidate.read();
      const info = await inspectRestorableSnapshot(jsonString);
      if (info) return { id: candidate.id, path: candidate.path, jsonString, ...info };
    } catch {
      // Missing or unreadable: try the next one
    }
  }
  return null;
}

/** Lists snapshots that are on disk but not in the backups table, as after a database reset. */
export async function recordSnapshotsFoundOnDisk(): Promise<void> {
  try {
    const known = new Set((await backupsRepo.getAll()).map((b) => b.id));
    for (const f of await listStoredSnapshotFiles()) {
      const id = snapshotIdFromName(f.name);
      const kind = /^bkp_(auto|manual)_/.exec(id)?.[1];
      if (!kind || known.has(id)) continue;
      try {
        const info = await inspectRestorableSnapshot(await readBackupSnapshot(f.path));
        if (!info) continue;
        await backupsRepo.recordBackup({
          id,
          file_path: f.path,
          size: f.size,
          record_count: info.userRecordCount,
          status: kind,
          created_at: getBackupTimestampFromName(id) || info.createdAt,
        });
      } catch {
        // Unreadable: leave it out of the list
      }
    }
  } catch {
    void logWarn('APP', '[Backups] Could not list earlier backups:', { where: 'backupsEngine.recordSnapshotsFoundOnDisk' });
  }
}

/**
 * Brings the newest usable backup on this phone back. A readable database keeps what it has and
 * gets the backup's items added; only a damaged one is replaced.
 */
export async function restoreNewestBackup(): Promise<void> {
  const { checkDatabaseIntegrity } = await import('@/db');
  if (!(await checkDatabaseIntegrity()).ok) {
    await restoreFromLatestBackup();
    return;
  }
  const latest = await findLatestBackupSnapshot();
  if (!latest) throw new Error('There is no backup on this phone.');
  await restoreBackupFromJsonString(latest.jsonString, { requireChecksum: true });
  await recordSnapshotsFoundOnDisk();
}

/**
 * Recovers database from the latest verified backup snapshot.
 * Validates schema & checksum BEFORE resetting the database connection, then cleanly resets,
 * re-initializes schema, imports records inside an atomic transaction, and verifies integrity.
 */
export async function restoreFromLatestBackup(): Promise<RecoveryResult> {
  const latest = await findLatestBackupSnapshot();
  if (!latest) {
    throw new Error('No verified backup snapshots found on device to restore from.');
  }

  // Validate JSON, schema, and checksum BEFORE wiping/resetting the database connection
  let parsed: unknown;
  try {
    parsed = JSON.parse(latest.jsonString);
  } catch {
    throw new Error('Latest backup snapshot contains invalid JSON.');
  }
  const validation = validateBackupPayload(parsed);
  if (!validation.isValid) {
    throw new Error(validation.error || 'Latest backup snapshot has invalid schema.');
  }
  const checksum = await verifyBackupChecksum(parsed, { requireChecksum: true });
  if (!checksum.valid) {
    throw new Error(checksum.reason || 'Latest backup snapshot failed SHA-256 checksum verification.');
  }

  const { resetDatabaseConnection, initDatabase, checkDatabaseIntegrity } = await import('@/db');
  const isDamaged = !(await checkDatabaseIntegrity()).ok;

  // Safely close connection and wipe corrupted DB file
  // (throws, leaving the snapshots untouched, when the damaged file cannot be removed)
  await resetDatabaseConnection({ keepDamagedCopy: isDamaged });

  // Re-initialize clean SQLite schema
  await initDatabase();

  // Import snapshot data into fresh SQLite database
  const importResult = await importDataFromString(latest.jsonString);

  // Run fast PRAGMA quick_check to verify integrity
  const integrity = await checkDatabaseIntegrity();
  if (!integrity.ok) {
    throw new Error(`Integrity check failed post-restoration: ${integrity.error}`);
  }

  await recordSnapshotsFoundOnDisk();

  toast.success(`Restored ${importResult.summary.totalRecords} items`);

  return {
    success: true,
    backupId: latest.id,
    recordCount: importResult.summary.totalRecords,
    integrityOk: integrity.ok,
    message: `Database successfully restored from ${latest.id}`,
  };
}
