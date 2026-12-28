/**
 * SpendSense v2 - Deduplicated Receipt Storage Pool
 * 
 * Manages content-addressable (SHA-256) storage for receipt image files across
 * Native Filesystem (`Directory.Data/backups/receipt_pool/<sha256>.<ext>`)
 * and Web/Test storage (`webStore` with key `pool_<sha256>.<ext>`).
 * 
 * Guarantees:
 * 1. Deduplication: The same receipt content is stored exactly once.
 * 2. Lightweight manifests: Backups only store metadata references & hashes (~50 KB vs ~80 MB base64).
 * 3. Byte-identical restoration: SHA-256 verification on every restored receipt.
 * 4. Safe garbage collection: Prunes unreferenced receipts when older backups are rotated out.
 */

import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import {
  saveFileToWebStore,
  getFileFromWebStore,
  deleteFileFromWebStore,
  getAllFilesFromWebStore,
  getAllFileIdsFromWebStore,
} from '@/core/files/webStore';
import { normalizeReceiptPath } from '@/core/files/fileService';
import type { Receipt } from '@/db/types';
import type { BackupManifestReceiptRef } from './types';
import { logWarn } from '@/core/logging';

export const RECEIPT_POOL_DIR = 'backups/receipt_pool';

/**
 * Computes the SHA-256 hex string for a given Uint8Array or ArrayBuffer.
 * Works across Web Crypto API and Node.js environments.
 */
export async function computeSha256(data: Uint8Array | ArrayBuffer): Promise<string> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const subtle =
    typeof crypto !== 'undefined' && crypto?.subtle
      ? crypto.subtle
      : typeof globalThis !== 'undefined' && (globalThis as any).crypto?.subtle
      ? (globalThis as any).crypto.subtle
      : null;

  if (subtle) {
    const hashBuffer = await subtle.digest('SHA-256', bytes as unknown as ArrayBuffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  // Dynamic Node.js fallback without static bundler externalization warning
  try {
    if (typeof window === 'undefined' && typeof Function !== 'undefined') {
      const dynamicImport = new Function('mod', 'return import(mod)');
      const nodeCrypto = await dynamicImport('crypto');
      return nodeCrypto.createHash('sha256').update(bytes).digest('hex');
    }
  } catch {
    // Ignore fallback miss
  }

  throw new Error('No crypto implementation available for SHA-256 hash generation.');
}

/**
 * Converts a Uint8Array to base64 string in chunks to prevent call-stack overflows.
 */
export function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const len = bytes.byteLength;
  const chunkSize = 8192;
  for (let i = 0; i < len; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, len));
    binary += String.fromCharCode.apply(null, chunk as unknown as number[]);
  }
  return btoa(binary);
}

/**
 * Converts a base64 string or data URL to Uint8Array.
 */
export function base64ToUint8Array(base64Str: string): Uint8Array {
  const cleanBase64 = base64Str.includes(',') ? base64Str.split(',')[1] : base64Str;
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(cleanBase64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binaryString = atob(cleanBase64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

/**
 * Helper to determine file extension from mime type or file path.
 */
export function inferExtension(mimeType?: string, filePath?: string): string {
  if (filePath) {
    const clean = filePath.split('?')[0].split('#')[0];
    const parts = clean.split('.');
    if (parts.length > 1) {
      const ext = parts.pop()!.toLowerCase();
      if (ext.length >= 2 && ext.length <= 5) {
        return ext;
      }
    }
  }
  if (mimeType) {
    if (mimeType.includes('png')) return 'png';
    if (mimeType.includes('webp')) return 'webp';
    if (mimeType.includes('pdf')) return 'pdf';
    if (mimeType.includes('jpeg') || mimeType.includes('jpg')) return 'jpg';
  }
  return 'jpg';
}

function mimeTypeForExtension(ext: string): string {
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'pdf') return 'application/pdf';
  return 'image/jpeg';
}

/** The file name of a receipt mentioned in a backup, stripped of any folders. */
function receiptFileName(ref: BackupManifestReceiptRef, ext: string): string {
  const name = String(ref.file_name || ref.file_path || '').split(/[?#]/)[0].split(/[\\/]/).pop() || '';
  return name && name !== '.' && name !== '..' ? name : `${ref.sha256}.${ext}`;
}

/**
 * Reads binary bytes, mime type, and filename from an active receipt location.
 */
export async function getActiveReceiptBytes(
  filePath: string
): Promise<{ data: Uint8Array; mimeType: string; fileName: string } | null> {
  if (!filePath) return null;

  const fileName = filePath.split('/').pop() || filePath;

  // 1. Base64 Data URL
  if (filePath.startsWith('data:')) {
    const mimeMatch = filePath.match(/^data:([^;]+);/);
    const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    const data = base64ToUint8Array(filePath);
    return { data, mimeType, fileName: fileName.startsWith('data:') ? 'receipt.jpg' : fileName };
  }

  // 2. Web IndexedDB store identifier (idb://receipts/... or idb://...)
  if (filePath.startsWith('idb://')) {
    const fileId = filePath.replace(/^idb:\/\/(receipts|backups)\//, '');
    const stored = await getFileFromWebStore(fileId);
    if (stored) {
      const buf = await stored.blob.arrayBuffer();
      return {
        data: new Uint8Array(buf),
        mimeType: stored.mimeType || 'image/jpeg',
        fileName: stored.name || fileId,
      };
    }
  }

  // 3. Native Capacitor Filesystem
  if (Capacitor.isNativePlatform()) {
    try {
      const normalized = normalizeReceiptPath(filePath);
      const relativePath = normalized.startsWith('receipts/') ? normalized : `receipts/${fileName}`;

      const res = await Filesystem.readFile({
        path: relativePath,
        directory: Directory.Data,
      });

      if (typeof res.data === 'string') {
        const data = base64ToUint8Array(res.data);
        const ext = inferExtension(undefined, relativePath);
        const mimeType = mimeTypeForExtension(ext);
        return { data, mimeType, fileName };
      } else if (res.data instanceof Blob) {
        const buf = await res.data.arrayBuffer();
        return {
          data: new Uint8Array(buf),
          mimeType: res.data.type || 'image/jpeg',
          fileName,
        };
      }
    } catch (err) {
      void logWarn('APP', '[ReceiptPool Native] Error reading active receipt from filesystem:', { where: 'receiptPool.getActiveReceiptBytes' });
    }
  }

  // 4. Blob URL or HTTP URL
  if (filePath.startsWith('blob:') || filePath.startsWith('http')) {
    try {
      const res = await fetch(filePath);
      const blob = await res.blob();
      const buf = await blob.arrayBuffer();
      return {
        data: new Uint8Array(buf),
        mimeType: blob.type || 'image/jpeg',
        fileName,
      };
    } catch (err) {
      void logWarn('APP', '[ReceiptPool] Failed to fetch receipt url:', { where: 'receiptPool.getActiveReceiptBytes' });
    }
  }

  // 5. Fallback WebStore lookup by raw filename or ID
  try {
    const stored = (await getFileFromWebStore(fileName)) || (await getFileFromWebStore(filePath));
    if (stored) {
      const buf = await stored.blob.arrayBuffer();
      return {
        data: new Uint8Array(buf),
        mimeType: stored.mimeType || 'image/jpeg',
        fileName: stored.name || fileName,
      };
    }
  } catch {
    // Ignore fallback miss
  }

  return null;
}

/**
 * Saves a receipt binary into the deduplicated receipt pool using its content hash.
 * If a file with the same SHA-256 already exists in the pool, skips writing (deduplication).
 */
export async function saveReceiptToPool(
  sha256: string,
  ext: string,
  data: Uint8Array,
  mimeType: string
): Promise<string> {
  const poolFileName = `${sha256}.${ext || 'jpg'}`;
  const isNative = Capacitor.isNativePlatform();

  if (isNative) {
    const relativePath = `${RECEIPT_POOL_DIR}/${poolFileName}`;
    try {
      // Already in the pool, unless an interrupted write left only part of it behind
      const existing = await Filesystem.stat({
        path: relativePath,
        directory: Directory.Data,
      });
      if (existing.size === data.byteLength) return relativePath;
      throw new Error('Incomplete pool file');
    } catch {
      // Missing or incomplete, write it
      try {
        await Filesystem.writeFile({
          path: relativePath,
          data: uint8ArrayToBase64(data),
          directory: Directory.Data,
          recursive: true,
        });
        return relativePath;
      } catch (err) {
        void logWarn('APP', '[ReceiptPool Native] Filesystem pool write error, falling back to web store:', { where: 'receiptPool.saveReceiptToPool' });
      }
    }
  }

  // Web Browser / In-Memory Fallback
  const poolId = `pool_${poolFileName}`;
  const existing = await getFileFromWebStore(poolId);
  if (!existing || existing.blob.size !== data.byteLength) {
    const blob = new Blob([data as unknown as BlobPart], { type: mimeType });
    await saveFileToWebStore({
      id: poolId,
      name: poolFileName,
      blob,
      mimeType,
      size: data.byteLength,
      createdAt: Date.now(),
    });
  }

  return `idb://${RECEIPT_POOL_DIR}/${poolFileName}`;
}

/**
 * Reads a receipt's binary content from the pool by its SHA-256 hash.
 */
export async function getReceiptFromPool(
  sha256: string,
  ext?: string
): Promise<{ data: Uint8Array; mimeType: string; fileName: string } | null> {
  const isNative = Capacitor.isNativePlatform();

  // 1. Native platform lookup
  if (isNative) {
    try {
      // Try direct match if ext provided
      if (ext) {
        const directPath = `${RECEIPT_POOL_DIR}/${sha256}.${ext}`;
        try {
          const res = await Filesystem.readFile({
            path: directPath,
            directory: Directory.Data,
          });
          const data = typeof res.data === 'string' ? base64ToUint8Array(res.data) : new Uint8Array(await (res.data as Blob).arrayBuffer());
          const mimeType = mimeTypeForExtension(ext);
          return { data, mimeType, fileName: `${sha256}.${ext}` };
        } catch {
          // Fall through to readdir search
        }
      }

      // Readdir search for any file starting with sha256
      const dirRes = await Filesystem.readdir({
        path: RECEIPT_POOL_DIR,
        directory: Directory.Data,
      });

      const matchedFile = dirRes.files.find((f) => {
        const name = typeof f === 'string' ? f : f.name;
        return name.startsWith(sha256);
      });

      if (matchedFile) {
        const name = typeof matchedFile === 'string' ? matchedFile : matchedFile.name;
        const filePath = `${RECEIPT_POOL_DIR}/${name}`;
        const res = await Filesystem.readFile({
          path: filePath,
          directory: Directory.Data,
        });
        const data = typeof res.data === 'string' ? base64ToUint8Array(res.data) : new Uint8Array(await (res.data as Blob).arrayBuffer());
        const fileExt = name.split('.').pop() || 'jpg';
        const mimeType = mimeTypeForExtension(fileExt);
        return { data, mimeType, fileName: name };
      }
    } catch (err) {
      void logWarn('APP', '[ReceiptPool Native] Error finding receipt in pool:', { where: 'receiptPool.getReceiptFromPool' });
    }
  }

  // 2. Web Store / Fallback lookup
  if (ext) {
    const directFile = await getFileFromWebStore(`pool_${sha256}.${ext}`);
    if (directFile) {
      const buf = await directFile.blob.arrayBuffer();
      return {
        data: new Uint8Array(buf),
        mimeType: directFile.mimeType || 'image/jpeg',
        fileName: directFile.name,
      };
    }
  }

  // Search all web store keys for prefix pool_<sha256>
  const allIds = await getAllFileIdsFromWebStore();
  const matchedId = allIds.find((id) => id.startsWith(`pool_${sha256}`));
  if (matchedId) {
    const stored = await getFileFromWebStore(matchedId);
    if (stored) {
      const buf = await stored.blob.arrayBuffer();
      return {
        data: new Uint8Array(buf),
        mimeType: stored.mimeType || 'image/jpeg',
        fileName: stored.name,
      };
    }
  }

  return null;
}

/**
 * Deletes a receipt file from the pool by its filename.
 */
export async function deleteReceiptFromPool(poolFileName: string): Promise<boolean> {
  const isNative = Capacitor.isNativePlatform();

  if (isNative) {
    try {
      await Filesystem.deleteFile({
        path: `${RECEIPT_POOL_DIR}/${poolFileName}`,
        directory: Directory.Data,
      });
      return true;
    } catch (err) {
      void logWarn('APP', `[ReceiptPool Native] Failed to delete ${poolFileName} from native pool:`, { where: 'receiptPool.deleteReceiptFromPool' });
    }
  }

  // Web Store delete
  const poolId = poolFileName.startsWith('pool_') ? poolFileName : `pool_${poolFileName}`;
  return await deleteFileFromWebStore(poolId);
}

/**
 * Lists all receipt files stored in the receipt pool.
 */
export async function listReceiptPoolFiles(): Promise<
  Array<{ fileName: string; sha256: string; size: number }>
> {
  const results: Array<{ fileName: string; sha256: string; size: number }> = [];
  const isNative = Capacitor.isNativePlatform();

  if (isNative) {
    try {
      const dirRes = await Filesystem.readdir({
        path: RECEIPT_POOL_DIR,
        directory: Directory.Data,
      });

      for (const entry of dirRes.files) {
        const name = typeof entry === 'string' ? entry : entry.name;
        const sha256 = name.split('.')[0];
        let size = typeof entry !== 'string' && entry.size ? entry.size : 0;

        if (size === 0) {
          try {
            const stat = await Filesystem.stat({
              path: `${RECEIPT_POOL_DIR}/${name}`,
              directory: Directory.Data,
            });
            size = stat.size || 0;
          } catch {
            // Stat fallback
          }
        }

        results.push({ fileName: name, sha256, size });
      }

      return results;
    } catch {
      // Directory may not exist yet on native
      return [];
    }
  }

  // Web Store listing
  const allFiles = await getAllFilesFromWebStore();
  for (const f of allFiles) {
    if (f.id.startsWith('pool_')) {
      const poolFileName = f.name || f.id.replace('pool_', '');
      const sha256 = poolFileName.split('.')[0];
      results.push({
        fileName: poolFileName,
        sha256,
        size: f.size || 0,
      });
    }
  }

  return results;
}

/**
 * Calculates the total storage size in bytes of all files in the receipt pool.
 */
export async function getReceiptPoolStorageSize(): Promise<number> {
  const files = await listReceiptPoolFiles();
  return files.reduce((total, file) => total + file.size, 0);
}

/**
 * Backs up active receipts into the deduplicated receipt pool and returns
 * lightweight metadata references for the backup manifest.
 */
export async function backupActiveReceiptsToPool(
  receipts: Receipt[]
): Promise<BackupManifestReceiptRef[]> {
  const receiptRefs: BackupManifestReceiptRef[] = [];

  for (const rcpt of receipts) {
    if (!rcpt.file_path) continue;

    const bytesInfo = await getActiveReceiptBytes(rcpt.file_path);
    if (!bytesInfo) {
      void logWarn('APP', `[ReceiptPool] Could not read active receipt bytes for ID: ${rcpt.id}`, { where: 'receiptPool.backupActiveReceiptsToPool' });
      continue;
    }

    const sha256 = await computeSha256(bytesInfo.data);
    const ext = inferExtension(bytesInfo.mimeType, bytesInfo.fileName || rcpt.file_path);
    const poolPath = await saveReceiptToPool(sha256, ext, bytesInfo.data, bytesInfo.mimeType);

    receiptRefs.push({
      id: rcpt.id,
      expense_id: rcpt.expense_id,
      file_name: bytesInfo.fileName || rcpt.file_path.split('/').pop() || `${rcpt.id}.${ext}`,
      file_path: rcpt.file_path,
      sha256,
      mime_type: bytesInfo.mimeType || rcpt.mime_type || 'image/jpeg',
      file_size: bytesInfo.data.byteLength,
      pool_path: poolPath,
    });
  }

  return receiptRefs;
}

/**
 * Restores a receipt file from the deduplicated pool back to the active receipt directory,
 * verifying that the restored file is 100% byte-identical (SHA-256 match).
 */
export async function restoreReceiptFromPool(
  ref: BackupManifestReceiptRef
): Promise<{ success: boolean; filePath: string }> {
  if (!/^[0-9a-f]{64}$/.test(String(ref.sha256))) {
    throw new Error(`Receipt "${ref.id}" has no usable checksum.`);
  }
  const ext = inferExtension(ref.mime_type, ref.file_name || ref.file_path);
  const poolEntry = await getReceiptFromPool(ref.sha256, ext);

  if (!poolEntry) {
    throw new Error(
      `Receipt "${ref.id}" with SHA-256 "${ref.sha256}" was not found in the deduplicated receipt pool.`
    );
  }

  // Verify pool file integrity
  const poolHash = await computeSha256(poolEntry.data);
  if (poolHash !== ref.sha256) {
    throw new Error(
      `Receipt pool corruption detected for "${ref.id}": Expected SHA-256 ${ref.sha256}, got ${poolHash}.`
    );
  }

  const isNative = Capacitor.isNativePlatform();
  let activePath: string;

  if (isNative) {
    const relativePath = `receipts/${receiptFileName(ref, ext)}`;

    await Filesystem.writeFile({
      path: relativePath,
      data: uint8ArrayToBase64(poolEntry.data),
      directory: Directory.Data,
      recursive: true,
    });
    activePath = relativePath;
  } else {
    // Web / Test fallback: save to WebStore
    const fileId = receiptFileName(ref, ext);
    const blob = new Blob([poolEntry.data as unknown as BlobPart], { type: ref.mime_type });
    await saveFileToWebStore({
      id: fileId,
      name: fileId,
      blob,
      mimeType: ref.mime_type,
      size: poolEntry.data.byteLength,
      createdAt: Date.now(),
    });
    activePath = `idb://receipts/${fileId}`;
  }

  // Byte-identical verification on restored active file
  const verifiedActive = await getActiveReceiptBytes(activePath);
  if (!verifiedActive) {
    throw new Error(`Failed to read back restored receipt file at path "${activePath}".`);
  }

  const restoredHash = await computeSha256(verifiedActive.data);
  if (restoredHash !== ref.sha256) {
    throw new Error(
      `Byte-identity verification failed on restore for "${ref.id}": Original ${ref.sha256} !== Restored ${restoredHash}.`
    );
  }

  return { success: true, filePath: activePath };
}

/**
 * Garbage-collects the receipt pool.
 * Removes any file in `receipt_pool` whose SHA-256 is NOT present in `activeReferencedSha256s`.
 */
export async function garbageCollectReceiptPool(
  activeReferencedSha256s: Set<string>
): Promise<{ deletedCount: number; freedBytes: number }> {
  const poolFiles = await listReceiptPoolFiles();
  let deletedCount = 0;
  let freedBytes = 0;

  for (const file of poolFiles) {
    if (!activeReferencedSha256s.has(file.sha256)) {
      try {
        const deleted = await deleteReceiptFromPool(file.fileName);
        if (deleted) {
          deletedCount++;
          freedBytes += file.size;
        }
      } catch (err) {
        void logWarn('APP', `[ReceiptPool GC] Failed to remove unreferenced pool file ${file.fileName}:`, { where: 'receiptPool.garbageCollectReceiptPool' });
      }
    }
  }

  return { deletedCount, freedBytes };
}
