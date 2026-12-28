import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { WarningCircle, Database, ArrowCounterClockwise } from '@/ui/icons';
import { Button } from './button';
import { restoreFromLatestBackup, restoreNewestBackup } from '@/features/data/backupsEngine';
import { toast } from './useToast';
import { logError } from '@/core/logging';
import { formatIndianDate } from '@/core/format/date';

export interface DatabaseIntegrityModalProps {
  isOpen: boolean;
  /** Why the dialog is shown. 'slow' only offers a reload: the data itself may be fine. */
  reason?: 'damaged' | 'slow' | 'found-backup';
  /** The backup on offer when reason is 'found-backup' */
  backup?: { createdAt: number; itemCount: number };
  errorMessage?: string;
  onClose: () => void;
  onRestored?: () => void;
}

export const DatabaseIntegrityModal: React.FC<DatabaseIntegrityModalProps> = ({
  isOpen,
  reason = 'damaged',
  backup,
  errorMessage,
  onClose,
  onRestored,
}) => {
  const [isRestoring, setIsRestoring] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const isDamaged = reason === 'damaged';
  const copy = {
    damaged: {
      badge: "Something's wrong with your data",
      title: "Sovane couldn't read part of your data",
      text: "Some of your data couldn't be read. Restore your last backup to get it back. Anything added after that backup will be lost.",
      action: 'Restore last backup',
      dismiss: 'Dismiss',
    },
    slow: {
      badge: 'Taking too long',
      title: "Your data isn't open yet",
      text: 'Sovane is still trying to open your data. Nothing has been deleted. Keep waiting, or reload the app to try again.',
      action: 'Reload',
      dismiss: 'Keep waiting',
    },
    'found-backup': {
      badge: 'Backup found',
      title: 'Restore your earlier data?',
      text: `Sovane is empty, but this phone has a backup${
        backup ? ` from ${formatIndianDate(backup.createdAt, 'medium')} with ${backup.itemCount} ${backup.itemCount === 1 ? 'item' : 'items'}` : ''
      }. You can also restore it later from Settings.`,
      action: 'Restore',
      dismiss: 'Not now',
    },
  }[reason];

  const handleRestore = async () => {
    if (reason === 'slow') {
      window.location.reload();
      return;
    }
    setIsRestoring(true);
    setStatusMessage('Restoring...');
    try {
      await (isDamaged ? restoreFromLatestBackup() : restoreNewestBackup());
      toast.success('Restored from backup');
      if (onRestored) {
        onRestored();
      }
      onClose();
    } catch (err: any) {
      void logError('APP', err, { where: 'DatabaseIntegrityModal.handleRestore' });
      setStatusMessage(err?.message || "Couldn't restore the backup.");
    } finally {
      setIsRestoring(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="integrity-modal-title"
          className="fixed inset-0 z-[120] flex items-center justify-center p-4"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/50 dark:bg-black/75"
          />

          {/* Modal Container */}
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 16 }}
            transition={{ type: 'spring', damping: 25, stiffness: 350 }}
            className="relative w-full max-w-md overflow-hidden rounded-[24px] bg-[var(--bg-base)] border border-[var(--semantic-expense-border)] p-6 shadow-2xl text-[var(--text-primary)] z-10"
          >
            {/* Header Badge & Icon */}
            <div className="flex items-center gap-3 mb-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[16px] bg-[var(--semantic-expense-subtle)] text-[var(--semantic-expense-fg)] border border-[var(--semantic-expense-border)]">
                <WarningCircle size={28} weight="fill" />
              </div>
              <div>
                <span className="type-caption !font-bold text-[var(--semantic-expense-fg)] bg-[var(--semantic-expense-subtle)] px-2 py-0.5 rounded-full border border-[var(--semantic-expense-border)]">
                  {copy.badge}
                </span>
                <h2 id="integrity-modal-title" className="type-title !font-bold text-[var(--text-primary)] mt-1 leading-tight">
                  {copy.title}
                </h2>
              </div>
            </div>

            {/* Description */}
            <p className="type-footnote text-[var(--text-secondary)] mb-4 leading-relaxed font-normal">
              {copy.text}
            </p>

            {/* Details Box */}
            {isDamaged && errorMessage && (
              <div className="mb-5 rounded-lg bg-[var(--semantic-expense-subtle)] border border-[var(--semantic-expense-border)] p-3 type-caption text-[var(--semantic-expense-fg)] break-words max-h-24 overflow-y-auto">
                <div className="flex items-center gap-1.5 font-bold text-[var(--semantic-expense-fg)] mb-1">
                  <Database size={14} /> Details
                </div>
                {errorMessage}
              </div>
            )}

            {statusMessage && (
              <div className="mb-4 type-caption !font-semibold text-[var(--semantic-warning-fg)]" role="status">
                {statusMessage}
              </div>
            )}

            {/* Actions */}
            <div className="flex flex-col sm:flex-row gap-3 mt-6">
              <Button
                variant={isDamaged ? 'destructive' : 'primary'}
                className={
                  isDamaged
                    ? 'w-full justify-center bg-[var(--semantic-expense)] hover:opacity-90 text-[var(--semantic-expense-foreground)] font-semibold py-2.5 shadow-sm'
                    : 'w-full justify-center'
                }
                onClick={handleRestore}
                isLoading={isRestoring}
                leftIcon={!isRestoring ? <ArrowCounterClockwise size={18} weight="bold" /> : undefined}
                data-testid="restore-last-backup-btn"
              >
                {isRestoring ? 'Restoring...' : copy.action}
              </Button>
              <Button
                variant="secondary"
                className="w-full sm:w-auto justify-center text-[var(--text-primary)] bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
                onClick={onClose}
                disabled={isRestoring}
              >
                {copy.dismiss}
              </Button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
