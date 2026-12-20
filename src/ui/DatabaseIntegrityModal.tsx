import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { WarningCircle, Database, ArrowCounterClockwise } from '@/ui/icons';
import { Button } from './button';
import { restoreFromLatestBackup } from '@/features/data/backupsEngine';
import { toast } from './useToast';

export interface DatabaseIntegrityModalProps {
  isOpen: boolean;
  errorMessage?: string;
  onClose: () => void;
  onRestored?: () => void;
}

export const DatabaseIntegrityModal: React.FC<DatabaseIntegrityModalProps> = ({
  isOpen,
  errorMessage,
  onClose,
  onRestored,
}) => {
  const [isRestoring, setIsRestoring] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const handleRestore = async () => {
    setIsRestoring(true);
    setStatusMessage('Scanning storage for latest verified backup...');
    try {
      setStatusMessage('Restoring tables and validating integrity...');
      await restoreFromLatestBackup();
      toast.success('Restored from backup');
      if (onRestored) {
        onRestored();
      }
      onClose();
    } catch (err: any) {
      console.error('[IntegrityModal] Recovery failed:', err);
      toast.error(`Restore failed: ${err?.message || 'Unknown recovery error'}`);
      setStatusMessage(`Recovery error: ${err?.message || String(err)}`);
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
            className="relative w-full max-w-md overflow-hidden rounded-[24px] bg-[var(--bg-base,hsl(var(--card)))] border border-[var(--semantic-expense-border)] p-6 shadow-2xl text-[var(--text-primary,hsl(var(--foreground)))] z-10"
          >
            {/* Header Badge & Icon */}
            <div className="flex items-center gap-3 mb-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[16px] bg-[var(--semantic-expense-subtle)] text-[var(--semantic-expense-fg)] border border-[var(--semantic-expense-border)]">
                <WarningCircle size={28} weight="fill" />
              </div>
              <div>
                <span className="text-[12px] font-bold text-[var(--semantic-expense-fg)] bg-[var(--semantic-expense-subtle)] px-2 py-0.5 rounded-full border border-[var(--semantic-expense-border)]">
                  Something's wrong with your data
                </span>
                <h2 id="integrity-modal-title" className="text-lg font-bold text-[var(--text-primary,hsl(var(--foreground)))] mt-1 leading-tight">
                  SpendSense couldn't read part of your data
                </h2>
              </div>
            </div>

            {/* Description */}
            <p className="text-sm text-[var(--text-secondary,hsl(var(--muted-foreground)))] mb-4 leading-relaxed font-normal">
              SQLite integrity check reported a database anomaly or corruption. To prevent data corruption or transaction loss, you can immediately restore your database from the last healthy snapshot.
            </p>

            {/* Details Box */}
            {errorMessage && (
              <div className="mb-5 rounded-lg bg-[var(--semantic-expense-subtle)] dark:bg-black/60 border border-[var(--semantic-expense-border)] p-3 font-mono text-xs text-[var(--semantic-expense-fg)] break-words max-h-24 overflow-y-auto">
                <div className="flex items-center gap-1.5 font-bold text-[var(--semantic-expense-fg)] mb-1">
                  <Database size={14} /> Details
                </div>
                {errorMessage}
              </div>
            )}

            {statusMessage && (
              <div className="mb-4 text-xs font-semibold text-[var(--semantic-warning-fg)] animate-pulse">
                {statusMessage}
              </div>
            )}

            {/* Actions */}
            <div className="flex flex-col sm:flex-row gap-3 mt-6">
              <Button
                variant="destructive"
                className="w-full justify-center bg-[var(--semantic-expense)] hover:bg-red-700 text-[var(--semantic-expense-foreground)] font-semibold py-2.5 shadow-lg shadow-red-950/40"
                onClick={handleRestore}
                isLoading={isRestoring}
                leftIcon={!isRestoring ? <ArrowCounterClockwise size={18} weight="bold" /> : undefined}
                data-testid="restore-last-backup-btn"
              >
                {isRestoring ? 'Restoring Database...' : 'Restore last backup'}
              </Button>
              <Button
                variant="secondary"
                className="w-full sm:w-auto justify-center text-[var(--text-primary,hsl(var(--foreground)))] bg-[var(--bg-surface-elevated,hsl(var(--secondary)))] hover:bg-[var(--bg-surface,hsl(var(--muted)))] border border-[var(--border-subtle,hsl(var(--border)))]"
                onClick={onClose}
                disabled={isRestoring}
              >
                Dismiss
              </Button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
