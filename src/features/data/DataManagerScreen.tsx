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
import { getLogsSummary, exportLogs, clearAllLogs, logError, logWarn } from '@/core/logging';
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

  // Error logs State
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
      void logWarn('APP', '[DataManagerScreen] Error scanning device folder:', { where: 'DataManagerScreen.DataManagerScreen' });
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
      void logError('APP', err, { where: 'DataManagerScreen.DataManagerScreen' });
    }
  }, []);

  const refreshLogsSummary = useCallback(async () => {
    try {
      const summary = await getLogsSummary();
      setLogSummary({ totalBytes: summary.totalBytes, fileCount: summary.fileCount });
    } catch (err) {
      void logWarn('APP', '[DataManagerScreen] Error loading log summary:', { where: 'DataManagerScreen.DataManagerScreen' });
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
      toast.error("That file isn't a SpendSense backup.");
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
          toast.success('Error log shared');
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
      toast.success(res.deletedCount > 0 ? `Cleared ${res.deletedCount} ${res.deletedCount === 1 ? 'log file' : 'log files'}` : 'Cleared');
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
      toast.error("Couldn't change that setting");
    }
  };

  const handleCleanOrphans = async () => {
    setIsCleaningOrphans(true);
    try {
      const res = await cleanupOrphanReceipts();
      if (res.cleanedCount > 0) {
        toast.success(
          `Removed ${res.cleanedCount} ${res.cleanedCount === 1 ? 'unused file' : 'unused files'}, freed ${formatBytes(res.bytesFreed)}`
        );
      } else {
        toast.info('Nothing to clean up');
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
          `Trimmed old backups, freed ${formatBytes(res.freedBytes)}`
        );
      } else {
        toast.info('Nothing to trim');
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
          `Freed ${formatBytes(res.totalBytesFreed)}`
        );
      } else {
        toast.info('Already tidy');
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
      message: 'Checking space...',
    });
    try {
      await checkFreeStorage(true);
      setOperationProgress({
        stage: 'preparing',
        percent: 55,
        message: 'Packing your data...',
      });
      await exportAllData();
      setOperationProgress({
        stage: 'complete',
        percent: 100,
        message: 'Exported',
      });
    } catch (err) {
      void logError('APP', err, { where: 'DataManagerScreen.handleExport' });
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
      message: 'Backing up...',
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
      toast.error(`Device backup failed: ${err?.message || "Couldn't write to Documents folder."}`);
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
      message: 'Preparing backup...',
    });
    try {
      await checkFreeStorage(true);
      const payload = await generateChecksummedBackupPayload({ mode: 'bundle' });
      setOperationProgress({
        stage: 'writing',
        percent: 70,
        message: 'Opening share...',
      });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const filename = `spendsense_backup_${stamp}.json`;
      await shareBackupToDevice(filename, JSON.stringify(payload, null, 2));
      setOperationProgress({
        stage: 'complete',
        percent: 100,
        message: 'Backup ready',
      });
      toast.success(`Backup prepared for sharing (${filename})`);
    } catch (err: any) {
      toast.error(`Share failed: ${err?.message || "Couldn't share backup file."}`);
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
      toast.error(err?.message || `Couldn't read ${entry.fileName}. Try Choose backup file.`);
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
      void logError('APP', err, { where: 'DataManagerScreen.handleManualBackup' });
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
        toast.info('Backed up');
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
      message: 'Checking the file...',
    });
    try {
      const result = await restoreBackupFromJsonString(previewRawJson, {
        onProgress: (p) => setImportProgress(p),
      });
      toast.success(
        `Restored ${result.summary.totalRecords} ${result.summary.totalRecords === 1 ? 'item' : 'items'}`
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
    <div className={cn('min-h-screen bg-[var(--bg-base)] text-[var(--text-primary)] pb-12', className)}>
      {/* Hidden system file picker (SAF ACTION_OPEN_DOCUMENT / ACTION_GET_CONTENT on Android) */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={handleFileChange}
        data-testid="backup-file-input"
      />

      {/* Main Content Container */}
      <div className="px-4 py-5 max-w-2xl mx-auto space-y-6">
        {/* Low Storage (<200 MB) Warning Banner */}
        {lowStorageInfo?.isLow && (
          <div
            data-testid="low-storage-warning-banner"
            role="alert"
            className="p-3.5 rounded-[16px] bg-[var(--semantic-warning-subtle)] border border-[var(--semantic-warning-border)] flex items-start gap-3"
          >
            <AlertTriangle className="w-5 h-5 text-[var(--semantic-warning-fg)] shrink-0 mt-0.5 stroke-[2]" />
            <div className="space-y-0.5 type-caption">
              <p className="font-semibold text-[var(--text-primary)]">
                Phone storage is low
                {lowStorageInfo.freeBytes !== null
                  ? ` (${formatBytes(lowStorageInfo.freeBytes)} free)`
                  : ' (< 200 MB)'}
              </p>
              <p className="text-[var(--text-secondary)] leading-relaxed">
                {lowStorageInfo.warningMessage}
              </p>
            </div>
          </div>
        )}

        {/* Active Export / Backup Progress Indicator */}
        {operationProgress && (
          <div
            data-testid="backup-operation-progress"
            className="p-3.5 rounded-[16px] bg-[var(--bg-surface)] border border-[color:color-mix(in_oklab,var(--accent)_30%,transparent)] shadow-sm"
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
          <div className="p-3.5 rounded-[16px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-col justify-between">
            <span className="type-caption text-[var(--text-secondary)] !font-medium flex items-center gap-1.5">
              <HardDrive className="w-3.5 h-3.5 text-[var(--accent)] stroke-[1.75]" />
              Backups
            </span>
            <div className="mt-2 flex items-baseline gap-1">
              <span className="type-large-title !font-bold tracking-tight text-[var(--text-primary)]">
                {totalBackupsCount}
              </span>
              <span className="type-caption text-[var(--text-secondary)]">stored</span>
            </div>
          </div>

          {/* Stat 2: Auto Backup Policy */}
          <div className="p-3.5 rounded-[16px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-col justify-between">
            <span className="type-caption text-[var(--text-secondary)] !font-medium flex items-center gap-1.5">
              <CheckCircle size={20} className="text-[var(--accent)]" />
              Keeps
            </span>
            <div className="mt-2">
              <span className="type-footnote !font-semibold text-[var(--text-primary)]">Last 5</span>
            </div>
          </div>

          {/* Stat 3: Quick Action Manual Backup */}
          <div className="col-span-2 sm:col-span-1 p-3.5 rounded-[16px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-col justify-between gap-2">
            <span className="type-caption text-[var(--text-secondary)] !font-medium flex items-center gap-1.5">
              <Clock size={20} className="text-[var(--accent)]" />
              Backup
            </span>
            <Button
              variant="primary"
              size="sm"
              isLoading={isCreatingManualBackup}
              onClick={handleManualBackup}
              className="w-full type-caption min-h-[44px] gap-1.5 !font-medium"
            >
              <Database className="w-3.5 h-3.5 stroke-[2]" />
              Back up now
            </Button>
          </div>
        </section>

        {/* Backup file After Reinstall (Scoped Storage) */}
        <section
          className="p-4 rounded-[16px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4 shadow-sm"
          data-testid="device-folder-backup-card"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-[color-mix(in_oklab,var(--accent)_10%,transparent)] text-[var(--accent)] border border-[color:color-mix(in_oklab,var(--accent)_20%,transparent)] flex items-center justify-center shrink-0">
                <HardDrive className="w-5 h-5 stroke-[2]" />
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="type-footnote !font-semibold text-[var(--text-primary)] tracking-tight">
                    Backup file
                  </h3>
                </div>
                <p className="type-caption text-[var(--text-secondary)] leading-relaxed">
                  Goes to <strong className="text-[var(--text-primary)]">Documents/{DEVICE_BACKUP_FOLDER}</strong>,
                  so it stays even if you uninstall the app.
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
              className="w-full type-caption !font-semibold gap-1.5"
              data-testid="save-device-folder-btn"
            >
              <Download className="w-4 h-4 stroke-[2]" />
              Save to Files app
            </Button>

            <Button
              variant="outline"
              size="md"
              isLoading={isSharingBackup}
              onClick={handleShareBackup}
              className="w-full type-caption !font-semibold gap-1.5"
              data-testid="share-backup-btn"
            >
              <Share2 className="w-4 h-4 stroke-[2]" />
              Share backup
            </Button>
          </div>

          {lastDeviceExportPath && (
            <div className="p-2.5 rounded-lg bg-[color-mix(in_oklab,var(--accent)_5%,transparent)] border border-[color:color-mix(in_oklab,var(--accent)_20%,transparent)] type-caption text-[var(--text-secondary)] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[var(--accent)] shrink-0 stroke-[2]" />
              <span className="truncate">
                Saved in Files app: <strong className="text-[var(--text-primary)]">{lastDeviceExportPath}</strong>
              </span>
            </div>
          )}

          {/* Discovered Backups in Documents/SpendSenseBackups (Current Install) */}
          <div className="space-y-2.5 pt-1 border-t border-[var(--border-subtle)]">
            <div className="flex items-center justify-between gap-2">
              <span className="type-caption !font-semibold text-[var(--text-primary)]">
                Backups on this phone
              </span>
              <Button
                variant="ghost"
                size="sm"
                isLoading={isScanningDeviceFolder}
                onClick={refreshDeviceFolder}
                className="min-h-[44px] px-3 type-caption gap-1.5 text-[var(--text-secondary)]"
                data-testid="refresh-device-folder-btn"
              >
                <RefreshCw className="w-3.5 h-3.5 stroke-[1.75]" />
                Find backups
              </Button>
            </div>

            {deviceBackups.length > 0 ? (
              <div className="space-y-2">
                {deviceBackups.map((entry) => (
                  <div
                    key={entry.relativePath}
                    className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] border border-[var(--border-subtle)]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <File className="w-4 h-4 text-[var(--accent)] shrink-0 stroke-[1.75]" />
                      <div className="min-w-0">
                        <p className="type-caption !font-medium text-[var(--text-primary)] truncate">
                          {entry.fileName}
                        </p>
                        <p className="type-caption text-[var(--text-secondary)]">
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
                      className="min-h-[44px] px-3 type-caption gap-1 shrink-0"
                    >
                      <RotateCcw className="w-3 h-3 stroke-[2]" />
                      Restore
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="type-caption text-[var(--text-secondary)]">
                {scopedStorageRestricted || !deviceFolderAccessible
                  ? `Android hides backups made before a reinstall. Use Choose backup file below.`
                  : `None found in Documents/${DEVICE_BACKUP_FOLDER} yet.`}
              </p>
            )}

            {/* Scoped Storage Post-Reinstall File Picker Guidance + Button */}
            <div className="p-3 rounded-lg bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2 min-w-0">
                <Info className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5 stroke-[2]" />
                <p className="type-caption text-[var(--text-secondary)] leading-relaxed">
                  <strong className="text-[var(--text-primary)]">Reinstalled the app?</strong> Pick your
                  backup file from{' '}
                  <strong className="text-[var(--text-primary)]">Documents/{DEVICE_BACKUP_FOLDER}</strong> yourself.
                  Android won't let the app see it on its own.
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleFileClick}
                className="type-caption !font-semibold gap-1.5 shrink-0"
                data-testid="pick-backup-file-btn"
              >
                <FileJson className="w-3.5 h-3.5 stroke-[2]" />
                Choose backup file
              </Button>
            </div>
          </div>
        </section>

        {/* Storage Footprint & Receipt Compression Manager */}
        <section className="p-4 rounded-[16px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4 shadow-sm" data-testid="storage-manager-card">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-[color-mix(in_oklab,var(--accent)_10%,transparent)] text-[var(--accent)] border border-[color:color-mix(in_oklab,var(--accent)_20%,transparent)] flex items-center justify-center shrink-0">
                <HardDrive className="w-5 h-5 stroke-[2]" />
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h3 className="type-footnote !font-semibold text-[var(--text-primary)] tracking-tight">
                    Storage
                  </h3>
                  <span className="type-caption !font-medium px-2 py-0.5 rounded-full bg-[color-mix(in_oklab,var(--accent)_10%,transparent)] text-[var(--accent)] border border-[color:color-mix(in_oklab,var(--accent)_20%,transparent)]">
                    100 MB Budget
                  </span>
                </div>
                <p className="type-caption text-[var(--text-secondary)] leading-relaxed">
                  See how much space SpendSense uses and clear out leftovers.
                </p>
              </div>
            </div>
          </div>

          {/* Budget Progress Bar */}
          {storageAudit && (
            <div className="space-y-2 pt-1">
              <div className="flex justify-between items-baseline type-caption">
                <span className="text-[var(--text-secondary)] font-medium">Using</span>
                <span className="font-semibold text-[var(--text-primary)]">
                  <span className="text-[var(--accent)] font-bold">{formatBytes(storageAudit.totalFootprintBytes)}</span> of 100 MB ({storageAudit.budgetPercent.toFixed(1)}%)
                </span>
              </div>
              <ProgressBar
                value={storageAudit.budgetPercent}
                max={100}
                variant={storageAudit.budgetPercent > 90 ? 'expense' : storageAudit.budgetPercent > 70 ? 'borrow' : 'primary'}
                size="md"
              />

              {/* Sizing Breakdown Grid */}
              <div className="grid grid-cols-3 gap-2 pt-2 type-caption">
                <div className="p-2.5 rounded-lg bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] border border-[var(--border-subtle)] flex flex-col justify-between">
                  <span className="text-[var(--text-secondary)] font-medium flex items-center gap-1">
                    <Database className="w-3 h-3 text-[var(--accent)] stroke-[1.5]" />
                    Data
                  </span>
                  <span className="font-semibold text-[var(--text-primary)] mt-1">
                    {formatBytes(storageAudit.sqliteDatabaseBytes)}
                  </span>
                </div>

                <div className="p-2.5 rounded-lg bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] border border-[var(--border-subtle)] flex flex-col justify-between">
                  <span className="text-[var(--text-secondary)] font-medium flex items-center gap-1">
                    <Receipt className="w-3 h-3 text-[var(--accent)] stroke-[1.5]" />
                    Receipts
                  </span>
                  <div className="mt-1 flex items-baseline justify-between">
                    <span className="font-semibold text-[var(--text-primary)]">
                      {formatBytes(storageAudit.activeReceiptsBytes)}
                    </span>
                    <span className="type-caption text-[var(--text-secondary)]">
                      {storageAudit.activeReceiptsCount} files
                    </span>
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] border border-[var(--border-subtle)] flex flex-col justify-between">
                  <span className="text-[var(--text-secondary)] font-medium flex items-center gap-1">
                    <Layers className="w-3 h-3 text-[var(--accent)] stroke-[1.5]" />
                    Backups
                  </span>
                  <div className="mt-1 flex items-baseline justify-between">
                    <span className="font-semibold text-[var(--text-primary)]">
                      {formatBytes(storageAudit.backupSnapshotsBytes + storageAudit.backupPoolBytes)}
                    </span>
                    <span className="type-caption text-[var(--text-secondary)]">
                      {storageAudit.backupSnapshotsCount} backups
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Receipt Compression Setting Toggle */}
          <div className="p-3 rounded-lg bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] border border-[var(--border-subtle)] flex items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0 pr-2">
              <span className="type-caption !font-semibold text-[var(--text-primary)] block">
                Shrink receipt photos
              </span>
              <p className="type-caption text-[var(--text-secondary)] leading-normal">
                Downscale long edge to &le;1600px at 80% JPEG quality (~250 KB vs ~4 MB). Crisp for OCR.
              </p>
            </div>
            <Switch
              checked={!isPreserveOriginal}
              onChange={handleToggleCompression}
              ariaLabel="Shrink receipt photos"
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
                className="type-caption min-h-[44px] py-2 gap-1.5 !font-medium"
              >
                <Trash className="w-3.5 h-3.5 stroke-[2]" />
                Remove unused files
              </Button>

              <Button
                variant="outline"
                size="sm"
                isLoading={isPruningPool}
                onClick={handlePrunePool}
                className="type-caption min-h-[44px] py-2 gap-1.5 !font-medium"
              >
                <RefreshCw className="w-3.5 h-3.5 stroke-[2]" />
                Trim old backups
              </Button>
            </div>

            <Button
              variant="secondary"
              size="sm"
              isLoading={isFullCleaning}
              onClick={handleFullCleanup}
              className="type-caption min-h-[44px] py-2 gap-1.5 !font-semibold ml-auto"
            >
              <ArrowsClockwise className="w-3.5 h-3.5 stroke-[2]" />
              Clean up everything
            </Button>
          </div>
        </section>

        {/* W1-17: Export & Import Actions */}
        <section className="space-y-3">
          <h2 className="type-caption !font-bold text-[var(--text-secondary)] px-1">
            Export and import
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {/* Export Card */}
            <div className="p-4 rounded-[16px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3 flex flex-col justify-between transition-all hover:border-[color:color-mix(in_oklab,var(--accent)_30%,transparent)]">
              <div className="space-y-1.5">
                <div className="w-9 h-9 rounded-lg bg-[color-mix(in_oklab,var(--accent)_10%,transparent)] text-[var(--accent)] border border-[color:color-mix(in_oklab,var(--accent)_20%,transparent)] flex items-center justify-center">
                  <Download className="w-4 h-4 stroke-[2]" />
                </div>
                <h3 className="type-footnote !font-semibold text-[var(--text-primary)] tracking-tight">
                  Export all data
                </h3>
                <p className="type-caption text-[var(--text-secondary)] leading-relaxed">
                  Export all expenses, wallets, categories, loans, and receipt image attachments
                  into a structured JSON backup.
                </p>
              </div>

              <Button
                variant="outline"
                size="md"
                isLoading={isExporting}
                onClick={handleExport}
                className="w-full type-caption !font-semibold gap-1.5 hover:border-[color:color-mix(in_oklab,var(--accent)_50%,transparent)] hover:text-[var(--accent)]"
              >
                <Download className="w-4 h-4 stroke-[2]" />
                Export data
              </Button>
            </div>

            {/* Import Card */}
            <div className="p-4 rounded-[16px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3 flex flex-col justify-between transition-all hover:border-[color:color-mix(in_oklab,var(--accent)_30%,transparent)]">
              <div className="space-y-1.5">
                <div className="w-9 h-9 rounded-lg bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] text-[var(--text-primary)] border border-[var(--border-subtle)] flex items-center justify-center">
                  <Upload className="w-4 h-4 stroke-[2]" />
                </div>
                <h3 className="type-footnote !font-semibold text-[var(--text-primary)] tracking-tight">
                  Import data
                </h3>
                <p className="type-caption text-[var(--text-secondary)] leading-relaxed">
                  Restore data from a SpendSense backup file. Includes schema &amp; checksum verification,
                  preview summary, and safe ID deduplication.
                </p>

                {/* Legacy v1 Migration Helper Banner */}
                <div className="mt-2.5 p-2.5 rounded-lg bg-[color-mix(in_oklab,var(--accent)_5%,transparent)] border border-[color:color-mix(in_oklab,var(--accent)_20%,transparent)] flex items-start gap-2">
                  <Info size={20} className="text-[var(--accent)] shrink-0 mt-0.5" />
                  <p className="type-caption leading-relaxed text-[var(--text-secondary)]">
                    Works with any SpendSense backup file.
                  </p>
                </div>
              </div>

              <Button
                variant="secondary"
                size="md"
                onClick={handleFileClick}
                className="w-full type-caption !font-semibold gap-1.5"
              >
                <FileJson className="w-4 h-4 stroke-[2]" />
                Choose file
              </Button>
            </div>
          </div>
        </section>

        {/* W1-18: Auto-Backup Management */}
        <section className="p-4 rounded-[16px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] text-[var(--text-primary)] border border-[var(--border-subtle)] flex items-center justify-center shrink-0">
                <RefreshCw className="w-4 h-4 stroke-[2]" />
              </div>
              <div className="space-y-1">
                <h3 className="type-footnote !font-semibold text-[var(--text-primary)] tracking-tight">
                  Daily backups
                </h3>
                <p className="type-caption text-[var(--text-secondary)] leading-relaxed">
                  SpendSense takes an automatic backup whenever you open the app and keeps the 5 most recent backups.
                </p>
                {latestBackup && (
                  <p className="type-caption text-[var(--text-secondary)] pt-1">
                    Latest backup: <span className="text-[var(--text-primary)] font-medium">{formatDateTime(latestBackup.created_at)}</span> ({formatBytes(latestBackup.size)})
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
              className="type-caption gap-1.5 !font-medium"
            >
              <RefreshCw className="w-3.5 h-3.5 stroke-[2]" />
              Run automatic backup now
            </Button>
          </div>
        </section>

        {/* Saved Snapshots List */}
        <section className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="type-caption !font-bold text-[var(--text-secondary)]">
              Stored backups ({totalBackupsCount})
            </h2>
          </div>

          <BackupsList
            refreshTrigger={refreshTrigger}
            onRestoreSuccess={() => setRefreshTrigger((prev) => prev + 1)}
            onBackupDeleted={() => setRefreshTrigger((prev) => prev + 1)}
          />
        </section>

        {/* Crash & Diagnostics Logs */}
        <section className="p-4 rounded-[16px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3.5 shadow-sm" data-testid="crash-logs-card">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-[color-mix(in_oklab,var(--accent)_10%,transparent)] text-[var(--accent)] border border-[color:color-mix(in_oklab,var(--accent)_20%,transparent)] flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5 stroke-[2]" />
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h3 className="type-footnote !font-semibold text-[var(--text-primary)] tracking-tight">
                    Error logs
                  </h3>
                  <span className="type-caption !font-medium px-2 py-0.5 rounded-full bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] text-[var(--text-secondary)] border border-[var(--border-subtle)]">
                    Up to 500 KB
                  </span>
                </div>
                <p className="type-caption text-[var(--text-secondary)] leading-relaxed">
                  Rolling error logs (3 files, 500 KB max) with amounts, names, phones, and SMS text redacted.
                </p>
                <div className="pt-1 flex items-center gap-2 type-caption">
                  <span className="text-[var(--text-secondary)] font-medium">Size</span>
                  <span className="font-semibold text-[var(--text-primary)]">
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
              className="w-full sm:w-auto type-caption gap-1.5 !font-medium hover:text-[var(--semantic-expense-fg)] hover:border-[var(--semantic-expense-border)]"
              data-testid="clear-logs-btn"
            >
              <Trash className="w-3.5 h-3.5 stroke-[2]" />
              Clear logs
            </Button>
            <Button
              variant="primary"
              size="sm"
              isLoading={isExportingLogs}
              onClick={handleExportLogs}
              className="w-full sm:w-auto type-caption gap-1.5 !font-medium"
              data-testid="export-logs-btn"
            >
              <Share2 className="w-3.5 h-3.5 stroke-[2]" />
              Export logs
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
            aria-label="Restore this backup?"
            className="relative z-10 w-full max-w-md max-h-[90vh] overflow-y-auto rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 shadow-2xl space-y-4"
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-[16px] bg-[color-mix(in_oklab,var(--accent)_10%,transparent)] text-[var(--accent)] border border-[color:color-mix(in_oklab,var(--accent)_20%,transparent)] flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-5 h-5 stroke-[2]" />
                </div>
                <div className="min-w-0">
                  <h3 className="type-body !font-semibold text-[var(--text-primary)] tracking-tight">
                    Restore this backup?
                  </h3>
                  <p className="type-caption text-[var(--text-secondary)] truncate max-w-[200px]">
                    {previewFileName}
                  </p>
                </div>
              </div>

              <button
                disabled={isImporting}
                onClick={closePreviewModal}
                className="min-w-[44px] min-h-[44px] p-2 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[color-mix(in_oklab,var(--text-primary)_10%,transparent)] shrink-0"
                aria-label="Close preview"
              >
                <X className="w-5 h-5 stroke-[2]" />
              </button>
            </div>

            {/* Metadata Summary Banner */}
            <div className="p-3 rounded-[16px] bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] border border-[var(--border-subtle)] space-y-1.5 type-caption" data-testid="import-preview-summary">
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span>Format</span>
                <span className="font-medium text-[var(--text-primary)]">
                  {previewSummary.detectedFormat === 'v1_legacy' ? 'v1 Legacy Export' : `v${previewSummary.version} Backup`}
                </span>
              </div>
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span>Made on</span>
                <span className="font-medium text-[var(--text-primary)]">
                  {formatDateTime(previewSummary.exportedAt)}
                </span>
              </div>
              {previewSummary.dateRange && (
                <div className="flex justify-between text-[var(--text-secondary)] gap-2">
                  <span>Covers</span>
                  <span className="font-medium text-[var(--text-primary)] text-right">
                    {formatIndianDate(previewSummary.dateRange.min, 'short')} – {formatIndianDate(previewSummary.dateRange.max, 'short')}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span>Items</span>
                <span className="font-semibold text-[var(--accent)]">
                  {previewSummary.totalRecords} records
                </span>
              </div>
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span>Duplicates Found (Merged):</span>
                <span className="font-medium text-[var(--text-primary)]" data-testid="preview-duplicates-count">
                  {previewSummary.duplicatesCount ?? 0}
                </span>
              </div>
              <div className="flex justify-between items-center text-[var(--text-secondary)]">
                <span>File check</span>
                <Pill
                  variant={previewChecksum?.hasChecksum ? 'success' : 'neutral'}
                  size="sm"
                  className="type-caption"
                >
                  {previewChecksum?.hasChecksum
                    ? 'SHA-256 Verified'
                    : 'Legacy Backup (No Checksum)'}
                </Pill>
              </div>
            </div>

            {/* Counts Breakdown Grid */}
            <div className="space-y-1.5">
              <span className="type-caption !font-semibold text-[var(--text-secondary)]">
                What's inside
              </span>
              <div className="grid grid-cols-2 gap-2 type-caption">
                <div className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <CreditCard className="w-3.5 h-3.5 stroke-[1.75]" />
                    Expenses
                  </span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {previewSummary.expensesCount}
                  </span>
                </div>

                <div className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <Receipt className="w-3.5 h-3.5 stroke-[1.75]" />
                    Receipts
                  </span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {previewSummary.receiptsCount}
                  </span>
                </div>

                <div className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <Layers className="w-3.5 h-3.5 stroke-[1.75]" />
                    Loans
                  </span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {previewSummary.lendingsCount}
                  </span>
                </div>

                <div className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <CheckCircle className="w-3.5 h-3.5 stroke-[1.75]" />
                    Payments
                  </span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {previewSummary.paymentsCount}
                  </span>
                </div>

                <div className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <ArrowsClockwise className="w-3.5 h-3.5 stroke-[1.75]" />
                    Recurring
                  </span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {previewSummary.recurringCount}
                  </span>
                </div>

                <div className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <Target className="w-3.5 h-3.5 stroke-[1.75]" />
                    Goals
                  </span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {previewSummary.goalsCount}
                  </span>
                </div>

                <div className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <Tag className="w-3.5 h-3.5 stroke-[1.75]" />
                    Categories
                  </span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {previewSummary.categoriesCount}
                  </span>
                </div>

                <div className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <Wallet className="w-3.5 h-3.5 stroke-[1.75]" />
                    Wallets
                  </span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {previewSummary.accountsCount}
                  </span>
                </div>

                <div className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-between col-span-2">
                  <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <Info className="w-3.5 h-3.5 stroke-[1.75]" />
                    Budgets
                  </span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {previewSummary.budgetsCount ?? 0}
                  </span>
                </div>
              </div>
            </div>

            {/* Totals */}
            {previewSummary.reconciliation && (
              <div
                className="p-3 rounded-[16px] bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] border border-[var(--border-subtle)] space-y-1.5 type-caption"
                data-testid="import-reconciliation-preview"
              >
                <span className="type-caption !font-semibold text-[var(--text-secondary)] block">
                  Totals
                </span>
                <div className="flex justify-between text-[var(--text-secondary)]">
                  <span>Expenses</span>
                  <span className="font-semibold font-tabular text-[var(--text-primary)]">
                    {formatINR(previewSummary.reconciliation.totalExpensesAmount)}
                  </span>
                </div>
                <div className="flex justify-between text-[var(--text-secondary)]">
                  <span>Lent</span>
                  <span className="font-semibold font-tabular text-[var(--text-primary)]">
                    {formatINR(previewSummary.reconciliation.totalLendingsPrincipal)}
                  </span>
                </div>
                <div className="flex justify-between text-[var(--text-secondary)]">
                  <span>Paid back</span>
                  <span className="font-semibold font-tabular text-[var(--text-primary)]">
                    {formatINR(previewSummary.reconciliation.totalPaymentsAmount)}
                  </span>
                </div>
              </div>
            )}

            {/* Warnings / Unmappable Fields */}
            {previewSummary.warnings && previewSummary.warnings.length > 0 && (
              <div
                className="p-3 rounded-[16px] bg-[var(--semantic-warning-subtle)] border border-[var(--semantic-warning-border)] type-caption space-y-1"
                data-testid="import-preview-warnings"
              >
                <span className="font-semibold text-[var(--text-primary)] block">Notes</span>
                {previewSummary.warnings.map((w, idx) => (
                  <p key={idx} className="text-[var(--text-secondary)] leading-snug break-words">
                    • {w}
                  </p>
                ))}
              </div>
            )}

            {/* Live Restore Progress or Merge Info */}
            {isImporting && importProgress ? (
              <div className="p-3 rounded-[16px] bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] border border-[var(--border-subtle)]" data-testid="import-restore-progress">
                <ProgressBar
                  value={importProgress.percent}
                  max={100}
                  label={importProgress.message}
                  showValue
                  size="sm"
                />
              </div>
            ) : (
              <div className="p-3 rounded-[16px] bg-[color-mix(in_oklab,var(--accent)_5%,transparent)] border border-[color:color-mix(in_oklab,var(--accent)_20%,transparent)] type-caption text-[var(--text-secondary)] flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5 stroke-[2]" />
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
                Restore
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
