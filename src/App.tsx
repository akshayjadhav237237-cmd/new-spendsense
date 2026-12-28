import React, { useEffect, useState, lazy, Suspense } from 'react';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { ThemeProvider } from './theme';
import { PrivacyProvider } from './core/privacy';
import { ToastContainer } from './ui/ToastContainer';
import { NavShell } from './core/nav/NavShell';

const DevSeedButton = import.meta.env.DEV
  ? lazy(() => import('./debug/DevSeedButton').then((m) => ({ default: m.DevSeedButton })))
  : null;

const SettingsScreen = lazy(() =>
  import('./features/settings/SettingsScreen').then((m) => ({ default: m.SettingsScreen }))
);
const LazyOnboardingModal = lazy(() =>
  import('./features/onboarding/OnboardingModal').then((m) => ({ default: m.OnboardingModal }))
);
const LazyDatabaseIntegrityModal = lazy(() =>
  import('./ui/DatabaseIntegrityModal').then((m) => ({ default: m.DatabaseIntegrityModal }))
);
import { useQuickAddDrainer } from './features/quickadd';
import { useSmsBackgroundSync } from './features/sms/useSmsBackgroundSync';
import { useDueReminderNudge } from './features/reminders/useDueReminderNudge';
import { openDatabase, checkDatabaseIntegrity } from './db';
import { logError, logWarn } from './core/logging';
import { subscribeDataChange } from './core/data/dataEvents';
import { setActiveCurrencySymbol } from './core/format/currency';
import { settingsRepo } from './db/repositories/settings';
import { Capacitor } from '@capacitor/core';
import type { DatabaseIntegrityModalProps } from './ui/DatabaseIntegrityModal';

/** Set while the user still has to answer whether to restore a backup found on this phone. */
const RESTORE_OFFER_KEY = 'spendsense_restore_offer';
const APP_START = Date.now();

// Test harness bridge for browser end-to-end tests. Never loaded inside the Android app.
if (typeof window !== 'undefined' && !Capacitor.isNativePlatform()) {
  void import('./core/test/attachTestBridge').then(({ attachTestBridge }) => {
    attachTestBridge();
  });
}

const AppContent: React.FC = () => {
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [dbStatus, setDbStatus] = useState<'initializing' | 'ready' | 'error'>('initializing');
  const [isIntegrityAlertOpen, setIsIntegrityAlertOpen] = useState(false);
  const [integrityError, setIntegrityError] = useState<string | undefined>(undefined);
  const [integrityReason, setIntegrityReason] = useState<DatabaseIntegrityModalProps['reason']>('damaged');
  const [foundBackup, setFoundBackup] = useState<DatabaseIntegrityModalProps['backup']>(undefined);

  // W2-15 Quick-Add Queue Drainer: drains staged queue into SQLite on mount and resume
  useQuickAddDrainer();

  // Drain SMS received while the app was closed, on open and on every return to foreground
  useSmsBackgroundSync(dbStatus === 'ready');

  // Amounts everywhere follow the currency picked in Settings. Changing it redraws the screens.
  const [currencyKey, setCurrencyKey] = useState(0);
  useEffect(() => {
    if (dbStatus !== 'ready') return;
    let active = true;
    const load = () => {
      settingsRepo
        .get('currency_symbol')
        .then((sym) => {
          if (active && setActiveCurrencySymbol(sym)) setCurrencyKey((k) => k + 1);
        })
        .catch(() => undefined);
    };
    load();
    const unsubscribe = subscribeDataChange('settings:changed', load);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [dbStatus]);
  useDueReminderNudge(dbStatus === 'ready');

  // Onboarding is loaded only for people who haven't finished it. It hides itself afterwards.
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  useEffect(() => {
    if (dbStatus !== 'ready') return;
    let active = true;
    const load = () => {
      settingsRepo
        .get('has_completed_onboarding')
        .then((done) => {
          if (active && done !== 'true') setNeedsOnboarding(true);
        })
        .catch(() => undefined);
    };
    load();
    const unsubscribe = subscribeDataChange('settings:changed', load);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [dbStatus]);

  useEffect(() => {
    // Test hooks for the browser E2E suite only; never attached inside the Android app
    if (Capacitor.isNativePlatform()) return;
    (window as any).__SpendSenseTriggerIntegrityAlert = (errMsg?: string) => {
      setIntegrityReason('damaged');
      setIntegrityError(errMsg || 'Simulated corruption detected');
      setIsIntegrityAlertOpen(true);
    };
    (window as any).__SpendSenseCloseIntegrityAlert = () => {
      setIsIntegrityAlertOpen(false);
    };
    (window as any).__SpendSenseIsIntegrityAlertOpen = () => isIntegrityAlertOpen;
  }, [isIntegrityAlertOpen]);

  useEffect(() => {
    let mounted = true;
    const cancelers: Array<() => void> = [];
    const scheduleIdle = (fn: () => void, timeoutMs: number) => {
      const win = window as any;
      if (typeof win.requestIdleCallback === 'function') {
        const id = win.requestIdleCallback(fn, { timeout: timeoutMs });
        cancelers.push(() => {
          if (typeof win.cancelIdleCallback === 'function') win.cancelIdleCallback(id);
        });
      } else {
        const id = window.setTimeout(fn, Math.min(timeoutMs, 1000));
        cancelers.push(() => window.clearTimeout(id));
      }
    };

    let slowAlertShown = false;
    openDatabase(() => {
      if (!mounted) return;
      slowAlertShown = true;
      setIntegrityReason('slow');
      setIntegrityError(undefined);
      setIsIntegrityAlertOpen(true);
    })
      .then(async ({ isNew, isFallback }) => {
        if (!mounted) return;
        setDbStatus('ready');
        if (slowAlertShown) setIsIntegrityAlertOpen(false);

        // An empty database next to earlier backups means the data was lost, so offer them
        if (Capacitor.isNativePlatform() && !isFallback) {
          if (isNew) localStorage.setItem(RESTORE_OFFER_KEY, '1');
          if (localStorage.getItem(RESTORE_OFFER_KEY)) {
            import('./features/data/backupsEngine')
              .then(async ({ findLatestBackupSnapshot, recordSnapshotsFoundOnDisk }) => {
                const found = await findLatestBackupSnapshot();
                // Lists them in Settings, for people who answer "Not now"
                if (found) await recordSnapshotsFoundOnDisk();
                return found;
              })
              .then((found) => {
                if (!found) {
                  localStorage.removeItem(RESTORE_OFFER_KEY);
                } else if (mounted) {
                  setFoundBackup({ createdAt: found.createdAt, itemCount: found.userRecordCount });
                  setIntegrityReason('found-backup');
                  setIsIntegrityAlertOpen(true);
                }
              })
              .catch((err) => {
                void logError('APP', err, { where: 'App.offerRestore' });
              });
          }
        }

        // Defer non-critical startup checks past first Home paint
        scheduleIdle(() => {
          if (!mounted) return;
          checkDatabaseIntegrity()
            .then((integrity) => {
              if (!integrity.ok && mounted) {
                setIntegrityReason('damaged');
                setIntegrityError(integrity.error || 'Integrity anomaly detected');
                setIsIntegrityAlertOpen(true);
              }
            })
            .catch((integrityErr: any) => {
              void logError('APP', integrityErr, { where: 'App.AppContent' });
            });
        }, 800);

        scheduleIdle(() => {
          if (!mounted) return;
          import('./features/settings/recurringEngine')
            .then(({ checkAndProcessRecurring }) => checkAndProcessRecurring())
            .catch(() => {
              void logWarn('APP', '[Sovane] Recurring check error:', { where: 'App.AppContent' });
            });
        }, 1500);

        const backupTimer = window.setTimeout(() => {
          if (!mounted) return;
          import('./core/files')
            .then(({ sweepCapturedPhotos }) => sweepCapturedPhotos(APP_START))
            .catch(() => undefined);
          import('./features/data/backupsEngine')
            .then(({ runAutoBackup }) => runAutoBackup())
            .catch(() => {
              void logWarn('APP', '[Sovane] Auto backup error:', { where: 'App.AppContent' });
            });
        }, 2500);
        cancelers.push(() => window.clearTimeout(backupTimer));
      })
      .catch((err) => {
        void logError('APP', err, { where: 'App.AppContent' });
        if (mounted) {
          setDbStatus('error');
          setIntegrityReason('damaged');
          setIntegrityError(err?.message || 'Database failed to initialize');
          setIsIntegrityAlertOpen(true);
        }
      });

    const onCloseOverlays = () => {
      setIsSettingsOpen(false);
    };
    window.addEventListener('spendsense:close-overlays', onCloseOverlays);

    return () => {
      mounted = false;
      window.removeEventListener('spendsense:close-overlays', onCloseOverlays);
      cancelers.forEach((cancel) => cancel());
    };
  }, []);

  return (
    <div className="relative h-full w-full ss-ambient text-[var(--text-primary)] antialiased font-sans select-none overflow-hidden">
      {/* Main 5-tab Navigation Shell */}
      <NavShell key={currencyKey} onOpenThemeSettings={() => setIsSettingsOpen(true)} />

      {/* Full-Screen Settings Page (single scroll container, zero drag gestures) */}
      {isSettingsOpen && (
        <Suspense
          fallback={
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Settings"
              data-settings-page="true"
              data-state="open"
              className="fixed inset-0 z-[55] flex items-center justify-center bg-[var(--bg-base)] text-[var(--text-secondary)]"
            >
              Loading settings...
            </div>
          }
        >
          <SettingsScreen onBack={() => setIsSettingsOpen(false)} />
        </Suspense>
      )}

      {/* First-Run Onboarding Wizard & Permission Primer (lazy-loaded) */}
      {needsOnboarding && (
        <Suspense fallback={null}>
          <LazyOnboardingModal />
        </Suspense>
      )}

      {/* Database Corruption & Integrity Check Critical Alert Modal */}
      {isIntegrityAlertOpen && (
        <Suspense fallback={null}>
          <LazyDatabaseIntegrityModal
            isOpen={isIntegrityAlertOpen}
            reason={integrityReason}
            backup={foundBackup}
            errorMessage={integrityError}
            onClose={() => {
              if (integrityReason === 'found-backup') localStorage.removeItem(RESTORE_OFFER_KEY);
              setIsIntegrityAlertOpen(false);
            }}
            onRestored={() => {
              setDbStatus('ready');
              setIntegrityError(undefined);
            }}
          />
        </Suspense>
      )}

      {/* Global Toast Container */}
      <ToastContainer />

      {/* DEV-only: Floating seed button for local testing */}
      {import.meta.env.DEV && DevSeedButton && (
        <Suspense fallback={null}>
          <DevSeedButton />
        </Suspense>
      )}
    </div>
  );
};

export const App: React.FC = () => {
  const [errorResetKey, setErrorResetKey] = useState<number>(0);

  return (
    <ErrorBoundary
      key={errorResetKey}
      onReset={() => setErrorResetKey((k) => k + 1)}
    >
      <ThemeProvider>
        <PrivacyProvider>
          <AppContent />
        </PrivacyProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
};

export default App;
