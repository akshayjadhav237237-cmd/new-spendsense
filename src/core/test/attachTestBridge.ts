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
} from '../../features/data/backupsEngine';
import {
  saveReceiptToPool,
  listReceiptPoolFiles,
  getReceiptPoolStorageSize,
} from '../../features/data/receiptPool';
import {
  compressReceiptImage,
  saveReceipt,
  saveFileToWebStore,
  getAllFilesFromWebStore,
} from '../files';
import { toast } from '../../ui/useToast';
import {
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
} from '../../db';
import {
  logError,
  logWarn,
  logInfo,
  logPluginError,
  clearAllLogs,
  compileExportLogs,
  getLogsSummary,
  exportLogs,
} from '../logging';
import {
  generateBackupPayload,
  generateManifestPayload,
  importDataFromString,
} from '../../features/data/exportImport';
import { dataEvents } from '../data/dataEvents';
import { injectError, clearInjectedError } from './errorInjection';

/** Attaches the browser E2E test harness bridge (never loaded on native Android). */
export function attachTestBridge(): void {
  if (typeof window === 'undefined') return;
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
