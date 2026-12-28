/**
 * SpendSense v2 - Receipts Integration Helper
 * 
 * Handles camera/gallery capture using @capacitor/camera with explicit permission checks,
 * EXIF orientation correction, file-picker web fallback, local persistent file storage,
 * and receipts SQLite table linkage.
 */

import { Capacitor, registerPlugin } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import {
  saveReceipt,
  deleteReceipt,
  readReceipt,
  readReceiptAsDataUrl,
  readReceiptBlob,
  exportToDevice,
  type SaveReceiptOptions,
} from '@/core/files';
import { receiptsRepo, type Receipt } from '@/db';
import { emitDataChange } from '@/core/data';
import { logWarn } from '@/core/logging';

export type ReceiptCaptureSource = 'camera' | 'photos';

export type ReceiptCaptureStatus =
  | 'success'
  | 'cancelled'
  | 'permission_denied'
  | 'error';

export interface ReceiptCaptureResult {
  status: ReceiptCaptureStatus;
  file: Blob | File | string | null;
  source: ReceiptCaptureSource;
  permission?: 'camera' | 'photos';
  permissionState?: string;
  canRetry?: boolean;
  canOpenSettings?: boolean;
  message?: string;
  rationale?: string;
}

export interface CaptureReceiptOptions {
  allowWebFallback?: boolean;
  isNative?: boolean;
  cameraPlugin?: Pick<typeof Camera, 'checkPermissions' | 'requestPermissions' | 'getPhoto'>;
  webPicker?: () => Promise<File | null>;
}

interface OcrSettingsBridge {
  openAppSettings(): Promise<{ opened: boolean }>;
}

const OcrSettingsPlugin = registerPlugin<OcrSettingsBridge>('OcrScanner');

/**
 * Returns user-friendly permission-denied title, inline message, and rationale copy.
 */
export function getPermissionDeniedCopy(source: ReceiptCaptureSource): {
  title: string;
  message: string;
  rationale: string;
} {
  if (source === 'camera') {
    return {
      title: 'Camera is off',
      message: 'Allow camera access to take receipt photos.',
      rationale:
        'Allow Camera access in settings, pick a photo from your files, or enter the expense manually.',
    };
  }

  return {
    title: 'Photos are off',
    message: 'Allow photo access to attach receipts.',
    rationale:
      'Allow Photos access in settings, browse files directly, or enter the expense manually.',
  };
}

/**
 * Classifies an error thrown by @capacitor/camera into cancellation, permission denial, or generic failure.
 */
export function classifyCameraError(
  err: unknown,
  source: ReceiptCaptureSource
): 'cancelled' | 'permission_denied' | 'error' {
  const msg = String((err as any)?.message || err || '').toLowerCase();

  if (
    msg.includes('cancel') ||
    msg.includes('dismiss') ||
    msg.includes('user did not') ||
    msg.includes('aborted')
  ) {
    return 'cancelled';
  }

  if (
    msg.includes('denied') ||
    msg.includes('permission') ||
    msg.includes('not authorized') ||
    msg.includes('unauthorized') ||
    msg.includes('restricted') ||
    msg.includes('access to camera') ||
    msg.includes('access to photo')
  ) {
    return 'permission_denied';
  }

  // Some Android ROMs throw SecurityException without the word "denied"
  if (msg.includes('securityexception') || (source === 'camera' && msg.includes('camera access'))) {
    return 'permission_denied';
  }

  return 'error';
}

/**
 * Opens Android App Info / Permissions settings on native devices so users can
 * re-enable permanently denied Camera or Photo Gallery permissions.
 */
export async function openReceiptPermissionSettings(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) {
    return false;
  }

  try {
    const res = await OcrSettingsPlugin.openAppSettings();
    return Boolean(res?.opened);
  } catch (err) {
    void logWarn('APP', '[receiptHelper] Could not open native app settings:', { where: 'receiptHelper.openReceiptPermissionSettings' });
    return false;
  }
}

/**
 * Triggers native camera capture or gallery picker with explicit permission handling,
 * EXIF orientation correction, and structured status result without throwing unhandled rejections.
 */
export async function captureReceiptDetailed(
  source: ReceiptCaptureSource = 'camera',
  options: CaptureReceiptOptions = {}
): Promise<ReceiptCaptureResult> {
  const isNative = options.isNative ?? Capacitor.isNativePlatform();
  const camera = options.cameraPlugin ?? Camera;
  const allowWebFallback = options.allowWebFallback ?? false;
  const permKey: 'camera' | 'photos' = source === 'camera' ? 'camera' : 'photos';

  if (isNative) {
    try {
      // 1. Check and request permission explicitly before invoking camera/gallery
      if (typeof camera.checkPermissions === 'function') {
        const status = await camera.checkPermissions();
        let currentState = status?.[permKey];

        if (currentState === 'prompt' || currentState === 'prompt-with-rationale') {
          if (typeof camera.requestPermissions === 'function') {
            const requested = await camera.requestPermissions({ permissions: [permKey] });
            currentState = requested?.[permKey] ?? currentState;
          }
        }

        if (currentState === 'denied' || currentState === 'prompt-with-rationale') {
          const copy = getPermissionDeniedCopy(source);
          return {
            status: 'permission_denied',
            file: null,
            source,
            permission: permKey,
            permissionState: currentState,
            canRetry: currentState === 'prompt-with-rationale',
            canOpenSettings: true,
            message: copy.message,
            rationale: copy.rationale,
          };
        }
      }

      // 2. Capture photo with correctOrientation: true so EXIF rotation is applied upfront
      const photo = await camera.getPhoto({
        quality: 85,
        allowEditing: false,
        resultType: CameraResultType.Uri,
        correctOrientation: true,
        source: source === 'camera' ? CameraSource.Camera : CameraSource.Photos,
      });

      const fileOrUri = photo?.webPath || photo?.path || null;
      if (fileOrUri) {
        return {
          status: 'success',
          file: fileOrUri,
          source,
        };
      }

      return {
        status: 'cancelled',
        file: null,
        source,
      };
    } catch (err: unknown) {
      const kind = classifyCameraError(err, source);
      if (kind === 'cancelled') {
        return {
          status: 'cancelled',
          file: null,
          source,
        };
      }

      if (kind === 'permission_denied') {
        const copy = getPermissionDeniedCopy(source);
        return {
          status: 'permission_denied',
          file: null,
          source,
          permission: permKey,
          permissionState: 'denied',
          canRetry: false,
          canOpenSettings: true,
          message: copy.message,
          rationale: copy.rationale,
        };
      }

      void logWarn('APP', '[receiptHelper] Camera error:', { where: 'receiptHelper.captureReceiptDetailed' });
      if (!allowWebFallback) {
        return {
          status: 'error',
          file: null,
          source,
          message:
            (err as any)?.message ||
            (source === 'camera'
              ? 'Camera is unavailable on this device. You can choose a file or enter details manually.'
              : "Couldn't open photo gallery. You can choose a file or enter details manually."),
        };
      }
    }
  }

  // Web Browser / Explicit fallback to file input
  try {
    const picker =
      options.webPicker ??
      (() =>
        pickFileFallback(
          source === 'camera'
            ? { accept: 'image/*', capture: 'environment' }
            : { accept: 'image/*,application/pdf' }
        ));
    const picked = await picker();
    if (picked) {
      return {
        status: 'success',
        file: picked,
        source,
      };
    }
    return {
      status: 'cancelled',
      file: null,
      source,
    };
  } catch (err: unknown) {
    return {
      status: 'error',
      file: null,
      source,
      message: (err as any)?.message || "Couldn't pick receipt file.",
    };
  }
}

/**
 * Backwards-compatible receipt capture helper returning the selected File/Blob/URI or null.
 * Never throws unhandled rejections on permission denial or cancellation.
 */
export async function captureReceipt(
  source: ReceiptCaptureSource = 'camera'
): Promise<Blob | File | string | null> {
  const result = await captureReceiptDetailed(source, { allowWebFallback: true });
  return result.status === 'success' ? result.file : null;
}

/**
 * Browser file input fallback for selecting receipts.
 */
export function pickFileFallback(options?: {
  accept?: string;
  capture?: string;
}): Promise<File | null> {
  if (typeof document === 'undefined') {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = options?.accept || 'image/*,application/pdf';
    if (options?.capture) {
      input.setAttribute('capture', options.capture);
    }
    input.style.display = 'none';

    let resolved = false;

    const cleanup = () => {
      if (input.parentNode) {
        input.parentNode.removeChild(input);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', onFocusCheck);
      }
    };

    const onFocusCheck = () => {
      setTimeout(() => {
        if (!resolved) {
          resolved = true;
          cleanup();
          resolve(null);
        }
      }, 500);
    };

    input.onchange = (e: Event) => {
      if (resolved) return;
      resolved = true;
      cleanup();
      const target = e.target as HTMLInputElement;
      const file = target.files?.[0] || null;
      resolve(file);
    };

    document.body.appendChild(input);
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', onFocusCheck);
    }
    input.click();
  });
}

/**
 * Saves a receipt file to persistent storage and links it to the expense in the database.
 * Downscales images to max long edge 1600px, corrects EXIF orientation, and compresses to JPEG quality 80.
 */
export async function saveExpenseReceipt(
  expenseId: string,
  fileOrBlobOrUri: Blob | File | string,
  options?: SaveReceiptOptions
): Promise<Receipt> {
  const savedInfo = await saveReceipt(fileOrBlobOrUri, expenseId, options);

  let mimeType = savedInfo.mimeType || 'image/jpeg';
  if (!savedInfo.mimeType) {
    if (typeof fileOrBlobOrUri === 'string' && fileOrBlobOrUri.toLowerCase().endsWith('.pdf')) {
      mimeType = 'application/pdf';
    } else if (typeof File !== 'undefined' && fileOrBlobOrUri instanceof File && fileOrBlobOrUri.type === 'application/pdf') {
      mimeType = 'application/pdf';
    } else if (typeof Blob !== 'undefined' && fileOrBlobOrUri instanceof Blob && fileOrBlobOrUri.type === 'application/pdf') {
      mimeType = 'application/pdf';
    }
  }

  const receipt = await receiptsRepo.create({
    expense_id: expenseId,
    file_path: savedInfo.filePath,
    mime_type: mimeType,
    file_size: savedInfo.fileSize,
  });

  emitDataChange('expenses:changed', { expenseId, receiptId: receipt.id });

  return receipt;
}

/**
 * Swaps an expense's receipt for a new one. The new one is saved first, so when that
 * fails (full storage, unreadable photo) the expense still has its old receipt.
 */
export async function replaceExpenseReceipts(
  expenseId: string,
  fileOrBlobOrUri: Blob | File | string,
  options?: SaveReceiptOptions
): Promise<Receipt> {
  const old = await receiptsRepo.getByExpenseId(expenseId);
  const receipt = await saveExpenseReceipt(expenseId, fileOrBlobOrUri, options);
  await deleteReceipts(old.filter((r) => r.file_path !== receipt.file_path));
  emitDataChange('expenses:changed', { expenseId, receiptId: receipt.id });
  return receipt;
}

/**
 * Deletes all receipts attached to an expense.
 */
export async function deleteExpenseReceipts(expenseId: string): Promise<void> {
  await deleteReceipts(await receiptsRepo.getByExpenseId(expenseId));
  emitDataChange('expenses:changed', { expenseId });
}

async function deleteReceipts(receipts: Receipt[]): Promise<void> {
  for (const rcpt of receipts) {
    try {
      await deleteReceipt(rcpt.file_path);
    } catch (err) {
      void logWarn('APP', '[receiptHelper] Could not delete receipt file:', { where: 'receiptHelper.deleteReceipts' });
    }
    await receiptsRepo.delete(rcpt.id);
  }
}

/**
 * Gets the primary receipt for an expense, if one exists.
 */
export async function getExpenseReceipt(expenseId: string): Promise<Receipt | null> {
  const receipts = await receiptsRepo.getByExpenseId(expenseId);
  return receipts[0] || null;
}

/**
 * Resolves receipt URL for viewing (persistent across app restarts).
 */
export async function getReceiptViewUrl(filePath: string): Promise<string> {
  return await readReceipt(filePath);
}

/**
 * Resolves receipt directly to a base64 data URI fallback if WebView file src fails.
 */
export async function getReceiptDataUrlFallback(filePath: string): Promise<string> {
  return await readReceiptAsDataUrl(filePath);
}

/**
 * Exports receipt to device documents or downloads in browser.
 */
export async function exportReceiptToDevice(receipt: Receipt): Promise<string> {
  const blob = await readReceiptBlob(receipt.file_path);
  const ext = receipt.mime_type === 'application/pdf' ? 'pdf' : 'jpg';
  const filename = `receipt_${receipt.expense_id}_${receipt.id.slice(-6)}.${ext}`;
  return await exportToDevice(filename, blob, receipt.mime_type || 'image/jpeg');
}
