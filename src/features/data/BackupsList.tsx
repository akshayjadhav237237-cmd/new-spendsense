/**
 * SpendSense - Backups List
 *
 * Displays saved backups with date and size, plus a menu for Restore, Share, and Delete.
 */

import React, { useEffect, useState, useCallback } from 'react';
import {
  Database,
  RotateCcw,
  Share2,
  Trash2,
  HardDrive,
} from '@/ui/icons';
import { ConfirmDialog } from '@/ui/ConfirmDialog';
import { EmptyState } from '@/ui/EmptyState';
import { ProgressBar } from '@/ui/ProgressBar';
import { RowActionMenu } from '@/ui/RowActionMenu';
import { toast } from '@/ui/useToast';
import { formatDateTime } from '@/core/format/date';
import { cn } from '@/ui/utils';
import {
  listBackups,
  restoreBackup,
  deleteBackup,
  shareBackupRecord,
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

  const [restoreTarget, setRestoreTarget] = useState<BackupRecord | null>(null);
  const [isRestoring, setIsRestoring] = useState<boolean>(false);
  const [restoreProgress, setRestoreProgress] = useState<BackupProgress | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<BackupRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  const [sharingId, setSharingId] = useState<string | null>(null);

  const loadBackups = useCallback(async () => {
    setIsLoading(true);
    try {
      const records = await listBackups();
      setBackups(records);
    } catch (err) {
      void logError('APP', err, { where: 'BackupsList.loadBackups' });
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
    } catch (err) {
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

  const handleShareBackup = async (backup: BackupRecord) => {
    if (sharingId) return;
    setSharingId(backup.id);
    try {
      await shareBackupRecord(backup);
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (!/cancel|abort|dismiss/i.test(msg)) {
        toast.error("Couldn't share this backup.");
      }
    } finally {
      setSharingId(null);
    }
  };

  if (isLoading) {
    return (
      <div className={cn('py-8 flex flex-col items-center justify-center gap-2', className)}>
        <Database className="w-6 h-6 text-[var(--accent)] animate-pulse" />
        <p className="type-footnote text-[var(--text-secondary)]">Loading backups...</p>
      </div>
    );
  }

  if (backups.length === 0) {
    return (
      <div className={cn('glass-flat rounded-[24px] py-4', className)}>
        <EmptyState
          icon={<HardDrive className="w-8 h-8 text-[var(--text-secondary)]" />}
          title="No backups yet"
          description="Tap Back up now to save your first copy."
        />
      </div>
    );
  }

  return (
    <div className={cn('glass-flat rounded-[24px] overflow-hidden divide-y divide-[var(--border-subtle)]', className)}>
      {backups.map((bkp) => {
        const formattedDate = formatDateTime(bkp.created_at);
        const isSharing = sharingId === bkp.id;

        return (
          <div
            key={bkp.id}
            className="flex items-center justify-between gap-3 px-4 min-h-[60px] py-2.5"
          >
            <div className="min-w-0 flex-1">
              <div className="type-subhead font-medium text-[var(--text-primary)] truncate">
                {formattedDate}
              </div>
              <div className="type-caption text-[var(--text-secondary)] font-tabular">
                {formatBytes(bkp.size)}
              </div>
            </div>

            <RowActionMenu
              ariaLabel={`Actions for backup from ${formattedDate}`}
              items={[
                {
                  id: 'restore',
                  label: 'Restore',
                  icon: <RotateCcw className="w-4 h-4" />,
                  onSelect: () => {
                    setRestoreProgress(null);
                    setRestoreTarget(bkp);
                  },
                },
                {
                  id: 'share',
                  label: isSharing ? 'Preparing...' : 'Share',
                  icon: <Share2 className="w-4 h-4" />,
                  disabled: isSharing,
                  onSelect: () => {
                    void handleShareBackup(bkp);
                  },
                },
                {
                  id: 'delete',
                  label: 'Delete',
                  icon: <Trash2 className="w-4 h-4" />,
                  destructive: true,
                  onSelect: () => setDeleteTarget(bkp),
                },
              ]}
            />
          </div>
        );
      })}

      {/* Restore confirmation dialog */}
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
                Restore data from{' '}
                <strong className="text-[var(--text-primary)]">
                  {formatDateTime(restoreTarget.created_at)}
                </strong>
                ?
              </p>
              <div className="p-2.5 rounded-lg bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] border border-[var(--border-subtle)] space-y-1">
                <div className="flex justify-between">
                  <span>Items</span>
                  <span className="font-medium text-[var(--text-primary)] font-tabular">
                    {restoreTarget.record_count}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Size</span>
                  <span className="font-medium text-[var(--text-primary)] font-tabular">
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
                <p className="text-[var(--text-secondary)]">
                  New items are added. Items already in the app with the same ID, along with settings, are replaced by the backup's version.
                </p>
              )}
            </div>
          ) : undefined
        }
        confirmText="Restore"
        cancelText="Cancel"
        isDestructive={false}
        isLoading={isRestoring}
      />

      {/* Delete confirmation dialog */}
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="Delete backup"
        description={
          deleteTarget ? (
            <span>
              Remove the backup from{' '}
              <strong className="text-[var(--text-primary)]">
                {formatDateTime(deleteTarget.created_at)}
              </strong>{' '}
              ({formatBytes(deleteTarget.size)})?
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
