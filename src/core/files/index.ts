/**
 * SpendSense v2 - File & Receipt Services
 */

export {
  MAX_RECEIPT_LONG_EDGE,
  DEFAULT_RECEIPT_JPEG_QUALITY,
  saveReceipt,
  readReceipt,
  readReceiptAsDataUrl,
  readReceiptBlob,
  deleteReceipt,
  exportToDevice,
  saveToDownloadsNative,
  compressReceiptImage,
  normalizeReceiptPath,
  parseExifOrientation,
  parseJpegDimensions,
  computeDownscaledDimensions,
  isOrientationSwappingDimensions,
  getOrientationRotationDegrees,
  applyExifCanvasTransform,
} from './fileService';
export type {
  SavedReceiptInfo,
  SaveReceiptOptions,
  ReadReceiptOptions,
  ReceiptPlatformAdapter,
  CompressedImageResult,
  DownscaledDimensions,
} from './fileService';

export { capturedPhotoUri, discardCapturedPhoto, sweepCapturedPhotos } from './cameraFiles';

export {
  LOW_STORAGE_THRESHOLD_BYTES,
  LOW_STORAGE_WARNING_MESSAGE,
  getAvailableStorageBytes,
  checkFreeStorage,
} from './storageCheck';

export {
  saveFileToWebStore,
  getFileFromWebStore,
  deleteFileFromWebStore,
  getAllFileIdsFromWebStore,
  getAllFilesFromWebStore,
  clearWebStore,
} from './webStore';
export type { StoredReceiptFile } from './webStore';
