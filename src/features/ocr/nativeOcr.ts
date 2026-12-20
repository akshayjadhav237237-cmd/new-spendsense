/**
 * SpendSense v2 - Native OCR Plugin Bridge
 *
 * Bridges to Android's OcrScanner Capacitor plugin (ML Kit TextRecognition)
 * and Android App Settings launcher, with safe fallbacks on Web.
 */

import { Capacitor, registerPlugin } from '@capacitor/core';
import { logWarn } from '@/core/logging';

export interface NativeOcrBlock {
  text: string;
  lines: string[];
}

export interface NativeOcrResponse {
  rawText: string;
  blocks?: NativeOcrBlock[];
}

export interface OcrScannerPluginInterface {
  scanReceipt(options: { filePath: string }): Promise<NativeOcrResponse>;
  openAppSettings(): Promise<{ opened: boolean }>;
}

const OcrScanner = registerPlugin<OcrScannerPluginInterface>('OcrScanner');

/**
 * Runs on-device ML Kit text recognition on a stored receipt image path on Native platforms.
 * Returns null gracefully on Web, for PDFs, or if the native plugin fails/is unavailable.
 */
export async function scanReceiptWithNativeOcr(
  filePath: string
): Promise<NativeOcrResponse | null> {
  if (!filePath || !Capacitor.isNativePlatform()) {
    return null;
  }

  const normalized = filePath.split('?')[0].split('#')[0].toLowerCase();
  if (normalized.endsWith('.pdf')) {
    return null;
  }

  try {
    const result = await OcrScanner.scanReceipt({ filePath });
    if (result && typeof result.rawText === 'string') {
      return result;
    }
    return null;
  } catch (err) {
    void logWarn('PLUGIN_OCR', '[nativeOcr] Native OCR unavailable or failed:', { where: 'nativeOcr.scanReceiptWithNativeOcr' });
    return null;
  }
}

/**
 * Opens Android App Info / Permissions settings screen via OcrScanner native plugin.
 */
export async function openNativeAppSettings(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) {
    return false;
  }

  try {
    const res = await OcrScanner.openAppSettings();
    return Boolean(res?.opened);
  } catch (err) {
    void logWarn('PLUGIN_OCR', '[nativeOcr] Could not open native app settings:', { where: 'nativeOcr.openNativeAppSettings' });
    return false;
  }
}
