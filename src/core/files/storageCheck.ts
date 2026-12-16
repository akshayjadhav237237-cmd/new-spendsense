/**
 * SpendSense v2 - Storage Space Monitoring & Safeguards
 * 
 * Verifies available device disk space before creating backups or saving receipts.
 * Emits low storage warnings when available space is below 200 MB.
 */

import { toast } from '@/ui/useToast';

export const LOW_STORAGE_THRESHOLD_BYTES = 200 * 1024 * 1024; // 200 MB (209,715,200 bytes)
export const LOW_STORAGE_WARNING_MESSAGE =
  'Low storage space (<200MB available). Please free up space to ensure reliable backups.';

let lastStorageWarningTime = 0;
const WARNING_COOLDOWN_MS = 30 * 1000; // Throttle toast to at most once per 30s during normal operations

/**
 * Queries available device disk space in bytes.
 * Checks Android native bridge (StatFs), then web/WebView navigator.storage.estimate().
 */
export async function getAvailableStorageBytes(): Promise<number | null> {
  const globalObj = typeof window !== 'undefined' ? (window as any) : (typeof globalThis !== 'undefined' ? (globalThis as any) : undefined);

  // Test mock override for unit/E2E test suites
  if (globalObj && globalObj.__mockFreeStorageBytes !== undefined) {
    const val = Number(globalObj.__mockFreeStorageBytes);
    return isNaN(val) ? null : val;
  }

  // 1. Android Native bridge via window.AndroidStorageBridge or AndroidThemeBridge
  if (globalObj) {
    if (globalObj.AndroidStorageBridge?.getFreeDiskSpaceBytes) {
      try {
        const bytes = Number(globalObj.AndroidStorageBridge.getFreeDiskSpaceBytes());
        if (!isNaN(bytes) && bytes >= 0) return bytes;
      } catch {}
    }
    if (globalObj.AndroidThemeBridge?.getFreeDiskSpaceBytes) {
      try {
        const bytes = Number(globalObj.AndroidThemeBridge.getFreeDiskSpaceBytes());
        if (!isNaN(bytes) && bytes >= 0) return bytes;
      } catch {}
    }
  }

  // 2. Web / WebView navigator.storage.estimate()
  if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.estimate) {
    try {
      const estimate = await navigator.storage.estimate();
      if (estimate.quota !== undefined && estimate.usage !== undefined) {
        return Math.max(0, estimate.quota - estimate.usage);
      }
    } catch {}
  }

  return null;
}

/**
 * Checks available storage. If below 200 MB, displays the required low storage warning toast.
 */
export async function checkFreeStorage(emitToast = true): Promise<{ isLow: boolean; freeBytes: number | null }> {
  const globalObj = typeof window !== 'undefined' ? (window as any) : (typeof globalThis !== 'undefined' ? (globalThis as any) : undefined);
  const freeBytes = await getAvailableStorageBytes();
  if (freeBytes !== null && freeBytes < LOW_STORAGE_THRESHOLD_BYTES) {
    const now = Date.now();
    const shouldForce = globalObj && globalObj.__forceStorageWarningToast;
    if (emitToast && (now - lastStorageWarningTime > WARNING_COOLDOWN_MS || shouldForce)) {
      lastStorageWarningTime = now;
      toast.warning(LOW_STORAGE_WARNING_MESSAGE, { duration: 6000 });
    }
    return { isLow: true, freeBytes };
  }
  return { isLow: false, freeBytes };
}
