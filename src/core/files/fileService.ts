/**
 * SpendSense v2 - File & Receipt Service
 * 
 * Provides unified file management for receipt images and data exports across
 * Native Capacitor platforms (Android/iOS) and Web browsers (IndexedDB / Blob URLs).
 */

import { Capacitor, registerPlugin } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import {
  saveFileToWebStore,
  getFileFromWebStore,
  deleteFileFromWebStore,
  type StoredReceiptFile,
} from './webStore';
import { checkFreeStorage } from './storageCheck';
import { logError, logWarn } from '@/core/logging';

export const MAX_RECEIPT_LONG_EDGE = 1600;
export const DEFAULT_RECEIPT_JPEG_QUALITY = 0.80;

export interface SavedReceiptInfo {
  filePath: string;
  fileName: string;
  fileSize: number;
  mimeType?: string;
}

export interface ReceiptPlatformAdapter {
  isNative?: boolean;
  convertFileSrc?: (uri: string) => string;
  filesystem?: Pick<typeof Filesystem, 'writeFile' | 'getUri' | 'readFile' | 'deleteFile'>;
}

export interface SaveReceiptOptions {
  preserveOriginal?: boolean;
  maxLongEdge?: number; // default: 1600
  quality?: number;     // default: 0.80
  platform?: ReceiptPlatformAdapter;
}

export interface ReadReceiptOptions {
  platform?: ReceiptPlatformAdapter;
}

export interface CompressedImageResult {
  blob: Blob;
  mimeType: string;
  size: number;
  width?: number;
  height?: number;
  wasCompressed: boolean;
  exifOrientation?: number;
}

export interface DownscaledDimensions {
  width: number;
  height: number;
  uprightWidth: number;
  uprightHeight: number;
  swapped: boolean;
}

function inferExtension(mimeType?: string): string {
  if (mimeType) {
    if (mimeType.includes('png')) return 'png';
    if (mimeType.includes('webp')) return 'webp';
    if (mimeType.includes('pdf')) return 'pdf';
    if (mimeType.includes('jpeg') || mimeType.includes('jpg')) return 'jpg';
  }
  return 'jpg';
}

function inferMimeTypeFromPath(filePath: string): string {
  const clean = filePath.split('?')[0].split('#')[0].toLowerCase();
  if (clean.endsWith('.pdf')) return 'application/pdf';
  if (clean.endsWith('.png')) return 'image/png';
  if (clean.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

/**
 * Returns true if the EXIF orientation swaps width and height (90 / 270 deg rotations).
 */
export function isOrientationSwappingDimensions(orientation: number): boolean {
  return orientation >= 5 && orientation <= 8;
}

/**
 * Maps an EXIF orientation value (1..8) to clockwise rotation degrees (0, 90, 180, 270).
 */
export function getOrientationRotationDegrees(orientation: number): 0 | 90 | 180 | 270 {
  switch (orientation) {
    case 5:
    case 6:
      return 90;
    case 3:
    case 4:
      return 180;
    case 7:
    case 8:
      return 270;
    default:
      return 0;
  }
}

/**
 * Parses EXIF Orientation tag (0x0112) from the header bytes of a JPEG buffer.
 * Returns 1 (normal) if the buffer is not a JPEG or has no EXIF orientation tag.
 */
export function parseExifOrientation(buffer: ArrayBuffer): number {
  const view = new DataView(buffer);
  if (view.byteLength < 4 || view.getUint16(0, false) !== 0xffd8) {
    return 1;
  }

  let offset = 2;
  while (offset + 2 <= view.byteLength) {
    if (view.getUint8(offset) !== 0xff) break;
    // Skip JPEG fill bytes 0xFF
    if (view.getUint8(offset + 1) === 0xff) {
      offset += 1;
      continue;
    }

    const marker = view.getUint16(offset, false);
    // Stop at Start of Scan or End of Image
    if (marker === 0xffda || marker === 0xffd9) break;
    // Standalone markers (RST0-RST7, TEM) have no length
    if (marker === 0xff01 || (marker >= 0xffd0 && marker <= 0xffd7)) {
      offset += 2;
      continue;
    }

    if (offset + 4 > view.byteLength) break;
    const segLength = view.getUint16(offset + 2, false);
    if (segLength < 2) break;

    if (marker === 0xffe1 && offset + 10 <= view.byteLength) {
      // Check "Exif\0\0"
      if (
        view.getUint32(offset + 4, false) === 0x45786966 &&
        view.getUint16(offset + 8, false) === 0x0000
      ) {
        const tiffStart = offset + 10;
        if (tiffStart + 8 <= view.byteLength) {
          const byteOrder = view.getUint16(tiffStart, false);
          if (byteOrder === 0x4949 || byteOrder === 0x4d4d) {
            const littleEndian = byteOrder === 0x4949;
            if (view.getUint16(tiffStart + 2, littleEndian) === 0x002a) {
              const ifdOffset = view.getUint32(tiffStart + 4, littleEndian);
              const ifdStart = tiffStart + ifdOffset;
              if (ifdStart + 2 <= view.byteLength) {
                const entryCount = view.getUint16(ifdStart, littleEndian);
                for (let i = 0; i < entryCount; i++) {
                  const entryOffset = ifdStart + 2 + i * 12;
                  if (entryOffset + 12 > view.byteLength) break;
                  const tag = view.getUint16(entryOffset, littleEndian);
                  if (tag === 0x0112) {
                    const value = view.getUint16(entryOffset + 8, littleEndian);
                    return value >= 1 && value <= 8 ? value : 1;
                  }
                }
              }
            }
          }
        }
        return 1;
      }
    }

    offset += 2 + segLength;
  }

  return 1;
}

/**
 * Parses raw unrotated pixel dimensions from JPEG SOFn frame markers.
 */
export function parseJpegDimensions(
  buffer: ArrayBuffer
): { width: number; height: number } | null {
  const view = new DataView(buffer);
  if (view.byteLength < 4 || view.getUint16(0, false) !== 0xffd8) {
    return null;
  }

  let offset = 2;
  while (offset + 2 <= view.byteLength) {
    if (view.getUint8(offset) !== 0xff) break;
    if (view.getUint8(offset + 1) === 0xff) {
      offset += 1;
      continue;
    }

    const marker = view.getUint16(offset, false);
    if (marker === 0xffda || marker === 0xffd9) break;
    if (marker === 0xff01 || (marker >= 0xffd0 && marker <= 0xffd7)) {
      offset += 2;
      continue;
    }

    if (offset + 4 > view.byteLength) break;
    const segLength = view.getUint16(offset + 2, false);
    if (segLength < 2) break;

    const isSofMarker =
      marker >= 0xffc0 &&
      marker <= 0xffcf &&
      marker !== 0xffc4 &&
      marker !== 0xffc8 &&
      marker !== 0xffcc;

    if (isSofMarker && offset + 9 <= view.byteLength) {
      const height = view.getUint16(offset + 5, false);
      const width = view.getUint16(offset + 7, false);
      if (width > 0 && height > 0) {
        return { width, height };
      }
    }

    offset += 2 + segLength;
  }

  return null;
}

/**
 * Computes upright target dimensions clamped so the long edge never exceeds maxLongEdge.
 */
export function computeDownscaledDimensions(
  rawWidth: number,
  rawHeight: number,
  maxLongEdge: number = MAX_RECEIPT_LONG_EDGE,
  orientation: number = 1
): DownscaledDimensions {
  const safeW = Math.max(1, Math.round(rawWidth));
  const safeH = Math.max(1, Math.round(rawHeight));
  const swapped = isOrientationSwappingDimensions(orientation);
  const uprightWidth = swapped ? safeH : safeW;
  const uprightHeight = swapped ? safeW : safeH;

  const longEdge = Math.max(uprightWidth, uprightHeight);
  if (longEdge <= maxLongEdge) {
    return {
      width: uprightWidth,
      height: uprightHeight,
      uprightWidth,
      uprightHeight,
      swapped,
    };
  }

  const scale = maxLongEdge / longEdge;
  return {
    width: Math.max(1, Math.round(uprightWidth * scale)),
    height: Math.max(1, Math.round(uprightHeight * scale)),
    uprightWidth,
    uprightHeight,
    swapped,
  };
}

/**
 * Applies the 2D canvas transform needed to draw an image upright for the given EXIF orientation,
 * returning the pre-transform drawWidth and drawHeight to pass to ctx.drawImage().
 */
export function applyExifCanvasTransform(
  ctx: Pick<CanvasRenderingContext2D, 'transform'>,
  orientation: number,
  targetWidth: number,
  targetHeight: number
): { drawWidth: number; drawHeight: number } {
  switch (orientation) {
    case 2:
      ctx.transform(-1, 0, 0, 1, targetWidth, 0);
      return { drawWidth: targetWidth, drawHeight: targetHeight };
    case 3:
      ctx.transform(-1, 0, 0, -1, targetWidth, targetHeight);
      return { drawWidth: targetWidth, drawHeight: targetHeight };
    case 4:
      ctx.transform(1, 0, 0, -1, 0, targetHeight);
      return { drawWidth: targetWidth, drawHeight: targetHeight };
    case 5:
      ctx.transform(0, 1, 1, 0, 0, 0);
      return { drawWidth: targetHeight, drawHeight: targetWidth };
    case 6:
      ctx.transform(0, 1, -1, 0, targetWidth, 0);
      return { drawWidth: targetHeight, drawHeight: targetWidth };
    case 7:
      ctx.transform(0, -1, -1, 0, targetWidth, targetHeight);
      return { drawWidth: targetHeight, drawHeight: targetWidth };
    case 8:
      ctx.transform(0, -1, 1, 0, 0, targetHeight);
      return { drawWidth: targetHeight, drawHeight: targetWidth };
    default:
      return { drawWidth: targetWidth, drawHeight: targetHeight };
  }
}

/**
 * Normalizes any legacy or current receipt path into a canonical persistent identifier:
 * - "idb://receipts/<name>" -> unchanged
 * - "receipts/<name>" -> unchanged
 * - "file:///.../receipts/<name>" or "http(s)://.../receipts/<name>" -> "receipts/<name>"
 * - bare "<name>.jpg" -> "receipts/<name>.jpg"
 *
 * Only the last segment is kept, so a stored path can never point outside the receipts folder.
 */
export function normalizeReceiptPath(filePath: string): string {
  if (!filePath) return '';
  const trimmed = filePath.trim();
  const withoutQuery = trimmed.split('?')[0].split('#')[0];
  const fileName = withoutQuery.split(/[\\/]/).pop() || '';
  if (/(^|\/)receipts\//.test(withoutQuery)) {
    if (!fileName || fileName === '.' || fileName === '..') return '';
    return withoutQuery.startsWith('idb://receipts/')
      ? `idb://receipts/${fileName}`
      : `receipts/${fileName}`;
  }
  if (!withoutQuery.includes('/') && !withoutQuery.includes(':')) {
    return `receipts/${withoutQuery}`;
  }
  return trimmed;
}

/**
 * Converts a data URL (e.g. data:image/png;base64,...) to a standard Blob.
 */
function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(',');
  const mime = parts[0].match(/:(.*?);/)?.[1] || 'image/jpeg';
  const binaryString = atob(parts[1] || '');
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const clean = base64.includes(',') ? base64.split(',')[1] : base64;
  const binaryString = atob(clean);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

/**
 * Converts a Blob or File to a raw base64 string (without the data URI prefix).
 */
function blobToBase64(blob: Blob): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = reader.result as string;
        const base64 = result.includes(',') ? result.split(',')[1] : result;
        resolve(base64);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  return blob.arrayBuffer().then((buf) => {
    const bytes = new Uint8Array(buf);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  });
}

/**
 * Resolves an arbitrary fileOrBlob input into a consistent Blob, MIME type, and size.
 */
async function resolveInput(
  fileOrBlob: Blob | File | string
): Promise<{ blob: Blob; mimeType: string; size: number; extension: string }> {
  if (typeof fileOrBlob === 'string') {
    if (fileOrBlob.startsWith('data:')) {
      const blob = dataUrlToBlob(fileOrBlob);
      const mime = blob.type || 'image/jpeg';
      const ext = inferExtension(mime);
      return { blob, mimeType: mime, size: blob.size, extension: ext };
    }

    if (fileOrBlob.startsWith('idb://receipts/')) {
      const fileId = fileOrBlob.replace('idb://receipts/', '');
      const stored = await getFileFromWebStore(fileId);
      if (!stored) {
        throw new Error(`Receipt file ${fileId} not found in web store.`);
      }
      const mime = stored.mimeType || stored.blob.type || 'image/jpeg';
      return { blob: stored.blob, mimeType: mime, size: stored.blob.size, extension: inferExtension(mime) };
    }

    if (fileOrBlob.startsWith('blob:') || fileOrBlob.startsWith('http://') || fileOrBlob.startsWith('https://')) {
      const res = await fetch(fileOrBlob);
      if (!res.ok) {
        throw new Error(`Couldn't read receipt URI (${res.status})`);
      }
      const blob = await res.blob();
      const mime = blob.type || inferMimeTypeFromPath(fileOrBlob);
      return { blob, mimeType: mime, size: blob.size, extension: inferExtension(mime) };
    }

    const isFileOrContentUri =
      fileOrBlob.startsWith('file:') ||
      fileOrBlob.startsWith('content:') ||
      fileOrBlob.startsWith('/') ||
      fileOrBlob.startsWith('receipts/');

    if (isFileOrContentUri) {
      const mime = inferMimeTypeFromPath(fileOrBlob);
      if (Capacitor.isNativePlatform()) {
        try {
          const readRes = fileOrBlob.startsWith('receipts/')
            ? await Filesystem.readFile({ path: normalizeReceiptPath(fileOrBlob), directory: Directory.Data })
            : await Filesystem.readFile({ path: fileOrBlob });
          const dataStr = typeof readRes.data === 'string' ? readRes.data : await blobToBase64(readRes.data);
          const blob = base64ToBlob(dataStr, mime);
          return { blob, mimeType: mime, size: blob.size, extension: inferExtension(mime) };
        } catch {
          const converted = Capacitor.convertFileSrc(fileOrBlob);
          const res = await fetch(converted);
          if (!res.ok) {
            throw new Error(`Couldn't read native receipt file: ${fileOrBlob}`);
          }
          const blob = await res.blob();
          const finalMime = blob.type || mime;
          return { blob, mimeType: finalMime, size: blob.size, extension: inferExtension(finalMime) };
        }
      }

      if (fileOrBlob.startsWith('receipts/')) {
        const fileId = fileOrBlob.replace('receipts/', '');
        const stored = await getFileFromWebStore(fileId);
        if (stored) {
          const storedMime = stored.mimeType || stored.blob.type || mime;
          return { blob: stored.blob, mimeType: storedMime, size: stored.blob.size, extension: inferExtension(storedMime) };
        }
      }
    }

    // Raw string content
    const blob = new Blob([fileOrBlob], { type: 'text/plain' });
    return { blob, mimeType: 'text/plain', size: blob.size, extension: 'txt' };
  }

  // Blob or File
  const mime = fileOrBlob.type || 'image/jpeg';
  let ext = 'jpg';
  if (typeof File !== 'undefined' && fileOrBlob instanceof File && fileOrBlob.name) {
    const parts = fileOrBlob.name.split('.');
    if (parts.length > 1) {
      ext = parts.pop()!.toLowerCase();
    }
  } else {
    ext = inferExtension(mime);
  }

  return {
    blob: fileOrBlob,
    mimeType: mime,
    size: fileOrBlob.size,
    extension: ext,
  };
}

function browserAutoAppliesExifOrientation(): boolean {
  try {
    return (
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('image-orientation', 'from-image')
    );
  } catch {
    return false;
  }
}

/**
 * Downscales and compresses a receipt image:
 * - Reads EXIF orientation and rotates upright BEFORE compression (avoiding double rotation).
 * - Downscales so maximum long edge does NOT exceed 1600 px (preserving aspect ratio).
 * - Compresses to JPEG quality 80 (0.80).
 * - Preserves original if preserveOriginal is true or if input is a PDF.
 */
export async function compressReceiptImage(
  fileOrBlob: Blob | File | string,
  options: SaveReceiptOptions = {}
): Promise<CompressedImageResult> {
  const maxLongEdge = options.maxLongEdge ?? MAX_RECEIPT_LONG_EDGE;
  const quality = options.quality ?? DEFAULT_RECEIPT_JPEG_QUALITY;

  const resolved = await resolveInput(fileOrBlob);

  // Inspect EXIF orientation from header bytes (first 128 KB only to avoid loading 12MP+ buffers)
  let exifOrientation = 1;
  let jpegDims: { width: number; height: number } | null = null;
  if (resolved.mimeType !== 'application/pdf' && typeof resolved.blob.slice === 'function') {
    try {
      const headerBuffer = await resolved.blob.slice(0, 131072).arrayBuffer();
      exifOrientation = parseExifOrientation(headerBuffer);
      jpegDims = parseJpegDimensions(headerBuffer);
    } catch {
      exifOrientation = 1;
    }
  }

  // Bypass compression if preserveOriginal is set or file is PDF
  if (options.preserveOriginal || resolved.mimeType === 'application/pdf') {
    return {
      blob: resolved.blob,
      mimeType: resolved.mimeType,
      size: resolved.size,
      wasCompressed: false,
      exifOrientation,
    };
  }

  // Allow test environments to inject a deterministic compressor hook
  if (typeof (globalThis as any).__MOCK_IMAGE_COMPRESSOR__ === 'function') {
    return await (globalThis as any).__MOCK_IMAGE_COMPRESSOR__(resolved.blob, {
      maxLongEdge,
      quality,
      preserveOriginal: options.preserveOriginal,
      exifOrientation,
      jpegDimensions: jpegDims,
    });
  }

  // In Browser / WebView / DOM environment
  if (typeof document !== 'undefined') {
    let bitmap: ImageBitmap | null = null;
    let objectUrl: string | null = null;
    let sourceElement: CanvasImageSource | null = null;
    let decodedWidth = 0;
    let decodedHeight = 0;
    let preResizedAtDecode = false;

    try {
      if (typeof createImageBitmap === 'function') {
        // When image is upright (orientation 1) and oversized, decode-time resizing avoids OOM on 12MP+ images
        if (
          exifOrientation === 1 &&
          jpegDims &&
          Math.max(jpegDims.width, jpegDims.height) > maxLongEdge
        ) {
          const preTarget = computeDownscaledDimensions(jpegDims.width, jpegDims.height, maxLongEdge, 1);
          try {
            bitmap = await createImageBitmap(resolved.blob, {
              resizeWidth: preTarget.width,
              resizeHeight: preTarget.height,
              resizeQuality: 'high',
            });
            preResizedAtDecode = true;
          } catch {
            bitmap = await createImageBitmap(resolved.blob);
          }
        } else {
          bitmap = await createImageBitmap(resolved.blob);
        }

        sourceElement = bitmap;
        decodedWidth = bitmap.width;
        decodedHeight = bitmap.height;
      } else {
        objectUrl = URL.createObjectURL(resolved.blob);
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const image = new Image();
          image.onload = () => resolve(image);
          image.onerror = (err) => reject(new Error("Couldn't load image for compression: " + err));
          image.src = objectUrl!;
        });
        sourceElement = img;
        decodedWidth = img.naturalWidth || img.width;
        decodedHeight = img.naturalHeight || img.height;
      }

      // Determine whether the decoder already applied EXIF orientation so we never double-rotate
      let effectiveOrientation = exifOrientation;
      if (exifOrientation !== 1) {
        if (isOrientationSwappingDimensions(exifOrientation) && jpegDims && jpegDims.width !== jpegDims.height) {
          if (decodedWidth === jpegDims.height && decodedHeight === jpegDims.width) {
            effectiveOrientation = 1; // Browser already rotated upright
          } else if (decodedWidth === jpegDims.width && decodedHeight === jpegDims.height) {
            effectiveOrientation = exifOrientation; // Browser left raw pixels unrotated
          } else if (browserAutoAppliesExifOrientation()) {
            effectiveOrientation = 1;
          }
        } else if (browserAutoAppliesExifOrientation()) {
          effectiveOrientation = 1;
        }
      }

      const dims = preResizedAtDecode
        ? { width: decodedWidth, height: decodedHeight }
        : computeDownscaledDimensions(decodedWidth, decodedHeight, maxLongEdge, effectiveOrientation);

      const canvas = document.createElement('canvas');
      canvas.width = dims.width;
      canvas.height = dims.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Canvas 2D rendering context unavailable');
      }

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      const { drawWidth, drawHeight } = applyExifCanvasTransform(
        ctx,
        effectiveOrientation,
        dims.width,
        dims.height
      );
      ctx.drawImage(sourceElement, 0, 0, drawWidth, drawHeight);

      const compressedBlob = await new Promise<Blob>((resolve, reject) => {
        if (typeof canvas.toBlob === 'function') {
          canvas.toBlob(
            (b) => {
              if (b) resolve(b);
              else reject(new Error('Canvas image compression failed'));
            },
            'image/jpeg',
            quality
          );
        } else {
          try {
            const dataUrl = canvas.toDataURL('image/jpeg', quality);
            resolve(dataUrlToBlob(dataUrl));
          } catch (err) {
            reject(err);
          }
        }
      });

      // Release backing canvas store immediately to minimize peak memory on mobile WebViews
      canvas.width = 0;
      canvas.height = 0;

      return {
        blob: compressedBlob,
        mimeType: 'image/jpeg',
        size: compressedBlob.size,
        width: dims.width,
        height: dims.height,
        wasCompressed: true,
        exifOrientation,
      };
    } finally {
      if (bitmap && typeof bitmap.close === 'function') {
        bitmap.close();
      }
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    }
  }

  // Headless Node environment fallback (no DOM and no mock hook)
  return {
    blob: resolved.blob,
    mimeType: resolved.mimeType,
    size: resolved.size,
    wasCompressed: false,
    exifOrientation,
  };
}

let lastReceiptStamp = 0;

/**
 * Saves a receipt image or document to persistent storage.
 * On Native devices, saves to Capacitor Filesystem (Directory.Data/receipts) and returns
 * the persistent relative path (`receipts/<fileName>`) — NEVER a transient blob/cache URI.
 * On Web browsers, saves to persistent IndexedDB store (`idb://receipts/<fileName>`).
 */
export async function saveReceipt(
  fileOrBlob: Blob | File | string,
  expenseId: string,
  options?: SaveReceiptOptions
): Promise<SavedReceiptInfo> {
  await checkFreeStorage(true);

  const effectiveOptions: SaveReceiptOptions = { ...options };
  if (effectiveOptions.preserveOriginal === undefined) {
    try {
      const { settingsRepo } = await import('@/db/repositories/settings');
      const preserveSetting = await settingsRepo.get('receipt_preserve_original');
      if (preserveSetting === '1') {
        effectiveOptions.preserveOriginal = true;
      }
    } catch {
      // Ignore DB lookup if not available
    }
  }

  const compressed = await compressReceiptImage(fileOrBlob, effectiveOptions);
  const blob = compressed.blob;
  const mimeType = compressed.mimeType;
  const size = compressed.size;
  const extension =
    mimeType === 'application/pdf'
      ? 'pdf'
      : compressed.wasCompressed
      ? 'jpg'
      : inferExtension(mimeType);

  // Two photos saved for the same expense in the same millisecond must not share a file
  const timestamp = Math.max(Date.now(), lastReceiptStamp + 1);
  lastReceiptStamp = timestamp;
  const sanitizedId = expenseId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `rcpt_${sanitizedId}_${timestamp}.${extension}`;

  const isNative = options?.platform?.isNative ?? Capacitor.isNativePlatform();
  const fs = options?.platform?.filesystem ?? Filesystem;

  if (isNative) {
    try {
      const base64Data = await blobToBase64(blob);
      const relativePath = `receipts/${fileName}`;

      await fs.writeFile({
        path: relativePath,
        data: base64Data,
        directory: Directory.Data,
        recursive: true,
      });

      // Return persistent Directory.Data relative path so restarts/reinstalls resolve cleanly
      return {
        filePath: relativePath,
        fileName,
        fileSize: size,
        mimeType,
      };
    } catch (err) {
      void logWarn('APP', '[Filesystem Native] Failed to write to native filesystem, trying web fallback:', { where: 'fileService.saveReceipt' });
    }
  }

  const storedFile: StoredReceiptFile = {
    id: fileName,
    name: fileName,
    blob,
    mimeType,
    size,
    createdAt: timestamp,
  };

  await saveFileToWebStore(storedFile);

  return {
    filePath: `idb://receipts/${fileName}`,
    fileName,
    fileSize: size,
    mimeType,
  };
}

/**
 * Reads a persisted receipt directly as a base64 `data:` URI.
 * Used as a rock-solid fallback when WebView `_capacitor_file_` URLs fail to load.
 */
export async function readReceiptAsDataUrl(
  filePath: string,
  options?: ReadReceiptOptions
): Promise<string> {
  if (!filePath) {
    throw new Error('Invalid empty filePath provided to readReceiptAsDataUrl.');
  }

  if (filePath.startsWith('data:')) {
    return filePath;
  }

  if (filePath.startsWith('idb://receipts/')) {
    const fileId = filePath.replace('idb://receipts/', '');
    const file = await getFileFromWebStore(fileId);
    if (!file) {
      throw new Error(`Receipt file with ID ${fileId} not found in web store.`);
    }
    const base64 = await blobToBase64(file.blob);
    const mime = file.mimeType || file.blob.type || inferMimeTypeFromPath(fileId);
    return `data:${mime};base64,${base64}`;
  }

  const normalized = normalizeReceiptPath(filePath);
  const mime = inferMimeTypeFromPath(normalized);
  const isNative = options?.platform?.isNative ?? Capacitor.isNativePlatform();
  const fs = options?.platform?.filesystem ?? Filesystem;

  if (isNative) {
    const readRes = normalized.startsWith('receipts/')
      ? await fs.readFile({ path: normalized, directory: Directory.Data })
      : await fs.readFile({ path: filePath });

    const dataStr =
      typeof readRes.data === 'string' ? readRes.data : await blobToBase64(readRes.data);
    if (dataStr.startsWith('data:')) {
      return dataStr;
    }
    return `data:${mime};base64,${dataStr}`;
  }

  const webFileId = normalized.replace(/^receipts\//, '');
  const webFile = await getFileFromWebStore(webFileId);
  if (webFile) {
    const base64 = await blobToBase64(webFile.blob);
    const webMime = webFile.mimeType || webFile.blob.type || mime;
    return `data:${webMime};base64,${base64}`;
  }

  throw new Error(`Receipt file could not be read: ${filePath}`);
}

/**
 * Reads a persisted receipt into a Blob (safe for export/download across native and web).
 */
export async function readReceiptBlob(
  filePath: string,
  options?: ReadReceiptOptions
): Promise<Blob> {
  if (!filePath) {
    throw new Error('Invalid empty filePath provided to readReceiptBlob.');
  }

  if (filePath.startsWith('data:')) {
    return dataUrlToBlob(filePath);
  }

  if (filePath.startsWith('idb://receipts/')) {
    const fileId = filePath.replace('idb://receipts/', '');
    const file = await getFileFromWebStore(fileId);
    if (!file) {
      throw new Error(`Receipt file with ID ${fileId} not found in web store.`);
    }
    return file.blob;
  }

  const isNative = options?.platform?.isNative ?? Capacitor.isNativePlatform();
  if (isNative) {
    const dataUrl = await readReceiptAsDataUrl(filePath, options);
    return dataUrlToBlob(dataUrl);
  }

  const normalized = normalizeReceiptPath(filePath);
  const webFileId = normalized.replace(/^receipts\//, '');
  const webFile = await getFileFromWebStore(webFileId);
  if (webFile) {
    return webFile.blob;
  }

  const res = await fetch(filePath);
  return await res.blob();
}

/**
 * Resolves a stored receipt file path dynamically to a usable WebView URL or data URI.
 * Works reliably across app force-stop/restart by resolving relative `Directory.Data` paths
 * via `Filesystem.getUri` + `Capacitor.convertFileSrc` with base64 `data:` URI fallback.
 */
export async function readReceipt(
  filePath: string,
  options?: ReadReceiptOptions
): Promise<string> {
  if (!filePath) {
    throw new Error('Invalid empty filePath provided to readReceipt.');
  }

  if (filePath.startsWith('data:')) {
    return filePath;
  }

  // IndexedDB stored file (persistent across browser/WebView restarts)
  if (filePath.startsWith('idb://receipts/')) {
    const fileId = filePath.replace('idb://receipts/', '');
    const file = await getFileFromWebStore(fileId);
    if (!file) {
      throw new Error(`Receipt file with ID ${fileId} not found in web store.`);
    }
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      return URL.createObjectURL(file.blob);
    }
    const base64 = await blobToBase64(file.blob);
    const mime = file.mimeType || file.blob.type || inferMimeTypeFromPath(fileId);
    return `data:${mime};base64,${base64}`;
  }

  const isNative = options?.platform?.isNative ?? Capacitor.isNativePlatform();
  const convertFileSrc =
    options?.platform?.convertFileSrc ?? ((uri: string) => Capacitor.convertFileSrc(uri));
  const fs = options?.platform?.filesystem ?? Filesystem;
  const normalized = normalizeReceiptPath(filePath);

  if (isNative) {
    // Dynamically resolve Directory.Data relative paths (and heal legacy /receipts/ URIs)
    if (normalized.startsWith('receipts/')) {
      try {
        const uriResult = await fs.getUri({
          path: normalized,
          directory: Directory.Data,
        });
        const converted = convertFileSrc(uriResult.uri);
        if (converted && !converted.startsWith('file://')) {
          return converted;
        }
      } catch (err) {
        void logWarn('APP', '[Filesystem Native] getUri failed, trying base64 fallback:', { where: 'fileService.readReceipt' });
      }

      try {
        return await readReceiptAsDataUrl(normalized, options);
      } catch (fallbackErr) {
        void logError('APP', fallbackErr, { where: 'fileService.readReceipt' });
        throw fallbackErr;
      }
    }

    if (filePath.startsWith('file:') || filePath.startsWith('content:')) {
      const converted = convertFileSrc(filePath);
      if (converted && !converted.startsWith('file://')) {
        return converted;
      }
      return await readReceiptAsDataUrl(filePath, options);
    }
  }

  if (filePath.startsWith('blob:') || filePath.startsWith('http://') || filePath.startsWith('https://')) {
    return filePath;
  }

  // Web store fallback for bare filenames or relative receipts/... paths
  try {
    const webFileId = normalized.replace(/^receipts\//, '');
    const file = await getFileFromWebStore(webFileId);
    if (file) {
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        return URL.createObjectURL(file.blob);
      }
      const base64 = await blobToBase64(file.blob);
      return `data:${file.mimeType || 'image/jpeg'};base64,${base64}`;
    }
  } catch {
    // Ignore fallback miss
  }

  return filePath;
}

/**
 * Deletes a stored receipt file by its path.
 */
export async function deleteReceipt(
  filePath: string,
  options?: ReadReceiptOptions
): Promise<boolean> {
  if (!filePath) return false;

  if (filePath.startsWith('idb://receipts/')) {
    const fileId = filePath.replace('idb://receipts/', '');
    return await deleteFileFromWebStore(fileId);
  }

  const normalized = normalizeReceiptPath(filePath);
  const isNative = options?.platform?.isNative ?? Capacitor.isNativePlatform();
  const fs = options?.platform?.filesystem ?? Filesystem;

  if (isNative) {
    try {
      const relativePath = normalized.startsWith('receipts/')
        ? normalized
        : `receipts/${normalized.split('/').pop() || normalized}`;

      await fs.deleteFile({
        path: relativePath,
        directory: Directory.Data,
      });
      return true;
    } catch (err) {
      void logWarn('APP', '[Filesystem Native] deleteFile warning:', { where: 'fileService.deleteReceipt' });
    }
  }

  try {
    const webFileId = normalized.replace(/^receipts\//, '');
    return await deleteFileFromWebStore(webFileId);
  } catch {
    return false;
  }
}

/**
 * Exports data (JSON, CSV, backup, etc.) to the device filesystem or triggers a browser download.
 */
interface DownloadsPluginApi {
  save(opts: { filename: string; data: string; mimeType: string; folder?: string }): Promise<{ uri: string; path: string }>;
}
const DownloadsPlugin = registerPlugin<DownloadsPluginApi>('Downloads');

/** Native-only: writes base64 data to Download/Sovane[/folder]. Throws on failure. */
export function saveToDownloadsNative(opts: { filename: string; data: string; mimeType: string; folder?: string }) {
  return DownloadsPlugin.save(opts);
}

/**
 * Saves a file to the phone's public Download/Sovane folder, where the
 * Files app can see it. Returns the folder path ("Download/Sovane").
 * Throws when a phone could not save the file: there is no browser download to fall back on.
 */
export async function exportToDevice(
  filename: string,
  content: string | Blob,
  mimeType: string = 'application/json'
): Promise<string> {
  const isNative = Capacitor.isNativePlatform();

  if (isNative) {
    try {
      const blob = typeof content === 'string' ? new Blob([content], { type: mimeType }) : content;
      const data = await blobToBase64(blob);
      const res = await DownloadsPlugin.save({ filename, data, mimeType });
      return res.path || 'Download/Sovane';
    } catch (err) {
      void logWarn('APP', '[Filesystem Native] Downloads plugin failed, trying Documents:', { where: 'fileService.exportToDevice' });
    }
    try {
      const data =
        typeof content === 'string'
          ? content
          : await blobToBase64(content);

      const writeResult = await Filesystem.writeFile({
        path: filename,
        data,
        directory: Directory.Documents,
        encoding: typeof content === 'string' ? Encoding.UTF8 : undefined,
        recursive: true,
      });

      return writeResult.uri;
    } catch (err) {
      void logWarn('APP', '[Filesystem Native] Saving to Documents failed too:', { where: 'fileService.exportToDevice' });
      throw new Error("Couldn't save the file to your phone.");
    }
  }

  if (typeof document === 'undefined') {
    return filename;
  }

  const blob = typeof content === 'string' ? new Blob([content], { type: mimeType }) : content;
  const objectUrl = URL.createObjectURL(blob);

  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);

  setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 15000);

  return objectUrl;
}
