/**
 * SpendSense v2 - Data Feature Module
 * 
 * Public API for Data Management, Export & Import Engine (W1-17),
 * and Automatic & Manual Backups Management (W1-18).
 */

export { DataManagerScreen } from './DataManagerScreen';
export type { DataManagerScreenProps } from './DataManagerScreen';

export {
  exportAllData,
  importDataFromFile,
  importDataFromString,
  validateBackupPayload,
  generateBackupPayload,
  generateManifestPayload,
  mergeImportData,
  formatBytes,
} from './exportImport';

export {
  runAutoBackup,
  createManualBackup,
  restoreBackup,
  listBackups,
  deleteBackup,
  saveBackupSnapshot,
  readBackupSnapshot,
  deleteBackupSnapshot,
  pruneOldAutoBackups,
  runReceiptPoolGarbageCollection,
  getReceiptPoolStorageSize,
  exportBackupToDeviceFolder,
  readBackupFromDeviceFolder,
  LOW_STORAGE_THRESHOLD_BYTES,
  LOW_STORAGE_WARNING_MESSAGE,
  checkFreeStorage,
  getAvailableStorageBytes,
  cleanupOrphanReceipts,
  garbageCollectBackupPool,
  getStorageAudit,
  runFullStorageCleanup,
  findLatestBackupSnapshot,
  restoreFromLatestBackup,
  STORAGE_BUDGET_BYTES,
  MAX_AUTO_BACKUPS,
} from './backupsEngine';
export type { CleanupOrphansResult, StorageAudit } from './backupsEngine';

export {
  computeSha256,
  saveReceiptToPool,
  getReceiptFromPool,
  deleteReceiptFromPool,
  listReceiptPoolFiles,
  backupActiveReceiptsToPool,
  restoreReceiptFromPool,
  garbageCollectReceiptPool,
  getActiveReceiptBytes,
} from './receiptPool';

export { BackupsList } from './BackupsList';
export type { BackupsListProps } from './BackupsList';

export { runDataEngineSelfTest } from './verifyDataEngine';

export type {
  SpendSenseExportPayload,
  ExportPayloadReceiptAttachment,
  BackupManifestReceiptRef,
  SpendSenseBackupData,
  BackupMetadata,
  ImportSummary,
  ImportValidationResult,
  ImportResult,
  BackupRecord,
} from './types';
