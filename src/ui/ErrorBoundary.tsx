/**
 * SpendSense v2.2.2 - Error Boundary Component
 *
 * Catches unhandled runtime exceptions across tabs and sheets.
 * Provides resilient, non-destructive recovery:
 * - "Try Again": Clears error state and attempts re-render.
 * - "Reset App": Safely checks local backups first; prompts user to
 *   "Restore from Last Backup" (recommended) or "Reset to Factory" (destructive),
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
          text: 'Backup restored successfully! Recovering app...',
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
          text: err?.message || 'Failed to restore backup snapshot.',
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
          text: err?.message || 'Failed to reset database.',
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
          text: err?.message || 'Failed to export emergency backup.',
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
          className="fixed inset-0 z-50 min-h-screen w-full flex items-center justify-center p-4 bg-[var(--bg-base,hsl(var(--background)))] text-[var(--text-primary,hsl(var(--foreground)))] select-none overflow-y-auto"
          data-testid="error-boundary-screen"
          role="alert"
          aria-live="assertive"
        >
          {/* Fallback Card */}
          <div className="w-full max-w-md rounded-3xl bg-[var(--bg-surface-elevated,hsl(var(--card)))] border border-[var(--border-subtle,hsl(var(--border)))] p-6 sm:p-8 flex flex-col items-center text-center relative overflow-hidden">
            {/* Error Warning Icon */}
            <div className="w-16 h-16 rounded-[24px] bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/25 flex items-center justify-center mb-4">
              <AlertTriangle size={24} aria-hidden="true" />
            </div>

            <h2 className="text-xl font-bold tracking-tight text-[var(--text-primary,hsl(var(--foreground)))]">
              Something went wrong
            </h2>

            <p className="mt-2 text-xs sm:text-sm text-[var(--text-secondary,hsl(var(--muted-foreground)))] leading-relaxed max-w-xs">
              SpendSense hit an unexpected error. Back up your database or reload to continue.
            </p>

            {/* Collapsible Error Technical Stack */}
            {this.state.error && (
              <details className="mt-4 w-full text-left bg-black/5 dark:bg-black/40 rounded-[16px] p-3 text-[12px] font-mono text-[var(--text-secondary,hsl(var(--muted-foreground)))] overflow-x-auto border border-[var(--border-subtle,hsl(var(--border)))]">
                <summary className="cursor-pointer font-semibold text-[var(--text-primary,hsl(var(--foreground)))] select-none">
                  Error Details
                </summary>
                <p className="mt-2 text-red-600 dark:text-red-400 whitespace-pre-wrap break-all select-text font-mono text-[12px] leading-relaxed">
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
                Try Again
              </Button>
              <Button
                variant="primary"
                size="md"
                fullWidth
                onClick={this.handleOpenResetModal}
                data-testid="reset-app-button"
                leftIcon={<RotateCcw className="w-4 h-4 stroke-[1.5]" />}
              >
                Reset App
              </Button>
            </div>

            {/* Transient Action Status Message */}
            {this.state.actionMessage && (
              <div
                className={`mt-4 w-full p-3 rounded-[16px] text-xs font-medium border flex items-center gap-2 ${
                  this.state.actionMessage.type === 'success'
                    ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-700 dark:text-emerald-400'
                    : this.state.actionMessage.type === 'error'
                    ? 'bg-red-500/10 border-red-500/20 text-red-700 dark:text-red-400'
                    : 'bg-blue-500/10 border-blue-500/20 text-blue-700 dark:text-blue-400'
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
              className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 dark:bg-black/75"
              role="dialog"
              aria-modal="true"
              aria-labelledby="recovery-dialog-title"
              data-testid="restore-from-backup-dialog"
            >
              <div className="w-full max-w-md rounded-3xl bg-[var(--bg-base,hsl(var(--card)))] border border-[var(--border-subtle,hsl(var(--border)))] p-6 text-left relative overflow-hidden text-[var(--text-primary,hsl(var(--foreground)))]">
                {/* Modal Header */}
                <div className="flex items-center justify-between pb-3 border-b border-[var(--border-subtle,hsl(var(--border)))]">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-[16px] bg-primary/20 text-primary flex items-center justify-center">
                      <RotateCcw className="w-4 h-4" />
                    </div>
                    <div>
                      <h3
                        id="recovery-dialog-title"
                        className="text-base font-bold text-[var(--text-primary,hsl(var(--foreground)))]"
                      >
                        {this.state.confirmFactoryReset
                          ? 'Confirm Factory Reset'
                          : 'App Recovery & Reset'}
                      </h3>
                      <p className="text-xs text-[var(--text-secondary,hsl(var(--muted-foreground)))]">
                        {this.state.confirmFactoryReset
                          ? 'This action cannot be undone'
                          : 'Safely recover your SpendSense data'}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={this.handleCloseResetModal}
                    className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--text-muted,hsl(var(--muted-foreground)))] hover:text-[var(--text-primary,hsl(var(--foreground)))] hover:bg-[var(--bg-surface)] transition-colors"
                    aria-label="Close dialog"
                    data-testid="dialog-close-btn"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Loading State */}
                {this.state.isLoadingBackups ? (
                  <div className="py-8 flex flex-col items-center justify-center text-center">
                    <CircleNotch className="w-6 h-6 animate-spin text-primary mb-2" />
                    <p className="text-xs text-[var(--text-secondary,hsl(var(--muted-foreground)))]">
                      Checking local backup snapshots...
                    </p>
                  </div>
                ) : this.state.confirmFactoryReset ? (
                  /* Destructive Factory Reset Confirmation Prompt */
                  <div className="py-4 space-y-4">
                    <div className="p-4 rounded-[24px] bg-red-500/10 border border-red-500/25 text-red-700 dark:text-red-300 text-xs leading-relaxed flex items-start gap-3">
                      <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold text-red-800 dark:text-red-200">
                          Are you absolutely sure?
                        </p>
                        <p className="mt-1 text-red-700/90 dark:text-red-300/90 leading-relaxed">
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
                        className="bg-red-600 hover:bg-red-700 text-white border-red-500"
                        onClick={this.handleConfirmFactoryReset}
                        disabled={this.state.isResetting}
                        data-testid="confirm-factory-reset-btn"
                      >
                        {this.state.isResetting ? 'Wiping Database...' : 'Confirm Reset'}
                      </Button>
                    </div>
                  </div>
                ) : (
                  /* Standard Recovery Options */
                  <div className="py-4 space-y-3.5">
                    {this.state.backupsList.length > 0 ? (
                      <>
                        {/* Option 1: Restore from Last Backup (Recommended) */}
                        <div className="rounded-[24px] bg-emerald-500/10 border border-emerald-500/25 p-4 relative overflow-hidden">
                          <div className="flex items-center justify-between mb-2">
                            <span className="text-[12px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30">
                              Recommended
                            </span>
                            <span className="text-[12px] text-[var(--text-muted,hsl(var(--muted-foreground)))] flex items-center gap-1">
                              <ClockCounterClockwise className="w-3.5 h-3.5" />
                              {formatBackupDate(this.state.backupsList[0].created_at)}
                            </span>
                          </div>

                          <h4 className="text-sm font-semibold text-[var(--text-primary,hsl(var(--foreground)))] flex items-center gap-1.5">
                            <RotateCcw className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                            Restore from Last Backup
                          </h4>

                          <p className="mt-1 text-xs text-[var(--text-secondary,hsl(var(--muted-foreground)))] leading-relaxed">
                            Restores snapshot ({this.state.backupsList[0].record_count} records,{' '}
                            {formatBytes(this.state.backupsList[0].size)}). Resets corrupted transient
                            state without losing your financial history.
                          </p>

                          <Button
                            variant="primary"
                            size="md"
                            fullWidth
                            className="mt-3 bg-emerald-600 hover:bg-emerald-500 text-white"
                            onClick={this.handleRestoreLatestBackup}
                            disabled={this.state.isRestoring}
                            data-testid="restore-last-backup-btn"
                            leftIcon={<ClockCounterClockwise className="w-4 h-4" />}
                          >
                            {this.state.isRestoring
                              ? 'Restoring Backup...'
                              : 'Restore from Last Backup'}
                          </Button>
                        </div>

                        {/* Option 2: Reset to Factory (Destructive) */}
                        <div className="rounded-[24px] bg-[var(--bg-surface,hsl(var(--secondary)))] border border-[var(--border-subtle,hsl(var(--border)))] p-4">
                          <h4 className="text-xs font-semibold text-[var(--text-primary,hsl(var(--foreground)))] flex items-center gap-1.5">
                            <Trash className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                            Reset to Factory Defaults
                          </h4>
                          <p className="mt-1 text-[12px] text-[var(--text-secondary,hsl(var(--muted-foreground)))] leading-relaxed">
                            Permanently wipes local database and seeds defaults. Requires explicit confirmation.
                          </p>
                          <Button
                            variant="outline"
                            size="sm"
                            fullWidth
                            className="mt-2.5 border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/10 hover:border-red-500/40 text-xs"
                            onClick={() => this.setState({ confirmFactoryReset: true })}
                            data-testid="initiate-factory-reset-btn"
                          >
                            Reset to Factory...
                          </Button>
                        </div>
                      </>
                    ) : (
                      /* No Local Backups Found Branch */
                      <>
                        <div className="rounded-[24px] bg-amber-500/10 border border-amber-500/25 p-4 text-amber-800 dark:text-amber-200">
                          <div className="flex items-center gap-2 font-semibold text-xs text-amber-800 dark:text-amber-300 mb-1">
                            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                            No Local Backups Found
                          </div>
                          <p className="text-[12px] text-amber-800/90 dark:text-amber-200/80 leading-relaxed">
                            No backup snapshots were found in local storage. Resetting the app now will permanently erase all local records.
                          </p>
                        </div>

                        {/* Emergency Export */}
                        <div className="rounded-[24px] bg-[var(--bg-surface,hsl(var(--secondary)))] border border-[var(--border-subtle,hsl(var(--border)))] p-4">
                          <h4 className="text-xs font-semibold text-[var(--text-primary,hsl(var(--foreground)))] flex items-center gap-1.5">
                            <DownloadSimple className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                            Export Data First
                          </h4>
                          <p className="mt-1 text-[12px] text-[var(--text-secondary,hsl(var(--muted-foreground)))] leading-relaxed">
                            Download a JSON file of your current data before wiping to prevent total loss.
                          </p>
                          <Button
                            variant="outline"
                            size="sm"
                            fullWidth
                            className="mt-2.5 text-xs"
                            onClick={this.handleEmergencyExport}
                            disabled={this.state.isExporting}
                            data-testid="emergency-export-btn"
                            leftIcon={<DownloadSimple className="w-3.5 h-3.5" />}
                          >
                            {this.state.isExporting ? 'Exporting...' : 'Export Data Snapshot'}
                          </Button>
                        </div>

                        {/* Factory Reset */}
                        <div className="rounded-[24px] bg-red-500/5 border border-red-500/15 p-4">
                          <h4 className="text-xs font-semibold text-red-600 dark:text-red-400 flex items-center gap-1.5">
                            <Trash className="w-3.5 h-3.5" />
                            Wipe & Reset to Factory
                          </h4>
                          <Button
                            variant="outline"
                            size="sm"
                            fullWidth
                            className="mt-2 border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/10 text-xs"
                            onClick={() => this.setState({ confirmFactoryReset: true })}
                            data-testid="initiate-factory-reset-btn"
                          >
                            Reset to Factory...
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
