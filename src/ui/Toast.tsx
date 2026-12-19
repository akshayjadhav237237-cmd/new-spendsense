import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { CheckCircle, WarningCircle, Info, X } from '@/ui/icons';
import { ToastData } from './useToast';
import { cn } from './utils';

export interface ToastProps {
  toast: ToastData;
  onDismiss: (id: string) => void;
  className?: string;
  index?: number;
  total?: number;
  position?: 'top' | 'bottom';
}

export const Toast: React.FC<ToastProps> = ({
  toast,
  onDismiss,
  className,
  index = 0,
  position = 'top',
}) => {
  const { id, message, title, variant = 'info', duration = 2000, action } = toast;
  const [progress, setProgress] = useState(100);
  const [isPaused, setIsPaused] = useState(false);

  const shouldReduceMotion = useReducedMotion();

  // Auto-dismiss timer with pause-on-hover/focus (WCAG 2.2.1 Timing Adjustable)
  useEffect(() => {
    if (duration <= 0) return;

    const intervalTime = 30;
    const step = (intervalTime / duration) * 100;

    const interval = setInterval(() => {
      if (!isPaused) {
        setProgress((prev) => {
          if (prev <= step) {
            clearInterval(interval);
            onDismiss(id);
            return 0;
          }
          return prev - step;
        });
      }
    }, intervalTime);

    return () => clearInterval(interval);
  }, [id, duration, onDismiss, isPaused]);

  const getVariantStyles = () => {
    switch (variant) {
      case 'success':
        return {
          icon: <CheckCircle size={18} weight="fill" className="text-[var(--semantic-success)] shrink-0" aria-hidden="true" />,
          progress: 'bg-[var(--semantic-success)]',
          border: '!border-[color-mix(in_oklab,var(--semantic-success)_60%,transparent)]',
        };
      case 'error':
        return {
          icon: <WarningCircle size={18} weight="fill" className="text-[var(--semantic-expense)] shrink-0" aria-hidden="true" />,
          progress: 'bg-[var(--semantic-expense)]',
          border: '!border-[color-mix(in_oklab,var(--semantic-expense)_60%,transparent)]',
        };
      case 'warning':
        return {
          icon: <WarningCircle size={18} weight="fill" className="text-amber-500 dark:text-amber-400 shrink-0" aria-hidden="true" />,
          progress: 'bg-amber-500 dark:bg-amber-400',
          border: '!border-[color-mix(in_oklab,var(--semantic-warning)_50%,transparent)]',
        };
      case 'info':
      default:
        return {
          icon: <Info size={18} weight="fill" className="text-[var(--accent)] shrink-0" aria-hidden="true" />,
          progress: 'bg-[var(--accent)]',
          border: '!border-[color-mix(in_oklab,var(--accent)_45%,transparent)]',
        };
    }
  };

  const { icon, progress: progressBarColor, border } = getVariantStyles();

  const stackScale = 1;
  const stackOpacity = Math.max(0.85, 1 - index * 0.08);

  const initialY = position === 'bottom' ? 24 : -24;

  return (
    <motion.div
      // Swipe left or right to dismiss, like system notifications.
      drag="x"
      dragDirectionLock
      dragSnapToOrigin
      dragElastic={0.6}
      onDragStart={() => setIsPaused(true)}
      onDragEnd={(_, info) => {
        const far = Math.abs(info.offset.x) > 80;
        const fast = Math.abs(info.velocity.x) > 500;
        if (far || fast) onDismiss(id);
        else setIsPaused(false);
      }}
      initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: initialY }}
      animate={{ opacity: stackOpacity, y: 0, scale: stackScale }}
      exit={{ opacity: 0, transition: { duration: shouldReduceMotion ? 0 : 0.12 } }}
      transition={{ duration: shouldReduceMotion ? 0 : 0.15, ease: 'easeOut' }}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocus={() => setIsPaused(true)}
      onBlur={() => setIsPaused(false)}
      role={variant === 'error' ? 'alert' : 'status'}
      aria-live={variant === 'error' ? 'assertive' : 'polite'}
      aria-atomic="true"
      className={cn(
        'relative w-full max-w-[380px] rounded-[22px] glass-strong bg-[var(--bg-sheet)] overflow-hidden !border-[1.5px] !border-solid',
        'select-none touch-pan-y shadow-[var(--shadow-elevated)]',
        border,
        className
      )}
    >
      <div className="p-3.5 flex items-start gap-3">
        <div className="pt-0.5 shrink-0">{icon}</div>

        <div className="flex-1 min-w-0 pr-1">
          {title && (
            <h4 className="type-headline font-semibold text-[var(--text-primary)] truncate mb-0.5">
              {title}
            </h4>
          )}
          <p className="type-footnote text-[var(--text-secondary)] leading-snug break-words">
            {message}
          </p>

          {action && (
            <button
              type="button"
              onClick={() => {
                action.onClick();
                onDismiss(id);
              }}
              className="mt-2 type-footnote font-semibold text-[var(--accent)] hover:underline focus-visible:outline-none min-h-[32px] inline-flex items-center"
            >
              {action.label}
            </button>
          )}
        </div>

        {/* Dismiss Button */}
        <button
          type="button"
          onClick={() => onDismiss(id)}
          aria-label="Dismiss notification"
          className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-lg flex items-center justify-center text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[rgba(0,0,0,0.05)] dark:hover:bg-[rgba(255,255,255,0.08)] transition-colors focus-visible:outline-none cursor-pointer"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      {/* Auto-dismiss countdown progress bar */}
      {duration > 0 && (
        <div className="w-full h-0.5 bg-[var(--border-hairline)] overflow-hidden" aria-hidden="true">
          <div
            style={{ width: `${progress}%` }}
            className={cn('h-full transition-all duration-75 ease-linear', progressBarColor)}
          />
        </div>
      )}
    </motion.div>
  );
};
