import React, { useEffect, useRef, useId } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { WarningCircle, Question } from '@/ui/icons';
import { Button } from './button';
import { cn } from './utils';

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
  const previousActiveElement = useRef<HTMLElement | null>(null);

  const shouldReduceMotion = useReducedMotion();

  // Focus trap, Escape key listener, body scroll lock, and focus restoration
  useEffect(() => {
    if (!isOpen) return;

    previousActiveElement.current = document.activeElement as HTMLElement | null;

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const timer = setTimeout(() => {
      cancelBtnRef.current?.focus();
    }, 50);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (!isLoading) onClose();
        return;
      }

      if (e.key === 'Tab' && modalRef.current) {
        e.stopPropagation();
        e.stopImmediatePropagation();
        const focusableElements = modalRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]):not([disabled])'
        );
        if (focusableElements.length === 0) {
          e.preventDefault();
          modalRef.current.focus();
          return;
        }
        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];

        if (!modalRef.current.contains(document.activeElement)) {
          e.preventDefault();
          (e.shiftKey ? lastElement : firstElement)?.focus();
          return;
        }

        if (e.shiftKey) {
          if (document.activeElement === firstElement) {
            e.preventDefault();
            lastElement?.focus();
          }
        } else {
          if (document.activeElement === lastElement) {
            e.preventDefault();
            firstElement?.focus();
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown, true);
      clearTimeout(timer);
      if (previousActiveElement.current) {
        previousActiveElement.current.focus();
      }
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
                onClick={async () => {
                  await onConfirm();
                }}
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
