import React, { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { CheckCircle, WarningCircle, Info } from '@/ui/icons';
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

/**
 * A short notice in a single compact pill. Tap or swipe it away; it pauses while
 * pressed or focused (WCAG 2.2.1), and showing the same message again restarts it.
 */
export const Toast: React.FC<ToastProps> = ({ toast, onDismiss, className, position = 'top' }) => {
  const { id, message, title, variant = 'info', duration = 1600, action, repeat = 0 } = toast;
  const [isPaused, setIsPaused] = useState(false);
  const shouldReduceMotion = useReducedMotion();
  const remainingRef = useRef(duration);

  // Restart the clock when the same message is shown again.
  useEffect(() => {
    remainingRef.current = duration;
  }, [duration, repeat]);

  useEffect(() => {
    if (duration <= 0 || isPaused) return;
    const startedAt = Date.now();
    const timer = setTimeout(() => onDismiss(id), remainingRef.current);
    return () => {
      clearTimeout(timer);
      remainingRef.current = Math.max(400, remainingRef.current - (Date.now() - startedAt));
    };
  }, [id, duration, repeat, isPaused, onDismiss]);

  const icon =
    variant === 'success' ? (
      <CheckCircle size={16} weight="fill" className="text-[var(--semantic-success)] shrink-0" aria-hidden="true" />
    ) : variant === 'error' ? (
      <WarningCircle size={16} weight="fill" className="text-[var(--semantic-expense)] shrink-0" aria-hidden="true" />
    ) : variant === 'warning' ? (
      <WarningCircle size={16} weight="fill" className="text-[var(--semantic-warning-fg)] shrink-0" aria-hidden="true" />
    ) : (
      <Info size={16} weight="fill" className="text-[var(--accent)] shrink-0" aria-hidden="true" />
    );

  return (
    <motion.div
      drag="x"
      dragDirectionLock
      dragSnapToOrigin
      dragElastic={0.6}
      onDragStart={() => setIsPaused(true)}
      onDragEnd={(_, info) => {
        if (Math.abs(info.offset.x) > 70 || Math.abs(info.velocity.x) > 500) onDismiss(id);
        else setIsPaused(false);
      }}
      initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: position === 'bottom' ? 12 : -12, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: shouldReduceMotion ? 1 : 0.96, transition: { duration: shouldReduceMotion ? 0 : 0.12 } }}
      transition={{ duration: shouldReduceMotion ? 0 : 0.18, ease: [0.32, 0.72, 0, 1] }}
      onPointerDown={() => setIsPaused(true)}
      onPointerUp={() => setIsPaused(false)}
      onPointerCancel={() => setIsPaused(false)}
      onFocus={() => setIsPaused(true)}
      onBlur={() => setIsPaused(false)}
      onClick={() => onDismiss(id)}
      role={variant === 'error' ? 'alert' : 'status'}
      aria-live={variant === 'error' ? 'assertive' : 'polite'}
      aria-atomic="true"
      className={cn(
        'inline-flex max-w-full items-center gap-2 rounded-full pl-3.5 min-h-[44px] glass-strong bg-[var(--bg-sheet)]',
        'border border-[var(--border-hairline)] shadow-[var(--shadow-elevated)] select-none touch-pan-y cursor-default',
        action ? 'pr-1' : 'pr-4',
        className
      )}
    >
      {icon}
      <p className="type-footnote font-medium text-[var(--text-primary)] leading-snug py-2 line-clamp-2 break-words min-w-0">
        {title ? <span className="font-semibold">{title}: </span> : null}
        {message}
      </p>
      {action && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            action.onClick();
            onDismiss(id);
          }}
          className="shrink-0 min-h-[44px] min-w-[44px] px-3 rounded-full type-footnote font-semibold text-[var(--accent)] bg-[var(--accent-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          {action.label}
        </button>
      )}
    </motion.div>
  );
};
