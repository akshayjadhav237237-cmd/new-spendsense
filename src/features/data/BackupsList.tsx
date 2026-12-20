/**
 * SpendSense v2 - Backups List View
 * 
 * Displays available SQLite backups with formatted timestamps, size, record counts,
 * and handles Restore (with live progress), Export to Documents/SpendSenseBackups,
 * and Delete actions with ConfirmDialog warnings.
 */

import React, { useEffect, useState, useCallback } from 'react';
import {
  Database,
  RotateCcw,
  Download,
  Trash2,
  Clock,
  CheckCircle,
  HardDrive,
  Layers,
  AlertTriangle,
} from '@/ui/icons';
import { Button } from '@/ui/button';
import { ConfirmDialog } from '@/ui/ConfirmDialog';
import { EmptyState } from '@/ui/EmptyState';
import { Pill } from '@/ui/Pill';
import { ProgressBar } from '@/ui/ProgressBar';
import { toast } from '@/ui/useToast';
import { formatDateTime } from '@/core/format/date';
import { cn } from '@/ui/utils';
import {
  listBackups,
  restoreBackup,
  deleteBackup,
  exportBackupRecordToDeviceFolder,
  DEVICE_BACKUP_FOLDER,
} from './backupsEngine';
import { formatBytes } from './exportImport';
import type { BackupRecord, BackupProgress } from './types';
import { logError } from '@/core/logging';

export interface BackupsListProps {
  onRestoreSuccess?: (backup: BackupRecord) => void;
  onBackupDeleted?: (backupId: string) => void;
  refreshTrigger?: number;
  className?: string;
}

export const BackupsList: React.FC<BackupsListProps> = ({
  onRestoreSuccess,
  onBackupDeleted,
  refreshTrigger,
  className,
}) => {
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Modals state
  const [restoreTarget, setRestoreTarget] = useState<BackupRecord | null>(null);
  const [isRestoring, setIsRestoring] = useState<boolean>(false);
  const [restoreProgress, setRestoreProgress] = useState<BackupProgress | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<BackupRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const loadBackups = useCallback(async () => {
    setIsLoading(true);
    try {
      const records = await listBackups();
      setBackups(records);
    } catch (err) {
      void logError('APP', err, { where: 'BackupsList.BackupsList' });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBackups();
  }, [loadBackups, refreshTrigger]);

  const handleConfirmRestore = async () => {
    if (!restoreTarget) return;

    setIsRestoring(true);
    setRestoreProgress({
      stage: 'parsing',
      percent: 5,
      message: 'Getting the backup ready...',
    });
    try {
      await restoreBackup(restoreTarget.id, {
        onProgress: (p) => setRestoreProgress(p),
      });
      onRestoreSuccess?.(restoreTarget);
      setRestoreTarget(null);
      setRestoreProgress(null);
      await loadBackups();
    } catch (err: any) {
      void logError('APP', err, { where: 'BackupsList.handleConfirmRestore' });
    } finally {
      setIsRestoring(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;

    setIsDeleting(true);
    try {
      await deleteBackup(deleteTarget.id);
      onBackupDeleted?.(deleteTarget.id);
      setDeleteTarget(null);
      await loadBackups();
    } catch (err) {
      void logError('APP', err, { where: 'BackupsList.handleConfirmDelete' });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleDownloadBackup = async (backup: BackupRecord) => {
    setDownloadingId(backup.id);
    try {
      const exported = await exportBackupRecordToDeviceFolder(backup);
      toast.success(
        `Saved ${exported.fileName} to Documents/${DEVICE_BACKUP_FOLDER}/ (${formatBytes(exported.size)})`
      );
    } catch (err: any) {
      toast.error(`Export failed: ${err?.message || "Couldn't export backup file."}`);
    } finally {
      setDownloadingId(null);
    }
  };

  if (isLoading) {
    return (
      <div className={cn('py-12 flex flex-col items-center justify-center gap-3', className)}>
        <Database className="w-8 h-8 text-[var(--accent)] animate-pulse stroke-[1.5]" />
        <p className="type-footnote text-[var(--text-secondary)]">Loading backups...</p>
      </div>
    );
  }

  if (backups.length === 0) {
    return (
      <div className={cn('py-6', className)}>
        <EmptyState
          icon={<HardDrive className="w-9 h-9 text-[var(--text-secondary)] stroke-[1.5]" />}
          title="No backups yet"
          description="SpendSense saves a backup each day you open it. You can also make one now."
        />
      </div>
    );
  }

  return (
    <div className={cn('space-y-3', className)}>
      {backups.map((bkp) => {
        const isAuto = bkp.status === 'auto' || bkp.id.startsWith('bkp_auto_');

        return (
          <div
            key={bkp.id}
            className="flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-[16px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-sm gap-3.5 transition-all hover:border-[color:color-mix(in_oklab,var(--accent)_30%,transparent)]"
          >
            {/* Backup Info */}
            <div className="flex items-start gap-3 min-w-0">
              <div
                className={cn(
                  'w-10 h-10 rounded-[16px] flex items-center justify-center shrink-0 border select-none',
                  isAuto
                    ? 'bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] text-[var(--text-primary)] border-[var(--border-subtle)]'
                    : 'bg-[color-mix(in_oklab,var(--accent)_10%,transparent)] text-[var(--accent)] border-[color:color-mix(in_oklab,var(--accent)_20%,transparent)]'
                )}
              >
                {isAuto ? (
                  <Clock size={20} />
                ) : (
                  <CheckCircle size={20} />
                )}
              </div>

              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="type-footnote !font-semibold text-[var(--text-primary)] tracking-tight truncate">
                    {formatDateTime(bkp.created_at)}
                  </h4>
                  <Pill
                    variant={isAuto ? 'neutral' : 'success'}
                    size="sm"
                    className="type-caption tracking-wider !font-semibold"
                  >
                    {isAuto ? 'Auto backup' : 'Manual'}
                  </Pill>
                </div>

                <div className="flex items-center gap-3 type-caption text-[var(--text-secondary)] flex-wrap">
                  <span className="flex items-center gap-1">
                    <Layers className="w-3.5 h-3.5 stroke-[1.5]" />
                    {bkp.record_count} records
                  </span>
                  <span>•</span>
                  <span className="flex items-center gap-1">
                    <HardDrive className="w-3.5 h-3.5 stroke-[1.5]" />
                    {formatBytes(bkp.size)}
                  </span>
                </div>
              </div>
            </div>

            {/* Actions Toolbar */}
            <div className="flex items-center gap-2 self-end sm:self-center shrink-0 pt-1 sm:pt-0">
              {/* Restore Button */}
              <Button
                variant="outline"
                size="sm"
                className="min-h-[44px] px-2.5 type-caption !font-medium gap-1.5 hover:border-[color:color-mix(in_oklab,var(--accent)_50%,transparent)] hover:text-[var(--accent)]"
                onClick={() => {
                  setRestoreProgress(null);
                  setRestoreTarget(bkp);
                }}
                title="Restore this backup"
              >
                <RotateCcw className="w-3.5 h-3.5 stroke-[1.75]" />
                Restore
              </Button>

              {/* Download / Export to Device Folder Button */}
              <Button
                variant="ghost"
                size="sm"
                className="min-h-[44px] min-w-[44px] p-0 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                isLoading={downloadingId === bkp.id}
                onClick={() => handleDownloadBackup(bkp)}
                title={`Export portable backup to Documents/${DEVICE_BACKUP_FOLDER}/`}
              >
                <Download className="w-4 h-4 stroke-[1.75]" />
              </Button>

              {/* Delete Button */}
              <Button
                variant="ghost"
                size="sm"
                className="min-h-[44px] min-w-[44px] p-0 text-[var(--text-secondary)] hover:text-[var(--semantic-expense-fg)] hover:bg-[var(--semantic-expense-subtle)]"
                onClick={() => setDeleteTarget(bkp)}
                title="Delete backup"
              >
                <Trash2 className="w-4 h-4 stroke-[1.75]" />
              </Button>
            </div>
          </div>
        );
      })}

      {/* Restore Confirmation Dialog */}
      <ConfirmDialog
        isOpen={Boolean(restoreTarget)}
        onClose={() => {
          if (!isRestoring) {
            setRestoreTarget(null);
            setRestoreProgress(null);
          }
        }}
        onConfirm={handleConfirmRestore}
        title="Restore backup"
        description={
          restoreTarget ? (
            <div className="space-y-2 type-caption text-[var(--text-secondary)]">
              <p>
                Are you sure you want to restore data from{' '}
                <strong className="text-[var(--text-primary)]">
                  {formatDateTime(restoreTarget.created_at)}
                </strong>
                ?
              </p>
              <div className="p-2.5 rounded-lg bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] border border-[var(--border-subtle)] space-y-1">
                <div className="flex justify-between">
                  <span>Total records:</span>
                  <span className="font-medium text-[var(--text-primary)]">
                    {restoreTarget.record_count}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>File size:</span>
                  <span className="font-medium text-[var(--text-primary)]">
                    {formatBytes(restoreTarget.size)}
                  </span>
                </div>
              </div>
              {isRestoring && restoreProgress ? (
                <div className="pt-1" data-testid="backups-list-restore-progress">
                  <ProgressBar
                    value={restoreProgress.percent}
                    max={100}
                    label={restoreProgress.message}
                    showValue
                    size="sm"
                  />
                </div>
              ) : (
                <p className="text-[var(--semantic-expense-fg)] font-medium">
                  We'll check the file first, then add its records to what's already here.
                </p>
              )}
            </div>
          ) : undefined
        }
        confirmText="Restore backup"
        cancelText="Cancel"
        isDestructive={true}
        isLoading={isRestoring}
        icon={<AlertTriangle size={20} className="text-[var(--semantic-expense-fg)]" />}
      />

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="Delete backup"
        description={
          deleteTarget ? (
            <span>
              This will permanently remove the backup created on{' '}
              <strong className="text-[var(--text-primary)]">
                {formatDateTime(deleteTarget.created_at)}
              </strong>{' '}
              ({formatBytes(deleteTarget.size)}) from your device storage.
            </span>
          ) : undefined
        }
        confirmText="Delete"
        cancelText="Cancel"
        isDestructive={true}
        isLoading={isDeleting}
      />
    </div>
  );
};
