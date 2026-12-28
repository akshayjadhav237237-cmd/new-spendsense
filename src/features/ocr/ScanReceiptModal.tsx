/**
 * SpendSense v2 - ScanReceiptModal Component
 * 
 * Production-ready receipt OCR scanning flow:
 * - Camera capture & gallery/file upload with explicit permission-denied handling
 * - 12MP+ downscaling & EXIF orientation correction before OCR and persistence
 * - Real-time on-device regex & heuristic extraction for Indian receipts
 * - Visual image / paper receipt preview with bounding boxes & text block overlay
 * - Low-confidence field warning tokens & inline manual fix before saving
 * - Liquid Glass look with tokens and Phosphor icons
 */

import { getActiveCurrencySymbol } from '@/core/format/currency';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Camera,
  UploadSimple,
  WarningCircle,
  CheckCircle,
  ArrowClockwise,
  Eye,
  EyeSlash,
  Receipt,
  FileText,
  Buildings,
  Calendar,
  CurrencyInr,
  Tag,
} from '@/ui/icons';
import { BottomSheet } from '@/ui/BottomSheet';
import { IconButton } from '@/ui/IconButton';
import { SelectMenu } from '@/ui/SelectMenu';
import { hapticImpact } from '@/core/haptics';
import { usePrivacy } from '@/core/privacy';
import {
  saveReceipt,
  readReceipt,
  readReceiptAsDataUrl,
  deleteReceipt,
  discardCapturedPhoto,
} from '@/core/files';
import {
  captureReceiptDetailed,
  openReceiptPermissionSettings,
  type ReceiptCaptureSource,
} from '@/features/expenses/receiptHelper';
import { EXPENSE_CATEGORIES } from '@/features/expenses/types';
import { extractFromOcr } from './ocrExtractor';
import { scanReceiptWithNativeOcr } from './nativeOcr';
import type {
  OcrResult,
  PrefilledExpenseData,
  OcrConfidence,
} from './types';
import { logError } from '@/core/logging';

export interface ScanReceiptModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: PrefilledExpenseData) => void;
  initialReceiptFile?: Blob | File | string | null;
  initialRawText?: string;
}

interface PermissionNoticeState {
  source: ReceiptCaptureSource;
  message: string;
  rationale: string;
  canOpenSettings: boolean;
}

// Sample receipts for quick testing / demo
const SAMPLE_DEMO_RECEIPTS = [
  {
    name: 'Starbucks Coffee',
    category: 'cat_coffee',
    text: `TATA STARBUCKS PRIVATE LIMITED
Store # 210, Church Street, Bengaluru
GSTIN: 29AABCT1234D1ZP
Date: 19/11/2026  15:45
Tax Invoice: SBX-9821
--------------------------------
1 Tall Caffe Latte        295.00
1 Classic Banana Cake     185.00
--------------------------------
Subtotal: 480.00
CGST 2.5%: 12.00
SGST 2.5%: 12.00
Grand Total: Rs. 504.00
Payment: Card
Thank You!`,
  },
  {
    name: 'DMart Supermarket',
    category: 'cat_shopping',
    text: `AVENUE SUPERMARTS LTD
DMART - KANDIVALI WEST
MUMBAI - 400067
GSTIN: 27AABCA2832K1ZP
Date: 15/09/2026 18:42
--------------------------------
AASHIRVAAD ATTA 10KG   1   425.00
FORTUNE SUNFLOWER 1L   2   260.00
SURF EXCEL EASY WASH   1   190.00
TATA SALT 1KG          2    48.00
MAGGI NOODLES 12PK     1   168.00
--------------------------------
TOTAL ITEMS: 5
TOTAL SAVINGS: Rs. 145.00
SUB TOTAL: 1091.00
NET PAYABLE: Rs. 1091.00`,
  },
  {
    name: 'Apollo Pharmacy',
    category: 'cat_health',
    text: `APOLLO PHARMACY
Apollo Hospitals Enterprise Ltd
DL No: KA-B2-19284
Date: 22/10/2026  11:40 AM
Bill No: AP-89410
--------------------------------
Augmentin 625 DUO TAB  10  204.50
Pan 40 MG Tablet       10  155.00
Crocin 650 Tablet      15   35.50
Allegra 120 MG Tablet  10  215.00
--------------------------------
Total Items: 4
Total Qty: 45
Discount Amount: 30.50
Net Amount: 579.50
Net Payable: Rs. 580.00`,
  },
  {
    name: 'Indian Oil Fuel Slip',
    category: 'cat_transport',
    text: `INDIAN OIL CORPORATION LTD
COCO AUTO SERVICE, KORAMANGALA
BANGALORE - 560034
Date: 21/11/2026  Time: 09:30:15
Pump No: 02  Nozzle: 03
Product: MOTOR SPIRIT (PETROL)
Rate: Rs. 102.86 / Ltr
Volume: 14.58 Ltr
Density: 746.2 kg/m3
Sale Amount: Rs. 1500.00
Payment Mode: UPI
Thank You! Drive Safely.`,
  },
  {
    name: 'Saravanaa Bhavan',
    category: 'cat_food',
    text: `*** HOTEL SARAVANAA BHAVAN ***
Janpath, Connaught Place, New Delhi
Date: 14/10/2026 Time: 08:45 AM
--------------------------------
Ghee Roast Dosa        1   140.00
Filter Coffee          2   120.00
Medu Vada (2 Pcs)      1    90.00
--------------------------------
Sub Total: 350.00
CGST @ 2.5%: 8.75
SGST @ 2.5%: 8.75
Grand Total: Rs 368.00`,
  },
];

export const ScanReceiptModal: React.FC<ScanReceiptModalProps> = ({
  isOpen,
  onClose,
  onSave,
  initialReceiptFile = null,
  initialRawText = '',
}) => {
  // Flow steps: 'capture' | 'scanning' | 'review'
  const [step, setStep] = useState<'capture' | 'scanning' | 'review'>('capture');
  const [scanProgress, setScanProgress] = useState<number>(0);

  // Receipt image & file state
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [savedReceiptPath, setSavedReceiptPath] = useState<string | null>(null);
  const [ocrRawText, setOcrRawText] = useState<string>(initialRawText);

  // Inline capture/permission error state
  const [permissionNotice, setPermissionNotice] = useState<PermissionNoticeState | null>(null);
  const [captureError, setCaptureError] = useState<string | null>(null);

  // Extracted fields & confidence
  const [ocrResult, setOcrResult] = useState<OcrResult | null>(null);
  const [amountStr, setAmountStr] = useState<string>('');
  const [merchant, setMerchant] = useState<string>('');
  const [dateStr, setDateStr] = useState<string>('');
  const [categoryId, setCategoryId] = useState<string>('cat_other');
  const [confidence, setConfidence] = useState<OcrConfidence>({ amount: 1, date: 1, merchant: 1 });

  // UI view toggles
  const [showOverlay, setShowOverlay] = useState<boolean>(true);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [showRawText, setShowRawText] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const activeObjectUrlRef = useRef<string | null>(null);
  const didSaveRef = useRef<boolean>(false);
  const usedPreviewDataFallbackRef = useRef<boolean>(false);

  const revokePreviewObjectUrl = useCallback(() => {
    if (activeObjectUrlRef.current && activeObjectUrlRef.current.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(activeObjectUrlRef.current);
      } catch {
        // Ignore
      }
    }
    activeObjectUrlRef.current = null;
  }, []);

  const assignPreviewUrl = useCallback(
    (nextUrl: string | null) => {
      if (activeObjectUrlRef.current !== nextUrl) {
        revokePreviewObjectUrl();
      }
      if (nextUrl && nextUrl.startsWith('blob:')) {
        activeObjectUrlRef.current = nextUrl;
      }
      setPreviewUrl(nextUrl);
    },
    [revokePreviewObjectUrl]
  );

  // Clean up any temporary receipt saved during this scan session if user discards/rescans
  const cleanupUnsavedReceipt = useCallback(async (pathToClean: string | null) => {
    if (pathToClean && !didSaveRef.current) {
      try {
        await deleteReceipt(pathToClean);
      } catch {
        // Ignore cleanup errors
      }
    }
  }, []);

  // Helper to get formatted YYYY-MM-DD from timestamp
  const formatIsoDate = (timestamp: number | null): string => {
    if (!timestamp) {
      const today = new Date();
      return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    }
    const d = new Date(timestamp);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  // Reset or initialize on open
  useEffect(() => {
    if (!isOpen) {
      cleanupUnsavedReceipt(savedReceiptPath);
      didSaveRef.current = false;
      usedPreviewDataFallbackRef.current = false;
      setStep('capture');
      setScanProgress(0);
      assignPreviewUrl(null);
      setSavedReceiptPath(null);
      setOcrResult(null);
      setAmountStr('');
      setMerchant('');
      setDateStr('');
      setCategoryId('cat_other');
      setShowRawText(false);
      setSelectedBlockId(null);
      setPermissionNotice(null);
      setCaptureError(null);
      return;
    }

    didSaveRef.current = false;
    setPermissionNotice(null);
    setCaptureError(null);

    if (initialReceiptFile) {
      processFileAndScan(initialReceiptFile, initialRawText);
    } else if (initialRawText) {
      processTextScan(initialRawText);
    } else {
      setStep('capture');
    }
  }, [isOpen, initialReceiptFile, initialRawText]);

  useEffect(() => {
    return () => {
      revokePreviewObjectUrl();
    };
  }, [revokePreviewObjectUrl]);

  // Populate extracted fields from OcrResult
  const applyOcrResult = (res: OcrResult, raw: string) => {
    setOcrResult(res);
    setOcrRawText(raw);
    setAmountStr(res.amount !== null ? String(res.amount) : '');
    setMerchant(res.merchant || '');
    setDateStr(formatIsoDate(res.date));
    setCategoryId(res.suggestedCategory || 'cat_other');
    setConfidence(res.confidence);
  };

  // Handle processing a file and running OCR
  const processFileAndScan = async (file: Blob | File | string, textOverride?: string) => {
    setStep('scanning');
    setScanProgress(20);
    setPermissionNotice(null);
    setCaptureError(null);
    usedPreviewDataFallbackRef.current = false;

    try {
      hapticImpact('light');
      setScanProgress(40);

      // 1. Compress (<= 1600px long edge, EXIF upright, JPEG 80) & persist to Directory.Data / IndexedDB
      const tempId = `ocr_${Date.now()}`;
      const saved = await saveReceipt(file, tempId);
      setSavedReceiptPath(saved.filePath);

      // 2. Resolve persistent preview URL dynamically (never raw unrotated 12MP file or blocked file://)
      try {
        const resolvedUrl = await readReceipt(saved.filePath);
        assignPreviewUrl(resolvedUrl);
      } catch {
        const fallbackDataUrl = await readReceiptAsDataUrl(saved.filePath);
        usedPreviewDataFallbackRef.current = true;
        assignPreviewUrl(fallbackDataUrl);
      }

      setScanProgress(70);

      // 3. Run on-device native ML Kit OCR if no override text was provided
      let textToScan = textOverride || '';
      if (!textToScan) {
        const nativeOcr = await scanReceiptWithNativeOcr(saved.filePath);
        if (nativeOcr?.rawText) {
          textToScan = nativeOcr.rawText;
        }
      }

      await new Promise((r) => setTimeout(r, 100));
      setScanProgress(95);

      const res = extractFromOcr(textToScan);
      applyOcrResult(res, textToScan);

      setScanProgress(100);
      setStep('review');
      hapticImpact('medium');
    } catch (err: any) {
      void logError('PLUGIN_OCR', err, { where: 'ScanReceiptModal.processFileAndScan' });
      setCaptureError(err?.message || "Couldn't process this receipt. Please try another file or enter manually.");
      setStep('capture');
    }
  };

  // Handle direct text scan (e.g. from sample presets or clipboard)
  const processTextScan = async (text: string) => {
    setStep('scanning');
    setScanProgress(30);
    setOcrRawText(text);
    setPermissionNotice(null);
    setCaptureError(null);
    assignPreviewUrl(null);
    setSavedReceiptPath(null);

    try {
      hapticImpact('light');
      await new Promise((r) => setTimeout(r, 120));
      setScanProgress(80);

      const res = extractFromOcr(text);
      applyOcrResult(res, text);

      setScanProgress(100);
      setStep('review');
      hapticImpact('medium');
    } catch (err: any) {
      void logError('PLUGIN_OCR', err, { where: 'ScanReceiptModal.processTextScan' });
      setCaptureError(err?.message || "Couldn't parse receipt text.");
      setStep('capture');
    }
  };

  // Capture via Camera or Photo Gallery with structured permission-denied handling
  const handleCaptureSource = async (source: ReceiptCaptureSource) => {
    setPermissionNotice(null);
    setCaptureError(null);

    const captureResult = await captureReceiptDetailed(source, { allowWebFallback: false });

    if (captureResult.status === 'permission_denied') {
      setPermissionNotice({
        source,
        message:
          captureResult.message ||
          `${source === 'camera' ? 'Camera' : 'Photo gallery'} permission was denied.`,
        rationale:
          captureResult.rationale ||
          'Enable permission in settings, pick a file from your device, or enter the expense manually.',
        canOpenSettings: Boolean(captureResult.canOpenSettings),
      });
      return;
    }

    if (captureResult.status === 'error') {
      setCaptureError(
        captureResult.message || "Couldn't access media source. Choose a file or enter manually."
      );
      return;
    }

    if (captureResult.status === 'success' && captureResult.file) {
      try {
        await processFileAndScan(captureResult.file);
      } finally {
        // The scan works on its own saved copy
        await discardCapturedPhoto(captureResult.file);
      }
    }
  };

  // Trigger file picker (supports PDFs & fallback when permissions are denied)
  const handlePickFile = () => {
    setPermissionNotice(null);
    setCaptureError(null);
    fileInputRef.current?.click();
  };

  // File input change handler
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      // Development only: a file named after a sample receipt uses its text instead of real OCR.
      const matchedSample = import.meta.env.DEV
        ? SAMPLE_DEMO_RECEIPTS.find((s) => file.name.toLowerCase().includes(s.name.toLowerCase().split(' ')[0]))
        : undefined;
      processFileAndScan(file, matchedSample?.text);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // Enter manual mode directly (fallback when permissions are denied or no receipt)
  const handleManualEntry = async () => {
    await cleanupUnsavedReceipt(savedReceiptPath);
    assignPreviewUrl(null);
    setSavedReceiptPath(null);
    setPermissionNotice(null);
    setCaptureError(null);
    const emptyRes = extractFromOcr('');
    applyOcrResult(emptyRes, '');
    setStep('review');
  };

  // Fallback to base64 data URI if WebView preview URL fails
  const handlePreviewImageError = async () => {
    if (!savedReceiptPath || usedPreviewDataFallbackRef.current) return;
    usedPreviewDataFallbackRef.current = true;
    try {
      const fallbackUrl = await readReceiptAsDataUrl(savedReceiptPath);
      assignPreviewUrl(fallbackUrl);
    } catch {
      // Ignore if unreadable
    }
  };

  // Open device App Settings
  const handleOpenSettings = async () => {
    const opened = await openReceiptPermissionSettings();
    if (!opened) {
      setCaptureError('Open device Settings > Apps > Sovane > Permissions to grant access.');
    }
  };

  // Select demo preset
  const handleSelectDemoReceipt = (demo: typeof SAMPLE_DEMO_RECEIPTS[0]) => {
    hapticImpact('light');
    processTextScan(demo.text);
  };

  // Rescan handler
  const handleRescan = async () => {
    await cleanupUnsavedReceipt(savedReceiptPath);
    setSavedReceiptPath(null);
    assignPreviewUrl(null);
    setStep('capture');
  };

  // Save handler returning prefilled expense data
  const handleSaveExpense = () => {
    const parsedAmount = parseFloat(amountStr);
    const finalAmount = isNaN(parsedAmount) || parsedAmount < 0 ? null : parsedAmount;

    let timestamp = Date.now();
    if (dateStr) {
      const [year, month, day] = dateStr.split('-').map(Number);
      if (year && month && day) {
        timestamp = new Date(year, month - 1, day, 12, 0, 0).getTime();
      }
    }

    const prefilledData: PrefilledExpenseData = {
      amount: finalAmount,
      date: timestamp,
      note: merchant.trim(),
      categoryId: categoryId || 'cat_other',
      receiptPath: savedReceiptPath,
    };

    didSaveRef.current = true;
    hapticImpact('medium');
    onSave(prefilledData);
    onClose();
  };

  // The receipt's own text is full of prices, so "Hide amounts" covers its digits too
  const { isAmountsHidden, isPeeking } = usePrivacy();
  const shownRawText = isAmountsHidden && !isPeeking ? ocrRawText.replace(/\d/g, '•') : ocrRawText;

  const isLowConfidence = (score: number) => score < 0.8;

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-[16px] bg-[var(--accent-subtle)] text-[var(--accent)] flex items-center justify-center shrink-0 border border-[var(--border-hairline)]">
            <Receipt size={18} weight="regular" />
          </div>
          <div>
            <h3 className="type-headline font-bold text-[var(--text-primary)] leading-tight">
              Scan receipt
            </h3>
            <p className="type-caption text-[var(--text-secondary)]">
              {step === 'review' ? 'Verify extracted fields' : 'Receipt OCR scan'}
            </p>
          </div>
        </div>
      }
      maxHeight="92vh"
    >
      <div className="flex flex-col gap-4 pb-safe">
        {/* Hidden File Picker */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,application/pdf"
          className="hidden"
          onChange={handleFileChange}
        />

        {/* STEP 1: CAPTURE / UPLOAD STATE */}
        {step === 'capture' && (
          <div className="flex flex-col gap-4 py-2">
            {/* Inline Permission Denied Banner with Rationale, Settings, File & Manual Choices */}
            {permissionNotice && (
              <div
                role="alert"
                className="p-3.5 rounded-[24px] border border-[color:color-mix(in_oklab,var(--semantic-warning)_40%,transparent)] bg-[var(--semantic-warning-subtle)] space-y-2.5"
              >
                <div className="flex items-start gap-2.5">
                  <WarningCircle
                    size={18}
                    weight="fill"
                    className="text-[var(--semantic-warning)] shrink-0 mt-0.5"
                  />
                  <div className="space-y-1">
                    <p className="type-subhead font-semibold text-[var(--text-primary)]">
                      {permissionNotice.message}
                    </p>
                    <p className="type-caption text-[var(--text-secondary)] leading-relaxed">
                      {permissionNotice.rationale}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 pl-6">
                  {permissionNotice.canOpenSettings && (
                    <button
                      type="button"
                      onClick={handleOpenSettings}
                      className="px-3 py-1.5 rounded-[16px] bg-[var(--bg-glass-elevated)] border border-[var(--border-hairline)] type-caption font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] min-h-[44px]"
                    >
                      Open settings
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleCaptureSource(permissionNotice.source)}
                    className="px-3 py-1.5 rounded-[16px] bg-[var(--bg-glass-elevated)] border border-[var(--border-hairline)] type-caption font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] min-h-[44px]"
                  >
                    Try again
                  </button>
                  <button
                    type="button"
                    onClick={handlePickFile}
                    className="px-3 py-1.5 rounded-[16px] bg-[var(--bg-glass-elevated)] border border-[var(--border-hairline)] type-caption font-semibold text-[var(--accent)] hover:border-[var(--accent)] min-h-[44px]"
                  >
                    Choose from files
                  </button>
                  <button
                    type="button"
                    onClick={handleManualEntry}
                    className="px-3 py-1.5 rounded-[16px] bg-[var(--accent)] text-[var(--accent-foreground)] type-caption font-semibold hover:opacity-90 min-h-[44px]"
                  >
                    Type it in
                  </button>
                </div>
              </div>
            )}

            {/* Generic Inline Error Notice */}
            {captureError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 p-3 rounded-[16px] border border-[color:color-mix(in_oklab,var(--semantic-warning)_40%,transparent)] bg-[var(--semantic-warning-subtle)] type-caption text-[var(--text-primary)]"
              >
                <WarningCircle size={16} weight="fill" className="text-[var(--semantic-warning)] shrink-0 mt-0.5" />
                <span>{captureError}</span>
              </div>
            )}

            {/* Primary Action Buttons */}
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => handleCaptureSource('camera')}
                className="flex flex-col items-center justify-center gap-2 p-5 rounded-[24px] border-2 border-dashed border-[var(--border-hairline)] hover:border-[color:color-mix(in_oklab,var(--accent)_50%,transparent)] bg-[var(--bg-glass)] hover:bg-[var(--bg-glass-elevated)] transition-all text-center min-h-[120px] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              >
                <div className="w-12 h-12 rounded-[16px] bg-[var(--accent-subtle)] text-[var(--accent)] flex items-center justify-center">
                  <Camera size={24} weight="regular" />
                </div>
                <div>
                  <div className="type-subhead font-semibold text-[var(--text-primary)]">Take photo</div>
                  <div className="type-caption text-[var(--text-secondary)]">Camera</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleCaptureSource('photos')}
                className="flex flex-col items-center justify-center gap-2 p-5 rounded-[24px] border-2 border-dashed border-[var(--border-hairline)] hover:border-[color:color-mix(in_oklab,var(--accent)_50%,transparent)] bg-[var(--bg-glass)] hover:bg-[var(--bg-glass-elevated)] transition-all text-center min-h-[120px] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              >
                <div className="w-12 h-12 rounded-[16px] bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] border border-[var(--border-hairline)] flex items-center justify-center">
                  <UploadSimple size={24} weight="regular" />
                </div>
                <div>
                  <div className="type-subhead font-semibold text-[var(--text-primary)]">Gallery</div>
                  <div className="type-caption text-[var(--text-secondary)]">Choose photo</div>
                </div>
              </button>
            </div>

            {/* Secondary File / Manual Choices */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePickFile}
                className="flex-1 flex items-center justify-center gap-2 px-3 py-2.5 rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-glass)] hover:bg-[var(--bg-glass-elevated)] type-caption font-medium text-[var(--text-primary)] min-h-[44px]"
              >
                <FileText size={20} weight="regular" />
                <span>Files</span>
              </button>
              <button
                type="button"
                onClick={handleManualEntry}
                className="flex-1 flex items-center justify-center gap-2 px-3 py-2.5 rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-glass)] hover:bg-[var(--bg-glass-elevated)] type-caption font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] min-h-[44px]"
              >
                <span>Type it in</span>
              </button>
            </div>

            {/* Sample receipts: development builds only */}
            {import.meta.env.DEV && (
            <div className="flex flex-col gap-2 pt-2">
              <div className="type-caption font-semibold text-[var(--text-secondary)] px-1">
                Sample receipts
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {SAMPLE_DEMO_RECEIPTS.map((demo, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSelectDemoReceipt(demo)}
                    className="flex items-center justify-between p-3 rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-glass)] hover:bg-[var(--bg-glass-elevated)] transition-all text-left min-h-[48px] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                  >
                    <div className="flex items-center gap-2.5">
                      <FileText size={20} weight="regular" className="text-[var(--text-secondary)]" />
                      <span className="type-footnote font-medium text-[var(--text-primary)]">{demo.name}</span>
                    </div>
                    <span className="type-caption !font-semibold px-2 py-0.5 rounded-full bg-[var(--accent-subtle)] text-[var(--accent)] border border-[color:color-mix(in_oklab,var(--accent)_20%,transparent)]">
                      Sample
                    </span>
                  </button>
                ))}
              </div>
            </div>
            )}
          </div>
        )}

        {/* STEP 2: SCANNING PROGRESS STATE */}
        {step === 'scanning' && (
          <div className="flex flex-col items-center justify-center py-12 gap-5 text-center">
            <div className="relative w-20 h-20 rounded-[24px] bg-[var(--accent-subtle)] border border-[var(--border-hairline)] flex items-center justify-center text-[var(--accent)]">
              <ArrowClockwise size={24} weight="bold" className="animate-spin" />
            </div>
            <div>
              <h3 className="type-headline font-semibold text-[var(--text-primary)]">Reading receipt...</h3>
              <p className="type-caption text-[var(--text-secondary)] mt-1">
                Looking for the total
              </p>
            </div>
            <div className="w-full max-w-xs glass-flat rounded-full h-2 overflow-hidden">
              <div
                className="bg-[var(--accent)] h-full transition-all duration-300 rounded-full"
                style={{ width: `${scanProgress}%` }}
              />
            </div>
          </div>
        )}

        {/* STEP 3: REVIEW & INLINE MANUAL FIX STATE */}
        {step === 'review' && (
          <div className="flex flex-col gap-4">
            {/* 1. VISUAL RECEIPT PREVIEW WITH BOUNDING BOX OVERLAY */}
            <div className="relative rounded-[24px] border border-[var(--border-hairline)] bg-[var(--bg-glass)] overflow-hidden">
              <div className="flex items-center justify-between px-3 py-2 border-b border-[var(--border-hairline)] bg-[color-mix(in_oklab,var(--bg-glass-elevated)_60%,transparent)] type-caption">
                <div className="flex items-center gap-1.5 type-caption font-medium text-[var(--text-secondary)]">
                  <Receipt size={14} weight="regular" />
                  <span>Receipt</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowOverlay(!showOverlay)}
                    className="flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-[var(--bg-glass-elevated)] type-caption text-[var(--text-secondary)] font-medium transition-colors min-h-[44px]"
                  >
                    {showOverlay ? (
                      <>
                        <EyeSlash size={14} weight="regular" />
                        <span>Hide boxes</span>
                      </>
                    ) : (
                      <>
                        <Eye size={14} weight="regular" />
                        <span>Show boxes</span>
                      </>
                    )}
                  </button>
                  <IconButton
                    size="sm"
                    variant="ghost"
                    onClick={handleRescan}
                    aria-label="Rescan receipt"
                  >
                    <ArrowClockwise size={14} weight="bold" />
                  </IconButton>
                </div>
              </div>

              {/* Receipt Visual Body */}
              <div className="relative min-h-[190px] max-h-[260px] overflow-y-auto p-4 flex flex-col items-center justify-start bg-[color-mix(in_oklab,var(--bg-glass-elevated)_40%,transparent)] type-caption leading-relaxed select-none">
                {previewUrl ? (
                  <div className="relative w-full flex justify-center">
                    <img
                      src={previewUrl}
                      alt="Receipt preview"
                      onError={handlePreviewImageError}
                      className="max-h-[220px] object-contain rounded-[16px] opacity-85"
                    />
                  </div>
                ) : (
                  <div className="w-full max-w-sm text-[var(--text-primary)]">
                    <div className="text-center !font-bold type-footnote tracking-wide">
                      {merchant || 'Manual entry'}
                    </div>
                    <div className="text-center type-caption text-[var(--text-secondary)] mt-0.5 font-tabular">
                      {dateStr}
                    </div>
                    <div className="border-b border-dashed border-[var(--border-hairline)] my-2" />
                    <pre className="whitespace-pre-wrap type-caption opacity-75 overflow-x-hidden font-tabular">
                      {shownRawText || 'No receipt image attached — enter details below.'}
                    </pre>
                  </div>
                )}

                {/* BOUNDING BOXES OVERLAY */}
                {showOverlay && ocrResult?.blocks && ocrResult.blocks.length > 0 && (
                  <div className="absolute inset-0 pointer-events-none p-3">
                    {ocrResult.blocks.map((block) => {
                      const box = block.boundingBox || { x: 10, y: 10, width: 80, height: 8 };
                      const isSelected = selectedBlockId === block.id;

                      let borderColor = 'border-[var(--border-hairline)] bg-[color-mix(in_oklab,var(--bg-glass-elevated)_30%,transparent)]';
                      let badge = '';

                      if (block.type === 'merchant') {
                        borderColor = isLowConfidence(confidence.merchant)
                          ? 'border-[var(--semantic-warning)] bg-[var(--semantic-warning-subtle)]'
                          : 'border-[var(--semantic-success)] bg-[var(--semantic-success-subtle)]';
                        badge = 'Merchant';
                      } else if (block.type === 'date') {
                        borderColor = isLowConfidence(confidence.date)
                          ? 'border-[var(--semantic-warning)] bg-[var(--semantic-warning-subtle)]'
                          : 'border-[var(--accent)] bg-[var(--accent-subtle)]';
                        badge = 'Date';
                      } else if (block.type === 'amount') {
                        borderColor = isLowConfidence(confidence.amount)
                          ? 'border-[var(--semantic-warning)] bg-[var(--semantic-warning-subtle)]'
                          : 'border-[var(--accent)] bg-[var(--accent-subtle)]';
                        badge = 'Total';
                      }

                      return (
                        <div
                          key={block.id}
                          onClick={() => {
                            setSelectedBlockId(block.id);
                            hapticImpact('light');
                          }}
                          className={`absolute rounded-lg transition-all duration-200 border-2 pointer-events-auto cursor-pointer ${borderColor} ${
                            isSelected ? 'ring-2 ring-[var(--accent)] scale-[1.02]' : 'hover:scale-[1.01]'
                          }`}
                          style={{
                            left: `${box.x}%`,
                            top: `${box.y}%`,
                            width: `${box.width}%`,
                            height: `${box.height}%`,
                          }}
                        >
                          {badge && (
                            <span className="absolute -top-2 left-1 type-caption !font-bold px-1 rounded bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] border border-[var(--border-hairline)] uppercase">
                              {badge}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* 2. INLINE EDITABLE EXTRACTED FIELDS */}
            <div className="flex flex-col gap-3">
              {/* Field 1: Amount */}
              <div
                className={`p-3.5 rounded-[24px] border transition-all ${
                  isLowConfidence(confidence.amount)
                    ? 'border-[color:color-mix(in_oklab,var(--semantic-warning)_40%,transparent)] bg-[var(--semantic-warning-subtle)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-glass)]'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="scan-amount" className="type-caption font-semibold flex items-center gap-1.5 text-[var(--text-primary)]">
                    <CurrencyInr size={14} weight="regular" className="text-[var(--accent)]" />
                    <span>Total amount ({getActiveCurrencySymbol()})</span>
                  </label>
                  {isLowConfidence(confidence.amount) ? (
                    <span className="flex items-center gap-1 px-2 py-0.5 rounded-full type-caption !font-semibold bg-[var(--semantic-warning-subtle)] text-[var(--semantic-warning)] border border-[color:color-mix(in_oklab,var(--semantic-warning)_30%,transparent)]">
                      <WarningCircle size={12} weight="fill" />
                      <span>Verify</span>
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 type-caption !font-medium text-[var(--semantic-success)]">
                      <CheckCircle size={12} weight="fill" />
                      <span>Verified</span>
                    </span>
                  )}
                </div>
                <input
                  id="scan-amount"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  value={amountStr}
                  onChange={(e) => setAmountStr(e.target.value)}
                  placeholder="0.00"
                  className="w-full h-11 px-3.5 type-headline font-bold rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] font-tabular focus:outline-none focus:ring-2 focus:ring-[var(--accent)] min-h-[44px]"
                />
              </div>

              {/* Field 2: Merchant / Store Name */}
              <div
                className={`p-3.5 rounded-[24px] border transition-all ${
                  isLowConfidence(confidence.merchant)
                    ? 'border-[color:color-mix(in_oklab,var(--semantic-warning)_40%,transparent)] bg-[var(--semantic-warning-subtle)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-glass)]'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="scan-merchant" className="type-caption font-semibold flex items-center gap-1.5 text-[var(--text-primary)]">
                    <Buildings size={14} weight="regular" className="text-[var(--accent)]" />
                    <span>Paid to</span>
                  </label>
                  {isLowConfidence(confidence.merchant) ? (
                    <span className="flex items-center gap-1 px-2 py-0.5 rounded-full type-caption !font-semibold bg-[var(--semantic-warning-subtle)] text-[var(--semantic-warning)] border border-[color:color-mix(in_oklab,var(--semantic-warning)_30%,transparent)]">
                      <WarningCircle size={12} weight="fill" />
                      <span>Verify</span>
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 type-caption !font-medium text-[var(--semantic-success)]">
                      <CheckCircle size={12} weight="fill" />
                      <span>Matched</span>
                    </span>
                  )}
                </div>
                <input
                  id="scan-merchant"
                  type="text"
                  value={merchant}
                  onChange={(e) => setMerchant(e.target.value)}
                  placeholder="Store or merchant name"
                  className="w-full h-11 px-3.5 type-body font-medium rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] min-h-[44px]"
                />
              </div>

              {/* Field 3 & 4: Date & Category */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div
                  className={`p-3.5 rounded-[24px] border transition-all ${
                    isLowConfidence(confidence.date)
                      ? 'border-[color:color-mix(in_oklab,var(--semantic-warning)_40%,transparent)] bg-[var(--semantic-warning-subtle)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-glass)]'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="scan-date" className="type-caption font-semibold flex items-center gap-1.5 text-[var(--text-primary)]">
                      <Calendar size={14} weight="regular" className="text-[var(--accent)]" />
                      <span>Date</span>
                    </label>
                    {isLowConfidence(confidence.date) && (
                      <span className="type-caption !font-semibold text-[var(--semantic-warning)]">
                        Check date
                      </span>
                    )}
                  </div>
                  <input
                    id="scan-date"
                    type="date"
                    value={dateStr}
                    onChange={(e) => setDateStr(e.target.value)}
                    className="w-full h-11 px-3 type-body font-tabular rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] min-h-[44px]"
                  />
                </div>

                <div className="p-3.5 rounded-[24px] border border-[var(--border-hairline)] bg-[var(--bg-glass)]">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="type-caption font-semibold flex items-center gap-1.5 text-[var(--text-primary)]">
                      <Tag size={14} weight="regular" className="text-[var(--accent)]" />
                      <span>Category</span>
                    </span>
                    <span className="type-caption text-[var(--text-secondary)]">Auto</span>
                  </div>
                  <SelectMenu
                    ariaLabel="Category"
                    value={categoryId}
                    onChange={setCategoryId}
                    options={EXPENSE_CATEGORIES.map((cat) => ({ value: cat.id, label: cat.name }))}
                    className="w-full rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-glass-elevated)] px-3 type-body text-[var(--text-primary)]"
                  />
                </div>
              </div>
            </div>

            {/* Toggle Raw Text Inspector */}
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowRawText(!showRawText)}
                className="type-caption text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline flex items-center gap-1 min-h-[44px]"
              >
                <span>{showRawText ? 'Hide raw text' : 'View raw text'}</span>
              </button>
              {showRawText && (
                <div className="mt-2 p-3 rounded-[16px] glass-flat type-caption whitespace-pre-wrap max-h-36 overflow-y-auto font-tabular">
                  {shownRawText || 'No raw text'}
                </div>
              )}
            </div>

            {/* 3. ACTION BUTTONS */}
            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={handleRescan}
                className="flex-1 h-12 px-4 rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-glass-elevated)] hover:bg-[var(--bg-glass)] font-medium type-body text-[var(--text-primary)] transition-colors min-h-[44px] flex items-center justify-center gap-2 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              >
                <ArrowClockwise size={16} weight="bold" />
                <span>Rescan</span>
              </button>

              <button
                type="button"
                onClick={handleSaveExpense}
                className="flex-[2] h-12 px-4 rounded-[16px] bg-[var(--accent)] text-[var(--accent-foreground)] font-semibold type-body transition-all hover:opacity-90 active:scale-[0.98] min-h-[44px] flex items-center justify-center gap-2 shadow-md focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              >
                <CheckCircle size={18} weight="bold" />
                <span>Use this</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </BottomSheet>
  );
};
