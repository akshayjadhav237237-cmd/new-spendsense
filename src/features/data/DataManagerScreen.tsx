/**
 * SpendSense - Data & backups screen
 *
 * Simple top-level backup, restore, and export controls, saved backups list,
 * and a collapsed More options section for schedule, photo compression, storage,
 * device-folder backups, and error logs.
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Download,
  Upload,
  Database,
  RefreshCw,
  FileJson,
  CheckCircle2,
  AlertTriangle,
  CaretDown,
  CaretRight,
  Trash,
  ArrowsClockwise,
  FileText,
  Share2,
  RotateCcw,
  File,
  X,
} from '@/ui/icons';
import { Button } from '@/ui/button';
import { Switch } from '@/ui/Switch';
import { ProgressBar } from '@/ui/ProgressBar';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { useSettings } from '@/core/data/useSettings';
import { toast } from '@/ui/useToast';
import { formatDateTime, formatIndianDate } from '@/core/format/date';
import { Money } from '@/ui/Money';
import { assertBackupSize } from './backupLimits';
import { hasPro, openPro, usePro } from '../pro/Pro';
import { checkFreeStorage } from '@/core/files';
import { cn } from '@/ui/utils';
import {
  exportAllData,
  exportExpensesCsv,
  validateBackupPayload,
  inspectImportPreview,
  formatBytes,
} from './exportImport';
import { getLogsSummary, exportLogs, clearAllLogs, logError, logWarn } from '@/core/logging';
import {
  AUTO_BACKUP_FREQUENCY_SETTING_KEY,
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
  type AutoBackupFrequency,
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

function formatRelativeBackupTime(timestamp: number | null | undefined): string {
  if (!timestamp || !Number.isFinite(timestamp) || timestamp <= 0) return 'Never';
  const diffMs = Date.now() - timestamp;
  if (diffMs < 60_000) return 'Just now';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return hrs === 1 ? '1 hr ago' : `${hrs} hrs ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return 'Yesterday';
  if (days < 30) return `${days} days ago`;
  return formatIndianDate(timestamp, 'short');
}

export interface DataManagerScreenProps {
  onBack?: () => void;
  className?: string;
}

export const DataManagerScreen: React.FC<DataManagerScreenProps> = ({
  className,
}) => {
  const { getSetting, setSetting } = useSettings();
  const prefersReducedMotion = useReducedMotion();

  const [isExportingJson, setIsExportingJson] = useState<boolean>(false);
  const [isExportingCsv, setIsExportingCsv] = useState<boolean>(false);
  const [isCreatingManualBackup, setIsCreatingManualBackup] = useState<boolean>(false);
  const [isRunningAutoBackup, setIsRunningAutoBackup] = useState<boolean>(false);
  const [isMoreOptionsOpen, setIsMoreOptionsOpen] = useState<boolean>(false);
  const [refreshTrigger, setRefreshTrigger] = useState<number>(0);
  const [latestBackup, setLatestBackup] = useState<BackupRecord | null>(null);

  const [storageAudit, setStorageAudit] = useState<StorageAudit | null>(null);
  const [lowStorageInfo, setLowStorageInfo] = useState<{
    isLow: boolean;
    freeBytes: number | null;
    warningMessage: string;
  } | null>(null);
  const [isCleaningOrphans, setIsCleaningOrphans] = useState<boolean>(false);
  const [isPruningPool, setIsPruningPool] = useState<boolean>(false);
  const [isFullCleaning, setIsFullCleaning] = useState<boolean>(false);

  const [isExportingDeviceFolder, setIsExportingDeviceFolder] = useState<boolean>(false);
  const [isSharingBackup, setIsSharingBackup] = useState<boolean>(false);
  const [operationProgress, setOperationProgress] = useState<BackupProgress | null>(null);
  const [lastDeviceExportPath, setLastDeviceExportPath] = useState<string | null>(null);
  const [deviceBackups, setDeviceBackups] = useState<DeviceFolderBackupEntry[]>([]);
  const [deviceFolderAccessible, setDeviceFolderAccessible] = useState<boolean>(true);
  const [scopedStorageRestricted, setScopedStorageRestricted] = useState<boolean>(false);
  const [isScanningDeviceFolder, setIsScanningDeviceFolder] = useState<boolean>(false);
  const [loadingDeviceFile, setLoadingDeviceFile] = useState<string | null>(null);

  const pro = usePro();
  const isPreserveOriginal = getSetting('receipt_preserve_original', '0') === '1';
  const rawFrequency = (getSetting(AUTO_BACKUP_FREQUENCY_SETTING_KEY, 'daily') || 'daily').toLowerCase();
  const autoBackupFrequency: AutoBackupFrequency =
    rawFrequency === 'off' || rawFrequency === 'weekly' ? rawFrequency : 'daily';

  const [logSummary, setLogSummary] = useState<{ totalBytes: number; fileCount: number }>({
    totalBytes: 0,
    fileCount: 0,
  });
  const [isExportingLogs, setIsExportingLogs] = useState<boolean>(false);
  const [isClearingLogs, setIsClearingLogs] = useState<boolean>(false);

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
    } catch {
      void logWarn('APP', '[DataManagerScreen] Error scanning device folder:', { where: 'DataManagerScreen.refreshDeviceFolder' });
    } finally {
      setIsScanningDeviceFolder(false);
    }
  }, []);

  const refreshStats = useCallback(async () => {
    try {
      const [records, audit, readiness] = await Promise.all([
        listBackups(),
        getStorageAudit(),
        checkBackupStorageReadiness(false),
      ]);
      setLatestBackup(records.length > 0 ? records[0] : null);
      setStorageAudit(audit);
      setLowStorageInfo({
        isLow: readiness.isLow,
        freeBytes: readiness.freeBytes,
        warningMessage: readiness.warningMessage,
      });
    } catch (err) {
      void logError('APP', err, { where: 'DataManagerScreen.refreshStats' });
    }
  }, []);

  const refreshLogsSummary = useCallback(async () => {
    try {
      const summary = await getLogsSummary();
      setLogSummary({ totalBytes: summary.totalBytes, fileCount: summary.fileCount });
    } catch {
      void logWarn('APP', '[DataManagerScreen] Error loading log summary:', { where: 'DataManagerScreen.refreshLogsSummary' });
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
      assertBackupSize(text.length);
      parsed = JSON.parse(text);
    } catch {
      toast.error("That file isn't a SpendSense backup.");
      return;
    }

    const baseValidation = validateBackupPayload(parsed);
    if (!baseValidation.isValid || !baseValidation.payload || !baseValidation.summary) {
      toast.error("That file isn't a valid SpendSense backup.");
      return;
    }

    const checksumResult = await verifyBackupChecksum(parsed);
    if (!checksumResult.valid) {
      toast.error("This backup file couldn't be verified. It may be damaged.");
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

  const handleExportJson = async () => {
    if (isExportingJson) return;
    setIsExportingJson(true);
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
        message: 'Preparing JSON backup...',
      });
      await exportAllData();
      setOperationProgress({
        stage: 'complete',
        percent: 100,
        message: 'Exported',
      });
    } catch (err) {
      void logError('APP', err, { where: 'DataManagerScreen.handleExportJson' });
    } finally {
      setIsExportingJson(false);
      setTimeout(() => setOperationProgress(null), 1800);
    }
  };

  const handleExportCsv = async () => {
    if (isExportingCsv) return;
    setIsExportingCsv(true);
    try {
      await exportExpensesCsv();
    } catch (err) {
      void logError('APP', err, { where: 'DataManagerScreen.handleExportCsv' });
      toast.error("Couldn't export CSV file.");
    } finally {
      setIsExportingCsv(false);
    }
  };

  const handleFrequencyChange = async (next: AutoBackupFrequency) => {
    try {
      await setSetting(AUTO_BACKUP_FREQUENCY_SETTING_KEY, next);
    } catch {
      toast.error("Couldn't update automatic backup schedule.");
    }
  };

  const handleRunAutoBackupNow = async () => {
    setIsRunningAutoBackup(true);
    try {
      const result = await runAutoBackup(true);
      if (result) {
        toast.success(`Backup saved (${formatBytes(result.size)})`);
      } else {
        toast.info('Backed up');
      }
      setRefreshTrigger((prev) => prev + 1);
    } catch {
      toast.error("Couldn't run automatic backup.");
    } finally {
      setIsRunningAutoBackup(false);
    }
  };

  const handleToggleCompression = async (compressEnabled: boolean) => {
    try {
      await setSetting('receipt_preserve_original', compressEnabled ? '0' : '1');
      toast.success(
        compressEnabled
          ? 'Receipt photo compression turned on'
          : 'Keeping original receipt photos'
      );
    } catch {
      toast.error("Couldn't change that setting.");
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
    } catch {
      toast.error("Couldn't clean up unused files.");
    } finally {
      setIsCleaningOrphans(false);
    }
  };

  const handlePrunePool = async () => {
    setIsPruningPool(true);
    try {
      const res = await runReceiptPoolGarbageCollection();
      if (res.deletedCount > 0) {
        toast.success(`Trimmed old backups, freed ${formatBytes(res.freedBytes)}`);
      } else {
        toast.info('Nothing to trim');
      }
      setRefreshTrigger((prev) => prev + 1);
    } catch {
      toast.error("Couldn't trim old backups.");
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
        toast.success(`Freed ${formatBytes(res.totalBytesFreed)}`);
      } else {
        toast.info('Already tidy');
      }
      setRefreshTrigger((prev) => prev + 1);
    } catch {
      toast.error("Couldn't clean up storage.");
    } finally {
      setIsFullCleaning(false);
    }
  };

  const handleExportToDeviceFolder = async () => {
    setIsExportingDeviceFolder(true);
    setOperationProgress({
      stage: 'checking_storage',
      percent: 5,
      message: 'Saving backup...',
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
      toast.success(`Saved to Documents/${DEVICE_BACKUP_FOLDER}/${filename}`);
      setRefreshTrigger((prev) => prev + 1);
    } catch {
      toast.error("Couldn't save to Files app.");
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
        message: 'Opening share sheet...',
      });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const filename = `spendsense_backup_${stamp}.json`;
      await shareBackupToDevice(filename, JSON.stringify(payload, null, 2));
      setOperationProgress({
        stage: 'complete',
        percent: 100,
        message: 'Backup ready',
      });
    } catch {
      toast.error("Couldn't share backup.");
    } finally {
      setIsSharingBackup(false);
      setTimeout(() => setOperationProgress(null), 1800);
    }
  };

  const handleSelectDeviceFolderBackup = async (entry: DeviceFolderBackupEntry) => {
    setLoadingDeviceFile(entry.fileName);
    try {
      const jsonText = await readBackupFromDeviceFolder(entry.relativePath);
      await openRestorePreviewFromJson(jsonText, entry.fileName);
    } catch {
      toast.error(`Couldn't read ${entry.fileName}. Try Restore from a file instead.`);
    } finally {
      setLoadingDeviceFile(null);
    }
  };

  const handleExportLogs = async () => {
    setIsExportingLogs(true);
    try {
      const res = await exportLogs();
      if (res.success) {
        toast.success(res.method === 'share' ? 'Error log shared' : `Logs exported (${formatBytes(res.totalBytes)})`);
      }
    } catch {
      toast.error("Couldn't export logs.");
    } finally {
      setIsExportingLogs(false);
    }
  };

  const handleClearLogs = async () => {
    setIsClearingLogs(true);
    try {
      const res = await clearAllLogs();
      toast.success(
        res.deletedCount > 0
          ? `Cleared ${res.deletedCount} ${res.deletedCount === 1 ? 'log file' : 'log files'}`
          : 'Cleared'
      );
      await refreshLogsSummary();
    } catch {
      toast.error("Couldn't clear logs.");
    } finally {
      setIsClearingLogs(false);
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
      assertBackupSize(file.size);
      const text = await file.text();
      await openRestorePreviewFromJson(text, file.name);
    } catch {
      toast.error("Couldn't read that file.");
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
    } catch {
      toast.error("Couldn't restore this backup.");
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className={cn('text-[var(--text-primary)] pb-8', className)}>
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={handleFileChange}
        data-testid="backup-file-input"
      />

      <div className="px-4 py-4 max-w-2xl mx-auto space-y-5">
        {lowStorageInfo?.isLow && (
          <div
            data-testid="low-storage-warning-banner"
            role="alert"
            className="p-3.5 rounded-[16px] bg-[var(--semantic-warning-subtle)] border border-[var(--semantic-warning-border)] flex items-start gap-3"
          >
            <AlertTriangle className="w-5 h-5 text-[var(--semantic-warning-fg)] shrink-0 mt-0.5" />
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

        {operationProgress && (
          <div
            data-testid="backup-operation-progress"
            className="p-3.5 rounded-[16px] glass-flat"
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

        {/* Top: Back up now + Last backup */}
        <section className="space-y-2.5">
          <Button
            variant="primary"
            size="lg"
            leftIcon={<Database className="w-4 h-4" />}
            isLoading={isCreatingManualBackup}
            onClick={handleManualBackup}
            className="w-full min-h-[48px]"
          >
            Back up now
          </Button>
          <p className="type-footnote text-[var(--text-secondary)] text-center">
            Last backup: {formatRelativeBackupTime(latestBackup?.created_at)}
          </p>
        </section>

        {/* Restore and Export rows */}
        <section className="glass-flat rounded-[24px] overflow-hidden divide-y divide-[var(--border-subtle)]">
          <button
            type="button"
            onClick={handleFileClick}
            data-testid="pick-backup-file-btn"
            className="w-full px-4 min-h-[56px] flex items-center justify-between gap-3 text-left transition-colors hover:bg-[color-mix(in_oklab,var(--text-primary)_3%,transparent)] active:bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-full bg-[var(--accent-subtle)] text-[var(--accent)] flex items-center justify-center shrink-0">
                <Upload className="w-4 h-4" />
              </span>
              <span className="type-subhead font-medium text-[var(--text-primary)] truncate">
                Restore from a file
              </span>
            </span>
            <CaretRight className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" weight="bold" />
          </button>

          <button
            type="button"
            onClick={handleExportJson}
            disabled={isExportingJson}
            className="w-full px-4 min-h-[56px] flex items-center justify-between gap-3 text-left transition-colors hover:bg-[color-mix(in_oklab,var(--text-primary)_3%,transparent)] active:bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <span className="flex items-center gap-3 min-w-0 py-2">
              <span className="w-9 h-9 rounded-full bg-[var(--accent-subtle)] text-[var(--accent)] flex items-center justify-center shrink-0">
                <FileJson className="w-4 h-4" />
              </span>
              <span className="min-w-0">
                <span className="block type-subhead font-medium text-[var(--text-primary)] truncate">
                  {isExportingJson ? 'Exporting JSON...' : 'Export JSON'}
                </span>
                <span className="block type-caption text-[var(--text-secondary)]">
                  All data and receipts
                </span>
              </span>
            </span>
            <CaretRight className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" weight="bold" />
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={isExportingCsv}
            className="w-full px-4 min-h-[56px] flex items-center justify-between gap-3 text-left transition-colors hover:bg-[color-mix(in_oklab,var(--text-primary)_3%,transparent)] active:bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <span className="flex items-center gap-3 min-w-0 py-2">
              <span className="w-9 h-9 rounded-full bg-[var(--accent-subtle)] text-[var(--accent)] flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4" />
              </span>
              <span className="min-w-0">
                <span className="block type-subhead font-medium text-[var(--text-primary)] truncate">
                  {isExportingCsv ? 'Exporting CSV...' : 'Export CSV'}
                </span>
                <span className="block type-caption text-[var(--text-secondary)]">
                  Expenses spreadsheet
                </span>
              </span>
            </span>
            <CaretRight className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" weight="bold" />
          </button>
        </section>

        {/* Backups list */}
        <section className="space-y-2">
          <h2 className="type-caption font-semibold text-[var(--text-tertiary)] px-3">
            Backups
          </h2>
          <BackupsList
            refreshTrigger={refreshTrigger}
            onRestoreSuccess={() => setRefreshTrigger((prev) => prev + 1)}
            onBackupDeleted={() => setRefreshTrigger((prev) => prev + 1)}
          />
        </section>

        {/* Collapsed More options */}
        <section className="glass-flat rounded-[24px] overflow-hidden">
          <button
            type="button"
            aria-expanded={isMoreOptionsOpen}
            aria-controls="backups-more-options"
            onClick={() => setIsMoreOptionsOpen((open) => !open)}
            className="w-full px-4 min-h-[52px] flex items-center justify-between gap-3 transition-colors hover:bg-[color-mix(in_oklab,var(--text-primary)_3%,transparent)] active:bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <span className="type-subhead font-medium text-[var(--text-primary)]">
              More options
            </span>
            <CaretDown
              className={cn(
                'w-4 h-4 text-[var(--text-tertiary)] shrink-0',
                !prefersReducedMotion && 'transition-transform duration-200',
                isMoreOptionsOpen && 'rotate-180'
              )}
              weight="bold"
              aria-hidden="true"
            />
          </button>

          <AnimatePresence initial={false}>
            {isMoreOptionsOpen && (
              <motion.div
                key="more-options-panel"
                id="backups-more-options"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: prefersReducedMotion ? 0.12 : 0.18 }}
                className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]"
              >
                {/* Automatic backup frequency */}
                <div className="p-4 space-y-3">
                  <div className="space-y-0.5">
                    <h3 className="type-subhead font-medium text-[var(--text-primary)]">
                      Automatic backups
                    </h3>
                    <p className="type-caption text-[var(--text-secondary)]">
                      {pro ? 'Keeps your last 5 automatic backups on app launch.' : 'Automatic backups are paused until Pro is active. Your saved schedule is kept.'}
                    </p>
                  </div>
                  <SegmentedControl
                    options={[
                      { value: 'off', label: 'Off' },
                      { value: 'daily', label: 'Daily' },
                      { value: 'weekly', label: 'Weekly' },
                    ]}
                    value={pro ? autoBackupFrequency : 'off'}
                    onChange={(val) => {
                      if (val !== 'off' && !hasPro()) { openPro(); return; }
                      void handleFrequencyChange(val as AutoBackupFrequency);
                    }}
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                    isLoading={isRunningAutoBackup}
                    onClick={() => hasPro() ? void handleRunAutoBackupNow() : openPro()}
                    className="min-h-[44px] w-full"
                  >
                    Run automatic backup now
                  </Button>
                </div>

                {/* Receipt photo compression */}
                <div className="p-4 flex items-center justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <span className="type-subhead font-medium text-[var(--text-primary)] block">
                      Shrink receipt photos
                    </span>
                    <p className="type-caption text-[var(--text-secondary)] leading-normal">
                      Saves space by resizing large photos while keeping text clear.
                    </p>
                  </div>
                  <Switch
                    checked={!isPreserveOriginal}
                    onChange={handleToggleCompression}
                    ariaLabel="Shrink receipt photos"
                  />
                </div>

                {/* Storage used */}
                <div className="p-4 space-y-3" data-testid="storage-manager-card">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="type-subhead font-medium text-[var(--text-primary)]">
                      Storage used
                    </h3>
                    <span className="type-caption text-[var(--text-secondary)]">
                      100 MB limit
                    </span>
                  </div>

                  {storageAudit && (
                    <div className="space-y-2.5">
                      <div className="flex justify-between items-baseline type-caption">
                        <span className="text-[var(--text-secondary)]">Using</span>
                        <span className="font-semibold text-[var(--text-primary)] font-tabular">
                          {formatBytes(storageAudit.totalFootprintBytes)} of 100 MB ({storageAudit.budgetPercent.toFixed(1)}%)
                        </span>
                      </div>
                      <ProgressBar
                        value={storageAudit.budgetPercent}
                        max={100}
                        variant={storageAudit.budgetPercent > 90 ? 'expense' : storageAudit.budgetPercent > 70 ? 'borrow' : 'primary'}
                        size="md"
                      />

                      <div className="grid grid-cols-3 gap-2 pt-1 type-caption">
                        <div className="p-2.5 rounded-lg bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] border border-[var(--border-subtle)] flex flex-col justify-between">
                          <span className="text-[var(--text-secondary)]">Data</span>
                          <span className="font-semibold text-[var(--text-primary)] font-tabular mt-1">
                            {formatBytes(storageAudit.sqliteDatabaseBytes)}
                          </span>
                        </div>

                        <div className="p-2.5 rounded-lg bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] border border-[var(--border-subtle)] flex flex-col justify-between">
                          <span className="text-[var(--text-secondary)]">Receipts</span>
                          <span className="font-semibold text-[var(--text-primary)] font-tabular mt-1">
                            {formatBytes(storageAudit.activeReceiptsBytes)}
                          </span>
                        </div>

                        <div className="p-2.5 rounded-lg bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] border border-[var(--border-subtle)] flex flex-col justify-between">
                          <span className="text-[var(--text-secondary)]">Backups</span>
                          <span className="font-semibold text-[var(--text-primary)] font-tabular mt-1">
                            {formatBytes(storageAudit.backupSnapshotsBytes + storageAudit.backupPoolBytes)}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={<Trash className="w-3.5 h-3.5" />}
                      isLoading={isCleaningOrphans}
                      onClick={handleCleanOrphans}
                      className="min-h-[44px]"
                    >
                      Remove unused files
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                      isLoading={isPruningPool}
                      onClick={handlePrunePool}
                      className="min-h-[44px]"
                    >
                      Trim old backups
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<ArrowsClockwise className="w-3.5 h-3.5" />}
                      isLoading={isFullCleaning}
                      onClick={handleFullCleanup}
                      className="min-h-[44px]"
                    >
                      Clean up everything
                    </Button>
                  </div>
                </div>

                {/* Save to Files app / find backups */}
                <div className="p-4 space-y-3" data-testid="device-folder-backup-card">
                  <div className="space-y-0.5">
                    <h3 className="type-subhead font-medium text-[var(--text-primary)]">
                      Files app backup
                    </h3>
                    <p className="type-caption text-[var(--text-secondary)]">
                      Saves to Documents/{DEVICE_BACKUP_FOLDER} so your copy stays even if you uninstall the app.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={<Download className="w-4 h-4" />}
                      isLoading={isExportingDeviceFolder}
                      onClick={handleExportToDeviceFolder}
                      className="min-h-[44px] w-full"
                      data-testid="save-device-folder-btn"
                    >
                      Save to Files app
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={<Share2 className="w-4 h-4" />}
                      isLoading={isSharingBackup}
                      onClick={handleShareBackup}
                      className="min-h-[44px] w-full"
                      data-testid="share-backup-btn"
                    >
                      Share backup
                    </Button>
                  </div>

                  {lastDeviceExportPath && (
                    <p className="type-caption text-[var(--text-secondary)] truncate">
                      Saved: <span className="text-[var(--text-primary)] font-medium">{lastDeviceExportPath}</span>
                    </p>
                  )}

                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="type-caption font-semibold text-[var(--text-secondary)]">
                        Backups on this phone
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                        isLoading={isScanningDeviceFolder}
                        onClick={refreshDeviceFolder}
                        className="min-h-[44px] px-3 type-caption"
                        data-testid="refresh-device-folder-btn"
                      >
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
                              <File className="w-4 h-4 text-[var(--accent)] shrink-0" />
                              <div className="min-w-0">
                                <p className="type-caption font-medium text-[var(--text-primary)] truncate">
                                  {entry.fileName}
                                </p>
                                <p className="type-caption text-[var(--text-secondary)] font-tabular">
                                  {entry.size > 0 ? formatBytes(entry.size) : 'Backup file'}
                                  {entry.modifiedAt ? ` · ${formatDateTime(entry.modifiedAt)}` : ''}
                                </p>
                              </div>
                            </div>
                            <Button
                              variant="outline"
                              size="sm"
                              leftIcon={<RotateCcw className="w-3 h-3" />}
                              isLoading={loadingDeviceFile === entry.fileName}
                              onClick={() => handleSelectDeviceFolderBackup(entry)}
                              className="min-h-[44px] px-3 type-caption shrink-0"
                            >
                              Restore
                            </Button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="type-caption text-[var(--text-secondary)]">
                        {scopedStorageRestricted || !deviceFolderAccessible
                          ? 'Android hides older backups after a reinstall. Use Restore from a file above.'
                          : `None found in Documents/${DEVICE_BACKUP_FOLDER}.`}
                      </p>
                    )}
                  </div>
                </div>

                {/* Error logs */}
                <div className="p-4 space-y-3" data-testid="crash-logs-card">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="type-subhead font-medium text-[var(--text-primary)]">
                      Error logs
                    </h3>
                    <span className="type-caption text-[var(--text-secondary)] font-tabular">
                      {logSummary.totalBytes > 0
                        ? formatBytes(logSummary.totalBytes)
                        : '0 B'}
                    </span>
                  </div>
                  <p className="type-caption text-[var(--text-secondary)]">
                    Amounts, names, phone numbers, and messages are removed before saving.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={<Trash className="w-3.5 h-3.5" />}
                      isLoading={isClearingLogs}
                      onClick={handleClearLogs}
                      className="min-h-[44px]"
                      data-testid="clear-logs-btn"
                    >
                      Clear logs
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={<Share2 className="w-3.5 h-3.5" />}
                      isLoading={isExportingLogs}
                      onClick={handleExportLogs}
                      className="min-h-[44px]"
                      data-testid="export-logs-btn"
                    >
                      Export logs
                    </Button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>
      </div>

      {/* Restore preview modal */}
      {previewPayload && previewSummary && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/45"
            onClick={closePreviewModal}
          />

          <div
            role="dialog"
            aria-modal="true"
            aria-label="Restore this backup?"
            className="relative z-10 w-full max-w-md max-h-[90vh] overflow-y-auto rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-[16px] bg-[var(--accent-subtle)] text-[var(--accent)] flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="type-body font-semibold text-[var(--text-primary)]">
                    Restore this backup?
                  </h3>
                  <p className="type-caption text-[var(--text-secondary)] truncate max-w-[220px]">
                    {previewFileName}
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={isImporting}
                onClick={closePreviewModal}
                className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[color-mix(in_oklab,var(--text-primary)_10%,transparent)] shrink-0"
                aria-label="Close preview"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 rounded-[16px] bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] border border-[var(--border-subtle)] space-y-1.5 type-caption" data-testid="import-preview-summary">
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
                <span className="font-semibold text-[var(--accent)] font-tabular">
                  {previewSummary.totalRecords}
                </span>
              </div>
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span>Already saved</span>
                <span className="font-medium text-[var(--text-primary)] font-tabular" data-testid="preview-duplicates-count">
                  {previewSummary.duplicatesCount ?? 0}
                </span>
              </div>
              <div className="flex justify-between items-center text-[var(--text-secondary)]">
                <span>Status</span>
                <span className="font-medium text-[var(--text-primary)]">
                  {previewChecksum?.hasChecksum ? 'Verified' : 'Older backup'}
                </span>
              </div>
            </div>

            {previewSummary.reconciliation && (
              <div
                className="p-3 rounded-[16px] bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] border border-[var(--border-subtle)] space-y-1.5 type-caption"
                data-testid="import-reconciliation-preview"
              >
                <span className="font-semibold text-[var(--text-secondary)] block">
                  Totals
                </span>
                <div className="flex justify-between text-[var(--text-secondary)]">
                  <span>Expenses</span>
                  <span className="font-semibold font-tabular text-[var(--text-primary)]">
                    <Money amount={previewSummary.reconciliation.totalExpensesAmount} />
                  </span>
                </div>
                <div className="flex justify-between text-[var(--text-secondary)]">
                  <span>Lent</span>
                  <span className="font-semibold font-tabular text-[var(--text-primary)]">
                    <Money amount={previewSummary.reconciliation.totalLendingsPrincipal} />
                  </span>
                </div>
                <div className="flex justify-between text-[var(--text-secondary)]">
                  <span>Paid back</span>
                  <span className="font-semibold font-tabular text-[var(--text-primary)]">
                    <Money amount={previewSummary.reconciliation.totalPaymentsAmount} />
                  </span>
                </div>
              </div>
            )}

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
              <p className="type-caption text-[var(--text-secondary)] leading-relaxed">
                New items and receipt photos are added. Items already in the app with the same ID, along with settings, are replaced by the backup's version.
              </p>
            )}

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
                leftIcon={<CheckCircle2 className="w-4 h-4" />}
                isLoading={isImporting}
                onClick={handleConfirmImport}
              >
                Restore
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
