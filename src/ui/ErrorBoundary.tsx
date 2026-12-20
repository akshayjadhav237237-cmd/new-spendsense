/**
 * SpendSense v2.2.2 - Error Boundary Component
 *
 * Catches unhandled runtime exceptions across tabs and sheets.
 * Provides resilient, non-destructive recovery:
 * - "Try Again": Clears error state and attempts re-render.
 * - "Reset App": Safely checks local backups first; prompts user to
 *   "Restore last backup" (recommended) or "Reset to Factory" (destructive),
 *   or offer Emergency Data Export if no backups exist.
 * Styled in high-contrast Apple/visionOS Liquid Glass with WCAG AA compliance.
 */

import { Component, ErrorInfo, ReactNode } from 'react';
import {
  AlertTriangle,
  RefreshCw,
  RotateCcw,
  ClockCounterClockwise,
  Trash,
  DownloadSimple,
  X,
  CheckCircle,
  CircleNotch,
} from './icons';
import { Button } from './button';
import {
  listBackups,
  restoreBackup,
  factoryResetDatabase,
} from '@/features/data/backupsEngine';
import {
  generateManifestPayload,
  formatBytes,
} from '@/features/data/exportImport';
import { logError } from '@/core/logging';
import type { BackupRecord } from '@/features/data/types';

export interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
  showResetModal: boolean;
  isLoadingBackups: boolean;
  backupsList: BackupRecord[];
  isRestoring: boolean;
  isResetting: boolean;
  isExporting: boolean;
  confirmFactoryReset: boolean;
  actionMessage: { type: 'success' | 'error' | 'info'; text: string } | null;
}

function formatBackupDate(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toLocaleDateString();
  }
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
      showResetModal: false,
      isLoadingBackups: false,
      backupsList: [],
      isRestoring: false,
      isResetting: false,
      isExporting: false,
      confirmFactoryReset: false,
      actionMessage: null,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    this.setState({ errorInfo });
    // Log to on-device rolling crash log with strict PII redaction
    logError('ERROR_BOUNDARY', error, {
      componentStack: errorInfo.componentStack,
    }).catch((e) => console.warn('[ErrorBoundary] Failed to write crash log:', e));
    console.error('[SpendSense ErrorBoundary caught error]:', error, errorInfo);
  }

  handleTryAgain = (): void => {
    this.setState({
      hasError: false,
      error: null,
      errorInfo: null,
      showResetModal: false,
      confirmFactoryReset: false,
      actionMessage: null,
    });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  handleOpenResetModal = async (): Promise<void> => {
    this.setState({
      showResetModal: true,
      isLoadingBackups: true,
      confirmFactoryReset: false,
      actionMessage: null,
    });

    try {
      const backups = await listBackups();
      this.setState({
        backupsList: backups || [],
        isLoadingBackups: false,
      });
    } catch (err) {
      console.warn('[ErrorBoundary] Failed to query local backups:', err);
      this.setState({
        backupsList: [],
        isLoadingBackups: false,
      });
    }
  };

  handleCloseResetModal = (): void => {
    if (this.state.isRestoring || this.state.isResetting) return;
    this.setState({
      showResetModal: false,
      confirmFactoryReset: false,
      actionMessage: null,
    });
  };

  handleRestoreLatestBackup = async (): Promise<void> => {
    if (this.state.backupsList.length === 0) return;
    const latest = this.state.backupsList[0];

    this.setState({ isRestoring: true, actionMessage: null });

    try {
      await restoreBackup(latest.id);
      this.setState({
        isRestoring: false,
        actionMessage: {
          type: 'success',
          text: 'Backup restored',
        },
      });

      setTimeout(() => {
        this.setState({ hasError: false, error: null, showResetModal: false });
        if (this.props.onReset) {
          this.props.onReset();
        } else {
          window.location.reload();
        }
      }, 1200);
    } catch (err: any) {
      this.setState({
        isRestoring: false,
        actionMessage: {
          type: 'error',
          text: err?.message || "Couldn't restore backup.",
        },
      });
    }
  };

  handleConfirmFactoryReset = async (): Promise<void> => {
    this.setState({ isResetting: true, actionMessage: null });

    try {
      await factoryResetDatabase();
      this.setState({
        isResetting: false,
        actionMessage: {
          type: 'success',
          text: 'Database reset to factory defaults. Reloading...',
        },
      });

      setTimeout(() => {
        this.setState({ hasError: false, error: null, showResetModal: false });
        if (this.props.onReset) {
          this.props.onReset();
        } else {
          window.location.reload();
        }
      }, 1200);
    } catch (err: any) {
      this.setState({
        isResetting: false,
        actionMessage: {
          type: 'error',
          text: err?.message || "Couldn't reset database.",
        },
      });
    }
  };

  handleEmergencyExport = async (): Promise<void> => {
    this.setState({ isExporting: true, actionMessage: null });

    try {
      const payload = await generateManifestPayload();
      const jsonStr = JSON.stringify(payload, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `spendsense_emergency_backup_${Date.now()}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      this.setState({
        isExporting: false,
        actionMessage: {
          type: 'success',
          text: 'Emergency backup downloaded to device.',
        },
      });
    } catch (err: any) {
      this.setState({
        isExporting: false,
        actionMessage: {
          type: 'error',
          text: err?.message || "Couldn't export emergency backup.",
        },
      });
    }
  };

  render(): ReactNode {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <div
          className="fixed inset-0 z-[var(--z-error-boundary)] min-h-screen w-full flex items-center justify-center p-4 bg-[var(--bg-base,hsl(var(--background)))] text-[var(--text-primary,hsl(var(--foreground)))] select-none overflow-y-auto"
          data-testid="error-boundary-screen"
          role="alert"
          aria-live="assertive"
        >
          {/* Fallback Card */}
          <div className="w-full max-w-md rounded-3xl bg-[var(--bg-surface-elevated,hsl(var(--card)))] border border-[var(--border-subtle,hsl(var(--border)))] p-6 sm:p-8 flex flex-col items-center text-center relative overflow-hidden">
            {/* Error Warning Icon */}
            <div className="w-16 h-16 rounded-[24px] bg-[var(--semantic-warning-subtle)] text-[var(--semantic-warning-fg)] border border-[var(--semantic-warning-border)] flex items-center justify-center mb-4">
              <AlertTriangle size={24} aria-hidden="true" />
            </div>

            <h2 className="type-title !font-bold tracking-tight text-[var(--text-primary,hsl(var(--foreground)))]">
              Something went wrong
            </h2>

            <p className="mt-2 type-caption text-[var(--text-secondary,hsl(var(--muted-foreground)))] leading-relaxed max-w-xs">
              Try again. If it keeps happening, restore your last backup.
            </p>

            {/* Collapsible Error Technical Stack */}
            {this.state.error && (
              <details className="mt-4 w-full text-left bg-black/5 dark:bg-black/40 rounded-[16px] p-3 type-caption text-[var(--text-secondary,hsl(var(--muted-foreground)))] overflow-x-auto border border-[var(--border-subtle,hsl(var(--border)))]">
                <summary className="cursor-pointer font-semibold text-[var(--text-primary,hsl(var(--foreground)))] select-none">
                  Details
                </summary>
                <p className="mt-2 text-[var(--semantic-expense-fg)] whitespace-pre-wrap break-all select-text type-caption leading-relaxed">
                  {this.state.error.toString()}
                </p>
              </details>
            )}

            {/* Primary Action Buttons */}
            <div className="mt-6 flex flex-col sm:flex-row gap-3 w-full">
              <Button
                variant="outline"
                size="md"
                fullWidth
                onClick={this.handleTryAgain}
                data-testid="try-again-button"
                leftIcon={<RefreshCw className="w-4 h-4 stroke-[1.5]" />}
              >
                Try again
              </Button>
              <Button
                variant="primary"
                size="md"
                fullWidth
                onClick={this.handleOpenResetModal}
                data-testid="reset-app-button"
                leftIcon={<RotateCcw className="w-4 h-4 stroke-[1.5]" />}
              >
                Reset app
              </Button>
            </div>

            {/* Transient Action Status Message */}
            {this.state.actionMessage && (
              <div
                className={`mt-4 w-full p-3 rounded-[16px] type-caption !font-medium border flex items-center gap-2 ${
                  this.state.actionMessage.type === 'success'
                    ? 'bg-[var(--semantic-success-subtle)] border-[var(--semantic-success-border)] text-[var(--semantic-success-fg)]'
                    : this.state.actionMessage.type === 'error'
                    ? 'bg-[var(--semantic-expense-subtle)] border-[var(--semantic-expense-border)] text-[var(--semantic-expense-fg)]'
                    : 'bg-[var(--semantic-info-subtle)] border-[var(--semantic-info-border)] text-[var(--semantic-info-fg)]'
                }`}
              >
                {this.state.actionMessage.type === 'success' ? (
                  <CheckCircle className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                <span>{this.state.actionMessage.text}</span>
              </div>
            )}
          </div>

          {/* Safe Recovery & Restore Dialog */}
          {this.state.showResetModal && (
            <div
              className="fixed inset-0 z-[var(--z-error-boundary-dialog)] flex items-center justify-center p-4 bg-black/50 dark:bg-black/75"
              role="dialog"
              aria-modal="true"
              aria-labelledby="recovery-dialog-title"
              data-testid="restore-from-backup-dialog"
            >
              <div className="w-full max-w-md rounded-3xl bg-[var(--bg-base,hsl(var(--card)))] border border-[var(--border-subtle,hsl(var(--border)))] p-6 text-left relative overflow-hidden text-[var(--text-primary,hsl(var(--foreground)))]">
                {/* Modal Header */}
                <div className="flex items-center justify-between pb-3 border-b border-[var(--border-subtle,hsl(var(--border)))]">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-[16px] bg-[color-mix(in_oklab,var(--accent)_20%,transparent)] text-[var(--accent)] flex items-center justify-center">
                      <RotateCcw className="w-4 h-4" />
                    </div>
                    <div>
                      <h3
                        id="recovery-dialog-title"
                        className="type-body !font-bold text-[var(--text-primary,hsl(var(--foreground)))]"
                      >
                        {this.state.confirmFactoryReset
                          ? 'Confirm reset'
                          : 'App Recovery & Reset'}
                      </h3>
                      <p className="type-caption text-[var(--text-secondary,hsl(var(--muted-foreground)))]">
                        {this.state.confirmFactoryReset
                          ? 'This action cannot be undone'
                          : 'Safely recover your SpendSense data'}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={this.handleCloseResetModal}
                    className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-[var(--text-muted,hsl(var(--muted-foreground)))] hover:text-[var(--text-primary,hsl(var(--foreground)))] hover:bg-[var(--bg-surface)] transition-colors"
                    aria-label="Close dialog"
                    data-testid="dialog-close-btn"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Loading State */}
                {this.state.isLoadingBackups ? (
                  <div className="py-8 flex flex-col items-center justify-center text-center">
                    <CircleNotch className="w-6 h-6 animate-spin text-[var(--accent)] mb-2" />
                    <p className="type-caption text-[var(--text-secondary,hsl(var(--muted-foreground)))]">
                      Looking for backups...
                    </p>
                  </div>
                ) : this.state.confirmFactoryReset ? (
                  /* Destructive Factory Reset Confirmation Prompt */
                  <div className="py-4 space-y-4">
                    <div className="p-4 rounded-[24px] bg-[var(--semantic-expense-subtle)] border border-[var(--semantic-expense-border)] text-[var(--semantic-expense-fg)] type-caption leading-relaxed flex items-start gap-3">
                      <AlertTriangle className="w-5 h-5 text-[var(--semantic-expense-fg)] shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold text-[var(--semantic-expense-fg)]">
                          Erase everything?
                        </p>
                        <p className="mt-1 text-[var(--semantic-expense-fg)] leading-relaxed">
                          This will permanently delete all expenses, loans, receipts,
                          and settings. Default seeds will be restored.
                        </p>
                      </div>
                    </div>

                    <div className="flex gap-2.5 pt-2">
                      <Button
                        variant="outline"
                        size="md"
                        fullWidth
                        onClick={() => this.setState({ confirmFactoryReset: false })}
                        disabled={this.state.isResetting}
                      >
                        Back
                      </Button>
                      <Button
                        variant="primary"
                        size="md"
                        fullWidth
                        className="bg-[var(--semantic-expense)] hover:opacity-90 text-[var(--semantic-expense-foreground)] border-[var(--semantic-expense-border)]"
                        onClick={this.handleConfirmFactoryReset}
                        disabled={this.state.isResetting}
                        data-testid="confirm-factory-reset-btn"
                      >
                        {this.state.isResetting ? 'Erasing...' : 'Confirm reset'}
                      </Button>
                    </div>
                  </div>
                ) : (
                  /* Standard Recovery Options */
                  <div className="py-4 space-y-3.5">
                    {this.state.backupsList.length > 0 ? (
                      <>
                        {/* Option 1: Restore last backup (Recommended) */}
                        <div className="rounded-[24px] bg-[var(--semantic-success-subtle)] border border-[var(--semantic-success-border)] p-4 relative overflow-hidden">
                          <div className="flex items-center justify-between mb-2">
                            <span className="type-caption !font-bold px-2 py-0.5 rounded-full bg-[var(--semantic-success-subtle)] text-[var(--semantic-success-fg)] border border-[var(--semantic-success-border)]">
                              Best option
                            </span>
                            <span className="type-caption text-[var(--text-muted,hsl(var(--muted-foreground)))] flex items-center gap-1">
                              <ClockCounterClockwise className="w-3.5 h-3.5" />
                              {formatBackupDate(this.state.backupsList[0].created_at)}
                            </span>
                          </div>

                          <h4 className="type-footnote !font-semibold text-[var(--text-primary,hsl(var(--foreground)))] flex items-center gap-1.5">
                            <RotateCcw className="w-4 h-4 text-[var(--semantic-success-fg)]" />
                            Restore last backup
                          </h4>

                          <p className="mt-1 type-caption text-[var(--text-secondary,hsl(var(--muted-foreground)))] leading-relaxed">
                            Restores backup ({this.state.backupsList[0].record_count} records,{' '}
                            {formatBytes(this.state.backupsList[0].size)}). Resets corrupted transient
                            state without losing your financial history.
                          </p>

                          <Button
                            variant="primary"
                            size="md"
                            fullWidth
                            className="mt-3 bg-[var(--semantic-success)] hover:opacity-90 text-[var(--semantic-success-foreground)]"
                            onClick={this.handleRestoreLatestBackup}
                            disabled={this.state.isRestoring}
                            data-testid="restore-last-backup-btn"
                            leftIcon={<ClockCounterClockwise className="w-4 h-4" />}
                          >
                            {this.state.isRestoring
                              ? 'Restoring Backup...'
                              : 'Restore last backup'}
                          </Button>
                        </div>

                        {/* Option 2: Reset to Factory (Destructive) */}
                        <div className="rounded-[24px] bg-[var(--bg-surface,hsl(var(--secondary)))] border border-[var(--border-subtle,hsl(var(--border)))] p-4">
                          <h4 className="type-caption !font-semibold text-[var(--text-primary,hsl(var(--foreground)))] flex items-center gap-1.5">
                            <Trash className="w-3.5 h-3.5 text-[var(--semantic-expense-fg)]" />
                            Erase and start over
                          </h4>
                          <p className="mt-1 type-caption text-[var(--text-secondary,hsl(var(--muted-foreground)))] leading-relaxed">
                            Deletes all your data on this phone. You'll be asked to confirm.
                          </p>
                          <Button
                            variant="outline"
                            size="sm"
                            fullWidth
                            className="mt-2.5 border-[var(--semantic-expense-border)] text-[var(--semantic-expense-fg)] hover:bg-[var(--semantic-expense-subtle)] hover:border-[var(--semantic-expense-border)] type-caption"
                            onClick={() => this.setState({ confirmFactoryReset: true })}
                            data-testid="initiate-factory-reset-btn"
                          >
                            Erase all data
                          </Button>
                        </div>
                      </>
                    ) : (
                      /* No backups found Branch */
                      <>
                        <div className="rounded-[24px] bg-[var(--semantic-warning-subtle)] border border-[var(--semantic-warning-border)] p-4 text-[var(--semantic-warning-fg)]">
                          <div className="flex items-center gap-2 !font-semibold type-caption text-[var(--semantic-warning-fg)] mb-1">
                            <AlertTriangle className="w-4 h-4 text-[var(--semantic-warning-fg)] shrink-0" />
                            No backups found
                          </div>
                          <p className="type-caption text-[var(--semantic-warning-fg)] leading-relaxed">
                            There's no backup on this phone, so erasing can't be undone.
                          </p>
                        </div>

                        {/* Emergency Export */}
                        <div className="rounded-[24px] bg-[var(--bg-surface,hsl(var(--secondary)))] border border-[var(--border-subtle,hsl(var(--border)))] p-4">
                          <h4 className="type-caption !font-semibold text-[var(--text-primary,hsl(var(--foreground)))] flex items-center gap-1.5">
                            <DownloadSimple className="w-3.5 h-3.5 text-[var(--semantic-info-fg)]" />
                            Export your data first
                          </h4>
                          <p className="mt-1 type-caption text-[var(--text-secondary,hsl(var(--muted-foreground)))] leading-relaxed">
                            Save a copy before you erase anything.
                          </p>
                          <Button
                            variant="outline"
                            size="sm"
                            fullWidth
                            className="mt-2.5 type-caption"
                            onClick={this.handleEmergencyExport}
                            disabled={this.state.isExporting}
                            data-testid="emergency-export-btn"
                            leftIcon={<DownloadSimple className="w-3.5 h-3.5" />}
                          >
                            {this.state.isExporting ? 'Exporting...' : 'Export backup'}
                          </Button>
                        </div>

                        {/* Factory Reset */}
                        <div className="rounded-[24px] bg-[var(--semantic-expense-subtle)] border border-[var(--semantic-expense-border)] p-4">
                          <h4 className="type-caption !font-semibold text-[var(--semantic-expense-fg)] flex items-center gap-1.5">
                            <Trash className="w-3.5 h-3.5" />
                            Erase everything
                          </h4>
                          <Button
                            variant="outline"
                            size="sm"
                            fullWidth
                            className="mt-2 border-[var(--semantic-expense-border)] text-[var(--semantic-expense-fg)] hover:bg-[var(--semantic-expense-subtle)] type-caption"
                            onClick={() => this.setState({ confirmFactoryReset: true })}
                            data-testid="initiate-factory-reset-btn"
                          >
                            Erase all data
                          </Button>
                        </div>
                      </>
                    )}

                    <div className="pt-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        fullWidth
                        onClick={this.handleCloseResetModal}
                        data-testid="cancel-reset-modal-btn"
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      );
    }

    return this.props.children;
  }
}
