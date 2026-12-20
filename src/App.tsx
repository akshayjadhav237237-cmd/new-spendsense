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
import {
  runAutoBackup,
  createManualBackup,
  restoreBackup,
  restoreFromLatestBackup,
  pruneOldAutoBackups,
  exportBackupToDeviceFolder,
  readBackupFromDeviceFolder,
  checkFreeStorage,
  cleanupOrphanReceipts,
  garbageCollectBackupPool,
  getStorageAudit,
  runFullStorageCleanup,
  saveReceiptToPool,
  listReceiptPoolFiles,
  getReceiptPoolStorageSize,
} from './features/data';
import {
  compressReceiptImage,
  saveReceipt,
  saveFileToWebStore,
  getAllFilesFromWebStore,
} from './core/files';
import { toast } from './ui/useToast';
import { useQuickAddDrainer } from './features/quickadd';
import { useSmsBackgroundSync } from './features/sms/useSmsBackgroundSync';
import { useDueReminderNudge } from './features/reminders/useDueReminderNudge';
import {
  initDatabase,
  getDb,
  expensesRepo,
  lendingsRepo,
  paymentsRepo,
  receiptsRepo,
  borrowersRepo,
  backupsRepo,
  checkDatabaseIntegrity,
  simulateCorruption,
  clearSimulatedCorruption,
} from './db';
import {
  logError,
  logWarn,
  logInfo,
  logPluginError,
  clearAllLogs,
  compileExportLogs,
  getLogsSummary,
  exportLogs,
} from './core/logging';
import { generateBackupPayload, generateManifestPayload, importDataFromString } from './features/data/exportImport';
import { dataEvents, subscribeDataChange } from './core/data/dataEvents';
import { setActiveCurrencySymbol } from './core/format/currency';
import { settingsRepo } from './db/repositories/settings';
import { injectError, clearInjectedError } from './core/test/errorInjection';
import { Capacitor } from '@capacitor/core';

// Test harness bridge for browser end-to-end tests. Never exposed inside the Android app.
if (typeof window !== 'undefined' && !Capacitor.isNativePlatform()) {
  (window as any).__SpendSense__ = {
    getDb,
    expensesRepo,
    lendingsRepo,
    paymentsRepo,
    receiptsRepo,
    borrowersRepo,
    backupsRepo,
    generateBackupPayload,
    generateManifestPayload,
    importDataFromString,
    dataEvents,
    injectError,
    clearInjectedError,
    runAutoBackup,
    createManualBackup,
    restoreBackup,
    restoreFromLatestBackup,
    pruneOldAutoBackups,
    exportBackupToDeviceFolder,
    readBackupFromDeviceFolder,
    checkFreeStorage,
    cleanupOrphanReceipts,
    garbageCollectBackupPool,
    getStorageAudit,
    runFullStorageCleanup,
    saveReceiptToPool,
    listReceiptPoolFiles,
    getReceiptPoolStorageSize,
    compressReceiptImage,
    saveReceipt,
    saveFileToWebStore,
    getAllFilesFromWebStore,
    checkDatabaseIntegrity,
    simulateCorruption,
    clearSimulatedCorruption,
    triggerIntegrityAlert: (errMsg?: string) => {
      if ((window as any).__SpendSenseTriggerIntegrityAlert) {
        (window as any).__SpendSenseTriggerIntegrityAlert(errMsg);
      }
    },
    closeIntegrityAlert: () => {
      if ((window as any).__SpendSenseCloseIntegrityAlert) {
        (window as any).__SpendSenseCloseIntegrityAlert();
      }
    },
    isIntegrityAlertOpen: () => {
      return (window as any).__SpendSenseIsIntegrityAlertOpen
        ? (window as any).__SpendSenseIsIntegrityAlertOpen()
        : false;
    },
    toast,
    logs: {
      logError,
      logWarn,
      logInfo,
      logPluginError,
      clearAllLogs,
      compileExportLogs,
      getLogsSummary,
      exportLogs,
    },
  };
  (window as any).__SpendSenseLogs__ = (window as any).__SpendSense__.logs;
}

const AppContent: React.FC = () => {
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [dbStatus, setDbStatus] = useState<'initializing' | 'ready' | 'error'>('initializing');
  const [isIntegrityAlertOpen, setIsIntegrityAlertOpen] = useState(false);
  const [integrityError, setIntegrityError] = useState<string | undefined>(undefined);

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

  useEffect(() => {
    // Test hooks for the browser E2E suite only; never attached inside the Android app
    if (Capacitor.isNativePlatform()) return;
    (window as any).__SpendSenseTriggerIntegrityAlert = (errMsg?: string) => {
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
    initDatabase()
      .then(async () => {
        if (!mounted) return;
        setDbStatus('ready');

        // Requirement 1: Fast Asynchronous Integrity Check on App Start (< 5ms)
        try {
          const integrity = await checkDatabaseIntegrity();
          if (!integrity.ok && mounted) {
            setIntegrityError(integrity.error || 'Integrity anomaly detected');
            setIsIntegrityAlertOpen(true);
          }
        } catch (integrityErr: any) {
          void logError('APP', integrityErr, { where: 'App.AppContent' });
        }

        // Check & process due recurring expenses on app open
        try {
          const { checkAndProcessRecurring } = await import('./features/settings/recurringEngine');
          await checkAndProcessRecurring();
        } catch (recurringErr) {
          void logWarn('APP', '[SpendSense] Recurring check error:', { where: 'App.AppContent' });
        }

        // Run automated backup snapshot asynchronously in background without blocking UI thread (keeps last 5)
        setTimeout(() => {
          if (!mounted) return;
          runAutoBackup()
            .catch(() => {
              void logWarn('APP', '[SpendSense] Auto backup error:', { where: 'App.AppContent' });
            });
        }, 1000);
      })
      .catch((err) => {
        void logError('APP', err, { where: 'App.AppContent' });
        if (mounted) {
          setDbStatus('error');
          setIntegrityError(err?.message || 'Database failed to initialize');
          setIsIntegrityAlertOpen(true);
        }
      });

    return () => {
      mounted = false;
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
      <Suspense fallback={null}>
        <LazyOnboardingModal />
      </Suspense>

      {/* Database Corruption & Integrity Check Critical Alert Modal */}
      {isIntegrityAlertOpen && (
        <Suspense fallback={null}>
          <LazyDatabaseIntegrityModal
            isOpen={isIntegrityAlertOpen}
        errorMessage={integrityError}
        onClose={() => setIsIntegrityAlertOpen(false)}
          onRestored={() => {
            setIsIntegrityAlertOpen(false);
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
