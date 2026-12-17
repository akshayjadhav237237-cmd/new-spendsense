import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  DownloadSimple,
  Trash,
  Camera,
  MagnifyingGlassPlus,
  MagnifyingGlassMinus,
  ArrowCounterClockwise,
  Receipt as ReceiptIcon,
} from '@/ui/icons';
import { Button, IconButton, ConfirmDialog, toast } from '@/ui';
import { formatINR } from '@/core/format';
import type { ExpenseWithDetails, Receipt } from '@/db';
import {
  getExpenseReceipt,
  getReceiptViewUrl,
  getReceiptDataUrlFallback,
  exportReceiptToDevice,
  deleteExpenseReceipts,
  saveExpenseReceipt,
  captureReceiptDetailed,
  pickFileFallback,
  openReceiptPermissionSettings,
  type ReceiptCaptureSource,
} from './receiptHelper';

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
      console.error('[ReceiptViewer] Failed to load receipt:', err);
      setImageLoadError(true);
      assignImageUrl(null);
      toast.error('Failed to load receipt');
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
      console.warn('[ReceiptViewer] Base64 fallback failed:', err);
      setImageLoadError(true);
    }
  };

  // Zoom handlers
  const handleZoomIn = () => {
    setScale((prev) => Math.min(prev + 0.5, 3));
  };

  const handleZoomOut = () => {
    setScale((prev) => Math.max(prev - 0.5, 1));
  };

  const handleResetZoom = () => {
    setScale(1);
  };

  // Export receipt to device
  const handleSaveToDevice = async () => {
    if (!receipt) return;
    try {
      setIsSaving(true);
      await exportReceiptToDevice(receipt);
      toast.success('Saved to device');
    } catch (err) {
      console.error('[ReceiptViewer] Export error:', err);
      toast.error('Could not save receipt');
    } finally {
      setIsSaving(false);
    }
  };

  // Persist newly selected file/URI
  const applyNewReceiptFile = async (fileOrUri: Blob | File | string) => {
    if (!expense) return;
    setIsUpdating(true);
    try {
      await deleteExpenseReceipts(expense.id);
      await saveExpenseReceipt(expense.id, fileOrUri);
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
            'Please enable permission in App Settings, or choose a file from your device.',
          canOpenSettings: Boolean(captureResult.canOpenSettings),
        });
        return;
      }

      if (captureResult.status === 'error') {
        toast.error(captureResult.message || 'Could not capture receipt');
        return;
      }

      if (captureResult.status !== 'success' || !captureResult.file) {
        return;
      }

      await applyNewReceiptFile(captureResult.file);
    } catch (err) {
      console.error('[ReceiptViewer] Failed to change photo:', err);
      toast.error('Failed to update receipt');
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
      console.error('[ReceiptViewer] File fallback failed:', err);
      toast.error('Failed to attach receipt file');
    }
  };

  const handleOpenSettings = async () => {
    const opened = await openReceiptPermissionSettings();
    if (!opened) {
      toast.info('Open your device Settings > Apps > SpendSense > Permissions to allow access.');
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
      console.error('[ReceiptViewer] Delete error:', err);
      toast.error('Failed to remove receipt');
    } finally {
      setIsDeleting(false);
    }
  };

  if (!isOpen) return null;

  const isPdf =
    receipt?.mime_type === 'application/pdf' ||
    Boolean(receipt?.file_path?.toLowerCase().endsWith('.pdf'));

  return (
    <>
      <AnimatePresence>
        <div className="fixed inset-0 z-50 flex flex-col bg-[var(--bg-base)] text-[var(--text-primary)]">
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
                  {expense ? `${formatINR(expense.amount)} • ${expense.payment_mode.toUpperCase()}` : ''}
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
              className="mx-4 mt-3 p-3.5 rounded-[24px] border border-[var(--semantic-warning)]/40 bg-[var(--semantic-warning-subtle)] space-y-2.5 shrink-0"
            >
              <div className="space-y-1">
                <p className="type-subhead font-semibold text-[var(--text-primary)]">
                  {permissionPrompt.message}
                </p>
                <p className="type-caption text-[var(--text-secondary)] leading-relaxed">
                  {permissionPrompt.rationale}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {permissionPrompt.canOpenSettings && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleOpenSettings}
                    className="type-caption min-h-[36px]"
                  >
                    Open Settings
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleChangePhoto(permissionPrompt.source)}
                  className="type-caption min-h-[36px]"
                >
                  Try Again
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleFileFallback}
                  className="type-caption min-h-[36px]"
                >
                  Choose File
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setPermissionPrompt(null)}
                  className="type-caption min-h-[36px]"
                >
                  Dismiss
                </Button>
              </div>
            </div>
          )}

          {/* Main Viewer Area */}
          <div className="flex-1 relative overflow-hidden flex items-center justify-center p-4">
            {loading || isUpdating ? (
              <div className="flex flex-col items-center gap-2 text-[var(--text-tertiary)]">
                <div className="w-8 h-8 rounded-full border-2 border-[var(--accent)] border-t-transparent animate-spin" />
                <span className="type-footnote">{isUpdating ? 'Updating...' : 'Loading...'}</span>
              </div>
            ) : imageUrl && !imageLoadError && isPdf ? (
              <div className="text-center space-y-3 max-w-xs">
                <div className="w-14 h-14 rounded-[16px] glass-card border border-[var(--border-hairline)] flex items-center justify-center text-[var(--accent)] mx-auto">
                  <ReceiptIcon size={28} weight="regular" />
                </div>
                <p className="type-subhead font-medium text-[var(--text-primary)]">PDF Receipt Attached</p>
                <p className="type-caption text-[var(--text-secondary)]">
                  Use Save below to export this PDF receipt to your device documents.
                </p>
              </div>
            ) : imageUrl && !imageLoadError ? (
              <div className="w-full h-full flex items-center justify-center overflow-auto touch-pan-x touch-pan-y">
                <motion.img
                  src={imageUrl}
                  alt="Receipt"
                  onError={handleImageError}
                  animate={{ scale }}
                  transition={{ type: 'spring', stiffness: 300, damping: 25 }}
                  className="max-w-full max-h-[70vh] object-contain rounded-[16px] shadow-lg border border-[var(--border-hairline)] select-none"
                  drag={scale > 1}
                  dragConstraints={{ left: -150, right: 150, top: -150, bottom: 150 }}
                />
              </div>
            ) : (
              <div className="text-center space-y-3">
                <div className="w-12 h-12 rounded-[16px] glass-card border border-[var(--border-hairline)] flex items-center justify-center text-[var(--text-tertiary)] mx-auto">
                  <ReceiptIcon size={24} weight="regular" />
                </div>
                <p className="type-subhead font-medium text-[var(--text-primary)]">
                  {imageLoadError ? 'Receipt preview unavailable' : 'No receipt'}
                </p>
                <div className="flex flex-wrap gap-2 justify-center">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleChangePhoto('camera')}
                    leftIcon={<Camera size={14} weight="regular" />}
                    className="type-caption min-h-[36px]"
                  >
                    Camera
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleChangePhoto('photos')}
                    className="type-caption min-h-[36px]"
                  >
                    Gallery
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleFileFallback}
                    className="type-caption min-h-[36px]"
                  >
                    Choose File
                  </Button>
                </div>
              </div>
            )}

            {/* Floating Zoom Controls (when image is visible) */}
            {imageUrl && !imageLoadError && !isPdf && !loading && !isUpdating && (
              <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-card-elevated border border-[var(--border-hairline)] shadow-lg">
                <IconButton
                  aria-label="Zoom out"
                  size="sm"
                  variant="ghost"
                  onClick={handleZoomOut}
                  disabled={scale <= 1}
                  className="w-9 h-9 min-w-[36px] min-h-[36px]"
                >
                  <MagnifyingGlassMinus size={16} weight="regular" />
                </IconButton>
                <span className="type-caption font-semibold font-tabular text-[var(--text-secondary)] px-1 select-none">
                  {Math.round(scale * 100)}%
                </span>
                <IconButton
                  aria-label="Zoom in"
                  size="sm"
                  variant="ghost"
                  onClick={handleZoomIn}
                  disabled={scale >= 3}
                  className="w-9 h-9 min-w-[36px] min-h-[36px]"
                >
                  <MagnifyingGlassPlus size={16} weight="regular" />
                </IconButton>
                {scale > 1 && (
                  <IconButton
                    aria-label="Reset zoom"
                    size="sm"
                    variant="ghost"
                    onClick={handleResetZoom}
                    className="w-9 h-9 min-w-[36px] min-h-[36px] ml-1 text-[var(--accent)]"
                  >
                    <ArrowCounterClockwise size={16} weight="regular" />
                  </IconButton>
                )}
              </div>
            )}
          </div>

          {/* Bottom Actions Bar */}
          <div className="px-4 pt-3.5 pb-[calc(var(--ss-inset-bottom,env(safe-area-inset-bottom,0px))+0.875rem)] border-t border-[var(--border-hairline)] glass-card flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <Button
                variant="outline"
                size="sm"
                onClick={handleSaveToDevice}
                disabled={!receipt || isSaving || isUpdating}
                isLoading={isSaving}
                leftIcon={<DownloadSimple size={14} weight="regular" />}
                className="type-caption min-h-[40px] px-3.5"
              >
                Save
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleChangePhoto('camera')}
                disabled={isUpdating}
                leftIcon={<Camera size={14} weight="regular" />}
                className="type-caption min-h-[40px] px-3.5"
              >
                Camera
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleChangePhoto('photos')}
                disabled={isUpdating}
                className="type-caption min-h-[40px] px-3.5"
              >
                Gallery
              </Button>
            </div>

            <Button
              variant="danger"
              size="sm"
              onClick={() => setIsConfirmDeleteOpen(true)}
              disabled={!receipt || isDeleting || isUpdating}
              leftIcon={<Trash size={14} weight="regular" />}
              className="type-caption min-h-[40px] px-3.5"
            >
              Remove
            </Button>
          </div>
        </div>
      </AnimatePresence>

      {/* Confirm Delete Dialog */}
      <ConfirmDialog
        isOpen={isConfirmDeleteOpen}
        onClose={() => setIsConfirmDeleteOpen(false)}
        onConfirm={handleConfirmDelete}
        title="Remove Receipt?"
        description="Are you sure you want to remove this receipt?"
        confirmText="Remove"
        cancelText="Cancel"
        isDestructive
        isLoading={isDeleting}
      />
    </>
  );
};
