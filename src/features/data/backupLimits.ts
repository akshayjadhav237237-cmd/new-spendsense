// Bound memory use before reading a selected file or decoding a JSON backup.
export const MAX_BACKUP_BYTES = 128 * 1024 * 1024;

export function assertBackupSize(size: number): void {
  if (size > MAX_BACKUP_BYTES) throw new Error('This backup exceeds the 128 MB import limit.');
}
