/**
 * Stage 1 S10 Unit Test: Backup to Device Folder, Scoped Storage,
 * Checksum Validation, Low-Storage Guard (< 200 MB), and Restore Fallback.
 */

import { initDatabase, getDb, expensesRepo, backupsRepo, checkDatabaseIntegrity } from '@/db';
import { clearWebStore } from '@/core/files/webStore';
import { useToast, toast } from '@/ui/useToast';
import {
  DEVICE_BACKUP_FOLDER,
  LOW_STORAGE_THRESHOLD_BYTES,
  LOW_STORAGE_WARNING_MESSAGE,
  sanitizeBackupFilename,
  computePayloadChecksum,
  attachBackupChecksum,
  verifyBackupChecksum,
  generateChecksummedManifestPayload,
  generateChecksummedBackupPayload,
  checkBackupStorageReadiness,
  saveBackupSnapshot,
  createManualBackup,
  exportBackupToDeviceFolder,
  listDeviceFolderBackups,
  readBackupFromDeviceFolder,
  restoreBackupFromDeviceFolder,
  restoreBackupFromPickedFile,
  restoreBackupFromJsonString,
  factoryResetDatabase,
  findLatestBackupSnapshot,
  restoreFromLatestBackup,
} from '../backupsEngine';
import type { BackupProgress } from '../types';

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string) {
  if (condition) {
    console.log(`✓ ${label}`);
    passed++;
  } else {
    console.error(`✗ ${label}`);
    failed++;
  }
}

async function assertThrows(fn: () => Promise<any>, expectedSubstring: string, label: string) {
  try {
    await fn();
    console.error(`✗ ${label} (expected throw containing "${expectedSubstring}", but succeeded)`);
    failed++;
  } catch (err: any) {
    const msg = String(err?.message || err || '');
    if (msg.toLowerCase().includes(expectedSubstring.toLowerCase())) {
      console.log(`✓ ${label}`);
      passed++;
    } else {
      console.error(`✗ ${label} (unexpected error: "${msg}")`);
      failed++;
    }
  }
}

async function runTests() {
  console.log('--- Testing Scoped Storage Backup, Checksum & Restore ---');

  await initDatabase();
  await clearWebStore();
  toast.clearAll();

  // Capture toasts via a listener
  const capturedToasts: Array<{ message: string; variant?: string }> = [];
  // Subscribe indirectly by checking toast API or wrapping toast.warning
  const origWarn = toast.warning;
  toast.warning = (message: string, options?: any) => {
    capturedToasts.push({ message, variant: 'warning' });
    return origWarn(message, options);
  };

  try {
    // -------------------------------------------------------------------------
    // 1. Filename sanitization & path traversal protection
    // -------------------------------------------------------------------------
    assert(
      sanitizeBackupFilename('../../etc/passwd') === 'etc_passwd.json',
      'sanitizeBackupFilename strips parent traversal segments'
    );
    assert(
      sanitizeBackupFilename('SovaneBackups/my:backup?.json') === 'my_backup.json',
      'sanitizeBackupFilename strips folder prefix and unsafe characters'
    );
    // Folder used before the app was renamed
    assert(
      sanitizeBackupFilename('Documents/SpendSenseBackups/old.json') === 'old.json',
      'sanitizeBackupFilename strips the pre-rename folder prefix'
    );
    assert(
      sanitizeBackupFilename('CON.json') === 'backup_CON.json',
      'sanitizeBackupFilename guards reserved Windows device names'
    );
    assert(
      sanitizeBackupFilename('plain_name') === 'plain_name.json',
      'sanitizeBackupFilename appends .json extension when missing'
    );

    await assertThrows(
      () => saveBackupSnapshot('../escape.json', '{}'),
      'traversal',
      'saveBackupSnapshot rejects directory traversal paths'
    );
    await assertThrows(
      () => readBackupFromDeviceFolder('../../secret.json'),
      'traversal',
      'readBackupFromDeviceFolder rejects directory traversal paths'
    );

    // -------------------------------------------------------------------------
    // 2. Seed sample record & test checksummed manifest & bundle generation
    // -------------------------------------------------------------------------
    const db = await getDb();
    const accountsRes = await db.query('SELECT id FROM accounts LIMIT 1;');
    const categoriesRes = await db.query('SELECT id FROM categories LIMIT 1;');
    const accountId = accountsRes.values?.[0]?.id || 'acc_cash';
    const categoryId = categoriesRes.values?.[0]?.id || 'cat_food';

    const testExpense = await expensesRepo.create({
      account_id: accountId,
      category_id: categoryId,
      amount: 425.5,
      note: 'Scoped Storage Backup Verification Expense',
      date: Date.now(),
      payment_mode: 'upi',
    });

    const manifestPayload = await generateChecksummedManifestPayload();
    assert(manifestPayload.version === 2, 'Manifest payload version is 2');
    assert(manifestPayload.app === 'SpendSense', 'Manifest payload app is SpendSense');
    assert(
      manifestPayload.signature === 'SPENDSENSE_V2_BACKUP',
      'Manifest payload signature matches SPENDSENSE_V2_BACKUP'
    );
    assert(
      manifestPayload.checksumAlgorithm === 'SHA-256',
      'Manifest payload includes SHA-256 checksumAlgorithm'
    );
    assert(
      typeof manifestPayload.checksum === 'string' && /^[0-9a-f]{64}$/.test(manifestPayload.checksum),
      'Manifest payload includes 64-char hex SHA-256 checksum'
    );
    assert(
      manifestPayload.data.expenses.some((e) => e.id === testExpense.id),
      'Manifest payload contains created expense record'
    );

    const bundlePayload = await generateChecksummedBackupPayload({ mode: 'bundle' });
    assert(
      typeof bundlePayload.checksum === 'string' && bundlePayload.checksum.length === 64,
      'Bundle payload includes SHA-256 checksum'
    );

    // -------------------------------------------------------------------------
    // 3. Checksum verification (valid, reordered/pretty JSON, tampered, legacy)
    // -------------------------------------------------------------------------
    const validCheck = await verifyBackupChecksum(manifestPayload);
    assert(validCheck.hasChecksum === true && validCheck.valid === true, 'Valid payload passes checksum verification');

    // Reorder top-level keys & pretty-print -> canonical hash must remain identical
    const reordered = JSON.parse(
      JSON.stringify(
        {
          attachments: manifestPayload.attachments,
          receiptRefs: manifestPayload.receiptRefs,
          data: manifestPayload.data,
          checksum: manifestPayload.checksum,
          metadata: manifestPayload.metadata,
          signature: manifestPayload.signature,
          exportedAt: manifestPayload.exportedAt,
          app: manifestPayload.app,
          version: manifestPayload.version,
          checksumAlgorithm: manifestPayload.checksumAlgorithm,
        },
        null,
        2
      )
    );
    const reorderedCheck = await verifyBackupChecksum(reordered);
    assert(
      reorderedCheck.valid === true,
      'Checksum remains valid across re-formatted / key-reordered JSON'
    );

    // Tamper with expense amount
    const tampered = JSON.parse(JSON.stringify(manifestPayload));
    tampered.data.expenses[0].amount = 999999;
    const tamperedCheck = await verifyBackupChecksum(tampered);
    assert(
      tamperedCheck.hasChecksum === true && tamperedCheck.valid === false,
      'Tampered payload fails SHA-256 checksum verification'
    );

    // Malformed checksum
    const badFormat = { ...manifestPayload, checksum: 'invalid_checksum_123' };
    const badFormatCheck = await verifyBackupChecksum(badFormat);
    assert(badFormatCheck.valid === false, 'Malformed checksum string is rejected');

    // Legacy unchecksummed compatibility vs strict mode
    const legacy = { ...manifestPayload };
    delete (legacy as any).checksum;
    delete (legacy as any).checksumAlgorithm;
    const legacyCompat = await verifyBackupChecksum(legacy);
    const legacyStrict = await verifyBackupChecksum(legacy, { requireChecksum: true });
    assert(legacyCompat.valid === true && legacyCompat.hasChecksum === false, 'Legacy backup allowed when checksum omitted');
    assert(legacyStrict.valid === false, 'Missing checksum rejected when requireChecksum=true');

    // -------------------------------------------------------------------------
    // 4. Low-storage warning threshold (< 200 MB)
    // -------------------------------------------------------------------------
    assert(
      LOW_STORAGE_THRESHOLD_BYTES === 200 * 1024 * 1024,
      'LOW_STORAGE_THRESHOLD_BYTES is exactly 200 MB (209,715,200 bytes)'
    );

    (globalThis as any).__forceStorageWarningToast = true;

    // Above 200 MB -> should NOT warn
    (globalThis as any).__mockFreeStorageBytes = 250 * 1024 * 1024;
    capturedToasts.length = 0;
    const okStorage = await checkBackupStorageReadiness(true);
    assert(okStorage.isLow === false, '250 MB free space is not flagged as low storage');
    assert(capturedToasts.length === 0, '250 MB free space emits no low-storage warning toast');

    // Below 200 MB -> MUST warn
    (globalThis as any).__mockFreeStorageBytes = 150 * 1024 * 1024;
    capturedToasts.length = 0;
    const lowStorage = await checkBackupStorageReadiness(true);
    assert(lowStorage.isLow === true, '150 MB free space is flagged as low storage (< 200 MB)');
    assert(
      capturedToasts.some((t) => t.message === LOW_STORAGE_WARNING_MESSAGE && t.variant === 'warning'),
      'Low storage (< 200 MB) emits required warning toast message'
    );

    // Manual backup & device folder export trigger low-storage warning when < 200 MB
    capturedToasts.length = 0;
    await createManualBackup();
    assert(
      capturedToasts.some((t) => t.message === LOW_STORAGE_WARNING_MESSAGE),
      'createManualBackup emits low-storage warning when free space < 200 MB'
    );

    delete (globalThis as any).__mockFreeStorageBytes;
    delete (globalThis as any).__forceStorageWarningToast;

    // -------------------------------------------------------------------------
    // 5. Export to device folder (`SovaneBackups/`), discovery & restore
    // -------------------------------------------------------------------------
    const exportProgressEvents: BackupProgress[] = [];
    const exportedUri = await exportBackupToDeviceFolder('test_scoped_bkp.json', undefined, {
      pretty: true,
      onProgress: (p) => exportProgressEvents.push(p),
    });

    assert(
      exportedUri.includes(`${DEVICE_BACKUP_FOLDER}/test_scoped_bkp.json`),
      `exportBackupToDeviceFolder targets ${DEVICE_BACKUP_FOLDER}/test_scoped_bkp.json`
    );
    assert(
      exportProgressEvents.some((p) => p.stage === 'checking_storage') &&
        exportProgressEvents.some((p) => p.stage === 'checksum') &&
        exportProgressEvents[exportProgressEvents.length - 1]?.percent === 100,
      'exportBackupToDeviceFolder reports progress stages up to 100%'
    );

    const folderList = await listDeviceFolderBackups();
    assert(folderList.accessible === true, 'listDeviceFolderBackups reports accessible in web/test store');
    assert(
      folderList.files.some((f) => f.fileName === 'test_scoped_bkp.json'),
      'listDeviceFolderBackups discovers exported test_scoped_bkp.json'
    );

    const readViaName = await readBackupFromDeviceFolder('test_scoped_bkp.json');
    const readViaRelPath = await readBackupFromDeviceFolder(`${DEVICE_BACKUP_FOLDER}/test_scoped_bkp.json`);
    assert(readViaName === readViaRelPath && readViaName.length > 50, 'readBackupFromDeviceFolder reads by filename and relative path');

    const parsedDeviceFile = JSON.parse(readViaName);
    const deviceChecksum = await verifyBackupChecksum(parsedDeviceFile);
    assert(deviceChecksum.valid === true && deviceChecksum.hasChecksum === true, 'Device folder export carries verifiable SHA-256 checksum');

    // Simulate wipe / reinstall (database reset)
    await factoryResetDatabase();
    const wipedExpenses = await expensesRepo.getAll();
    assert(wipedExpenses.length === 0, 'Database wiped cleanly before restore tests');
    assert((await listDeviceFolderBackups()).files.length === 0, 'Erasing also clears the copies kept in browser storage');
    // On a phone the file in Documents belongs to the user and survives, so put it back
    await exportBackupToDeviceFolder('test_scoped_bkp.json', readViaName);

    // Invalid JSON and tampered checksum MUST fail BEFORE mutating DB
    await assertThrows(
      () => restoreBackupFromJsonString('{broken json'),
      'parse json',
      'restoreBackupFromJsonString rejects malformed JSON without mutating DB'
    );
    await assertThrows(
      () => restoreBackupFromJsonString(JSON.stringify(tampered)),
      'checksum mismatch',
      'restoreBackupFromJsonString rejects tampered payload before mutating DB'
    );
    assert((await expensesRepo.getAll()).length === 0, 'DB remains untouched after rejected invalid restores');

    // Restore from device folder path
    const folderRestoreProgress: BackupProgress[] = [];
    const folderRestoreRes = await restoreBackupFromDeviceFolder(
      `${DEVICE_BACKUP_FOLDER}/test_scoped_bkp.json`,
      { onProgress: (p) => folderRestoreProgress.push(p) }
    );
    assert(folderRestoreRes.success === true, 'restoreBackupFromDeviceFolder succeeds');
    assert(
      folderRestoreProgress[folderRestoreProgress.length - 1]?.percent === 100,
      'restoreBackupFromDeviceFolder reports progress to 100%'
    );
    const restoredAfterFolder = await expensesRepo.getById(testExpense.id);
    assert(
      restoredAfterFolder !== null && restoredAfterFolder.amount === 425.5,
      'Expense restored accurately from device folder path'
    );

    // -------------------------------------------------------------------------
    // 6. Restore fallback from user-picked File JSON (Android 11+ Scoped Storage post-reinstall)
    // -------------------------------------------------------------------------
    await factoryResetDatabase();
    assert((await expensesRepo.getAll()).length === 0, 'Database wiped cleanly to simulate post-reinstall state');

    const pickedFileMock =
      typeof File !== 'undefined'
        ? new File([readViaName], 'reinstalled_picked_backup.json', { type: 'application/json' })
        : ({
            name: 'reinstalled_picked_backup.json',
            text: async () => readViaName,
          } as unknown as File);

    const pickedRestoreProgress: BackupProgress[] = [];
    const pickedRes = await restoreBackupFromPickedFile(pickedFileMock, {
      onProgress: (p) => pickedRestoreProgress.push(p),
    });
    assert(pickedRes.success === true, 'restoreBackupFromPickedFile succeeds after reinstall wipe');
    assert(
      pickedRestoreProgress.some((p) => p.stage === 'validating') &&
        pickedRestoreProgress.some((p) => p.stage === 'verifying') &&
        pickedRestoreProgress[pickedRestoreProgress.length - 1]?.percent === 100,
      'restoreBackupFromPickedFile emits full validation, restore, and integrity progress'
    );
    const restoredFromPicked = await expensesRepo.getById(testExpense.id);
    assert(
      restoredFromPicked !== null && restoredFromPicked.note === 'Scoped Storage Backup Verification Expense',
      'Picked file restore recovers exact expense record after wipe'
    );

    // -------------------------------------------------------------------------
    // 7. findLatestBackupSnapshot skips tampered backups & restoreFromLatestBackup recovers safely
    // -------------------------------------------------------------------------
    const validSnap = await createManualBackup();
    const corruptTimestamp = Date.now() + 5000;
    const corruptPath = await saveBackupSnapshot(
      `bkp_manual_${corruptTimestamp}.json`,
      JSON.stringify(tampered)
    );
    await backupsRepo.recordBackup({
      id: `bkp_manual_${corruptTimestamp}`,
      file_path: corruptPath,
      size: 512,
      record_count: 1,
      status: 'manual',
      created_at: corruptTimestamp,
    });

    const latestValid = await findLatestBackupSnapshot();
    assert(
      latestValid !== null && latestValid.id === validSnap.id,
      'findLatestBackupSnapshot skips checksum-corrupted latest record and selects verified snapshot'
    );

    const recoveryRes = await restoreFromLatestBackup();
    assert(recoveryRes.success === true && recoveryRes.integrityOk === true, 'restoreFromLatestBackup recovers with OK integrity');
    const integrity = await checkDatabaseIntegrity();
    assert(integrity.ok === true, 'Final database integrity check passes');

    // Reference computePayloadChecksum and attachBackupChecksum explicitly to verify direct exports
    const recomputed = await computePayloadChecksum(bundlePayload);
    const reattached = await attachBackupChecksum(bundlePayload);
    assert(recomputed === reattached.checksum, 'computePayloadChecksum matches attachBackupChecksum');
    assert(typeof useToast === 'function', 'useToast hook exported cleanly');
  } finally {
    toast.warning = origWarn;
    delete (globalThis as any).__mockFreeStorageBytes;
    delete (globalThis as any).__forceStorageWarningToast;
    await clearWebStore();
    toast.clearAll();
  }

  console.log(`\nResults: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Fatal test failure:', err);
  process.exit(1);
});
