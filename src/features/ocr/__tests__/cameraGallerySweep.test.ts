/**
 * SpendSense v2 - Stage 1 Suspect 5 Sweep Tests
 *
 * Covers:
 * 1. EXIF orientation parsing (little-endian II & big-endian MM) & JPEG SOF dimensions
 * 2. 12 MP+ downscaling math (<= 1600 px long edge) + EXIF rotation (Orientations 1, 3, 6, 8, etc.)
 * 3. Canvas compression non-double-rotation detection + unrotated WebView transform application
 * 4. Permission-denied & cancellation handling for Camera and Photo Gallery (no unhandled rejections)
 * 5. Persistent Directory.Data relative path storage & post-restart URI/base64 fallback resolution
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { Directory } from '@capacitor/filesystem';
import {
  MAX_RECEIPT_LONG_EDGE,
  DEFAULT_RECEIPT_JPEG_QUALITY,
  parseExifOrientation,
  parseJpegDimensions,
  computeDownscaledDimensions,
  isOrientationSwappingDimensions,
  getOrientationRotationDegrees,
  applyExifCanvasTransform,
  normalizeReceiptPath,
  compressReceiptImage,
  saveReceipt,
  readReceipt,
  readReceiptAsDataUrl,
  deleteReceipt,
  type ReceiptPlatformAdapter,
} from '../../../core/files/fileService';
import {
  captureReceipt,
  captureReceiptDetailed,
  classifyCameraError,
  getPermissionDeniedCopy,
} from '../../expenses/receiptHelper';
import { extractReceiptFileName } from '../../data/receiptService';

/**
 * Builds a minimal valid JPEG binary header containing an APP1 EXIF Orientation tag
 * and a SOF0 frame with raw sensor dimensions.
 */
function buildSyntheticJpegHeader(options: {
  width: number;
  height: number;
  orientation?: number;
  littleEndian?: boolean;
}): Uint8Array<ArrayBuffer> {
  const { width, height, orientation, littleEndian = true } = options;
  const parts: number[] = [];

  // SOI (0xFFD8)
  parts.push(0xff, 0xd8);

  // Optional APP1 EXIF segment with Orientation tag (0x0112)
  if (orientation !== undefined) {
    const tiff = new ArrayBuffer(26);
    const view = new DataView(tiff);
    // Byte order: "II" (0x4949) or "MM" (0x4D4D)
    view.setUint16(0, littleEndian ? 0x4949 : 0x4d4d, false);
    // TIFF magic 42
    view.setUint16(2, 0x002a, littleEndian);
    // Offset to IFD0 = 8
    view.setUint32(4, 8, littleEndian);
    // IFD0 entry count = 1
    view.setUint16(8, 1, littleEndian);
    // Tag 0x0112 (Orientation)
    view.setUint16(10, 0x0112, littleEndian);
    // Type 3 (SHORT)
    view.setUint16(12, 3, littleEndian);
    // Count = 1
    view.setUint32(14, 1, littleEndian);
    // Value = orientation (SHORT in first 2 bytes of value offset)
    view.setUint16(18, orientation, littleEndian);
    // Next IFD = 0
    view.setUint32(22, 0, littleEndian);

    // APP1 marker + length (2 length bytes + 6 "Exif\0\0" + 26 TIFF bytes = 34)
    const segLen = 2 + 6 + tiff.byteLength;
    parts.push(0xff, 0xe1, (segLen >> 8) & 0xff, segLen & 0xff);
    // "Exif\0\0"
    parts.push(0x45, 0x78, 0x69, 0x66, 0x00, 0x00);
    parts.push(...new Uint8Array(tiff));
  }

  // SOF0 marker (0xFFC0), length 11, precision 8, height, width, 1 component
  parts.push(
    0xff, 0xc0,
    0x00, 0x0b,
    0x08,
    (height >> 8) & 0xff, height & 0xff,
    (width >> 8) & 0xff, width & 0xff,
    0x01,
    0x01, 0x11, 0x00
  );

  // EOI (0xFFD9)
  parts.push(0xff, 0xd9);

  const out = new Uint8Array(new ArrayBuffer(parts.length));
  out.set(parts);
  return out;
}

function apply2DTransformPoint(
  m: [number, number, number, number, number, number],
  x: number,
  y: number
): [number, number] {
  const [a, b, c, d, e, f] = m;
  return [a * x + c * y + e, b * x + d * y + f];
}

describe('Stage 1 Suspect 5 Sweep - Camera, Gallery, 12MP, EXIF & Restart Persistence', () => {
  it('parses EXIF Orientation (1, 3, 6, 8) in both little-endian and big-endian TIFF headers', () => {
    for (const littleEndian of [true, false]) {
      for (const orientation of [1, 3, 6, 8]) {
        const bytes = buildSyntheticJpegHeader({
          width: 4000,
          height: 3000,
          orientation,
          littleEndian,
        });
        assert.strictEqual(
          parseExifOrientation(bytes.buffer),
          orientation,
          `Failed for orientation=${orientation} littleEndian=${littleEndian}`
        );

        const dims = parseJpegDimensions(bytes.buffer);
        assert.deepStrictEqual(dims, { width: 4000, height: 3000 });
      }
    }

    // Non-JPEG or missing EXIF defaults to 1
    assert.strictEqual(parseExifOrientation(new Uint8Array([0x25, 0x50, 0x44, 0x46]).buffer), 1);
    const noExif = buildSyntheticJpegHeader({ width: 1200, height: 900 });
    assert.strictEqual(parseExifOrientation(noExif.buffer), 1);
    assert.deepStrictEqual(parseJpegDimensions(noExif.buffer), { width: 1200, height: 900 });
  });

  it('downscales 12 MP+ images to <= 1600 px long edge and swaps dimensions for portrait EXIF rotations', () => {
    assert.strictEqual(MAX_RECEIPT_LONG_EDGE, 1600);
    assert.strictEqual(DEFAULT_RECEIPT_JPEG_QUALITY, 0.8);

    // 12 MP landscape (Orientation 1) -> 1600x1200
    const land = computeDownscaledDimensions(4000, 3000, 1600, 1);
    assert.strictEqual(land.width, 1600);
    assert.strictEqual(land.height, 1200);
    assert.strictEqual(land.swapped, false);
    assert.ok(Math.max(land.width, land.height) <= 1600);

    // 12 MP portrait saved sideways on sensor (4000x3000 with EXIF Orientation 6 = 90 deg) -> 1200x1600
    const port90 = computeDownscaledDimensions(4000, 3000, 1600, 6);
    assert.strictEqual(port90.swapped, true);
    assert.strictEqual(port90.uprightWidth, 3000);
    assert.strictEqual(port90.uprightHeight, 4000);
    assert.strictEqual(port90.width, 1200);
    assert.strictEqual(port90.height, 1600);
    assert.strictEqual(getOrientationRotationDegrees(6), 90);
    assert.strictEqual(isOrientationSwappingDimensions(6), true);

    // 12 MP portrait Orientation 8 (270 deg) -> 1200x1600
    const port270 = computeDownscaledDimensions(4000, 3000, 1600, 8);
    assert.strictEqual(port270.swapped, true);
    assert.strictEqual(port270.width, 1200);
    assert.strictEqual(port270.height, 1600);
    assert.strictEqual(getOrientationRotationDegrees(8), 270);

    // 12 MP upside-down Orientation 3 (180 deg) -> 1600x1200 (not swapped)
    const rot180 = computeDownscaledDimensions(4000, 3000, 1600, 3);
    assert.strictEqual(rot180.swapped, false);
    assert.strictEqual(rot180.width, 1600);
    assert.strictEqual(rot180.height, 1200);
    assert.strictEqual(getOrientationRotationDegrees(3), 180);

    // 48 MP image (8000x6000, Orientation 6) -> 1200x1600
    const ultra = computeDownscaledDimensions(8000, 6000, 1600, 6);
    assert.strictEqual(ultra.width, 1200);
    assert.strictEqual(ultra.height, 1600);

    // Small receipt (800x1200) stays unscaled
    const small = computeDownscaledDimensions(800, 1200, 1600, 1);
    assert.strictEqual(small.width, 800);
    assert.strictEqual(small.height, 1200);
  });

  it('produces exact upright 2D canvas transforms for all EXIF orientations 1..8', () => {
    const targetW = 1200;
    const targetH = 1600;

    for (let orientation = 1; orientation <= 8; orientation++) {
      let matrix: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];
      const mockCtx = {
        transform(a: number, b: number, c: number, d: number, e: number, f: number) {
          matrix = [a, b, c, d, e, f];
        },
      };

      const { drawWidth, drawHeight } = applyExifCanvasTransform(
        mockCtx,
        orientation,
        targetW,
        targetH
      );

      // Verify all 4 source corners map exactly onto the target bounding box [0..targetW] x [0..targetH]
      const corners: Array<[number, number]> = [
        [0, 0],
        [drawWidth, 0],
        [0, drawHeight],
        [drawWidth, drawHeight],
      ];
      const transformed = corners.map(([x, y]) => apply2DTransformPoint(matrix, x, y));
      const xs = transformed.map(([x]) => Math.round(x));
      const ys = transformed.map(([, y]) => Math.round(y));

      assert.strictEqual(Math.min(...xs), 0, `Min X failed for orientation ${orientation}`);
      assert.strictEqual(Math.max(...xs), targetW, `Max X failed for orientation ${orientation}`);
      assert.strictEqual(Math.min(...ys), 0, `Min Y failed for orientation ${orientation}`);
      assert.strictEqual(Math.max(...ys), targetH, `Max Y failed for orientation ${orientation}`);
    }
  });

  it('compressReceiptImage rotates unrotated 12 MP Orientation=6 JPEGs upright and avoids double-rotation when browser auto-orients', async () => {
    const jpegBytes = buildSyntheticJpegHeader({
      width: 4000,
      height: 3000,
      orientation: 6,
      littleEndian: true,
    });
    const jpegBlob = new Blob([jpegBytes], { type: 'image/jpeg' });

    const origDocument = (globalThis as any).document;
    const origCreateImageBitmap = (globalThis as any).createImageBitmap;
    const origCSS = (globalThis as any).CSS;

    try {
      let lastCanvasWidth = 0;
      let lastCanvasHeight = 0;
      let lastTransformArgs: number[] | null = null;
      let lastDrawArgs: number[] = [];
      let lastQuality: number | undefined;

      (globalThis as any).CSS = { supports: () => false };
      (globalThis as any).document = {
        createElement(tag: string) {
          assert.strictEqual(tag, 'canvas');
          let w = 0;
          let h = 0;
          return {
            get width() { return w; },
            set width(val: number) {
              w = val;
              if (val > 0) lastCanvasWidth = val;
            },
            get height() { return h; },
            set height(val: number) {
              h = val;
              if (val > 0) lastCanvasHeight = val;
            },
            getContext() {
              return {
                imageSmoothingEnabled: false,
                imageSmoothingQuality: 'low',
                transform(...args: number[]) {
                  lastTransformArgs = args;
                },
                drawImage(_src: unknown, ...args: number[]) {
                  lastDrawArgs = args;
                },
              };
            },
            toBlob(cb: (b: Blob | null) => void, mime: string, q?: number) {
              lastQuality = q;
              cb(new Blob(['compressed-jpeg'], { type: mime }));
            },
          };
        },
      };

      // Case A: Legacy WebView leaves decoded bitmap unrotated (4000x3000) -> must apply EXIF 6 transform & downscale to 1200x1600
      (globalThis as any).createImageBitmap = async () => ({
        width: 4000,
        height: 3000,
        close() {},
      });

      const legacyRes = await compressReceiptImage(jpegBlob);
      assert.strictEqual(legacyRes.wasCompressed, true);
      assert.strictEqual(legacyRes.mimeType, 'image/jpeg');
      assert.strictEqual(legacyRes.width, 1200);
      assert.strictEqual(legacyRes.height, 1600);
      assert.strictEqual(lastCanvasWidth, 1200);
      assert.strictEqual(lastCanvasHeight, 1600);
      assert.deepStrictEqual(lastTransformArgs, [0, 1, -1, 0, 1200, 0]);
      assert.deepStrictEqual(lastDrawArgs, [0, 0, 1600, 1200]);
      assert.strictEqual(lastQuality, 0.8);

      // Case B: Modern WebView already rotated bitmap upright (3000x4000) -> must NOT double-rotate!
      lastTransformArgs = null;
      (globalThis as any).createImageBitmap = async () => ({
        width: 3000,
        height: 4000,
        close() {},
      });

      const modernRes = await compressReceiptImage(jpegBlob);
      assert.strictEqual(modernRes.width, 1200);
      assert.strictEqual(modernRes.height, 1600);
      assert.strictEqual(lastTransformArgs, null, 'Must not double-rotate when decoder already applied EXIF');
      assert.deepStrictEqual(lastDrawArgs, [0, 0, 1200, 1600]);
    } finally {
      (globalThis as any).document = origDocument;
      (globalThis as any).createImageBitmap = origCreateImageBitmap;
      (globalThis as any).CSS = origCSS;
    }
  });

  it('handles camera & photo gallery permission denial cleanly without unhandled rejections', async () => {
    // 1. Camera permission permanently denied
    const deniedCameraPlugin = {
      async checkPermissions() {
        return { camera: 'denied' as const, photos: 'granted' as const };
      },
      async requestPermissions() {
        return { camera: 'denied' as const, photos: 'denied' as const };
      },
      async getPhoto() {
        throw new Error('Should not call getPhoto when denied');
      },
    };

    const camDenied = await captureReceiptDetailed('camera', {
      isNative: true,
      cameraPlugin: deniedCameraPlugin,
    });
    assert.strictEqual(camDenied.status, 'permission_denied');
    assert.strictEqual(camDenied.permission, 'camera');
    assert.strictEqual(camDenied.canOpenSettings, true);
    assert.strictEqual(camDenied.file, null);
    assert.ok(camDenied.message && camDenied.message.toLowerCase().includes('camera'));
    assert.ok(camDenied.rationale && camDenied.rationale.toLowerCase().includes('settings'));

    // 2. Gallery permission starts prompt, user denies in OS dialog
    const deniedPhotosPlugin = {
      async checkPermissions() {
        return { camera: 'granted' as const, photos: 'prompt' as const };
      },
      async requestPermissions() {
        return { camera: 'granted' as const, photos: 'denied' as const };
      },
      async getPhoto() {
        throw new Error('Should not call getPhoto when photos denied');
      },
    };

    const photosDenied = await captureReceiptDetailed('photos', {
      isNative: true,
      cameraPlugin: deniedPhotosPlugin,
    });
    assert.strictEqual(photosDenied.status, 'permission_denied');
    assert.strictEqual(photosDenied.permission, 'photos');
    assert.strictEqual(photosDenied.canOpenSettings, true);
    assert.strictEqual(photosDenied.file, null);
    assert.ok(photosDenied.message && photosDenied.message.toLowerCase().includes('photo'));

    // 3. Camera plugin throws permission error directly inside getPhoto
    const throwDeniedPlugin = {
      async checkPermissions() {
        return { camera: 'granted' as const, photos: 'granted' as const };
      },
      async requestPermissions() {
        return { camera: 'granted' as const, photos: 'granted' as const };
      },
      async getPhoto() {
        throw new Error('User denied access to camera');
      },
    };

    const thrownDenied = await captureReceiptDetailed('camera', {
      isNative: true,
      cameraPlugin: throwDeniedPlugin,
    });
    assert.strictEqual(thrownDenied.status, 'permission_denied');

    // 4. User cancels camera cleanly
    const cancelPlugin = {
      async checkPermissions() {
        return { camera: 'granted' as const, photos: 'granted' as const };
      },
      async requestPermissions() {
        return { camera: 'granted' as const, photos: 'granted' as const };
      },
      async getPhoto() {
        throw new Error('User cancelled photos app');
      },
    };

    const cancelled = await captureReceiptDetailed('photos', {
      isNative: true,
      cameraPlugin: cancelPlugin,
    });
    assert.strictEqual(cancelled.status, 'cancelled');
    assert.strictEqual(cancelled.file, null);

    // 5. Granted camera requests correctOrientation: true
    let capturedOptions: any = null;
    const grantedPlugin = {
      async checkPermissions() {
        return { camera: 'granted' as const, photos: 'granted' as const };
      },
      async requestPermissions() {
        return { camera: 'granted' as const, photos: 'granted' as const };
      },
      async getPhoto(opts: any) {
        capturedOptions = opts;
        return { webPath: 'http://localhost/_capacitor_file_/cache/photo.jpg', format: 'jpeg', saved: false };
      },
    };

    const success = await captureReceiptDetailed('camera', {
      isNative: true,
      cameraPlugin: grantedPlugin,
    });
    assert.strictEqual(success.status, 'success');
    assert.strictEqual(capturedOptions.correctOrientation, true);

    // 6. Error classification & copy helpers
    assert.strictEqual(classifyCameraError(new Error('Permission denied'), 'camera'), 'permission_denied');
    assert.strictEqual(classifyCameraError(new Error('User cancelled'), 'photos'), 'cancelled');
    assert.ok(getPermissionDeniedCopy('camera').rationale.includes('settings'));
    assert.ok(getPermissionDeniedCopy('photos').rationale.includes('settings'));

    // 7. Backwards-compatible captureReceipt never rejects in Node without DOM
    const legacyFallback = await captureReceipt('camera');
    assert.strictEqual(legacyFallback, null);
  });

  it('stores persistent Directory.Data relative paths and resolves receipts after app restart (with base64 fallback)', async () => {
    const nativeFiles = new Map<string, string>();
    let currentContainerRoot = '/data/user/0/com.spendsense.app/files';

    const mockFilesystem = {
      async writeFile(opts: { path: string; data: string | Blob; directory?: Directory }) {
        assert.strictEqual(opts.directory, Directory.Data);
        nativeFiles.set(opts.path, String(opts.data));
        return { uri: `file://${currentContainerRoot}/${opts.path}` };
      },
      async getUri(opts: { path: string; directory?: Directory }) {
        assert.strictEqual(opts.directory, Directory.Data);
        return { uri: `file://${currentContainerRoot}/${opts.path}` };
      },
      async readFile(opts: { path: string; directory?: Directory }) {
        const data = nativeFiles.get(opts.path);
        if (!data) throw new Error(`ENOENT: ${opts.path}`);
        return { data };
      },
      async deleteFile(opts: { path: string; directory?: Directory }) {
        assert.strictEqual(opts.directory, Directory.Data);
        nativeFiles.delete(opts.path);
      },
    };

    const platform: ReceiptPlatformAdapter = {
      isNative: true,
      convertFileSrc: (uri: string) =>
        uri.replace('file://', 'https://localhost/_capacitor_file_'),
      filesystem: mockFilesystem,
    };

    // 1. Save receipt on native: must return persistent Directory.Data relative path, NOT blob: or file:///...
    const sampleBytes = buildSyntheticJpegHeader({ width: 1200, height: 1600, orientation: 1 });
    const blob = new Blob([sampleBytes], { type: 'image/jpeg' });
    const saved = await saveReceipt(blob, 'exp-restart-42', {
      preserveOriginal: false,
      platform,
    });

    assert.ok(saved.filePath.startsWith('receipts/rcpt_exp-restart-42_'));
    assert.ok(!saved.filePath.startsWith('blob:'));
    assert.ok(!saved.filePath.startsWith('file:'));
    assert.ok(!saved.filePath.includes('cache'));
    assert.strictEqual(extractReceiptFileName(saved.filePath), saved.fileName);

    // 2. Simulate app force-stop/restart (container prefix shifted, memory cleared)
    currentContainerRoot = '/var/mobile/Containers/Data/Application/NEW-UUID-AFTER-RESTART/Documents';
    const resolvedAfterRestart = await readReceipt(saved.filePath, { platform });
    assert.strictEqual(
      resolvedAfterRestart,
      `https://localhost/_capacitor_file_${currentContainerRoot}/${saved.filePath}`
    );

    // 3. Simulate WebView where convertFileSrc leaves file:// unchanged -> must automatically fall back to data: URI
    const fallbackPlatform: ReceiptPlatformAdapter = {
      ...platform,
      convertFileSrc: (uri: string) => uri,
    };
    const fallbackUrl = await readReceipt(saved.filePath, { platform: fallbackPlatform });
    assert.ok(fallbackUrl.startsWith('data:image/jpeg;base64,'));

    // 4. Direct base64 fallback helper works for ReceiptViewer onError recovery
    const directDataUrl = await readReceiptAsDataUrl(saved.filePath, { platform });
    assert.ok(directDataUrl.startsWith('data:image/jpeg;base64,'));

    // 5. Legacy absolute file:// or _capacitor_file_ path containing /receipts/ heals cleanly to relative path
    assert.strictEqual(
      normalizeReceiptPath(`file:///old/path/receipts/${saved.fileName}`),
      `receipts/${saved.fileName}`
    );
    assert.strictEqual(
      normalizeReceiptPath(`http://localhost/_capacitor_file_/old/receipts/${saved.fileName}`),
      `receipts/${saved.fileName}`
    );
    assert.strictEqual(
      normalizeReceiptPath(`idb://receipts/${saved.fileName}`),
      `idb://receipts/${saved.fileName}`
    );

    const healedUrl = await readReceipt(`file:///stale/container/receipts/${saved.fileName}`, {
      platform: fallbackPlatform,
    });
    assert.ok(healedUrl.startsWith('data:image/jpeg;base64,'));

    // 6. Clean deletion works with persistent path
    const deleted = await deleteReceipt(saved.filePath, { platform });
    assert.strictEqual(deleted, true);
    assert.strictEqual(nativeFiles.size, 0);
  });
});
