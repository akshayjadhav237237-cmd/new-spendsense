/**
 * SpendSense v2 - HTML5 Canvas Shareable Image Generator & Share Handler
 * Renders high-res 1080x1350 financial recap graphic and coordinates native/web sharing.
 */

import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { WeeklyRecapResult, SafeToSpendResult, RecapShareOptions, RecapShareResult } from './types';
import { formatINR } from '../../core/format/currency';
import { logError, logWarn } from '@/core/logging';

export interface RecapShareRuntime {
  isNativePlatform?: () => boolean;
  filesystem?: {
    writeFile: typeof Filesystem.writeFile;
    getUri?: typeof Filesystem.getUri;
  };
  sharePlugin?: {
    share: typeof Share.share;
  };
  navigatorShare?: {
    share: (data: ShareData) => Promise<void>;
    canShare?: (data: ShareData) => boolean;
  };
}

/**
 * Draws a rounded rectangle path on a 2D canvas context.
 */
function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

const FONT_FAMILY = '"InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';

const RECAP_PALETTES = {
  light: {
    bgTop: '#FFFFFF',
    bgBottom: '#F5F5F7',
    card: '#FFFFFF',
    chip: '#F5F5F7',
    text: '#1D1D1F',
    textSoft: 'rgba(29, 29, 31, 0.62)',
    accent: '#4B5563',
    border: 'rgba(0, 0, 0, 0.08)',
  },
  dark: {
    bgTop: '#131317',
    bgBottom: '#0A0A0D',
    card: '#1B1B20',
    chip: '#131317',
    text: 'rgba(255, 255, 255, 0.94)',
    textSoft: 'rgba(255, 255, 255, 0.62)',
    accent: '#9CA3AF',
    border: 'rgba(255, 255, 255, 0.09)',
  },
} as const;

/**
 * Renders a high-resolution weekly financial recap onto an HTML5 Canvas.
 * Follows the app's neutral light or dark appearance palette.
 */
export function renderRecapToCanvas(
  recap: WeeklyRecapResult,
  safeToSpend?: SafeToSpendResult,
  _options?: RecapShareOptions,
  appearance: 'light' | 'dark' = 'light'
): HTMLCanvasElement {
  const width = 1080;
  const height = 1350;
  const palette = RECAP_PALETTES[appearance];

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  if ((canvas as any).style) {
    (canvas as any).style.fontFeatureSettings = '"tnum"';
    (canvas as any).style.fontVariantNumeric = 'tabular-nums';
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  // 1. Neutral background gradient matching app appearance
  const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
  bgGrad.addColorStop(0, palette.bgTop);
  bgGrad.addColorStop(1, palette.bgBottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Outer border & card container
  const margin = 50;
  const cardW = width - margin * 2;
  const cardH = height - margin * 2;
  ctx.save();
  drawRoundedRect(ctx, margin, margin, cardW, cardH, 36);
  ctx.fillStyle = palette.card;
  ctx.fill();
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  // 2. Header: App Branding & Date Range
  ctx.save();
  // SpendSense Tag Pill
  drawRoundedRect(ctx, margin + 40, margin + 48, 150, 40, 20);
  ctx.fillStyle = palette.chip;
  ctx.fill();
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = palette.text;
  ctx.font = `700 16px ${FONT_FAMILY}`;
  ctx.textAlign = 'center';
  ctx.fillText('SPENDSENSE', margin + 40 + 75, margin + 48 + 25);

  // Date range pill right aligned
  const dateStr = recap.dateRangeFormatted;
  ctx.fillStyle = palette.textSoft;
  ctx.font = `500 20px ${FONT_FAMILY}`;
  ctx.textAlign = 'right';
  ctx.fillText(dateStr, width - margin - 40, margin + 74);
  ctx.restore();

  // 3. Hero Section: Title & Total Spend
  let currentY = margin + 160;

  ctx.fillStyle = palette.textSoft;
  ctx.font = `600 20px ${FONT_FAMILY}`;
  ctx.textAlign = 'left';
  ctx.fillText('Weekly spend recap', margin + 40, currentY);

  currentY += 80;
  // Hero Amount in INR (with tabular nums)
  const totalAmountStr = formatINR(recap.thisWeekTotal, { showDecimals: false });
  ctx.fillStyle = palette.text;
  ctx.font = `700 84px ${FONT_FAMILY}`;
  ctx.fillText(totalAmountStr, margin + 40, currentY);

  // % Change Badge
  currentY += 44;
  const isDown = recap.direction === 'down';
  const isUp = recap.direction === 'up';

  const badgeBg = palette.chip;
  const badgeBorder = palette.border;
  const badgeText = palette.text;
  const changeSign = isDown ? '↓ ' : isUp ? '↑ ' : '– ';

  const changeText = `${changeSign}${Math.abs(recap.percentageChange)}% vs last week (${formatINR(recap.lastWeekTotal, { showDecimals: false })})`;
  ctx.font = `600 22px ${FONT_FAMILY}`;
  const textWidth = ctx.measureText(changeText).width;
  const badgeW = textWidth + 36;
  const badgeH = 44;

  ctx.save();
  drawRoundedRect(ctx, margin + 40, currentY - 30, badgeW, badgeH, 22);
  ctx.fillStyle = badgeBg;
  ctx.fill();
  ctx.strokeStyle = badgeBorder;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = badgeText;
  ctx.fillText(changeText, margin + 40 + 18, currentY);
  ctx.restore();

  // 4. 7-Day Spend Mini-Chart
  currentY += 76;
  const chartW = cardW - 80;
  const chartH = 220;
  const chartX = margin + 40;
  const chartY = currentY;

  ctx.save();
  // Chart background panel
  drawRoundedRect(ctx, chartX, chartY, chartW, chartH, 20);
  ctx.fillStyle = palette.chip;
  ctx.fill();
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Find max daily amount for chart scale
  const dailyAmounts = recap.dailyBreakdown.map((d) => d.amount);
  const maxDaySpend = Math.max(...dailyAmounts, 100);

  const colWidth = (chartW - 60) / 7;
  const barWidth = 36;
  const maxBarH = 110;

  recap.dailyBreakdown.forEach((item, index) => {
    const colCenterX = chartX + 30 + index * colWidth + colWidth / 2;
    const barH = Math.max(8, (item.amount / maxDaySpend) * maxBarH);
    const barX = colCenterX - barWidth / 2;
    const barY = chartY + chartH - 55 - barH;

    // Calm neutral bar styling
    ctx.save();
    if (item.isBestDay) {
      ctx.fillStyle = palette.text; // Primary neutral for best day
    } else if (item.amount === 0) {
      ctx.fillStyle = palette.border;
      ctx.globalAlpha = appearance === 'light' ? 0.625 : 0.7;
    } else {
      ctx.fillStyle = palette.text;
      ctx.globalAlpha = 0.22;
    }

    drawRoundedRect(ctx, barX, barY, barWidth, barH, 6);
    ctx.fill();
    ctx.restore();

    // Day label (e.g. "Mon")
    ctx.fillStyle = item.isBestDay ? palette.text : palette.textSoft;
    ctx.font = `600 18px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(item.shortDay, colCenterX, chartY + chartH - 22);

    // Value label on top of bar
    if (item.amount > 0) {
      ctx.fillStyle = palette.textSoft;
      ctx.font = `500 15px ${FONT_FAMILY}`;
      const labelStr = formatINR(item.amount, { compact: true, showDecimals: false });
      ctx.fillText(labelStr, colCenterX, barY - 8);
    } else {
      ctx.fillStyle = item.isBestDay ? palette.text : palette.textSoft;
      ctx.font = `600 15px ${FONT_FAMILY}`;
      ctx.fillText(formatINR(0, { showDecimals: false }), colCenterX, barY - 8);
    }
  });
  ctx.restore();

  // 5. Highlights Grid (Top Category, Best Day, Logging Streak)
  currentY = chartY + chartH + 36;
  const gridW = cardW - 80;
  const colW = (gridW - 32) / 3;
  const colH = 170;

  // Highlight Box Helper
  const drawStatBox = (
    boxX: number,
    title: string,
    valText: string,
    subText: string,
    accentColor: string
  ) => {
    ctx.save();
    drawRoundedRect(ctx, boxX, currentY, colW, colH, 20);
    ctx.fillStyle = palette.chip;
    ctx.fill();
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Title
    ctx.fillStyle = palette.textSoft;
    ctx.font = `600 16px ${FONT_FAMILY}`;
    ctx.textAlign = 'left';
    ctx.fillText(title, boxX + 24, currentY + 38);

    // Main Value (tabular nums)
    ctx.fillStyle = accentColor;
    ctx.font = `700 32px ${FONT_FAMILY}`;
    ctx.fillText(valText, boxX + 24, currentY + 86);

    // Subtext
    ctx.fillStyle = palette.textSoft;
    ctx.font = `400 16px ${FONT_FAMILY}`;
    ctx.fillText(subText, boxX + 24, currentY + 128);
    ctx.restore();
  };

  // 1. Top Category
  const topCatName = recap.topCategory ? recap.topCategory.name : 'None';
  const topCatAmount = recap.topCategory
    ? formatINR(recap.topCategory.amount, { showDecimals: false })
    : formatINR(0, { showDecimals: false });
  const topCatSub = recap.topCategory ? `${recap.topCategory.percentage}% of week` : 'No expenses';
  drawStatBox(margin + 40, 'Top category', topCatName, `${topCatAmount} (${topCatSub})`, palette.text);

  // 2. Best Day
  const bestDayName = recap.bestDay.dayName;
  const bestDayAmount = formatINR(recap.bestDay.amount, { showDecimals: false });
  const bestDaySub = recap.bestDay.isZeroSpend ? 'Spent nothing' : 'Lowest spend day';
  drawStatBox(
    margin + 40 + colW + 16,
    'Best day',
    bestDayName,
    `${bestDayAmount} • ${bestDaySub}`,
    palette.text
  );

  // 3. Consecutive Streak
  const streakDays = `${recap.streakCount} ${recap.streakCount === 1 ? 'day' : 'days'}`;
  const streakSub = recap.streakCount > 0 ? 'Consistent habit' : 'Start logging today';
  drawStatBox(
    margin + 40 + (colW + 16) * 2,
    'Logging streak',
    streakDays,
    streakSub,
    palette.accent
  );

  // 6. Safe-to-Spend Allowance Banner
  currentY += colH + 32;
  const bannerH = 110;
  ctx.save();
  drawRoundedRect(ctx, margin + 40, currentY, cardW - 80, bannerH, 20);
  const bannerGrad = ctx.createLinearGradient(margin + 40, currentY, margin + 40 + cardW - 80, currentY);
  bannerGrad.addColorStop(0, palette.card);
  bannerGrad.addColorStop(1, palette.chip);
  ctx.fillStyle = bannerGrad;
  ctx.fill();
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Left text
  ctx.fillStyle = palette.textSoft;
  ctx.font = `600 18px ${FONT_FAMILY}`;
  ctx.textAlign = 'left';
  ctx.fillText('Safe to spend today', margin + 70, currentY + 45);

  const safeVal = safeToSpend
    ? formatINR(safeToSpend.safeToSpendToday, { showDecimals: false })
    : formatINR(0, { showDecimals: false });
  const remainingDays = safeToSpend ? safeToSpend.daysRemainingInMonth : 1;
  const daysNote = `${remainingDays} ${remainingDays === 1 ? 'day' : 'days'} left this month`;

  ctx.fillStyle = palette.textSoft;
  ctx.font = `400 16px ${FONT_FAMILY}`;
  ctx.fillText(daysNote, margin + 70, currentY + 80);

  // Right allowance amount
  ctx.fillStyle = palette.text;
  ctx.font = `700 40px ${FONT_FAMILY}`;
  ctx.textAlign = 'right';
  ctx.fillText(`${safeVal}/day`, width - margin - 70, currentY + 68);
  ctx.restore();

  // 7. Footer watermark
  const footerY = height - margin - 35;
  ctx.save();
  ctx.fillStyle = palette.text;
  ctx.globalAlpha = 0.45;
  ctx.font = `400 16px ${FONT_FAMILY}`;
  ctx.textAlign = 'center';
  ctx.fillText('Made with SpendSense', width / 2, footerY);
  ctx.restore();

  return canvas;
}

/**
 * Converts a Canvas element into a high-res PNG Blob (with data URL fallback).
 */
export async function exportCanvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob((blob) => {
        if (blob) {
          resolve(blob);
          return;
        }
        try {
          resolve(pngDataUrlToBlob(canvas.toDataURL('image/png')));
        } catch (err) {
          reject(err instanceof Error ? err : new Error("Couldn't convert canvas to PNG blob"));
        }
      }, 'image/png');
    } else {
      try {
        resolve(pngDataUrlToBlob(canvas.toDataURL('image/png')));
      } catch (err) {
        reject(err instanceof Error ? err : new Error("Couldn't convert canvas to PNG blob"));
      }
    }
  });
}

function pngDataUrlToBlob(dataUrl: string): Blob {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const binary =
    typeof atob === 'function'
      ? atob(base64)
      : Buffer.from(base64, 'base64').toString('binary');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: 'image/png' });
}

async function blobToRawBase64(blob: Blob): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = String(reader.result || '');
        resolve(res.includes(',') ? res.split(',')[1] : res);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }
  const buf = await blob.arrayBuffer();
  return Buffer.from(buf).toString('base64');
}

function isCancelledShareError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = String((err as any).name || '');
  const msg = String((err as any).message || err || '');
  return name === 'AbortError' || /cancel|abort|dismiss/i.test(msg);
}

/**
 * Shares the rendered recap canvas using `@capacitor/share` (`files: [fileUri]` from Cache)
 * or `navigator.share` with automatic fallback to download (Web) / Filesystem (Native).
 */
export async function shareRecapImage(
  canvas: HTMLCanvasElement,
  recap: WeeklyRecapResult,
  runtime?: RecapShareRuntime,
  _appearance: 'light' | 'dark' = 'light'
): Promise<RecapShareResult> {
  const shareTitle = 'SpendSense weekly recap';
  const streakUnit = recap.streakCount === 1 ? 'day' : 'days';
  const shareText = `My SpendSense weekly recap: Spent ${formatINR(recap.thisWeekTotal, { showDecimals: false })} (${recap.percentageChange >= 0 ? '+' : ''}${recap.percentageChange}% vs last week). Logging streak: ${recap.streakCount} ${streakUnit}.`;

  const safeEndDate = String(recap.endDate || 'recap')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'recap';
  const fileName = `spendsense-weekly-recap-${safeEndDate}.png`;

  const isNative = runtime?.isNativePlatform
    ? runtime.isNativePlatform()
    : Capacitor.isNativePlatform();
  const filesystem = runtime?.filesystem ?? Filesystem;
  const sharePlugin =
    runtime?.sharePlugin ?? (Capacitor as any).Plugins?.Share ?? Share;
  const navigatorShare =
    runtime?.navigatorShare ??
    (typeof navigator !== 'undefined' && typeof navigator.share === 'function'
      ? {
          share: (data: ShareData) => navigator.share(data),
          canShare:
            typeof navigator.canShare === 'function'
              ? (data: ShareData) => navigator.canShare(data)
              : undefined,
        }
      : undefined);

  try {
    const blob = await exportCanvasToBlob(canvas);
    let dataUrl: string | undefined;
    try {
      dataUrl = typeof canvas.toDataURL === 'function' ? canvas.toDataURL('image/png') : undefined;
    } catch {
      dataUrl = undefined;
    }
    const rawBase64 =
      dataUrl && dataUrl.includes(',')
        ? dataUrl.slice(dataUrl.indexOf(',') + 1)
        : await blobToRawBase64(blob);
    const fullDataUrl = dataUrl || `data:image/png;base64,${rawBase64}`;

    // 1. Native Capacitor Share via Cache file:// URI + files array (never data: URL)
    if (isNative) {
      if (sharePlugin && typeof sharePlugin.share === 'function') {
        try {
          let fileUri = '';
          try {
            const cacheRes = await filesystem.writeFile({
              path: `share_cache/${fileName}`,
              data: rawBase64,
              directory: Directory.Cache,
              recursive: true,
            });
            fileUri = cacheRes?.uri || '';
            if (!fileUri.startsWith('file://') && typeof filesystem.getUri === 'function') {
              const uriRes = await filesystem.getUri({
                path: `share_cache/${fileName}`,
                directory: Directory.Cache,
              });
              fileUri = uriRes?.uri || fileUri;
            }
          } catch {
            const dataRes = await filesystem.writeFile({
              path: `shares/${fileName}`,
              data: rawBase64,
              directory: Directory.Data,
              recursive: true,
            });
            fileUri = dataRes?.uri || '';
          }

          if (fileUri) {
            await sharePlugin.share({
              title: shareTitle,
              text: shareText,
              files: [fileUri],
              dialogTitle: shareTitle,
            });
            return { success: true, method: 'capacitor', dataUrl: fullDataUrl };
          }
        } catch (err) {
          if (isCancelledShareError(err)) {
            return { success: false, method: 'capacitor', error: 'Share cancelled' };
          }
          void logWarn('APP', '[shareRecapImage] Capacitor share failed, trying fallback:', { where: 'canvasShare.shareRecapImage' });
        }
      }

      // Native fallback: save to Documents, where the person can find it.
      // (App-private storage is not offered: they could never open the file.)
      try {
        await filesystem.writeFile({
          path: fileName,
          data: rawBase64,
          directory: Directory.Documents,
          recursive: true,
        });
        return { success: true, method: 'saved', dataUrl: fullDataUrl };
      } catch (err) {
        void logWarn('APP', '[shareRecapImage] Saving to Documents failed:', { where: 'canvasShare.shareRecapImage' });
      }

      return {
        success: false,
        method: 'none',
        error: 'Native share and filesystem save unavailable',
      };
    }

    // 2. Web Share API with file support
    if (
      navigatorShare &&
      typeof File !== 'undefined' &&
      typeof navigatorShare.canShare === 'function'
    ) {
      const file = new File([blob], fileName, { type: 'image/png' });
      if (navigatorShare.canShare({ files: [file] })) {
        try {
          await navigatorShare.share({
            title: shareTitle,
            text: shareText,
            files: [file],
          });
          return { success: true, method: 'navigator' };
        } catch (err) {
          if (isCancelledShareError(err)) {
            return { success: false, method: 'navigator', error: 'Share cancelled' };
          }
        }
      }
    }

    // 3. Web Share API without file support (share text + trigger browser download)
    if (navigatorShare && typeof navigatorShare.share === 'function') {
      try {
        await navigatorShare.share({
          title: shareTitle,
          text: shareText,
        });
        triggerFileDownload(blob, fileName);
        return { success: true, method: 'navigator' };
      } catch (err) {
        if (isCancelledShareError(err)) {
          return { success: false, method: 'navigator', error: 'Share cancelled' };
        }
      }
    }

    // 4. Fallback: Browser download
    if (typeof document !== 'undefined') {
      triggerFileDownload(blob, fileName);
      return { success: true, method: 'download' };
    }

    return { success: false, method: 'none', error: 'No share or download mechanism available' };
  } catch (error) {
    void logError('APP', error, { where: 'canvasShare.shareRecapImage' });
    if (!isNative && typeof document !== 'undefined') {
      try {
        const dataUrl = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = fileName;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        return { success: true, method: 'download', dataUrl };
      } catch {
        // fall through
      }
    }
    return {
      success: false,
      method: 'none',
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Triggers a browser file download for a blob.
 */
function triggerFileDownload(blob: Blob, fileName: string): void {
  if (typeof document === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
