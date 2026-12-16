/**
 * SpendSense v2 - Data Manager Screen
 * 
 * Provides unified interface for:
 * - W1-17 Export & Import Engine (full JSON export with receipts, schema & checksum validation, preview dialog, atomic merge)
 * - W1-18 Automatic & Manual Backups (snapshot triggers, 5-backup pruning policy, backups list, restore action)
 * - Scoped Storage Device Folder (`Documents/SpendSenseBackups/`) export, discovery, and SAF file-picker restore after reinstall
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Download,
  Upload,
  Database,
  RefreshCw,
  FileJson,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  HardDrive,
  CheckCircle,
  Layers,
  Clock,
  ArrowLeft,
  Receipt,
  Tag,
  CreditCard,
  X,
  Target,
  Wallet,
  Trash,
  ArrowsClockwise,
  FileText,
  Share2,
  RotateCcw,
  File,
  Info,
} from '@/ui/icons';
import { Button } from '@/ui/button';
import { Switch } from '@/ui/Switch';
import { ProgressBar } from '@/ui/ProgressBar';
import { Pill } from '@/ui/Pill';
import { useSettings } from '@/core/data/useSettings';
import { toast } from '@/ui/useToast';
import { formatDateTime, formatIndianDate } from '@/core/format/date';
import { formatINR } from '@/core/format/currency';
import { checkFreeStorage } from '@/core/files';
import { cn } from '@/ui/utils';
import {
  exportAllData,
  validateBackupPayload,
  inspectImportPreview,
  formatBytes,
} from './exportImport';
import {
  getLogsSummary,
  exportLogs,
  clearAllLogs,
} from '@/core/logging';
import {
  runAutoBackup,
  createManualBackup,
  listBackups,
  cleanupOrphanReceipts,
  runReceiptPoolGarbageCollection,
  runFullStorageCleanup,
  getStorageAudit,
  checkBackupStorageReadiness,
  exportBackupToDeviceFolder,
  listDeviceFolderBackups,
  readBackupFromDeviceFolder,
  shareBackupToDevice,
  verifyBackupChecksum,
  restoreBackupFromJsonString,
  generateChecksummedBackupPayload,
  DEVICE_BACKUP_FOLDER,
  type StorageAudit,
} from './backupsEngine';
import { BackupsList } from './BackupsList';
import type {
  SpendSenseExportPayload,
  ImportSummary,
  BackupRecord,
  BackupProgress,
  DeviceFolderBackupEntry,
  ChecksumVerificationResult,
} from './types';

export interface DataManagerScreenProps {
  onBack?: () => void;
  className?: string;
}

export const DataManagerScreen: React.FC<DataManagerScreenProps> = ({
  onBack,
  className,
}) => {
  const { getSetting, setSetting } = useSettings();
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [isCreatingManualBackup, setIsCreatingManualBackup] = useState<boolean>(false);
  const [isRunningAutoBackup, setIsRunningAutoBackup] = useState<boolean>(false);
  const [refreshTrigger, setRefreshTrigger] = useState<number>(0);
  const [totalBackupsCount, setTotalBackupsCount] = useState<number>(0);
  const [latestBackup, setLatestBackup] = useState<BackupRecord | null>(null);

  // Storage audit, low-storage guard (<200MB) & cleanup state
  const [storageAudit, setStorageAudit] = useState<StorageAudit | null>(null);
  const [lowStorageInfo, setLowStorageInfo] = useState<{
    isLow: boolean;
    freeBytes: number | null;
    warningMessage: string;
  } | null>(null);
  const [isCleaningOrphans, setIsCleaningOrphans] = useState<boolean>(false);
  const [isPruningPool, setIsPruningPool] = useState<boolean>(false);
  const [isFullCleaning, setIsFullCleaning] = useState<boolean>(false);

  // Scoped storage device folder (`Documents/SpendSenseBackups/`) state
  const [isExportingDeviceFolder, setIsExportingDeviceFolder] = useState<boolean>(false);
  const [isSharingBackup, setIsSharingBackup] = useState<boolean>(false);
  const [operationProgress, setOperationProgress] = useState<BackupProgress | null>(null);
  const [lastDeviceExportPath, setLastDeviceExportPath] = useState<string | null>(null);
  const [deviceBackups, setDeviceBackups] = useState<DeviceFolderBackupEntry[]>([]);
  const [deviceFolderAccessible, setDeviceFolderAccessible] = useState<boolean>(true);
  const [scopedStorageRestricted, setScopedStorageRestricted] = useState<boolean>(false);
  const [isScanningDeviceFolder, setIsScanningDeviceFolder] = useState<boolean>(false);
  const [loadingDeviceFile, setLoadingDeviceFile] = useState<string | null>(null);

  // Receipt compression setting: true if auto-compression active (preserve original == '0')
  const isPreserveOriginal = getSetting('receipt_preserve_original', '0') === '1';

  // Crash & Diagnostic Logs State
  const [logSummary, setLogSummary] = useState<{ totalBytes: number; fileCount: number }>({
    totalBytes: 0,
    fileCount: 0,
  });
  const [isExportingLogs, setIsExportingLogs] = useState<boolean>(false);
  const [isClearingLogs, setIsClearingLogs] = useState<boolean>(false);

  // Import / Restore preview state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [previewRawJson, setPreviewRawJson] = useState<string>('');
  const [previewPayload, setPreviewPayload] = useState<SpendSenseExportPayload | null>(null);
  const [previewSummary, setPreviewSummary] = useState<ImportSummary | null>(null);
  const [previewChecksum, setPreviewChecksum] = useState<ChecksumVerificationResult | null>(null);
  const [previewFileName, setPreviewFileName] = useState<string>('');
  const [isImporting, setIsImporting] = useState<boolean>(false);
  const [importProgress, setImportProgress] = useState<BackupProgress | null>(null);

  const refreshDeviceFolder = useCallback(async () => {
    setIsScanningDeviceFolder(true);
    try {
      const result = await listDeviceFolderBackups();
      setDeviceBackups(result.files);
      setDeviceFolderAccessible(result.accessible);
      setScopedStorageRestricted(result.scopedStorageRestricted);
    } catch (err) {
      console.warn('[DataManagerScreen] Error scanning device folder:', err);
    } finally {
      setIsScanningDeviceFolder(false);
    }
  }, []);

  // Load summary metrics for backups, storage audit, free space warning, and device folder
  const refreshStats = useCallback(async () => {
    try {
      const [records, audit, readiness] = await Promise.all([
        listBackups(),
        getStorageAudit(),
        checkBackupStorageReadiness(false),
      ]);
      setTotalBackupsCount(records.length);
      setLatestBackup(records.length > 0 ? records[0] : null);
      setStorageAudit(audit);
      setLowStorageInfo({
        isLow: readiness.isLow,
        freeBytes: readiness.freeBytes,
        warningMessage: readiness.warningMessage,
      });
    } catch (err) {
      console.error('[DataManagerScreen] Error loading stats:', err);
    }
  }, []);

  const refreshLogsSummary = useCallback(async () => {
    try {
      const summary = await getLogsSummary();
      setLogSummary({ totalBytes: summary.totalBytes, fileCount: summary.fileCount });
    } catch (err) {
      console.warn('[DataManagerScreen] Error loading log summary:', err);
    }
  }, []);

  useEffect(() => {
    refreshStats();
    refreshLogsSummary();
    refreshDeviceFolder();
  }, [refreshStats, refreshLogsSummary, refreshDeviceFolder, refreshTrigger]);

  const openRestorePreviewFromJson = async (text: string, sourceLabel: string) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      toast.error('The selected file is not valid JSON.');
      return;
    }

    const baseValidation = validateBackupPayload(parsed);
    if (!baseValidation.isValid || !baseValidation.payload || !baseValidation.summary) {
      toast.error(baseValidation.error || 'Invalid backup payload.');
      return;
    }

    const checksumResult = await verifyBackupChecksum(parsed);
    if (!checksumResult.valid) {
      toast.error(checksumResult.reason || 'Backup checksum verification failed. File may be corrupted.');
      return;
    }

    const inspected = await inspectImportPreview(baseValidation);
    const finalSummary = inspected.summary || baseValidation.summary;

    setPreviewFileName(sourceLabel);
    setPreviewRawJson(text);
    setPreviewPayload(baseValidation.payload);
    setPreviewSummary(finalSummary);
    setPreviewChecksum(checksumResult);
    setImportProgress(null);
  };

  const handleExportLogs = async () => {
    setIsExportingLogs(true);
    try {
      const res = await exportLogs();
      if (res.success) {
        if (res.method === 'share') {
          toast.success('Logs exported via Share');
        } else {
          toast.success(`Logs exported (${formatBytes(res.totalBytes)})`);
        }
      }
    } catch (err: any) {
      toast.error(`Export failed: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsExportingLogs(false);
    }
  };

  const handleClearLogs = async () => {
    setIsClearingLogs(true);
    try {
      const res = await clearAllLogs();
      toast.success(res.deletedCount > 0 ? `Cleared ${res.deletedCount} log file(s)` : 'Logs cleared');
      await refreshLogsSummary();
    } catch (err: any) {
      toast.error(`Clear failed: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsClearingLogs(false);
    }
  };

  const handleToggleCompression = async (compressEnabled: boolean) => {
    try {
      // If compress is enabled, preserve_original = '0'
      await setSetting('receipt_preserve_original', compressEnabled ? '0' : '1');
      toast.success(
        compressEnabled
          ? 'Receipt compression enabled (1600px max edge, JPEG 80%)'
          : 'Preserve raw original receipts enabled'
      );
    } catch {
      toast.error('Failed to update receipt compression setting');
    }
  };

  const handleCleanOrphans = async () => {
    setIsCleaningOrphans(true);
    try {
      const res = await cleanupOrphanReceipts();
      if (res.cleanedCount > 0) {
        toast.success(
          `Cleaned ${res.cleanedCount} orphan receipt(s), freed ${formatBytes(res.bytesFreed)}`
        );
      } else {
        toast.info('No orphan receipts found. Receipts directory is clean.');
      }
      setRefreshTrigger((prev) => prev + 1);
    } catch (err: any) {
      toast.error(`Cleanup failed: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsCleaningOrphans(false);
    }
  };

  const handlePrunePool = async () => {
    setIsPruningPool(true);
    try {
      const res = await runReceiptPoolGarbageCollection();
      if (res.deletedCount > 0) {
        toast.success(
          `Garbage collected ${res.deletedCount} unused chunk(s), freed ${formatBytes(res.freedBytes)}`
        );
      } else {
        toast.info('Backup receipt pool is fully optimized.');
      }
      setRefreshTrigger((prev) => prev + 1);
    } catch (err: any) {
      toast.error(`Pool pruning failed: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsPruningPool(false);
    }
  };

  const handleFullCleanup = async () => {
    setIsFullCleaning(true);
    try {
      const res = await runFullStorageCleanup();
      const totalCleaned = res.orphanResult.cleanedCount + res.poolResult.deletedCount;
      if (totalCleaned > 0) {
        toast.success(
          `Storage cleanup complete: freed ${formatBytes(res.totalBytesFreed)} across ${totalCleaned} file(s)`
        );
      } else {
        toast.info('All storage directories are already optimal.');
      }
      setRefreshTrigger((prev) => prev + 1);
    } catch (err: any) {
      toast.error(`Storage cleanup failed: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsFullCleaning(false);
    }
  };

  const handleExport = async () => {
    setIsExporting(true);
    setOperationProgress({
      stage: 'checking_storage',
      percent: 15,
      message: 'Checking available device storage...',
    });
    try {
      await checkFreeStorage(true);
      setOperationProgress({
        stage: 'preparing',
        percent: 55,
        message: 'Bundling SQLite records and receipts into JSON...',
      });
      await exportAllData();
      setOperationProgress({
        stage: 'complete',
        percent: 100,
        message: 'Full JSON export completed!',
      });
    } catch (err) {
      console.error('[DataManagerScreen] Export error:', err);
    } finally {
      setIsExporting(false);
      setTimeout(() => setOperationProgress(null), 1800);
    }
  };

  const handleExportToDeviceFolder = async () => {
    setIsExportingDeviceFolder(true);
    setOperationProgress({
      stage: 'checking_storage',
      percent: 5,
      message: 'Starting device folder backup...',
    });
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const filename = `spendsense_backup_${stamp}.json`;
      const savedPath = await exportBackupToDeviceFolder(filename, undefined, {
        pretty: true,
        allowShareFallback: true,
        onProgress: (p) => setOperationProgress(p),
      });
      setLastDeviceExportPath(savedPath);
      toast.success(`Backup saved to Documents/${DEVICE_BACKUP_FOLDER}/${filename}`);
      setRefreshTrigger((prev) => prev + 1);
    } catch (err: any) {
      toast.error(`Device backup failed: ${err?.message || 'Could not write to Documents folder.'}`);
    } finally {
      setIsExportingDeviceFolder(false);
      setTimeout(() => setOperationProgress(null), 2200);
    }
  };

  const handleShareBackup = async () => {
    setIsSharingBackup(true);
    setOperationProgress({
      stage: 'checking_storage',
      percent: 15,
      message: 'Checking storage & preparing shareable backup...',
    });
    try {
      await checkFreeStorage(true);
      const payload = await generateChecksummedBackupPayload({ mode: 'bundle' });
      setOperationProgress({
        stage: 'writing',
        percent: 70,
        message: 'Opening system Share sheet...',
      });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const filename = `spendsense_backup_${stamp}.json`;
      await shareBackupToDevice(filename, JSON.stringify(payload, null, 2));
      setOperationProgress({
        stage: 'complete',
        percent: 100,
        message: 'Backup ready to save or share!',
      });
      toast.success(`Backup prepared for sharing (${filename})`);
    } catch (err: any) {
      toast.error(`Share failed: ${err?.message || 'Could not share backup file.'}`);
    } finally {
      setIsSharingBackup(false);
      setTimeout(() => setOperationProgress(null), 1800);
    }
  };

  const handleSelectDeviceFolderBackup = async (entry: DeviceFolderBackupEntry) => {
    setLoadingDeviceFile(entry.fileName);
    try {
      const jsonText = await readBackupFromDeviceFolder(entry.relativePath);
      await openRestorePreviewFromJson(jsonText, `Documents/${entry.relativePath}`);
    } catch (err: any) {
      toast.error(err?.message || `Could not read ${entry.fileName}. Try Pick Backup File (.json).`);
    } finally {
      setLoadingDeviceFile(null);
    }
  };

  const handleManualBackup = async () => {
    setIsCreatingManualBackup(true);
    try {
      await createManualBackup();
      setRefreshTrigger((prev) => prev + 1);
    } catch (err) {
      console.error('[DataManagerScreen] Manual backup error:', err);
    } finally {
      setIsCreatingManualBackup(false);
    }
  };

  const handleRunAutoBackupNow = async () => {
    setIsRunningAutoBackup(true);
    try {
      const result = await runAutoBackup(true);
      if (result) {
        toast.success(`Auto-backup completed (${formatBytes(result.size)})`);
      } else {
        toast.info('Auto-backup completed.');
      }
      setRefreshTrigger((prev) => prev + 1);
    } catch (err: any) {
      toast.error(`Auto-backup failed: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsRunningAutoBackup(false);
    }
  };

  const handleFileClick = () => {
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = event.target;
    const file = inputEl.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      await openRestorePreviewFromJson(text, file.name);
    } catch (err: any) {
      toast.error(`Failed to read file: ${err?.message || 'Unknown error'}`);
    } finally {
      inputEl.value = '';
    }
  };

  const closePreviewModal = () => {
    if (isImporting) return;
    setPreviewRawJson('');
    setPreviewPayload(null);
    setPreviewSummary(null);
    setPreviewChecksum(null);
    setImportProgress(null);
  };

  const handleConfirmImport = async () => {
    if (!previewPayload || !previewSummary || !previewRawJson) return;

    setIsImporting(true);
    setImportProgress({
      stage: 'validating',
      percent: 10,
      message: 'Verifying checksum and schema before restoring...',
    });
    try {
      const result = await restoreBackupFromJsonString(previewRawJson, {
        onProgress: (p) => setImportProgress(p),
      });
      toast.success(
        `Restored ${result.summary.totalRecords} records and ${result.restoredReceiptsCount} receipt(s)!`
      );
      setPreviewRawJson('');
      setPreviewPayload(null);
      setPreviewSummary(null);
      setPreviewChecksum(null);
      setImportProgress(null);
      setRefreshTrigger((prev) => prev + 1);
    } catch (err: any) {
      toast.error(`Restore failed: ${err?.message || 'Database error during atomic restore.'}`);
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className={cn('min-h-screen bg-background text-foreground pb-12', className)}>
      {/* Hidden system file picker (SAF ACTION_OPEN_DOCUMENT / ACTION_GET_CONTENT on Android) */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={handleFileChange}
        data-testid="backup-file-input"
      />

      {/* Screen Header */}
      <header className="sticky top-0 z-30 bg-background border-b border-border px-4 py-3.5">
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              onClick={onBack}
              className="min-w-[44px] min-h-[44px] p-2 -ml-2 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              aria-label="Go back"
            >
              <ArrowLeft className="w-5 h-5 stroke-[2]" />
            </button>
          )}
          <div>
            <h1 className="text-lg font-bold tracking-tight text-foreground flex items-center gap-2">
              <Database className="w-5 h-5 text-primary stroke-[2]" />
              Data & Backups
            </h1>
            <p className="text-xs text-muted-foreground">
              Export, import, and manage local & device-folder snapshots
            </p>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <div className="px-4 py-5 max-w-2xl mx-auto space-y-6">
        {/* Low Storage (<200 MB) Warning Banner */}
        {lowStorageInfo?.isLow && (
          <div
            data-testid="low-storage-warning-banner"
            role="alert"
            className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-3"
          >
            <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5 stroke-[2]" />
            <div className="space-y-0.5 text-xs">
              <p className="font-semibold text-foreground">
                Low Device Storage
                {lowStorageInfo.freeBytes !== null
                  ? ` (${formatBytes(lowStorageInfo.freeBytes)} free)`
                  : ' (< 200 MB)'}
              </p>
              <p className="text-muted-foreground leading-relaxed">
                {lowStorageInfo.warningMessage}
              </p>
            </div>
          </div>
        )}

        {/* Active Export / Backup Progress Indicator */}
        {operationProgress && (
          <div
            data-testid="backup-operation-progress"
            className="p-3.5 rounded-xl bg-card border border-primary/30 shadow-sm"
          >
            <ProgressBar
              value={operationProgress.percent}
              max={100}
              label={operationProgress.message}
              showValue
              size="sm"
            />
          </div>
        )}

        {/* Overview Stats Cards */}
        <section className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {/* Stat 1: Total Backups */}
          <div className="p-3.5 rounded-xl bg-card border border-border flex flex-col justify-between">
            <span className="text-xs text-muted-foreground font-medium flex items-center gap-1.5">
              <HardDrive className="w-3.5 h-3.5 text-primary stroke-[1.75]" />
              Snapshots
            </span>
            <div className="mt-2 flex items-baseline gap-1">
              <span className="text-2xl font-bold tracking-tight text-foreground">
                {totalBackupsCount}
              </span>
              <span className="text-xs text-muted-foreground">stored</span>
            </div>
          </div>

          {/* Stat 2: Auto Backup Policy */}
          <div className="p-3.5 rounded-xl bg-card border border-border flex flex-col justify-between">
            <span className="text-xs text-muted-foreground font-medium flex items-center gap-1.5">
              <CheckCircle size={20} className="text-primary" />
              Auto-Pruning
            </span>
            <div className="mt-2">
              <span className="text-sm font-semibold text-foreground">Last 5 Kept</span>
            </div>
          </div>

          {/* Stat 3: Quick Action Manual Backup */}
          <div className="col-span-2 sm:col-span-1 p-3.5 rounded-xl bg-card border border-border flex flex-col justify-between gap-2">
            <span className="text-xs text-muted-foreground font-medium flex items-center gap-1.5">
              <Clock size={20} className="text-primary" />
              Snapshot
            </span>
            <Button
              variant="primary"
              size="sm"
              isLoading={isCreatingManualBackup}
              onClick={handleManualBackup}
              className="w-full text-xs h-8 gap-1.5 font-medium"
            >
              <Database className="w-3.5 h-3.5 stroke-[2]" />
              Backup Now
            </Button>
          </div>
        </section>

        {/* Device Folder Backup & Restore After Reinstall (Scoped Storage) */}
        <section
          className="p-4 rounded-xl bg-card border border-border space-y-4 shadow-sm"
          data-testid="device-folder-backup-card"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
                <HardDrive className="w-5 h-5 stroke-[2]" />
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-semibold text-foreground tracking-tight">
                    Device Folder Backup & Restore
                  </h3>
                  <Pill variant="neutral" size="sm" className="text-[12px]">
                    Documents/{DEVICE_BACKUP_FOLDER}
                  </Pill>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Save self-contained backups (with embedded receipts and SHA-256 checksum) to your
                  public <strong className="text-foreground">Documents/{DEVICE_BACKUP_FOLDER}/</strong>{' '}
                  folder so they stay visible in the Files app and survive app uninstalls.
                </p>
              </div>
            </div>
          </div>

          {/* Action Buttons: Save to Documents, Share, Pick Backup File */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <Button
              variant="primary"
              size="md"
              isLoading={isExportingDeviceFolder}
              onClick={handleExportToDeviceFolder}
              className="w-full text-xs font-semibold gap-1.5"
              data-testid="save-device-folder-btn"
            >
              <Download className="w-4 h-4 stroke-[2]" />
              Save to Documents/{DEVICE_BACKUP_FOLDER}
            </Button>

            <Button
              variant="outline"
              size="md"
              isLoading={isSharingBackup}
              onClick={handleShareBackup}
              className="w-full text-xs font-semibold gap-1.5"
              data-testid="share-backup-btn"
            >
              <Share2 className="w-4 h-4 stroke-[2]" />
              Share Backup File (.json)
            </Button>
          </div>

          {lastDeviceExportPath && (
            <div className="p-2.5 rounded-lg bg-primary/5 border border-primary/20 text-xs text-muted-foreground flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-primary shrink-0 stroke-[2]" />
              <span className="truncate">
                Saved in Files app: <strong className="text-foreground">{lastDeviceExportPath}</strong>
              </span>
            </div>
          )}

          {/* Discovered Backups in Documents/SpendSenseBackups (Current Install) */}
          <div className="space-y-2.5 pt-1 border-t border-border">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">
                Detected in Documents/{DEVICE_BACKUP_FOLDER}
              </span>
              <Button
                variant="ghost"
                size="sm"
                isLoading={isScanningDeviceFolder}
                onClick={refreshDeviceFolder}
                className="min-h-[44px] px-3 text-xs gap-1.5 text-muted-foreground"
                data-testid="refresh-device-folder-btn"
              >
                <RefreshCw className="w-3.5 h-3.5 stroke-[1.75]" />
                Scan Folder
              </Button>
            </div>

            {deviceBackups.length > 0 ? (
              <div className="space-y-2">
                {deviceBackups.map((entry) => (
                  <div
                    key={entry.relativePath}
                    className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-muted/40 border border-border"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <File className="w-4 h-4 text-primary shrink-0 stroke-[1.75]" />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-foreground truncate">
                          {entry.fileName}
                        </p>
                        <p className="text-[12px] text-muted-foreground">
                          {entry.size > 0 ? formatBytes(entry.size) : 'JSON backup'}
                          {entry.modifiedAt ? ` • ${formatDateTime(entry.modifiedAt)}` : ''}
                        </p>
                      </div>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      isLoading={loadingDeviceFile === entry.fileName}
                      onClick={() => handleSelectDeviceFolderBackup(entry)}
                      className="min-h-[44px] px-3 text-xs gap-1 shrink-0"
                    >
                      <RotateCcw className="w-3 h-3 stroke-[2]" />
                      Restore
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                {scopedStorageRestricted || !deviceFolderAccessible
                  ? `Direct folder listing is restricted by Android Scoped Storage for files owned by earlier app installs.`
                  : `No current-install backups detected in Documents/${DEVICE_BACKUP_FOLDER}/.`}
              </p>
            )}

            {/* Scoped Storage Post-Reinstall File Picker Guidance + Button */}
            <div className="p-3 rounded-lg bg-muted/30 border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2 min-w-0">
                <Info className="w-4 h-4 text-primary shrink-0 mt-0.5 stroke-[2]" />
                <p className="text-[12px] text-muted-foreground leading-relaxed">
                  <strong className="text-foreground">Restoring after uninstall/reinstall?</strong> On
                  Android 11–15, Scoped Storage isolates files created before reinstalling. Pick your{' '}
                  <code className="text-foreground">.json</code> file from{' '}
                  <strong className="text-foreground">Documents/{DEVICE_BACKUP_FOLDER}</strong> via the
                  system picker to restore reliably.
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleFileClick}
                className="text-xs font-semibold gap-1.5 shrink-0"
                data-testid="pick-backup-file-btn"
              >
                <FileJson className="w-3.5 h-3.5 stroke-[2]" />
                Pick Backup File (.json)
              </Button>
            </div>
          </div>
        </section>

        {/* Storage Footprint & Receipt Compression Manager */}
        <section className="p-4 rounded-xl bg-card border border-border space-y-4 shadow-sm" data-testid="storage-manager-card">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
                <HardDrive className="w-5 h-5 stroke-[2]" />
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-foreground tracking-tight">
                    Storage & Maintenance
                  </h3>
                  <span className="text-[12px] font-medium px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                    100 MB Budget
                  </span>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Monitor SQLite database footprint, compressed receipt images, and prune unreferenced chunks.
                </p>
              </div>
            </div>
          </div>

          {/* Budget Progress Bar */}
          {storageAudit && (
            <div className="space-y-2 pt-1">
              <div className="flex justify-between items-baseline text-xs">
                <span className="text-muted-foreground font-medium">Device Footprint:</span>
                <span className="font-semibold text-foreground">
                  <span className="text-primary font-bold">{formatBytes(storageAudit.totalFootprintBytes)}</span> of 100 MB ({storageAudit.budgetPercent.toFixed(1)}%)
                </span>
              </div>
              <ProgressBar
                value={storageAudit.budgetPercent}
                max={100}
                variant={storageAudit.budgetPercent > 90 ? 'expense' : storageAudit.budgetPercent > 70 ? 'borrow' : 'primary'}
                size="md"
              />

              {/* Sizing Breakdown Grid */}
              <div className="grid grid-cols-3 gap-2 pt-2 text-[12px]">
                <div className="p-2.5 rounded-lg bg-muted/40 border border-border flex flex-col justify-between">
                  <span className="text-muted-foreground font-medium flex items-center gap-1">
                    <Database className="w-3 h-3 text-primary stroke-[1.5]" />
                    SQLite DB
                  </span>
                  <span className="font-semibold text-foreground mt-1">
                    {formatBytes(storageAudit.sqliteDatabaseBytes)}
                  </span>
                </div>

                <div className="p-2.5 rounded-lg bg-muted/40 border border-border flex flex-col justify-between">
                  <span className="text-muted-foreground font-medium flex items-center gap-1">
                    <Receipt className="w-3 h-3 text-primary stroke-[1.5]" />
                    Active Receipts
                  </span>
                  <div className="mt-1 flex items-baseline justify-between">
                    <span className="font-semibold text-foreground">
                      {formatBytes(storageAudit.activeReceiptsBytes)}
                    </span>
                    <span className="text-[12px] text-muted-foreground">
                      {storageAudit.activeReceiptsCount} files
                    </span>
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-muted/40 border border-border flex flex-col justify-between">
                  <span className="text-muted-foreground font-medium flex items-center gap-1">
                    <Layers className="w-3 h-3 text-primary stroke-[1.5]" />
                    Backup Pool
                  </span>
                  <div className="mt-1 flex items-baseline justify-between">
                    <span className="font-semibold text-foreground">
                      {formatBytes(storageAudit.backupSnapshotsBytes + storageAudit.backupPoolBytes)}
                    </span>
                    <span className="text-[12px] text-muted-foreground">
                      {storageAudit.backupSnapshotsCount} snaps
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Receipt Compression Setting Toggle */}
          <div className="p-3 rounded-lg bg-muted/30 border border-border flex items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0 pr-2">
              <span className="text-xs font-semibold text-foreground block">
                Compress Receipts on Save
              </span>
              <p className="text-[12px] text-muted-foreground leading-normal">
                Downscale long edge to &le;1600px at 80% JPEG quality (~250 KB vs ~4 MB). Crisp for OCR.
              </p>
            </div>
            <Switch
              checked={!isPreserveOriginal}
              onChange={handleToggleCompression}
              ariaLabel="Compress Receipts on Save"
            />
          </div>

          {/* Maintenance Actions */}
          <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                isLoading={isCleaningOrphans}
                onClick={handleCleanOrphans}
                className="text-xs min-h-[44px] py-2 gap-1.5 font-medium"
              >
                <Trash className="w-3.5 h-3.5 stroke-[2]" />
                Clean Orphan Files
              </Button>

              <Button
                variant="outline"
                size="sm"
                isLoading={isPruningPool}
                onClick={handlePrunePool}
                className="text-xs min-h-[44px] py-2 gap-1.5 font-medium"
              >
                <RefreshCw className="w-3.5 h-3.5 stroke-[2]" />
                Prune Backup Pool
              </Button>
            </div>

            <Button
              variant="secondary"
              size="sm"
              isLoading={isFullCleaning}
              onClick={handleFullCleanup}
              className="text-xs min-h-[44px] py-2 gap-1.5 font-semibold ml-auto"
            >
              <ArrowsClockwise className="w-3.5 h-3.5 stroke-[2]" />
              Full Cleanup
            </Button>
          </div>
        </section>

        {/* W1-17: Export & Import Actions */}
        <section className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground px-1">
            Data Portability
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {/* Export Card */}
            <div className="p-4 rounded-xl bg-card border border-border space-y-3 flex flex-col justify-between transition-all hover:border-primary/30">
              <div className="space-y-1.5">
                <div className="w-9 h-9 rounded-lg bg-primary/10 text-primary border border-primary/20 flex items-center justify-center">
                  <Download className="w-4 h-4 stroke-[2]" />
                </div>
                <h3 className="text-sm font-semibold text-foreground tracking-tight">
                  Export All Data JSON
                </h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Export all expenses, accounts, categories, lendings, and receipt image attachments
                  into a structured JSON backup.
                </p>
              </div>

              <Button
                variant="outline"
                size="md"
                isLoading={isExporting}
                onClick={handleExport}
                className="w-full text-xs font-semibold gap-1.5 hover:border-primary/50 hover:text-primary"
              >
                <Download className="w-4 h-4 stroke-[2]" />
                Export Data JSON
              </Button>
            </div>

            {/* Import Card */}
            <div className="p-4 rounded-xl bg-card border border-border space-y-3 flex flex-col justify-between transition-all hover:border-primary/30">
              <div className="space-y-1.5">
                <div className="w-9 h-9 rounded-lg bg-secondary text-secondary-foreground border border-border flex items-center justify-center">
                  <Upload className="w-4 h-4 stroke-[2]" />
                </div>
                <h3 className="text-sm font-semibold text-foreground tracking-tight">
                  Import Data JSON
                </h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Restore data from a SpendSense backup file. Includes schema &amp; checksum verification,
                  preview summary, and safe ID deduplication.
                </p>

                {/* Legacy v1 Migration Helper Banner */}
                <div className="mt-2.5 p-2.5 rounded-lg bg-primary/5 border border-primary/20 flex items-start gap-2">
                  <Info size={20} className="text-primary shrink-0 mt-0.5" />
                  <p className="text-[12px] leading-relaxed text-muted-foreground">
                    Supports v1 and v2 backup JSON files.
                  </p>
                </div>
              </div>

              <Button
                variant="secondary"
                size="md"
                onClick={handleFileClick}
                className="w-full text-xs font-semibold gap-1.5"
              >
                <FileJson className="w-4 h-4 stroke-[2]" />
                Select Backup File
              </Button>
            </div>
          </div>
        </section>

        {/* W1-18: Auto-Backup Management */}
        <section className="p-4 rounded-xl bg-card border border-border space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-secondary text-secondary-foreground border border-border flex items-center justify-center shrink-0">
                <RefreshCw className="w-4 h-4 stroke-[2]" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-foreground tracking-tight">
                  Automatic App-Launch Backups
                </h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  SpendSense takes an automated snapshot whenever you open the app. The system
                  strictly retains the 5 most recent snapshots to keep your storage lightweight.
                </p>
                {latestBackup && (
                  <p className="text-[12px] text-muted-foreground pt-1">
                    Latest snapshot: <span className="text-foreground font-medium">{formatDateTime(latestBackup.created_at)}</span> ({formatBytes(latestBackup.size)})
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <Button
              variant="outline"
              size="sm"
              isLoading={isRunningAutoBackup}
              onClick={handleRunAutoBackupNow}
              className="text-xs gap-1.5 font-medium"
            >
              <RefreshCw className="w-3.5 h-3.5 stroke-[2]" />
              Run Auto-Backup Now
            </Button>
          </div>
        </section>

        {/* Saved Snapshots List */}
        <section className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Stored Snapshots ({totalBackupsCount})
            </h2>
          </div>

          <BackupsList
            refreshTrigger={refreshTrigger}
            onRestoreSuccess={() => setRefreshTrigger((prev) => prev + 1)}
            onBackupDeleted={() => setRefreshTrigger((prev) => prev + 1)}
          />
        </section>

        {/* Crash & Diagnostics Logs */}
        <section className="p-4 rounded-xl bg-card border border-border space-y-3.5 shadow-sm" data-testid="crash-logs-card">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5 stroke-[2]" />
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-foreground tracking-tight">
                    Crash & Diagnostic Logs
                  </h3>
                  <span className="text-[12px] font-medium px-2 py-0.5 rounded-full bg-muted text-muted-foreground border border-border">
                    Rolling 500 KB
                  </span>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Rolling error logs (3 files, 500 KB max) with amounts, names, phones, and SMS text redacted.
                </p>
                <div className="pt-1 flex items-center gap-2 text-xs">
                  <span className="text-muted-foreground font-medium">Log Footprint:</span>
                  <span className="font-semibold text-foreground">
                    {logSummary.totalBytes > 0
                      ? `${formatBytes(logSummary.totalBytes)} (${logSummary.fileCount} file${logSummary.fileCount === 1 ? '' : 's'})`
                      : '0 B (System healthy)'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-end gap-2.5">
            <Button
              variant="outline"
              size="sm"
              isLoading={isClearingLogs}
              onClick={handleClearLogs}
              className="w-full sm:w-auto text-xs gap-1.5 font-medium hover:text-destructive hover:border-destructive/30"
              data-testid="clear-logs-btn"
            >
              <Trash className="w-3.5 h-3.5 stroke-[2]" />
              Clear Logs
            </Button>
            <Button
              variant="primary"
              size="sm"
              isLoading={isExportingLogs}
              onClick={handleExportLogs}
              className="w-full sm:w-auto text-xs gap-1.5 font-medium"
              data-testid="export-logs-btn"
            >
              <Share2 className="w-3.5 h-3.5 stroke-[2]" />
              Export Logs
            </Button>
          </div>
        </section>
      </div>

      {/* Import / Restore Preview Modal */}
      {previewPayload && previewSummary && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-black/45"
            onClick={closePreviewModal}
          />

          {/* Modal Card */}
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Restore Backup Preview"
            className="relative z-10 w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl bg-card border border-border p-5 shadow-2xl space-y-4"
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-5 h-5 stroke-[2]" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-foreground tracking-tight">
                    Restore Backup Preview
                  </h3>
                  <p className="text-xs text-muted-foreground truncate max-w-[200px]">
                    {previewFileName}
                  </p>
                </div>
              </div>

              <button
                disabled={isImporting}
                onClick={closePreviewModal}
                className="min-w-[44px] min-h-[44px] p-2 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted shrink-0"
                aria-label="Close preview"
              >
                <X className="w-5 h-5 stroke-[2]" />
              </button>
            </div>

            {/* Metadata Summary Banner */}
            <div className="p-3 rounded-xl bg-muted/50 border border-border space-y-1.5 text-xs" data-testid="import-preview-summary">
              <div className="flex justify-between text-muted-foreground">
                <span>Detected Format:</span>
                <span className="font-medium text-foreground">
                  {previewSummary.detectedFormat === 'v1_legacy' ? 'v1 Legacy Export' : `v${previewSummary.version} Backup`}
                </span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Backup Created:</span>
                <span className="font-medium text-foreground">
                  {formatDateTime(previewSummary.exportedAt)}
                </span>
              </div>
              {previewSummary.dateRange && (
                <div className="flex justify-between text-muted-foreground gap-2">
                  <span>Date Range:</span>
                  <span className="font-medium text-foreground text-right">
                    {formatIndianDate(previewSummary.dateRange.min, 'short')} – {formatIndianDate(previewSummary.dateRange.max, 'short')}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-muted-foreground">
                <span>Total Items Found:</span>
                <span className="font-semibold text-primary">
                  {previewSummary.totalRecords} records
                </span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Duplicates Found (Merged):</span>
                <span className="font-medium text-foreground" data-testid="preview-duplicates-count">
                  {previewSummary.duplicatesCount ?? 0}
                </span>
              </div>
              <div className="flex justify-between items-center text-muted-foreground">
                <span>Integrity Check:</span>
                <Pill
                  variant={previewChecksum?.hasChecksum ? 'success' : 'neutral'}
                  size="sm"
                  className="text-[12px]"
                >
                  {previewChecksum?.hasChecksum
                    ? 'SHA-256 Verified'
                    : 'Legacy Backup (No Checksum)'}
                </Pill>
              </div>
            </div>

            {/* Counts Breakdown Grid */}
            <div className="space-y-1.5">
              <span className="text-[12px] font-semibold uppercase tracking-wider text-muted-foreground">
                Items to be Imported
              </span>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="p-2 rounded-lg bg-card border border-border flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <CreditCard className="w-3.5 h-3.5 stroke-[1.75]" />
                    Expenses
                  </span>
                  <span className="font-semibold text-foreground">
                    {previewSummary.expensesCount}
                  </span>
                </div>

                <div className="p-2 rounded-lg bg-card border border-border flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <Receipt className="w-3.5 h-3.5 stroke-[1.75]" />
                    Receipts
                  </span>
                  <span className="font-semibold text-foreground">
                    {previewSummary.receiptsCount}
                  </span>
                </div>

                <div className="p-2 rounded-lg bg-card border border-border flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <Layers className="w-3.5 h-3.5 stroke-[1.75]" />
                    Lendings
                  </span>
                  <span className="font-semibold text-foreground">
                    {previewSummary.lendingsCount}
                  </span>
                </div>

                <div className="p-2 rounded-lg bg-card border border-border flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <CheckCircle className="w-3.5 h-3.5 stroke-[1.75]" />
                    Payments
                  </span>
                  <span className="font-semibold text-foreground">
                    {previewSummary.paymentsCount}
                  </span>
                </div>

                <div className="p-2 rounded-lg bg-card border border-border flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <ArrowsClockwise className="w-3.5 h-3.5 stroke-[1.75]" />
                    Recurring
                  </span>
                  <span className="font-semibold text-foreground">
                    {previewSummary.recurringCount}
                  </span>
                </div>

                <div className="p-2 rounded-lg bg-card border border-border flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <Target className="w-3.5 h-3.5 stroke-[1.75]" />
                    Goals
                  </span>
                  <span className="font-semibold text-foreground">
                    {previewSummary.goalsCount}
                  </span>
                </div>

                <div className="p-2 rounded-lg bg-card border border-border flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <Tag className="w-3.5 h-3.5 stroke-[1.75]" />
                    Categories
                  </span>
                  <span className="font-semibold text-foreground">
                    {previewSummary.categoriesCount}
                  </span>
                </div>

                <div className="p-2 rounded-lg bg-card border border-border flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <Wallet className="w-3.5 h-3.5 stroke-[1.75]" />
                    Accounts
                  </span>
                  <span className="font-semibold text-foreground">
                    {previewSummary.accountsCount}
                  </span>
                </div>

                <div className="p-2 rounded-lg bg-card border border-border flex items-center justify-between col-span-2">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <Info className="w-3.5 h-3.5 stroke-[1.75]" />
                    Budgets
                  </span>
                  <span className="font-semibold text-foreground">
                    {previewSummary.budgetsCount ?? 0}
                  </span>
                </div>
              </div>
            </div>

            {/* Reconciliation Totals */}
            {previewSummary.reconciliation && (
              <div
                className="p-3 rounded-xl bg-muted/40 border border-border space-y-1.5 text-xs"
                data-testid="import-reconciliation-preview"
              >
                <span className="text-[12px] font-semibold uppercase tracking-wider text-muted-foreground block">
                  Reconciliation Totals
                </span>
                <div className="flex justify-between text-muted-foreground">
                  <span>Expenses Total:</span>
                  <span className="font-semibold font-tabular text-foreground">
                    {formatINR(previewSummary.reconciliation.totalExpensesAmount)}
                  </span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>Lendings Principal:</span>
                  <span className="font-semibold font-tabular text-foreground">
                    {formatINR(previewSummary.reconciliation.totalLendingsPrincipal)}
                  </span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>Payments Recorded:</span>
                  <span className="font-semibold font-tabular text-foreground">
                    {formatINR(previewSummary.reconciliation.totalPaymentsAmount)}
                  </span>
                </div>
              </div>
            )}

            {/* Warnings / Unmappable Fields */}
            {previewSummary.warnings && previewSummary.warnings.length > 0 && (
              <div
                className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs space-y-1"
                data-testid="import-preview-warnings"
              >
                <span className="font-semibold text-foreground block">Import Notices</span>
                {previewSummary.warnings.map((w, idx) => (
                  <p key={idx} className="text-muted-foreground leading-snug break-words">
                    • {w}
                  </p>
                ))}
              </div>
            )}

            {/* Live Restore Progress or Merge Info */}
            {isImporting && importProgress ? (
              <div className="p-3 rounded-xl bg-muted/40 border border-border" data-testid="import-restore-progress">
                <ProgressBar
                  value={importProgress.percent}
                  max={100}
                  label={importProgress.message}
                  showValue
                  size="sm"
                />
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-primary/5 border border-primary/20 text-xs text-muted-foreground flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-primary shrink-0 mt-0.5 stroke-[2]" />
                <p>
                  Records will be safely merged into SQLite inside an atomic transaction with
                  automatic rollback on error. Receipt images will be restored to your local filesystem.
                </p>
              </div>
            )}

            {/* Actions */}
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <Button
                variant="outline"
                size="md"
                disabled={isImporting}
                onClick={closePreviewModal}
              >
                Cancel
              </Button>

              <Button
                variant="primary"
                size="md"
                isLoading={isImporting}
                onClick={handleConfirmImport}
                className="gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4 stroke-[2]" />
                Confirm & Restore
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
