/**
 * SpendSense v2 - Statement Generator Engine
 * Crisp 2x on-device HTML Canvas statement renderer, pure offline PDF generator,
 * device storage filesystem exporter, and native Share sheet integration.
 */

import { Capacitor } from '@capacitor/core';
import { saveToDownloadsNative } from '@/core/files/fileService';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type {
  StatementData,
  StatementDrawOptions,
  GeneratedStatement,
  StatementColorPalette,
} from './types';
import { getActiveCurrencySymbol, roundMoney } from '@/core/format/currency';
import { SOVANE_CREDIT } from '@/core/format/credit';
import { getStatementPalette } from './statementThemes';
import { generatePdfStatement } from './pdfGenerator';
import { logWarn, logError } from '@/core/logging';

export interface StatementPlatformRuntime {
  isNativePlatform?: () => boolean;
  filesystem?: {
    writeFile: typeof Filesystem.writeFile;
    getUri?: typeof Filesystem.getUri;
  };
  sharePlugin?: {
    share: typeof Share.share;
    canShare?: typeof Share.canShare;
  };
  navigatorShare?: {
    share: (data: ShareData) => Promise<void>;
    canShare?: (data: ShareData) => boolean;
  };
}

/**
 * Sanitizes a borrower name or label segment for safe filenames across Android, iOS, and Web.
 */
export function sanitizeStatementFilenamePart(name?: string): string {
  const cleaned = (name || 'Borrower')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'Borrower';
}

/**
 * Sanitizes a full filename (preventing path traversal and unsafe URI chars while keeping extension).
 */
export function sanitizeStatementFilename(filename: string, fallbackExt = 'png'): string {
  const baseName = String(filename || '')
    .split(/[\\/]/)
    .pop() || '';
  const dotIdx = baseName.lastIndexOf('.');
  const rawStem = dotIdx > 0 ? baseName.slice(0, dotIdx) : baseName;
  const rawExt = dotIdx > 0 ? baseName.slice(dotIdx + 1) : fallbackExt;

  const safeStem = sanitizeStatementFilenamePart(rawStem || 'Sovane_Statement');
  const safeExt = rawExt.toLowerCase().replace(/[^a-z0-9]/g, '') || fallbackExt;
  return `${safeStem}.${safeExt}`;
}

/**
 * Escapes HTML special characters for safe statement HTML rendering/export.
 */
export function escapeHtml(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Format currency with standard Indian Numbering formatting (₹ Lakhs, Thousands)
 */
export function formatCurrencyString(amount: number, symbol = getActiveCurrencySymbol()): string {
  const safeAmount = Number.isFinite(amount) ? roundMoney(amount) : 0;
  const locale = symbol === '₹' ? 'en-IN' : 'en-US';
  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(safeAmount));
  return `${safeAmount < 0 ? '-' : ''}${symbol}${formatted}`;
}

/**
 * Format timestamp to friendly readable date string
 */
export function formatStatementDate(timestamp: number): string {
  if (!Number.isFinite(timestamp)) return 'N/A';
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return 'N/A';
  const day = d.getDate();
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  return `${day} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

/**
 * Builds a clean, INR-formatted share summary text for a borrower statement.
 */
export function buildStatementShareText(data: StatementData): string {
  const currency = data.currency || getActiveCurrencySymbol();
  const name = (data.borrower?.name || 'Someone').replace(/[\r\n]+/g, ' ').trim();
  const outstanding = formatCurrencyString(data.summary.outstandingBalance, currency);
  const lent = formatCurrencyString(data.summary.totalLent, currency);
  const paid = formatCurrencyString(data.summary.totalPaid, currency);
  return `Statement for ${name}. Total Lent: ${lent}, Paid: ${paid}, Outstanding balance: ${outstanding}\n\n${SOVANE_CREDIT}`;
}

/**
 * Builds an escaped, standalone printable HTML representation of a borrower statement.
 */
export function buildStatementHtml(data: StatementData): string {
  const currency = data.currency || getActiveCurrencySymbol();
  const name = escapeHtml(data.borrower?.name || 'Someone');
  const phone = data.borrower?.phone ? escapeHtml(data.borrower.phone) : '';
  const email = data.borrower?.email ? escapeHtml(data.borrower.email) : '';
  const dateStr = escapeHtml(formatStatementDate(data.statementDate));
  const note = escapeHtml(data.settlementNote || '');

  const rowsHtml =
    data.items.length === 0
      ? `<tr><td colspan="6">Nothing here yet.</td></tr>`
      : data.items
          .map((item) => {
            const desc = escapeHtml(
              item.description || (item.type === 'loan' ? 'Loan' : 'Repayment')
            );
            const typeLabel = item.type === 'loan' ? 'Loan' : 'Payment';
            const lentCell =
              item.lentAmount > 0
                ? escapeHtml(formatCurrencyString(item.lentAmount, currency))
                : '—';
            const paidCell =
              item.paidAmount > 0
                ? escapeHtml(formatCurrencyString(item.paidAmount, currency))
                : '—';
            const balCell = escapeHtml(formatCurrencyString(item.runningBalance, currency));
            return `<tr><td>${escapeHtml(formatStatementDate(item.date))}</td><td>${desc}</td><td>${typeLabel}</td><td>${lentCell}</td><td>${paidCell}</td><td>${balCell}</td></tr>`;
          })
          .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>Statement - ${name}</title></head>
<body>
  <h1>Statement</h1>
  <p>Statement Date: ${dateStr}</p>
  <p>Borrower: ${name}${phone ? ` | Phone: ${phone}` : ''}${email ? ` | Email: ${email}` : ''}</p>
  <p>Total Lent: ${escapeHtml(formatCurrencyString(data.summary.totalLent, currency))} | Total Paid: ${escapeHtml(formatCurrencyString(data.summary.totalPaid, currency))} | Outstanding: ${escapeHtml(formatCurrencyString(data.summary.outstandingBalance, currency))}</p>
  <table>
    <thead><tr><th>Date</th><th>Description</th><th>Type</th><th>Lent</th><th>Paid</th><th>Balance</th></tr></thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <p>${note}</p>
  <p><small>${escapeHtml(SOVANE_CREDIT)}</small></p>
</body>
</html>`;
}

/**
 * Calculates exact dynamic pixel layout dimensions for a statement.
 */
export function calculateStatementLayout(
  data: StatementData,
  cssWidth = 800,
  scale = 2,
  page?: { index: number; count: number }
) {
  // Pages after the first get a one-line header; only the last page gets the
  // settlement note.
  const isContinuation = Boolean(page && page.index > 0);
  const isLastPage = !page || page.index >= page.count - 1;
  const padding = 32;
  const headerHeight = isContinuation ? 40 : 110;
  const borrowerBoxHeight = isContinuation ? 0 : 84;
  const summaryCardsHeight = isContinuation ? 0 : 104;
  const tableHeaderHeight = 44;
  const rowHeight = 44;
  const rowsHeight = Math.max(1, data.items.length) * rowHeight;
  const settlementNoteHeight = isLastPage ? 90 : 0;
  const footerHeight = 56;
  const gap = 24;

  const totalCssHeight =
    padding +
    headerHeight +
    gap +
    (isContinuation ? 0 : borrowerBoxHeight + gap + summaryCardsHeight + gap) +
    tableHeaderHeight +
    rowsHeight +
    gap +
    (isLastPage ? settlementNoteHeight + gap : 0) +
    footerHeight +
    padding;

  return {
    cssWidth,
    cssHeight: totalCssHeight,
    canvasWidth: Math.round(cssWidth * scale),
    canvasHeight: Math.round(totalCssHeight * scale),
    scale,
    padding,
    headerHeight,
    borrowerBoxHeight,
    summaryCardsHeight,
    tableHeaderHeight,
    rowHeight,
    rowsHeight,
    settlementNoteHeight,
    footerHeight,
    gap,
  };
}

/**
 * Helper to draw a rounded rectangle on Canvas 2D
 */
function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  fillColor?: string,
  strokeColor?: string,
  lineWidth = 1
) {
  ctx.save();
  ctx.beginPath();
  if (typeof (ctx as any).roundRect === 'function') {
    (ctx as any).roundRect(x, y, width, height, radius);
  } else {
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + width - radius, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
    ctx.lineTo(x + width, y + height - radius);
    ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    ctx.lineTo(x + radius, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
  }
  ctx.closePath();

  if (fillColor) {
    ctx.fillStyle = fillColor;
    ctx.fill();
  }
  if (strokeColor) {
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Draws text wrapped within a max width and bounded line count
 */
function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines = 3
): number {
  const words = String(text ?? '').replace(/[\r\n]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return y;

  let line = '';
  let curY = y;
  let lineCount = 0;

  for (let n = 0; n < words.length; n++) {
    const testLine = line ? `${line} ${words[n]}` : words[n];
    const testWidth = ctx.measureText(testLine).width;
    if (testWidth > maxWidth && line) {
      lineCount++;
      if (lineCount >= maxLines) {
        let clamped = line;
        while (clamped.length > 3 && ctx.measureText(clamped + '...').width > maxWidth) {
          clamped = clamped.slice(0, -1);
        }
        ctx.fillText(clamped + '...', x, curY);
        return curY;
      }
      ctx.fillText(line, x, curY);
      line = words[n];
      curY += lineHeight;
    } else {
      line = testLine;
    }
  }
  if (line) {
    ctx.fillText(line, x, curY);
  }
  return curY;
}

function fitCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  const str = String(text ?? '');
  if (ctx.measureText(str).width <= maxWidth) return str;
  let clipped = str;
  while (clipped.length > 1 && ctx.measureText(clipped + '...').width > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  return clipped + '...';
}

/**
 * Renders on-device crisp 2x resolution statement image on HTML Canvas
 */
export async function generateStatementImage(
  data: StatementData,
  options: StatementDrawOptions = {}
): Promise<GeneratedStatement> {
  const mode = options.mode || 'light';
  const scale = options.scale || 2;
  const cssWidth = options.width || 800;
  const currencySymbol = options.currencySymbol || data.currency || getActiveCurrencySymbol();
  const palette: StatementColorPalette = getStatementPalette(mode);
  const safeStatementDate = Number.isFinite(data.statementDate) ? data.statementDate : Date.now();

  const page = options.page;
  const isContinuation = Boolean(page && page.index > 0);
  const isLastPage = !page || page.index >= page.count - 1;
  const layout = calculateStatementLayout(data, cssWidth, scale, page);
  const contentWidth = cssWidth - layout.padding * 2;

  // Safe canvas creation (supports DOM and test mocks)
  let canvas: HTMLCanvasElement;
  if (typeof document !== 'undefined') {
    canvas = document.createElement('canvas');
  } else {
    canvas = {
      width: layout.canvasWidth,
      height: layout.canvasHeight,
      getContext: () => mockContext,
      toDataURL: () =>
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      toBlob: (cb: (b: Blob | null) => void) =>
        cb(new Blob(['fake-png-data'], { type: 'image/png' })),
    } as any;
  }

  canvas.width = layout.canvasWidth;
  canvas.height = layout.canvasHeight;
  if ((canvas as any).style) {
    (canvas as any).style.fontFeatureSettings = '"tnum"';
    (canvas as any).style.fontVariantNumeric = 'tabular-nums';
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error("Couldn't acquire 2D canvas context");
  }

  // High-DPI Crisp 2x coordinate scaling
  ctx.save();
  ctx.scale(scale, scale);

  // 1. Canvas Background
  ctx.fillStyle = palette.background;
  ctx.fillRect(0, 0, cssWidth, layout.cssHeight);

  let currentY = layout.padding;

  if (isContinuation && page) {
    drawRoundRect(ctx, layout.padding, currentY, contentWidth, 2, 1, palette.brandPrimary);
    ctx.textAlign = 'left';
    ctx.font = '700 16px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = palette.textPrimary;
    ctx.fillText(fitCanvasText(ctx, `Statement · ${data.borrower?.name || 'Someone'}`, contentWidth - 140), layout.padding, currentY + 30);
    ctx.font = '500 13px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = palette.textSecondary;
    ctx.textAlign = 'right';
    ctx.fillText(`Page ${page.index + 1} of ${page.count}`, layout.padding + contentWidth, currentY + 30);
    ctx.textAlign = 'left';
    currentY += layout.headerHeight + layout.gap;
  } else {
  // 2. Top Brand Accent Line
  drawRoundRect(ctx, layout.padding, currentY, contentWidth, 2, 1, palette.brandPrimary);
  currentY += 16;

  // 3. Statement Header
  drawRoundRect(ctx, layout.padding, currentY, 80, 26, 6, palette.badgeLentBg);
  ctx.font = '600 12px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = palette.badgeLentText;
  ctx.fillText('SOVANE', layout.padding + 14, currentY + 17);

  // Statement Date (Right aligned)
  const dateStr = `Statement Date: ${formatStatementDate(safeStatementDate)}`;
  ctx.font = '500 13px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = palette.textSecondary;
  const dateMetrics = ctx.measureText(dateStr);
  ctx.fillText(dateStr, layout.padding + contentWidth - dateMetrics.width, currentY + 18);

  // Document Title
  currentY += 38;
  ctx.font = '700 26px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = palette.textPrimary;
  ctx.fillText('Statement', layout.padding, currentY + 20);

  ctx.font = '400 13px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = palette.textMuted;
  ctx.fillText('Itemized record of loans, disbursements, and repayments', layout.padding, currentY + 40);

  currentY += layout.headerHeight - 40;

  // 4. Borrower Info Card
  drawRoundRect(
    ctx,
    layout.padding,
    currentY,
    contentWidth,
    layout.borrowerBoxHeight,
    14,
    palette.cardBackground,
    palette.cardBorder,
    1
  );

  // Compute badge position first so long borrower names never collide with it
  const isSettled = data.summary.settlementStatus === 'settled';
  const isOverdue = data.summary.settlementStatus === 'overdue';
  const isNone = data.summary.settlementStatus === 'none';
  const statusBadgeText = isNone ? 'Nothing lent' : isSettled ? 'Settled' : isOverdue ? 'Overdue' : 'Pending';
  const statusBg = isSettled
    ? palette.badgePaidBg
    : palette.badgeLentBg;
  const statusText = isSettled
    ? palette.badgePaidText
    : isOverdue
    ? palette.textSecondary
    : palette.badgeLentText;

  ctx.font = '700 11px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
  const badgeWidth = ctx.measureText(statusBadgeText).width + 24;
  const badgeX = layout.padding + contentWidth - badgeWidth - 20;
  const maxNameWidth = Math.max(120, badgeX - (layout.padding + 36));

  ctx.font = '600 11px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = palette.textMuted;
  ctx.fillText('Statement for', layout.padding + 20, currentY + 26);

  ctx.font = '700 18px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = palette.textPrimary;
  ctx.fillText(
    fitCanvasText(ctx, data.borrower?.name || 'Someone', maxNameWidth),
    layout.padding + 20,
    currentY + 50
  );

  const contactText = [
    data.borrower?.phone ? `Phone: ${data.borrower.phone}` : null,
    data.borrower?.email ? `Email: ${data.borrower.email}` : null,
  ]
    .filter(Boolean)
    .join('   •   ');

  if (contactText) {
    ctx.font = '400 12px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = palette.textSecondary;
    ctx.fillText(
      fitCanvasText(ctx, contactText, maxNameWidth),
      layout.padding + 20,
      currentY + 70
    );
  }

  drawRoundRect(ctx, badgeX, currentY + 28, badgeWidth, 28, 8, statusBg);
  ctx.font = '700 11px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = statusText;
  ctx.fillText(statusBadgeText, badgeX + 12, currentY + 46);

  currentY += layout.borrowerBoxHeight + layout.gap;

  // 5. 3 Summary Metric Cards (Total Lent, Total Paid, Outstanding Balance)
  const cardGap = 16;
  const cardW = (contentWidth - cardGap * 2) / 3;
  const cardH = layout.summaryCardsHeight;

  // Card 1: Total Lent
  drawRoundRect(ctx, layout.padding, currentY, cardW, cardH, 12, palette.cardBackground, palette.cardBorder);
  ctx.font = '600 11px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = palette.textMuted;
  ctx.fillText('Total lent', layout.padding + 16, currentY + 28);
  ctx.font = '700 20px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = palette.lentColor;
  ctx.fillText(formatCurrencyString(data.summary.totalLent, currencySymbol), layout.padding + 16, currentY + 62);
  ctx.font = '400 11px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = palette.textSecondary;
  ctx.fillText('Lent', layout.padding + 16, currentY + 84);

  // Card 2: Total Paid
  const card2X = layout.padding + cardW + cardGap;
  drawRoundRect(ctx, card2X, currentY, cardW, cardH, 12, palette.cardBackground, palette.cardBorder);
  ctx.font = '600 11px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = palette.textMuted;
  ctx.fillText('Total paid', card2X + 16, currentY + 28);
  ctx.font = '700 20px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = palette.paidColor;
  ctx.fillText(formatCurrencyString(data.summary.totalPaid, currencySymbol), card2X + 16, currentY + 62);
  ctx.font = '400 11px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = palette.textSecondary;
  ctx.fillText('Paid back', card2X + 16, currentY + 84);

  // Card 3: Outstanding Balance
  const card3X = layout.padding + (cardW + cardGap) * 2;
  const balanceBorder =
    data.summary.outstandingBalance > 0 ? palette.outstandingColor : palette.paidColor;
  drawRoundRect(ctx, card3X, currentY, cardW, cardH, 12, palette.cardBackground, balanceBorder, 1.5);
  ctx.font = '600 11px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = palette.textMuted;
  ctx.fillText('Outstanding balance', card3X + 16, currentY + 28);
  ctx.font = '700 20px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle =
    data.summary.outstandingBalance > 0 ? palette.outstandingColor : palette.paidColor;
  ctx.fillText(
    formatCurrencyString(data.summary.outstandingBalance, currencySymbol),
    card3X + 16,
    currentY + 62
  );
  ctx.font = '400 11px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = palette.textSecondary;
  ctx.fillText(isNone ? 'Nothing lent' : isSettled ? 'Settled' : 'Still owed', card3X + 16, currentY + 84);

  currentY += cardH + layout.gap;
  }

  // 6. Itemized Table
  const colDateX = layout.padding + 16;
  const colDescX = layout.padding + 120;
  const colTypeX = layout.padding + 340;
  const colLentX = layout.padding + 470;
  const colPaidX = layout.padding + 580;
  const colBalX = layout.padding + contentWidth - 16;

  drawRoundRect(
    ctx,
    layout.padding,
    currentY,
    contentWidth,
    layout.tableHeaderHeight,
    8,
    palette.tableHeaderBg,
    palette.tableBorder
  );

  ctx.font = '700 11px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = palette.textMuted;
  ctx.textAlign = 'left';
  ctx.fillText('Date', colDateX, currentY + 26);
  ctx.fillText('Description', colDescX, currentY + 26);
  ctx.fillText('Type', colTypeX, currentY + 26);

  ctx.textAlign = 'right';
  ctx.fillText('Lent', colLentX, currentY + 26);
  ctx.fillText('Paid back', colPaidX, currentY + 26);
  ctx.fillText('Balance', colBalX, currentY + 26);

  currentY += layout.tableHeaderHeight;

  // Table Rows
  if (data.items.length === 0) {
    drawRoundRect(
      ctx,
      layout.padding,
      currentY,
      contentWidth,
      layout.rowHeight,
      0,
      palette.cardBackground,
      palette.tableBorder
    );
    ctx.textAlign = 'center';
    ctx.font = '400 13px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = palette.textMuted;
    ctx.fillText(
      'Nothing here yet.',
      layout.padding + contentWidth / 2,
      currentY + 26
    );
    currentY += layout.rowHeight;
  } else {
    for (let i = 0; i < data.items.length; i++) {
      const item = data.items[i];
      const isAlt = i % 2 === 1;

      if (isAlt) {
        ctx.fillStyle = palette.tableRowAlt;
        ctx.fillRect(layout.padding, currentY, contentWidth, layout.rowHeight);
      }
      ctx.strokeStyle = palette.tableBorder;
      ctx.lineWidth = 0.5;
      ctx.strokeRect(layout.padding, currentY, contentWidth, layout.rowHeight);

      ctx.textAlign = 'left';
      ctx.font = '400 12px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
      ctx.fillStyle = palette.textSecondary;
      ctx.fillText(formatStatementDate(item.date), colDateX, currentY + 26);

      let desc = item.description || (item.type === 'loan' ? 'Loan' : 'Repayment');
      if (desc.length > 28) desc = desc.substring(0, 26) + '...';
      ctx.font = '500 13px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
      ctx.fillStyle = palette.textPrimary;
      ctx.fillText(desc, colDescX, currentY + 26);

      const isLoan = item.type === 'loan';
      const typeBadgeBg = isLoan ? palette.badgeLentBg : palette.badgePaidBg;
      const typeBadgeFg = isLoan ? palette.badgeLentText : palette.badgePaidText;
      const typeText = isLoan ? 'Loan' : 'Payment';

      drawRoundRect(ctx, colTypeX, currentY + 12, 60, 20, 4, typeBadgeBg);
      ctx.textAlign = 'center';
      ctx.font = '600 10px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
      ctx.fillStyle = typeBadgeFg;
      ctx.fillText(typeText, colTypeX + 30, currentY + 25);

      ctx.textAlign = 'right';
      ctx.font = '500 12px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
      if (item.lentAmount > 0) {
        ctx.fillStyle = palette.lentColor;
        ctx.fillText(formatCurrencyString(item.lentAmount, currencySymbol), colLentX, currentY + 26);
      } else {
        ctx.fillStyle = palette.textMuted;
        ctx.fillText('—', colLentX, currentY + 26);
      }

      if (item.paidAmount > 0) {
        ctx.fillStyle = palette.paidColor;
        ctx.fillText(formatCurrencyString(item.paidAmount, currencySymbol), colPaidX, currentY + 26);
      } else {
        ctx.fillStyle = palette.textMuted;
        ctx.fillText('—', colPaidX, currentY + 26);
      }

      ctx.font = '700 13px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
      ctx.fillStyle = palette.textPrimary;
      ctx.fillText(formatCurrencyString(item.runningBalance, currencySymbol), colBalX, currentY + 26);

      currentY += layout.rowHeight;
    }
  }

  currentY += layout.gap;

  // 7. Friendly Settlement Note Callout Box (last page only)
  if (isLastPage) {
  drawRoundRect(
    ctx,
    layout.padding,
    currentY,
    contentWidth,
    layout.settlementNoteHeight,
    12,
    palette.noteBg,
    palette.noteBorder,
    1
  );

  ctx.textAlign = 'left';
  ctx.font = '700 11px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = palette.noteText;
  ctx.fillText('Settlement note', layout.padding + 20, currentY + 24);

  ctx.font = '400 12px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
  drawWrappedText(
    ctx,
    data.settlementNote || '',
    layout.padding + 20,
    currentY + 44,
    contentWidth - 40,
    18,
    3
  );

  currentY += layout.settlementNoteHeight + layout.gap;
  }

  // 8. Footer Note
  ctx.textAlign = 'left';
  ctx.font = '400 11px "InterVariable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = palette.textMuted;
  ctx.fillText(SOVANE_CREDIT, layout.padding, currentY + 20);

  ctx.textAlign = 'right';
  ctx.fillText(
    page && page.count > 1
      ? `Page ${page.index + 1} of ${page.count}${isLastPage ? '' : ' · continues on the next page'}`
      : '',
    layout.padding + contentWidth,
    currentY + 20
  );

  ctx.restore();

  const dataUrl = canvas.toDataURL('image/png');
  const safeBorrower = sanitizeStatementFilenamePart(data.borrower?.name);
  const dateStrFile = new Date(safeStatementDate).toISOString().slice(0, 10);
  const pageSuffix = page && page.count > 1 ? `_page${page.index + 1}of${page.count}` : '';
  const filename = `Sovane_Statement_${safeBorrower}_${dateStrFile}${pageSuffix}.png`;

  const blob: Blob = await new Promise((resolve, reject) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob((b) => {
        if (b) resolve(b);
        else {
          try {
            resolve(dataUrlToBlob(dataUrl));
          } catch (err) {
            reject(err);
          }
        }
      }, 'image/png');
    } else {
      resolve(dataUrlToBlob(dataUrl));
    }
  });

  return {
    format: 'png',
    blob,
    dataUrl,
    filename,
    width: layout.canvasWidth,
    height: layout.canvasHeight,
  };
}

/**
 * Generates an on-device PDF statement
 */
export async function generateStatementPdf(
  data: StatementData,
  options: StatementDrawOptions = {}
): Promise<GeneratedStatement> {
  return generatePdfStatement(data, options);
}

/**
 * Converts a data URL to a binary Blob
 */
export function dataUrlToBlob(dataUrl: string): Blob {
  if (!dataUrl || !dataUrl.includes(',')) {
    throw new Error('Invalid data URL');
  }
  const commaIdx = dataUrl.indexOf(',');
  const header = dataUrl.slice(0, commaIdx);
  const body = dataUrl.slice(commaIdx + 1);
  const mime = header.match(/:(.*?);/)?.[1] || 'image/png';
  const isBase64 = /;base64/i.test(header);

  if (!isBase64) {
    return new Blob([decodeURIComponent(body)], { type: mime });
  }

  const byteString =
    typeof atob === 'function'
      ? atob(body)
      : Buffer.from(body, 'base64').toString('binary');
  const ia = new Uint8Array(byteString.length);
  for (let i = 0; i < byteString.length; i++) {
    ia[i] = byteString.charCodeAt(i);
  }
  return new Blob([ia], { type: mime });
}

/**
 * Converts a Blob to a base64 string (without data URL prefix)
 */
export async function blobToBase64(blob: Blob): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = reader.result as string;
        resolve(res.includes(',') ? res.split(',')[1] : res);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } else {
    const arrayBuffer = await blob.arrayBuffer();
    return Buffer.from(arrayBuffer).toString('base64');
  }
}

function inferMimeTypeFromFilename(filename: string, fallback = 'image/png'): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'text/html';
  if (lower.endsWith('.txt')) return 'text/plain';
  return fallback;
}

function isTextMimeType(mimeType: string): boolean {
  return (
    mimeType.startsWith('text/') ||
    mimeType === 'application/json' ||
    mimeType === 'application/xml'
  );
}

async function normalizeContentForOutput(
  content: Blob | string,
  mimeType: string
): Promise<{ blob: Blob; base64Data: string; utf8Text?: string }> {
  if (content instanceof Blob) {
    const base64Data = await blobToBase64(content);
    return { blob: content, base64Data };
  }

  const str = String(content ?? '');
  if (str.startsWith('data:')) {
    const blob = dataUrlToBlob(str);
    const base64Data = await blobToBase64(blob);
    return { blob, base64Data };
  }

  if (isTextMimeType(mimeType)) {
    const blob = new Blob([str], { type: mimeType });
    const base64Data = await blobToBase64(blob);
    return { blob, base64Data, utf8Text: str };
  }

  // Raw base64 binary string fallback
  try {
    const blob = dataUrlToBlob(`data:${mimeType};base64,${str}`);
    return { blob, base64Data: str };
  } catch {
    const blob = new Blob([str], { type: mimeType });
    const base64Data = await blobToBase64(blob);
    return { blob, base64Data };
  }
}

function isUserCancelledShareError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = String((err as any).name || '');
  const msg = String((err as any).message || err || '');
  return name === 'AbortError' || /cancel|abort|dismiss/i.test(msg);
}

function resolveRuntime(runtime?: StatementPlatformRuntime) {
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

  return { isNative, filesystem, sharePlugin, navigatorShare };
}

async function writeToNativeDirectory(
  filesystem: NonNullable<StatementPlatformRuntime['filesystem']>,
  path: string,
  directory: Directory,
  normalized: { base64Data: string; utf8Text?: string }
): Promise<string> {
  const res = await filesystem.writeFile({
    path,
    data: normalized.utf8Text ?? normalized.base64Data,
    directory,
    encoding: normalized.utf8Text !== undefined ? Encoding.UTF8 : undefined,
    recursive: true,
  });

  if (res?.uri && res.uri.startsWith('file://')) {
    return res.uri;
  }

  if (typeof filesystem.getUri === 'function') {
    const uriRes = await filesystem.getUri({ path, directory });
    if (uriRes?.uri) return uriRes.uri;
  }

  return res?.uri || path;
}

/**
 * Exports statement to device storage (Capacitor Filesystem / Browser Download)
 */
export async function exportStatementToDevice(
  filename: string,
  content: Blob | string,
  mimeType?: string,
  runtime?: StatementPlatformRuntime
): Promise<string> {
  const safeFilename = sanitizeStatementFilename(filename);
  const resolvedMime =
    mimeType ||
    inferMimeTypeFromFilename(
      safeFilename,
      content instanceof Blob && content.type ? content.type : 'image/png'
    );
  const { isNative, filesystem } = resolveRuntime(runtime);
  const normalized = await normalizeContentForOutput(content, resolvedMime);

  if (isNative) {
    const candidates: Array<{ directory: Directory; path: string }> = [
      { directory: Directory.Documents, path: safeFilename },
      { directory: Directory.External, path: `statements/${safeFilename}` },
      { directory: Directory.Data, path: `statements/${safeFilename}` },
    ];

    let lastError: unknown;
    for (const target of candidates) {
      try {
        return await writeToNativeDirectory(
          filesystem,
          target.path,
          target.directory,
          normalized
        );
      } catch (err) {
        lastError = err;
        void logWarn('APP', `[Statement] Native write failed (${target.directory})`, { where: 'statementGenerator.exportStatementToDevice' });
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error("Couldn't save statement on native device storage");
  }

  // Web Browser / DOM download fallback
  if (typeof document === 'undefined') {
    return safeFilename;
  }

  const url = URL.createObjectURL(normalized.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeFilename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);

  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 15000);

  return url;
}

/**
 * Opens native Share sheet (via @capacitor/share `files` array or Web Share API)
 * with safe fallbacks when Web Share or native share is unavailable.
 */
export async function shareStatement(
  title: string,
  filename: string,
  content: Blob | string,
  text?: string,
  options?: {
    mimeType?: string;
    runtime?: StatementPlatformRuntime;
  }
): Promise<boolean> {
  const safeFilename = sanitizeStatementFilename(filename);
  const resolvedMime =
    options?.mimeType ||
    inferMimeTypeFromFilename(
      safeFilename,
      content instanceof Blob && content.type ? content.type : 'image/png'
    );
  const { isNative, filesystem, sharePlugin, navigatorShare } = resolveRuntime(
    options?.runtime
  );
  const normalized = await normalizeContentForOutput(content, resolvedMime);

  // 1. Native Capacitor Share via @capacitor/share v7 `files: [fileUri]` from Cache/Data
  if (isNative) {
    if (sharePlugin && typeof sharePlugin.share === 'function') {
      try {
        let fileUri: string;
        try {
          fileUri = await writeToNativeDirectory(
            filesystem,
            `share_cache/${safeFilename}`,
            Directory.Cache,
            normalized
          );
        } catch {
          fileUri = await writeToNativeDirectory(
            filesystem,
            `statements/${safeFilename}`,
            Directory.Data,
            normalized
          );
        }

        await sharePlugin.share({
          title,
          text: text || title,
          files: [fileUri],
          dialogTitle: title,
        });
        return true;
      } catch (err) {
        if (isUserCancelledShareError(err)) {
          return false;
        }
        void logWarn('APP', '[Statement] Capacitor Share plugin error, trying fallback:', { where: 'statementGenerator.shareStatement' });
      }
    }

    // Native fallback: try Web Share files if supported, otherwise save via Filesystem (never <a download>)
    if (
      navigatorShare &&
      typeof File !== 'undefined' &&
      typeof navigatorShare.canShare === 'function'
    ) {
      try {
        const file = new File([normalized.blob], safeFilename, { type: resolvedMime });
        if (navigatorShare.canShare({ files: [file] })) {
          await navigatorShare.share({
            title,
            text: text || title,
            files: [file],
          });
          return true;
        }
      } catch (err) {
        if (isUserCancelledShareError(err)) {
          return false;
        }
      }
    }

    await exportStatementToDevice(safeFilename, normalized.blob, resolvedMime, options?.runtime);
    return true;
  }

  // 2. Web Share API (navigator.share) with file support
  if (navigatorShare && typeof navigatorShare.share === 'function') {
    try {
      if (typeof File !== 'undefined' && typeof navigatorShare.canShare === 'function') {
        const file = new File([normalized.blob], safeFilename, { type: resolvedMime });
        if (navigatorShare.canShare({ files: [file] })) {
          await navigatorShare.share({
            title,
            text: text || title,
            files: [file],
          });
          return true;
        }
      }
    } catch (err) {
      if (isUserCancelledShareError(err)) {
        return false;
      }
      void logWarn('APP', '[Statement] navigator.share error:', { where: 'statementGenerator.shareStatement' });
    }
  }

  // 3. Browser download fallback (avoid sending broken blob: URLs to navigator.share)
  if (typeof document !== 'undefined') {
    await exportStatementToDevice(safeFilename, normalized.blob, resolvedMime, options?.runtime);
    return true;
  }

  return false;
}

// Simple mock context for Node.js test environments
const mockContext: any = {
  save: () => {},
  restore: () => {},
  scale: () => {},
  fillRect: () => {},
  strokeRect: () => {},
  beginPath: () => {},
  closePath: () => {},
  moveTo: () => {},
  lineTo: () => {},
  quadraticCurveTo: () => {},
  fill: () => {},
  stroke: () => {},
  measureText: (text: string) => ({ width: text.length * 8 }),
  fillText: () => {},
  roundRect: () => {},
};

// ---------------------------------------------------------------------------
// Long statements as pages, real Downloads saving, multi-file sharing
// ---------------------------------------------------------------------------

/** Rows per page image. Keeps each image about phone-screen shaped so chat apps don't shrink it into a blur. */
export const STATEMENT_ROWS_PER_PAGE = 28;

/**
 * One image for short statements; several page images for long ones. A
 * single very tall image gets downscaled by WhatsApp and friends until the
 * text is unreadable.
 */
export async function generateStatementImagePages(
  data: StatementData,
  options: StatementDrawOptions = {},
  rowsPerPage = STATEMENT_ROWS_PER_PAGE
): Promise<GeneratedStatement[]> {
  // A little slack so a statement doesn't get a second page for one or two rows.
  if (data.items.length <= rowsPerPage + 4) {
    return [await generateStatementImage(data, options)];
  }
  const count = Math.ceil(data.items.length / rowsPerPage);
  const pages: GeneratedStatement[] = [];
  for (let index = 0; index < count; index++) {
    const items = data.items.slice(index * rowsPerPage, (index + 1) * rowsPerPage);
    pages.push(await generateStatementImage({ ...data, items }, { ...options, page: { index, count } }));
  }
  return pages;
}


/** Local date as YYYY-MM-DD, for folder names. */
function localDateStamp(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Where a person's statements go: Statements/<name>/<date>. The same person
 * always lands in the same folder, with one sub-folder per export date.
 */
export function statementFolderFor(personName: string, at = Date.now()): string {
  const name =
    String(personName || '')
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^\.+|\.+$/g, '')
      .slice(0, 60) || 'Someone';
  return `Statements/${name}/${localDateStamp(at)}`;
}

/**
 * Saves into the phone's Downloads folder (Download/Sovane[/folder]) so it
 * shows up in the Files app. If that fails, saves to the app's Documents folder
 * instead. Returns the saved file's path to show the user.
 */
export async function saveToPublicDownloads(
  filename: string,
  content: Blob,
  mimeType: string,
  folder?: string
): Promise<string> {
  const safeFilename = sanitizeStatementFilename(filename, mimeType === 'application/pdf' ? 'pdf' : 'png');
  if (Capacitor.isNativePlatform()) {
    const data = await blobToBase64(content);
    try {
      const res = await saveToDownloadsNative({ filename: safeFilename, data, mimeType, folder });
      return res.path;
    } catch (err) {
      void logError('APP', err, { where: 'statementGenerator.saveToPublicDownloads', mimeType });
      const path = `Sovane/${folder ? `${folder}/` : ''}${safeFilename}`;
      await Filesystem.writeFile({ path, data, directory: Directory.Documents, recursive: true });
      return `Documents/${path}`;
    }
  }
  return exportStatementToDevice(safeFilename, content, mimeType);
}

/** Shares several files (statement pages) in one go. */
export async function shareStatementFiles(
  title: string,
  files: Array<{ filename: string; blob: Blob }>,
  text: string,
  mimeType: string
): Promise<boolean> {
  if (files.length === 1) {
    return shareStatement(title, files[0].filename, files[0].blob, text, { mimeType });
  }
  const { isNative, filesystem, sharePlugin, navigatorShare } = resolveRuntime();
  try {
    if (isNative && sharePlugin && typeof sharePlugin.share === 'function') {
      const uris: string[] = [];
      for (const f of files) {
        const normalized = await normalizeContentForOutput(f.blob, mimeType);
        uris.push(
          await writeToNativeDirectory(
            filesystem,
            `share_cache/${sanitizeStatementFilename(f.filename)}`,
            Directory.Cache,
            normalized
          )
        );
      }
      await sharePlugin.share({ title, text, files: uris, dialogTitle: title });
      return true;
    }
    if (navigatorShare && typeof File !== 'undefined') {
      const list = files.map((f) => new File([f.blob], sanitizeStatementFilename(f.filename), { type: mimeType }));
      if (!navigatorShare.canShare || navigatorShare.canShare({ files: list })) {
        await navigatorShare.share({ title, text, files: list });
        return true;
      }
    }
  } catch (err) {
    if (isUserCancelledShareError(err)) return false;
    throw err;
  }
  for (const f of files) await exportStatementToDevice(f.filename, f.blob, mimeType);
  return true;
}
