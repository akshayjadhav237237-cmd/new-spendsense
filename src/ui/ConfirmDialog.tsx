import React, { useEffect, useRef, useId } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { WarningCircle, Question } from '@/ui/icons';
import { Button } from './button';
import { cn } from './utils';
import { useFocusTrap } from './hooks/useFocusTrap';

export interface ConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  description?: React.ReactNode;
  confirmText?: string;
  cancelText?: string;
  isDestructive?: boolean;
  isLoading?: boolean;
  icon?: React.ReactNode;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  isDestructive = false,
  isLoading = false,
  icon,
}) => {
  const dialogId = useId();
  const titleId = `${dialogId}-title`;
  const descId = `${dialogId}-desc`;

  const modalRef = useRef<HTMLDivElement>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);

  const shouldReduceMotion = useReducedMotion();

  // Blocks a second tap that lands before `isLoading` has re-rendered the button.
  const isConfirmingRef = useRef(false);
  const handleConfirm = async () => {
    if (isConfirmingRef.current) return;
    isConfirmingRef.current = true;
    try {
      await onConfirm();
    } finally {
      isConfirmingRef.current = false;
    }
  };

  useFocusTrap(modalRef, isOpen, {
    initialFocusRef: cancelBtnRef,
    focusableSelector:
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]):not([disabled])',
    capture: true,
    stopPropagation: true,
    fallbackToContainer: true,
  });

  // Escape key listener and body scroll lock
  useEffect(() => {
    if (!isOpen) return;

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (!isLoading) onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [isOpen, onClose, isLoading]);

  const dialogTransition = shouldReduceMotion
    ? { duration: 0 }
    : { duration: 0.15, ease: 'easeOut' as const };

  const dialogContent = (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[var(--z-confirm-dialog)] flex items-center justify-center p-4">
          {/* Scrim Backdrop (flat, zero blur) */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: shouldReduceMotion ? 0 : 0.15, ease: 'easeOut' }}
            onClick={() => {
              if (!isLoading) onClose();
            }}
            className="fixed inset-0 bg-black/40"
            aria-hidden="true"
          />

          {/* Modal Content (opacity/transform only, <= 150ms) */}
          <motion.div
            ref={modalRef}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={description ? descId : undefined}
            initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
            transition={dialogTransition}
            className={cn(
              'relative z-10 w-full max-w-sm rounded-[28px] glass-strong bg-[var(--bg-sheet)] p-5 flex flex-col',
              'focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]'
            )}
            tabIndex={-1}
          >
            <div className="flex items-start gap-3.5">
              {/* Icon badge */}
              <div
                className={cn(
                  'w-10 h-10 min-w-[40px] rounded-full flex items-center justify-center shrink-0 border select-none transition-colors',
                  isDestructive
                    ? 'bg-[var(--semantic-expense-subtle)] text-[var(--semantic-expense)] border-[color:color-mix(in_oklab,var(--semantic-expense)_20%,transparent)]'
                    : 'bg-[var(--accent-subtle)] text-[var(--accent)] border-[color:color-mix(in_oklab,var(--accent)_20%,transparent)]'
                )}
              >
                {icon ? (
                  icon
                ) : isDestructive ? (
                  <WarningCircle size={20} aria-hidden="true" />
                ) : (
                  <Question size={20} aria-hidden="true" />
                )}
              </div>

              <div className="flex-1 min-w-0">
                <h3 id={titleId} className="type-headline font-semibold text-[var(--text-primary)]">
                  {title}
                </h3>
                {description && (
                  <div id={descId} className="mt-1 type-footnote text-[var(--text-secondary)] leading-relaxed">
                    {description}
                  </div>
                )}
              </div>
            </div>

            {/* Actions: Cancel and Confirm */}
            <div className="mt-6 flex items-center justify-end gap-2.5">
              <Button
                ref={cancelBtnRef}
                variant="outline"
                size="md"
                disabled={isLoading}
                onClick={onClose}
              >
                {cancelText}
              </Button>
              <Button
                variant={isDestructive ? 'destructive' : 'primary'}
                size="md"
                isLoading={isLoading}
                onClick={handleConfirm}
              >
                {confirmText}
              </Button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined'
    ? createPortal(dialogContent, document.body)
    : dialogContent;
};
