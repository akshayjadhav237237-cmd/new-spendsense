/**
 * SpendSense v2 - Pure Offline PDF Statement Generator
 * Generates standards-compliant, vector-sharp PDF 1.4 documents on-device
 * without external dependencies or network access.
 */

import type { StatementData, StatementDrawOptions, GeneratedStatement } from './types';
import { getActiveCurrencySymbol, roundMoney } from '@/core/format/currency';
import { PLAY_STORE_URL, SOVANE_CREDIT } from '@/core/format/credit';
import { getStatementPalette } from './statementThemes';

const WIN_ANSI_MAP: Record<number, number> = {
  0x20ac: 0x80, // €
  0x201a: 0x82, // ‚
  0x0192: 0x83, // ƒ
  0x201e: 0x84, // „
  0x2026: 0x85, // …
  0x2020: 0x86, // †
  0x2021: 0x87, // ‡
  0x02c6: 0x88, // ˆ
  0x2030: 0x89, // ‰
  0x0160: 0x8a, // Š
  0x2039: 0x8b, // ‹
  0x0152: 0x8c, // Œ
  0x017d: 0x8e, // Ž
  0x2018: 0x91, // ‘
  0x2019: 0x92, // ’
  0x201c: 0x93, // “
  0x201d: 0x94, // ”
  0x2022: 0x95, // •
  0x2013: 0x96, // –
  0x2014: 0x97, // —
  0x02dc: 0x98, // ˜
  0x2122: 0x99, // ™
  0x0161: 0x9a, // š
  0x203a: 0x9b, // ›
  0x0153: 0x9c, // œ
  0x017e: 0x9e, // ž
  0x0178: 0x9f, // Ÿ
};

/**
 * Normalizes text for PDF Type1 WinAnsiEncoding rendering.
 * Converts the Rupee glyph (₹) to ASCII "Rs. " and strips unsupported control/zero-width chars.
 */
export function sanitizePdfText(text: string): string {
  const input = String(text ?? '');
  let normalized = input
    .replace(/\u20B9\s*/g, 'Rs. ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '');

  let out = '';
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    // Surrogate pairs (emojis / supplementary plane characters)
    if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 < normalized.length) {
        const next = normalized.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          i++;
        }
      }
      out += '?';
      continue;
    }
    if (code < 0x20 || code === 0x7f) {
      out += ' ';
      continue;
    }
    if (code <= 0xff || WIN_ANSI_MAP[code] !== undefined) {
      out += normalized[i];
      continue;
    }
    // Attempt NFKD decomposition for Latin extended characters (e.g. ā -> a)
    const decomposed = normalized[i].normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    if (decomposed && decomposed.charCodeAt(0) <= 0xff) {
      out += decomposed;
    } else {
      out += '?';
    }
  }
  return out;
}

/**
 * Escapes characters for PDF literal strings (enclosed in parentheses)
 * using 7-bit pure ASCII octal escapes for WinAnsi bytes >= 0x80 so PDF byte offsets remain exact.
 */
export function escapePdfString(text: string): string {
  const sanitized = sanitizePdfText(text);
  let escaped = '';
  for (let i = 0; i < sanitized.length; i++) {
    const ch = sanitized[i];
    const code = sanitized.charCodeAt(i);
    if (ch === '\\') {
      escaped += '\\\\';
    } else if (ch === '(') {
      escaped += '\\(';
    } else if (ch === ')') {
      escaped += '\\)';
    } else if (code >= 0x20 && code <= 0x7e) {
      escaped += ch;
    } else if (WIN_ANSI_MAP[code] !== undefined) {
      const winByte = WIN_ANSI_MAP[code];
      escaped += `\\${winByte.toString(8).padStart(3, '0')}`;
    } else if (code >= 0xa0 && code <= 0xff) {
      escaped += `\\${code.toString(8).padStart(3, '0')}`;
    } else {
      escaped += '?';
    }
  }
  return escaped;
}

/**
 * Format currency for standard PDF (using Rs. prefix for universal Type-1 Helvetica rendering).
 */
export function formatPdfCurrency(amount: number, currencySymbol = getActiveCurrencySymbol()): string {
  const safeAmount = Number.isFinite(amount) ? roundMoney(amount) : 0;
  const formatted = new Intl.NumberFormat(currencySymbol === '₹' ? 'en-IN' : 'en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(safeAmount));
  const cleanSymbol = currencySymbol === '₹' ? 'Rs. ' : sanitizePdfText(currencySymbol || 'Rs. ');
  const prefix = cleanSymbol === 'Rs. ' || cleanSymbol.endsWith(' ') ? cleanSymbol : `${cleanSymbol}`;
  return `${safeAmount < 0 ? '-' : ''}${prefix}${formatted}`;
}

/**
 * Format date for PDF display (e.g. 22 Nov 2026).
 */
function formatPdfDate(timestamp: number): string {
  if (!Number.isFinite(timestamp)) return 'N/A';
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return 'N/A';
  const day = d.getDate();
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  const month = months[d.getMonth()];
  const year = d.getFullYear();
  return `${day} ${month} ${year}`;
}

/**
 * Color string (hex or rgba/rgb) to normalized RGB [r, g, b] (0..1),
 * compositing translucent rgba colors against the supplied backdrop hex color.
 */
function hexToNormalizedRgb(color: string, backdropHex = '#FFFFFF'): [number, number, number] {
  if (!color) return [0.114, 0.114, 0.122];
  const c = color.trim();
  if (c.startsWith('#')) {
    const hex = c.replace('#', '');
    let r = 0, g = 0, b = 0;
    if (hex.length === 3) {
      r = parseInt(hex[0] + hex[0], 16) / 255;
      g = parseInt(hex[1] + hex[1], 16) / 255;
      b = parseInt(hex[2] + hex[2], 16) / 255;
    } else {
      r = parseInt(hex.substring(0, 2), 16) / 255;
      g = parseInt(hex.substring(2, 4), 16) / 255;
      b = parseInt(hex.substring(4, 6), 16) / 255;
    }
    return [
      Number((isNaN(r) ? 0.114 : r).toFixed(3)),
      Number((isNaN(g) ? 0.114 : g).toFixed(3)),
      Number((isNaN(b) ? 0.122 : b).toFixed(3)),
    ];
  }
  const rgbaMatch = c.match(/rgba?\s*\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/);
  if (rgbaMatch) {
    const rawR = parseFloat(rgbaMatch[1]) / 255;
    const rawG = parseFloat(rgbaMatch[2]) / 255;
    const rawB = parseFloat(rgbaMatch[3]) / 255;
    const a = rgbaMatch[4] !== undefined ? Math.max(0, Math.min(1, parseFloat(rgbaMatch[4]))) : 1.0;
    const [bgR, bgG, bgB] = backdropHex.startsWith('#')
      ? hexToNormalizedRgb(backdropHex, '#FFFFFF')
      : [1, 1, 1];
    const r = rawR * a + bgR * (1 - a);
    const g = rawG * a + bgG * (1 - a);
    const b = rawB * a + bgB * (1 - a);
    return [
      Number((isNaN(r) ? 0.114 : r).toFixed(3)),
      Number((isNaN(g) ? 0.114 : g).toFixed(3)),
      Number((isNaN(b) ? 0.122 : b).toFixed(3)),
    ];
  }
  return [0.114, 0.114, 0.122];
}

/**
 * Word-wraps text cleanly into lines up to maxCharsPerLine.
 */
function wrapTextLines(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const clean = sanitizePdfText(text).trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let currentLine = '';

  for (const word of words) {
    if (!currentLine) {
      if (word.length > maxCharsPerLine) {
        currentLine = word.slice(0, maxCharsPerLine - 3) + '...';
      } else {
        currentLine = word;
      }
      continue;
    }
    const candidate = `${currentLine} ${word}`;
    if (candidate.length <= maxCharsPerLine) {
      currentLine = candidate;
    } else {
      lines.push(currentLine);
      if (lines.length >= maxLines) {
        lines[maxLines - 1] =
          lines[maxLines - 1].length > maxCharsPerLine - 3
            ? lines[maxLines - 1].slice(0, maxCharsPerLine - 3) + '...'
            : lines[maxLines - 1] + '...';
        return lines;
      }
      currentLine = word.length > maxCharsPerLine ? word.slice(0, maxCharsPerLine - 3) + '...' : word;
    }
  }
  if (currentLine && lines.length < maxLines) {
    lines.push(currentLine);
  }
  return lines;
}

function sanitizePdfFilenamePart(name?: string): string {
  const cleaned = (name || 'Borrower')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'Borrower';
}

function encodeAsciiPdfToBase64(pdfString: string): string {
  if (typeof btoa === 'function') {
    return btoa(pdfString);
  }
  return Buffer.from(pdfString, 'latin1').toString('base64');
}

/**
 * Generates an on-device, standalone PDF statement document.
 */
export function generatePdfStatement(
  data: StatementData,
  options: StatementDrawOptions = {}
): GeneratedStatement {
  const mode = options.mode || 'light';
  const palette = getStatementPalette(mode);
  const currencySymbol = options.currencySymbol || data.currency || getActiveCurrencySymbol();

  // A4 dimensions in points (72 points = 1 inch)
  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const margin = 36; // 0.5 inch margins
  const contentWidth = pageWidth - margin * 2;

  // Track objects and byte offsets
  const pdfObjects: string[] = [];
  const byteOffsets: number[] = [];

  function registerObject(content: string): number {
    const objNumber = pdfObjects.length + 1;
    pdfObjects.push(`${objNumber} 0 obj\n${content}\nendobj\n`);
    return objNumber;
  }

  // Object 1: Catalog (will point to Object 2 Pages)
  registerObject('<< /Type /Catalog /Pages 2 0 R >>');

  // Object 2: Pages (will be updated with page kids)
  const pagesObjIndex = 1; // 2 0 obj
  pdfObjects.push(''); // placeholder for Pages

  // Object 3 & 4: Type1 Fonts with WinAnsiEncoding
  const fontRegularObj = registerObject(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
  );
  const fontBoldObj = registerObject(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'
  );

  // Page layout state
  const pageIds: number[] = [];
  const rowsPerPage = 14;
  const items = Array.isArray(data.items) ? data.items : [];
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / rowsPerPage));

  const safeBorrowerName = data.borrower?.name || 'Someone';
  const safeStatementDate = Number.isFinite(data.statementDate) ? data.statementDate : Date.now();

  for (let pageIndex = 0; pageIndex < totalPages; pageIndex++) {
    const streamCommands: string[] = [];
    const isFirstPage = pageIndex === 0;

    // Helper: set fill color
    const setFillHex = (hex: string) => {
      const [r, g, b] = hexToNormalizedRgb(hex, palette.background);
      streamCommands.push(`${r} ${g} ${b} rg`);
    };

    // Helper: set stroke color
    const setStrokeHex = (hex: string) => {
      const [r, g, b] = hexToNormalizedRgb(hex, palette.background);
      streamCommands.push(`${r} ${g} ${b} RG`);
    };

    // Helper: draw filled rectangle
    const fillRect = (x: number, yTop: number, w: number, h: number, hex: string) => {
      const yBottom = pageHeight - yTop - h;
      setFillHex(hex);
      streamCommands.push(`${x.toFixed(2)} ${yBottom.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
    };

    // Helper: draw stroked rectangle
    const strokeRect = (x: number, yTop: number, w: number, h: number, hex: string, lineWidth = 1) => {
      const yBottom = pageHeight - yTop - h;
      setStrokeHex(hex);
      streamCommands.push(`${lineWidth} w`);
      streamCommands.push(`${x.toFixed(2)} ${yBottom.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re s`);
    };

    // Helper: draw text
    const drawText = (
      text: string,
      x: number,
      yTop: number,
      size = 10,
      bold = false,
      hex = palette.textPrimary,
      align: 'left' | 'right' | 'center' = 'left'
    ) => {
      const yPdf = pageHeight - yTop;
      setFillHex(hex);
      const font = bold ? `/F${fontBoldObj}` : `/F${fontRegularObj}`;
      const displayText = sanitizePdfText(text);
      const safeText = escapePdfString(displayText);

      let adjustedX = x;
      if (align === 'right') {
        const approxCharWidth = bold ? size * 0.56 : size * 0.5;
        adjustedX = x - displayText.length * approxCharWidth;
      } else if (align === 'center') {
        const approxCharWidth = bold ? size * 0.56 : size * 0.5;
        adjustedX = x - (displayText.length * approxCharWidth) / 2;
      }

      streamCommands.push(
        `BT ${font} ${size} Tf 1 0 0 1 ${adjustedX.toFixed(2)} ${yPdf.toFixed(2)} Tm (${safeText}) Tj ET`
      );
    };

    // --- Page Background ---
    fillRect(0, 0, pageWidth, pageHeight, palette.background);

    let currentY = margin;

    // --- Page Header (on First Page) ---
    if (isFirstPage) {
      // Top Brand Banner Bar
      fillRect(margin, currentY, contentWidth, 2, palette.brandPrimary);
      currentY += 12;

      // Header Title & Badge
      drawText('Sovane', margin, currentY + 12, 10, true, palette.textPrimary);
      drawText(
        'Statement',
        margin,
        currentY + 34,
        20,
        true,
        palette.textPrimary
      );
      drawText(
        `Statement Date: ${formatPdfDate(safeStatementDate)}`,
        margin + contentWidth,
        currentY + 32,
        10,
        false,
        palette.textSecondary,
        'right'
      );
      currentY += 50;

      // --- Profile Box ---
      const borrowerBoxH = 60;
      fillRect(margin, currentY, contentWidth, borrowerBoxH, palette.cardBackground);
      strokeRect(margin, currentY, contentWidth, borrowerBoxH, palette.cardBorder);

      drawText('Statement for', margin + 14, currentY + 16, 8, true, palette.textMuted);
      const headerName =
        safeBorrowerName.length > 42 ? safeBorrowerName.slice(0, 39) + '...' : safeBorrowerName;
      drawText(headerName, margin + 14, currentY + 34, 14, true, palette.textPrimary);

      const contactInfo = [
        data.borrower?.phone ? `Phone: ${data.borrower.phone}` : null,
        data.borrower?.email ? `Email: ${data.borrower.email}` : null,
      ]
        .filter(Boolean)
        .join('  •  ');

      if (contactInfo) {
        const clippedContact =
          contactInfo.length > 68 ? contactInfo.slice(0, 65) + '...' : contactInfo;
        drawText(clippedContact, margin + 14, currentY + 48, 9, false, palette.textSecondary);
      }

      // Status Badge
      const statusLabel =
        data.summary.settlementStatus === 'none'
          ? 'Nothing lent'
          : data.summary.settlementStatus === 'settled'
          ? 'Settled'
          : data.summary.settlementStatus === 'overdue'
          ? 'Overdue'
          : 'Pending';
      const statusColor =
        data.summary.settlementStatus === 'settled'
          ? palette.paidColor
          : data.summary.settlementStatus === 'overdue'
          ? palette.textSecondary
          : palette.outstandingColor;

      drawText(
        `Status: ${statusLabel}`,
        margin + contentWidth - 14,
        currentY + 34,
        11,
        true,
        statusColor,
        'right'
      );

      currentY += borrowerBoxH + 16;

      // --- 3 Summary Metric Cards ---
      const cardGap = 12;
      const cardW = (contentWidth - cardGap * 2) / 3;
      const cardH = 58;

      // 1. Total Lent Card
      fillRect(margin, currentY, cardW, cardH, palette.cardBackground);
      strokeRect(margin, currentY, cardW, cardH, palette.cardBorder);
      drawText('Total lent', margin + 12, currentY + 16, 8, true, palette.textMuted);
      drawText(
        formatPdfCurrency(data.summary.totalLent, currencySymbol),
        margin + 12,
        currentY + 40,
        13,
        true,
        palette.lentColor
      );

      // 2. Total Paid Card
      const card2X = margin + cardW + cardGap;
      fillRect(card2X, currentY, cardW, cardH, palette.cardBackground);
      strokeRect(card2X, currentY, cardW, cardH, palette.cardBorder);
      drawText('Total paid', card2X + 12, currentY + 16, 8, true, palette.textMuted);
      drawText(
        formatPdfCurrency(data.summary.totalPaid, currencySymbol),
        card2X + 12,
        currentY + 40,
        13,
        true,
        palette.paidColor
      );

      // 3. Outstanding Balance Card
      const card3X = margin + (cardW + cardGap) * 2;
      fillRect(card3X, currentY, cardW, cardH, palette.cardBackground);
      strokeRect(card3X, currentY, cardW, cardH, palette.cardBorder);
      drawText('Outstanding balance', card3X + 12, currentY + 16, 8, true, palette.textMuted);
      drawText(
        formatPdfCurrency(data.summary.outstandingBalance, currencySymbol),
        card3X + 12,
        currentY + 40,
        13,
        true,
        data.summary.outstandingBalance > 0 ? palette.outstandingColor : palette.paidColor
      );

      currentY += cardH + 20;
    } else {
      // Continuation Header for subsequent pages
      const contName =
        safeBorrowerName.length > 44 ? safeBorrowerName.slice(0, 41) + '...' : safeBorrowerName;
      drawText(
        `Sovane Statement — ${contName} (Continuation)`,
        margin,
        currentY + 16,
        11,
        true,
        palette.textPrimary
      );
      currentY += 30;
    }

    // --- Table Header ---
    const tableHeaderH = 26;
    fillRect(margin, currentY, contentWidth, tableHeaderH, palette.tableHeaderBg);
    strokeRect(margin, currentY, contentWidth, tableHeaderH, palette.tableBorder);

    const colX = {
      date: margin + 10,
      desc: margin + 85,
      type: margin + 250,
      lent: margin + 335,
      paid: margin + 415,
      balance: margin + contentWidth - 10,
    };

    drawText('Date', colX.date, currentY + 17, 8, true, palette.textMuted);
    drawText('Description / Note', colX.desc, currentY + 17, 8, true, palette.textMuted);
    drawText('Type', colX.type, currentY + 17, 8, true, palette.textMuted);
    drawText('Lent', colX.lent, currentY + 17, 8, true, palette.textMuted, 'right');
    drawText('Paid', colX.paid, currentY + 17, 8, true, palette.textMuted, 'right');
    drawText('Balance', colX.balance, currentY + 17, 8, true, palette.textMuted, 'right');

    currentY += tableHeaderH;

    // --- Table Rows for this page ---
    const rowH = 24;
    const startIdx = pageIndex * rowsPerPage;
    const endIdx = Math.min(startIdx + rowsPerPage, totalItems);
    const pageItems = items.slice(startIdx, endIdx);

    if (pageItems.length === 0) {
      fillRect(margin, currentY, contentWidth, 36, palette.cardBackground);
      strokeRect(margin, currentY, contentWidth, 36, palette.tableBorder);
      drawText(
        'Nothing here yet.',
        margin + contentWidth / 2,
        currentY + 22,
        10,
        false,
        palette.textMuted,
        'center'
      );
      currentY += 36;
    } else {
      for (let i = 0; i < pageItems.length; i++) {
        const item = pageItems[i];
        const isAlt = i % 2 === 1;

        if (isAlt) {
          fillRect(margin, currentY, contentWidth, rowH, palette.tableRowAlt);
        }
        strokeRect(margin, currentY, contentWidth, rowH, palette.tableBorder, 0.5);

        // Date
        drawText(formatPdfDate(item.date), colX.date, currentY + 16, 8, false, palette.textSecondary);

        // Truncated Description
        let desc = item.description || (item.type === 'loan' ? 'Loan' : 'Payment');
        if (desc.length > 28) desc = desc.substring(0, 26) + '...';
        drawText(desc, colX.desc, currentY + 16, 8, false, palette.textPrimary);

        // Type
        const isLoan = item.type === 'loan';
        drawText(
          isLoan ? 'Loan' : 'Payment',
          colX.type,
          currentY + 16,
          8,
          true,
          isLoan ? palette.lentColor : palette.paidColor
        );

        // Lent Amount
        drawText(
          item.lentAmount > 0 ? formatPdfCurrency(item.lentAmount, currencySymbol) : '—',
          colX.lent,
          currentY + 16,
          8,
          false,
          item.lentAmount > 0 ? palette.lentColor : palette.textMuted,
          'right'
        );

        // Paid Amount
        drawText(
          item.paidAmount > 0 ? formatPdfCurrency(item.paidAmount, currencySymbol) : '—',
          colX.paid,
          currentY + 16,
          8,
          false,
          item.paidAmount > 0 ? palette.paidColor : palette.textMuted,
          'right'
        );

        // Running Balance
        drawText(
          formatPdfCurrency(item.runningBalance, currencySymbol),
          colX.balance,
          currentY + 16,
          8,
          true,
          palette.textPrimary,
          'right'
        );

        currentY += rowH;
      }
    }

    // --- Settlement Note (on Last Page) ---
    if (pageIndex === totalPages - 1) {
      currentY += 16;
      const noteLines = wrapTextLines(data.settlementNote || '', 92, 3);
      const noteBoxH = Math.max(50, 28 + noteLines.length * 12);
      fillRect(margin, currentY, contentWidth, noteBoxH, palette.noteBg);
      strokeRect(margin, currentY, contentWidth, noteBoxH, palette.noteBorder);

      drawText('Settlement note', margin + 12, currentY + 15, 7, true, palette.noteText);

      noteLines.forEach((line, idx) => {
        drawText(line, margin + 12, currentY + 28 + idx * 12, 8, false, palette.noteText);
      });
    }

    // --- Page Footer ---
    const footerY = pageHeight - margin + 14;
    drawText(
      'Sovane Statement',
      margin,
      footerY,
      7,
      false,
      palette.textMuted
    );
    drawText(SOVANE_CREDIT, margin + contentWidth / 2, footerY, 7, false, palette.textMuted, 'center');
    drawText(
      `Page ${pageIndex + 1} of ${totalPages}`,
      margin + contentWidth,
      footerY,
      7,
      false,
      palette.textMuted,
      'right'
    );

    // Build Content Stream Object for this page (pure 7-bit ASCII => length === byteLength)
    const streamContent = streamCommands.join('\n') + '\n';
    const streamObjId = registerObject(
      `<< /Length ${streamContent.length} >>\nstream\n${streamContent}endstream`
    );

    // Build Page Object (pointing to Pages parent 2 0 R)
    const pageObjId = registerObject(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] ` +
        `/Resources << /Font << /F${fontRegularObj} ${fontRegularObj} 0 R /F${fontBoldObj} ${fontBoldObj} 0 R >> >> ` +
        // Tapping the credit line opens the Play Store page.
        `/Annots [<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${(pageWidth / 2 - 135).toFixed(2)} ${(pageHeight - footerY - 4).toFixed(2)} ${(pageWidth / 2 + 135).toFixed(2)} ${(pageHeight - footerY + 9).toFixed(2)}] ` +
        `/A << /S /URI /URI (${PLAY_STORE_URL}) >> >>] ` +
        `/Contents ${streamObjId} 0 R >>`
    );

    pageIds.push(pageObjId);
  }

  // Update Object 2: Pages Catalog with page kids
  const pagesKids = pageIds.map((id) => `${id} 0 R`).join(' ');
  pdfObjects[pagesObjIndex] = `2 0 obj\n<< /Type /Pages /Kids [${pagesKids}] /Count ${pageIds.length} >>\nendobj\n`;

  // Assemble full PDF with exact byte cross-reference table and trailer
  let pdfString = '%PDF-1.4\n';

  for (let i = 0; i < pdfObjects.length; i++) {
    byteOffsets.push(pdfString.length);
    pdfString += pdfObjects[i];
  }

  const startXref = pdfString.length;
  pdfString += `xref\n0 ${pdfObjects.length + 1}\n0000000000 65535 f \n`;

  for (let i = 0; i < byteOffsets.length; i++) {
    pdfString += `${String(byteOffsets[i]).padStart(10, '0')} 00000 n \n`;
  }

  pdfString += `trailer\n<< /Size ${pdfObjects.length + 1} /Root 1 0 R >>\nstartxref\n${startXref}\n%%EOF\n`;

  const safeBorrower = sanitizePdfFilenamePart(data.borrower?.name);
  const dateStr = new Date(safeStatementDate).toISOString().slice(0, 10);
  const filename = `Sovane_Statement_${safeBorrower}_${dateStr}.pdf`;

  const blob = new Blob([pdfString], { type: 'application/pdf' });
  const dataUrl = `data:application/pdf;base64,${encodeAsciiPdfToBase64(pdfString)}`;

  return {
    format: 'pdf',
    blob,
    dataUrl,
    filename,
    width: Math.round(pageWidth),
    height: Math.round(pageHeight),
  };
}
