/** What the error screen does behind its buttons, kept apart from React so it can be tested. */

/** True when part of the app itself failed to load. React remembers that, so only a reload helps. */
export function isChunkLoadError(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /dynamically imported module|importing a module script failed|loading (css )?chunk|unable to preload css/i.test(text);
}

/** Saves a complete backup, receipts included, to the phone. Throws unless the file was written. */
export async function saveEmergencyBackup(): Promise<string> {
  const [{ generateChecksummedBackupPayload }, { exportToDevice }] = await Promise.all([
    import('@/features/data/backupsEngine'),
    import('@/core/files'),
  ]);
  const payload = await generateChecksummedBackupPayload({ mode: 'bundle' });
  return exportToDevice(`sovane_emergency_backup_${Date.now()}.json`, JSON.stringify(payload), 'application/json');
}
