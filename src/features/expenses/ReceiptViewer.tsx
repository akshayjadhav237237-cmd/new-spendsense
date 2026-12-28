import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, useMotionValue, animate } from 'framer-motion';
import {
  X,
  DownloadSimple,
  Trash,
  Image as ImageIcon,
  MagnifyingGlassPlus,
  MagnifyingGlassMinus,
  ArrowCounterClockwise,
  Receipt as ReceiptIcon,
} from '@/ui/icons';
import { Button, IconButton, ConfirmDialog, toast } from '@/ui';
import type { ExpenseWithDetails, Receipt } from '@/db';
import { Money } from '@/ui/Money';
import { discardCapturedPhoto, readReceiptBlob } from '@/core/files';
import { PdfPreview } from './PdfPreview';
import {
  getExpenseReceipt,
  getReceiptViewUrl,
  getReceiptDataUrlFallback,
  exportReceiptToDevice,
  deleteExpenseReceipts,
  replaceExpenseReceipts,
  captureReceiptDetailed,
  pickFileFallback,
  openReceiptPermissionSettings,
  type ReceiptCaptureSource,
} from './receiptHelper';
import { logError, logWarn } from '@/core/logging';

export interface ReceiptViewerProps {
  isOpen: boolean;
  onClose: () => void;
  expense: ExpenseWithDetails | null;
  onReceiptUpdated?: () => void;
}

interface PermissionPromptState {
  source: ReceiptCaptureSource;
  message: string;
  rationale: string;
  canOpenSettings: boolean;
}

export const ReceiptViewer: React.FC<ReceiptViewerProps> = ({
  isOpen,
  onClose,
  expense,
  onReceiptUpdated,
}) => {
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [imageLoadError, setImageLoadError] = useState<boolean>(false);
  const [scale, setScale] = useState<number>(1);
  const [isConfirmDeleteOpen, setIsConfirmDeleteOpen] = useState<boolean>(false);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isUpdating, setIsUpdating] = useState<boolean>(false);
  const [permissionPrompt, setPermissionPrompt] = useState<PermissionPromptState | null>(null);

  const usedDataUrlFallbackRef = useRef<boolean>(false);
  const activeObjectUrlRef = useRef<string | null>(null);

  const revokeActiveObjectUrl = useCallback(() => {
    if (activeObjectUrlRef.current && activeObjectUrlRef.current.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(activeObjectUrlRef.current);
      } catch {
        // Ignore revoke failures
      }
    }
    activeObjectUrlRef.current = null;
  }, []);

  const assignImageUrl = useCallback(
    (nextUrl: string | null) => {
      if (activeObjectUrlRef.current !== nextUrl) {
        revokeActiveObjectUrl();
      }
      if (nextUrl && nextUrl.startsWith('blob:')) {
        activeObjectUrlRef.current = nextUrl;
      }
      setImageUrl(nextUrl);
    },
    [revokeActiveObjectUrl]
  );

  // Load receipt for the selected expense
  const loadReceipt = useCallback(async () => {
    if (!expense) {
      setReceipt(null);
      assignImageUrl(null);
      setImageLoadError(false);
      return;
    }

    try {
      setLoading(true);
      setScale(1);
      setImageLoadError(false);
      usedDataUrlFallbackRef.current = false;

      const rcpt = await getExpenseReceipt(expense.id);
      setReceipt(rcpt);

      if (rcpt) {
        try {
          const url = await getReceiptViewUrl(rcpt.file_path);
          assignImageUrl(url);
        } catch {
          // Automatic base64 data URI fallback if primary URI resolution fails after restart
          usedDataUrlFallbackRef.current = true;
          const fallbackUrl = await getReceiptDataUrlFallback(rcpt.file_path);
          assignImageUrl(fallbackUrl);
        }
      } else {
        assignImageUrl(null);
      }
    } catch (err) {
      void logError('APP', err, { where: 'ReceiptViewer.ReceiptViewer' });
      setImageLoadError(true);
      assignImageUrl(null);
      toast.error("Couldn't load receipt");
    } finally {
      setLoading(false);
    }
  }, [expense, assignImageUrl]);

  useEffect(() => {
    if (isOpen) {
      setPermissionPrompt(null);
      loadReceipt();
    } else {
      setScale(1);
      setPermissionPrompt(null);
      revokeActiveObjectUrl();
    }
  }, [isOpen, loadReceipt, revokeActiveObjectUrl]);

  useEffect(() => {
    return () => {
      revokeActiveObjectUrl();
    };
  }, [revokeActiveObjectUrl]);

  // If WebView fails to load _capacitor_file_ after app restart, retry with base64 data URI
  const handleImageError = async () => {
    if (!receipt || usedDataUrlFallbackRef.current) {
      setImageLoadError(true);
      return;
    }

    usedDataUrlFallbackRef.current = true;
    try {
      const dataUrl = await getReceiptDataUrlFallback(receipt.file_path);
      setImageLoadError(false);
      assignImageUrl(dataUrl);
    } catch (err) {
      void logWarn('APP', '[ReceiptViewer] Base64 fallback failed:', { where: 'ReceiptViewer.handleImageError' });
      setImageLoadError(true);
    }
  };

  // Zoom: the picture can be dragged only while zoomed in, and only as far as
  // its enlarged edges reach. Zooming back out pulls it back to the centre.
  const viewportRef = useRef<HTMLDivElement>(null);
  const panX = useMotionValue(0);
  const panY = useMotionValue(0);
  const [dragBounds, setDragBounds] = useState({ left: 0, right: 0, top: 0, bottom: 0 });

  useEffect(() => {
    const el = viewportRef.current;
    const w = el?.clientWidth ?? 0;
    const h = el?.clientHeight ?? 0;
    const extraX = ((scale - 1) * w) / 2;
    const extraY = ((scale - 1) * h) / 2;
    setDragBounds({ left: -extraX, right: extraX, top: -extraY, bottom: extraY });
    const clamp = (v: number, lim: number) => Math.max(-lim, Math.min(lim, v));
    animate(panX, scale <= 1 ? 0 : clamp(panX.get(), extraX), { type: 'spring', stiffness: 300, damping: 30 });
    animate(panY, scale <= 1 ? 0 : clamp(panY.get(), extraY), { type: 'spring', stiffness: 300, damping: 30 });
  }, [scale, panX, panY]);

  const handleZoomIn = () => {
    setScale((prev) => Math.min(prev + 0.5, 3));
  };

  const handleZoomOut = () => {
    setScale((prev) => Math.max(prev - 0.5, 1));
  };

  const handleResetZoom = () => {
    setScale(1);
  };

  const loadPdfBlob = useCallback(async () => {
    if (!receipt) throw new Error('No receipt');
    return readReceiptBlob(receipt.file_path);
  }, [receipt]);

  // Export receipt to device
  const handleSaveToDevice = async () => {
    if (!receipt) return;
    try {
      setIsSaving(true);
      const where = await exportReceiptToDevice(receipt);
      toast.success(where && where.includes('/') && !where.startsWith('blob:') && !where.includes('://') ? `Saved to ${where}` : 'Saved to Downloads/Sovane');
    } catch (err) {
      void logError('APP', err, { where: 'ReceiptViewer.handleSaveToDevice' });
      toast.error("Couldn't save receipt");
    } finally {
      setIsSaving(false);
    }
  };

  // Persist newly selected file/URI
  const applyNewReceiptFile = async (fileOrUri: Blob | File | string) => {
    if (!expense) return;
    setIsUpdating(true);
    try {
      await replaceExpenseReceipts(expense.id, fileOrUri);
      setPermissionPrompt(null);
      toast.success('Receipt updated');
      await loadReceipt();
      onReceiptUpdated?.();
    } finally {
      setIsUpdating(false);
    }
  };

  // Change receipt photo with structured permission handling
  const handleChangePhoto = async (source: ReceiptCaptureSource) => {
    if (!expense || isUpdating) return;
    setPermissionPrompt(null);

    try {
      const captureResult = await captureReceiptDetailed(source, { allowWebFallback: false });

      if (captureResult.status === 'permission_denied') {
        setPermissionPrompt({
          source,
          message:
            captureResult.message ||
            `${source === 'camera' ? 'Camera' : 'Photo gallery'} permission was denied.`,
          rationale:
            captureResult.rationale ||
            'Please enable permission in settings, or choose a file from your device.',
          canOpenSettings: Boolean(captureResult.canOpenSettings),
        });
        return;
      }

      if (captureResult.status === 'error') {
        toast.error(captureResult.message || "Couldn't capture receipt");
        return;
      }

      if (captureResult.status !== 'success' || !captureResult.file) {
        return;
      }

      try {
        await applyNewReceiptFile(captureResult.file);
      } finally {
        await discardCapturedPhoto(captureResult.file);
      }
    } catch (err) {
      void logError('APP', err, { where: 'ReceiptViewer.handleChangePhoto' });
      toast.error("Couldn't update receipt");
    }
  };

  // File picker fallback when camera/gallery permission is denied
  const handleFileFallback = async () => {
    if (!expense || isUpdating) return;
    try {
      const picked = await pickFileFallback();
      if (!picked) return;
      await applyNewReceiptFile(picked);
    } catch (err) {
      void logError('APP', err, { where: 'ReceiptViewer.handleFileFallback' });
      toast.error("Couldn't attach receipt file");
    }
  };

  const handleOpenSettings = async () => {
    const opened = await openReceiptPermissionSettings();
    if (!opened) {
      toast.info('Turn it on in Android Settings > Apps > Sovane > permissions.');
    }
  };

  // Delete receipt confirmed
  const handleConfirmDelete = async () => {
    if (!expense) return;
    try {
      setIsDeleting(true);
      await deleteExpenseReceipts(expense.id);
      toast.success('Receipt removed');
      setIsConfirmDeleteOpen(false);
      onReceiptUpdated?.();
      onClose();
    } catch (err) {
      void logError('APP', err, { where: 'ReceiptViewer.handleConfirmDelete' });
      toast.error("Couldn't remove receipt");
    } finally {
      setIsDeleting(false);
    }
  };

  if (!isOpen) return null;

  const isPdf =
    receipt?.mime_type === 'application/pdf' ||
    Boolean(receipt?.file_path?.toLowerCase().endsWith('.pdf'));
  const canZoom = Boolean(receipt && !loading && !isUpdating && (isPdf || (imageUrl && !imageLoadError)));

  return (
    <>
      {createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Receipt"
          className="fixed inset-0 z-[var(--z-viewer)] flex flex-col bg-[var(--bg-base)] text-[var(--text-primary)]"
        >
          {/* Top Header */}
          <div className="px-4 pt-[calc(var(--ss-inset-top,env(safe-area-inset-top,0px))+0.75rem)] pb-3 flex items-center justify-between border-b border-[var(--border-hairline)] glass-card shrink-0 min-h-[52px]">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-[10px] bg-[var(--accent-subtle)] border border-[var(--border-hairline)] flex items-center justify-center text-[var(--accent)] shrink-0">
                <ReceiptIcon size={18} weight="regular" />
              </div>
              <div className="min-w-0">
                <h3 className="type-headline font-semibold text-[var(--text-primary)] truncate">
                  {expense?.note || expense?.category_name || 'Receipt'}
                </h3>
                <p className="type-footnote text-[var(--text-secondary)] font-tabular truncate">
                  {expense && (
                    <>
                      <Money amount={expense.amount} showDecimals /> · {expense.payment_mode.toUpperCase()}
                    </>
                  )}
                </p>
              </div>
            </div>

            <IconButton
              aria-label="Close"
              variant="ghost"
              size="sm"
              onClick={onClose}
              className="w-11 h-11 min-w-[44px] min-h-[44px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-95 transition-transform"
            >
              <X size={18} weight="regular" />
            </IconButton>
          </div>

          {/* Inline Permission Denied / Rationale Banner */}
          {permissionPrompt && (
            <div
              role="alert"
              className="mx-4 mt-3 p-3.5 rounded-[24px] border border-[var(--semantic-warning-border)] bg-[var(--semantic-warning-subtle)] space-y-2.5 shrink-0"
            >
              <div className="space-y-1">
                <p className="type-subhead font-semibold text-[var(--text-primary)]">{permissionPrompt.message}</p>
                <p className="type-caption text-[var(--text-secondary)] leading-relaxed">{permissionPrompt.rationale}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {permissionPrompt.canOpenSettings && (
                  <Button size="sm" variant="outline" onClick={handleOpenSettings} className="type-caption min-h-[44px]">
                    Open settings
                  </Button>
                )}
                <Button size="sm" variant="outline" onClick={() => handleChangePhoto(permissionPrompt.source)} className="type-caption min-h-[44px]">
                  Try again
                </Button>
                <Button size="sm" variant="outline" onClick={handleFileFallback} className="type-caption min-h-[44px]">
                  Choose file
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setPermissionPrompt(null)} className="type-caption min-h-[44px]">
                  Dismiss
                </Button>
              </div>
            </div>
          )}

          {/* Main Viewer Area */}
          <div ref={viewportRef} className="relative flex-1 min-h-0 overflow-hidden">
            {loading || isUpdating ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-[var(--text-tertiary)]">
                <div className="w-8 h-8 rounded-full border-2 border-[var(--accent)] border-t-transparent animate-spin" />
                <span className="type-footnote">{isUpdating ? 'Updating...' : 'Loading...'}</span>
              </div>
            ) : receipt && isPdf ? (
              <div className="h-full overflow-auto overscroll-contain p-4 pb-24">
                <PdfPreview load={loadPdfBlob} zoom={scale} />
              </div>
            ) : imageUrl && !imageLoadError ? (
              <div className="flex h-full items-center justify-center overflow-hidden p-4 pb-20">
                <motion.img
                  src={imageUrl}
                  alt="Receipt"
                  onError={handleImageError}
                  style={{ x: panX, y: panY }}
                  animate={{ scale }}
                  transition={{ type: 'spring', stiffness: 300, damping: 30 }}
                  className="max-w-full max-h-full object-contain rounded-[16px] shadow-lg border border-[var(--border-hairline)] select-none touch-none"
                  drag={scale > 1}
                  dragElastic={0.05}
                  dragMomentum={false}
                  dragConstraints={dragBounds}
                />
              </div>
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                <div className="w-12 h-12 rounded-[16px] glass-card border border-[var(--border-hairline)] flex items-center justify-center text-[var(--text-tertiary)]">
                  <ReceiptIcon size={24} weight="regular" />
                </div>
                <p className="type-subhead font-medium text-[var(--text-primary)]">
                  {imageLoadError ? 'Receipt preview unavailable' : 'No receipt'}
                </p>
                <div className="flex flex-wrap gap-2 justify-center">
                  <Button size="sm" variant="outline" onClick={() => handleChangePhoto('photos')} className="type-caption min-h-[44px]">
                    Gallery
                  </Button>
                  <Button size="sm" variant="outline" onClick={handleFileFallback} className="type-caption min-h-[44px]">
                    Choose file
                  </Button>
                </div>
              </div>
            )}

            {/* Floating Zoom Controls */}
            {canZoom && (
              <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-card-elevated border border-[var(--border-hairline)] shadow-lg">
                <IconButton aria-label="Zoom out" size="sm" variant="ghost" onClick={handleZoomOut} disabled={scale <= 1} className="min-w-[44px] min-h-[44px]">
                  <MagnifyingGlassMinus size={16} weight="regular" />
                </IconButton>
                <span className="type-caption font-semibold font-tabular text-[var(--text-secondary)] px-1 select-none">
                  {Math.round(scale * 100)}%
                </span>
                <IconButton aria-label="Zoom in" size="sm" variant="ghost" onClick={handleZoomIn} disabled={scale >= 3} className="min-w-[44px] min-h-[44px]">
                  <MagnifyingGlassPlus size={16} weight="regular" />
                </IconButton>
                {scale > 1 && (
                  <IconButton aria-label="Reset zoom" size="sm" variant="ghost" onClick={handleResetZoom} className="min-w-[44px] min-h-[44px] ml-1 text-[var(--accent)]">
                    <ArrowCounterClockwise size={16} weight="regular" />
                  </IconButton>
                )}
              </div>
            )}
          </div>

          {/* Bottom Actions Bar */}
          <div className="shrink-0 px-4 pt-3 pb-[calc(var(--ss-inset-bottom,env(safe-area-inset-bottom,0px))+0.75rem)] border-t border-[var(--border-hairline)] glass-card grid grid-cols-3 gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleSaveToDevice}
              disabled={!receipt || isSaving || isUpdating}
              isLoading={isSaving}
              leftIcon={<DownloadSimple size={14} weight="regular" />}
              className="type-caption min-h-[44px]"
            >
              Save
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleChangePhoto('photos')}
              disabled={isUpdating}
              leftIcon={<ImageIcon size={14} weight="regular" />}
              className="type-caption min-h-[44px]"
            >
              Replace
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => setIsConfirmDeleteOpen(true)}
              disabled={!receipt || isDeleting || isUpdating}
              leftIcon={<Trash size={14} weight="regular" />}
              className="type-caption min-h-[44px]"
            >
              Remove
            </Button>
          </div>
        </div>,
        document.body
      )}

      {/* Confirm Delete Dialog */}
      <ConfirmDialog
        isOpen={isConfirmDeleteOpen}
        onClose={() => setIsConfirmDeleteOpen(false)}
        onConfirm={handleConfirmDelete}
        title="Remove receipt?"
        description="The photo will be deleted."
        confirmText="Remove"
        cancelText="Cancel"
        isDestructive
        isLoading={isDeleting}
      />
    </>
  );
};
