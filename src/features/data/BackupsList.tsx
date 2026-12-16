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
      console.error('[BackupsList] Failed to load backups:', err);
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
      message: 'Preparing snapshot restore...',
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
      console.error('[BackupsList] Restore error:', err);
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
      console.error('[BackupsList] Delete error:', err);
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
      toast.error(`Export failed: ${err?.message || 'Could not export snapshot file.'}`);
    } finally {
      setDownloadingId(null);
    }
  };

  if (isLoading) {
    return (
      <div className={cn('py-12 flex flex-col items-center justify-center gap-3', className)}>
        <Database className="w-8 h-8 text-primary animate-pulse stroke-[1.5]" />
        <p className="text-sm text-muted-foreground">Loading backups...</p>
      </div>
    );
  }

  if (backups.length === 0) {
    return (
      <div className={cn('py-6', className)}>
        <EmptyState
          icon={<HardDrive className="w-9 h-9 text-muted-foreground stroke-[1.5]" />}
          title="No Backups Found"
          description="Automatic snapshots are taken on app launch. You can also create a manual backup or restore a file from Documents/SpendSenseBackups."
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
            className="flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-xl bg-card border border-border shadow-sm gap-3.5 transition-all hover:border-primary/30"
          >
            {/* Backup Info */}
            <div className="flex items-start gap-3 min-w-0">
              <div
                className={cn(
                  'w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border select-none',
                  isAuto
                    ? 'bg-secondary text-secondary-foreground border-border'
                    : 'bg-primary/10 text-primary border-primary/20'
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
                  <h4 className="text-sm font-semibold text-foreground tracking-tight truncate">
                    {formatDateTime(bkp.created_at)}
                  </h4>
                  <Pill
                    variant={isAuto ? 'neutral' : 'success'}
                    size="sm"
                    className="text-[12px] tracking-wider font-semibold uppercase"
                  >
                    {isAuto ? 'Auto Snapshot' : 'Manual'}
                  </Pill>
                </div>

                <div className="flex items-center gap-3 text-xs text-muted-foreground flex-wrap">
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
                className="h-8 px-2.5 text-xs font-medium gap-1.5 hover:border-primary/50 hover:text-primary"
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
                className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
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
                className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                onClick={() => setDeleteTarget(bkp)}
                title="Delete backup snapshot"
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
        title="Restore Backup"
        description={
          restoreTarget ? (
            <div className="space-y-2 text-xs text-muted-foreground">
              <p>
                Are you sure you want to restore data from{' '}
                <strong className="text-foreground">
                  {formatDateTime(restoreTarget.created_at)}
                </strong>
                ?
              </p>
              <div className="p-2.5 rounded-lg bg-muted/50 border border-border space-y-1">
                <div className="flex justify-between">
                  <span>Total Records:</span>
                  <span className="font-medium text-foreground">
                    {restoreTarget.record_count}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>File Size:</span>
                  <span className="font-medium text-foreground">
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
                <p className="text-destructive font-medium">
                  Checksum and schema will be verified before records are atomically merged into SQLite.
                </p>
              )}
            </div>
          ) : undefined
        }
        confirmText="Restore Backup"
        cancelText="Cancel"
        isDestructive={true}
        isLoading={isRestoring}
        icon={<AlertTriangle size={20} className="text-destructive" />}
      />

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="Delete Backup Snapshot"
        description={
          deleteTarget ? (
            <span>
              This will permanently remove the backup snapshot created on{' '}
              <strong className="text-foreground">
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
