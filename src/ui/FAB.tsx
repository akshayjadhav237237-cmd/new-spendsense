import React from 'react';
import { motion, HTMLMotionProps } from 'framer-motion';
import { Plus } from './icons';
import { cn } from './utils';

export interface FABProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  'aria-label': string; // Accessible aria-label required
  icon?: React.ReactNode;
  children?: React.ReactNode;
  variant?: 'primary' | 'secondary' | 'accent';
  positionClassName?: string;
}

export const FAB = React.forwardRef<HTMLButtonElement, FABProps>(
  (
    {
      className,
      positionClassName,
      'aria-label': ariaLabel,
      icon,
      children,
      variant = 'primary',
      ...props
    },
    ref
  ) => {
    return (
      <motion.button
        ref={ref}
        type="button"
        aria-label={ariaLabel}
        whileTap={{ scale: 0.92 }}
        whileHover={{ scale: 1.05 }}
        transition={{ type: 'spring', stiffness: 400, damping: 25 }}
        className={cn(
          // Fixed positioning cleanly above bottom navigation bar and accounting for safe area
          positionClassName || 'fixed bottom-[calc(var(--ss-inset-bottom,env(safe-area-inset-bottom,0px))+5rem)] right-[max(1.25rem,var(--ss-inset-right,0px))] z-40',
          // 56px standard Material/iOS FAB sizing with min touch area
          'w-14 h-14 min-w-[56px] min-h-[56px] rounded-full flex items-center justify-center shadow-lg select-none',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-base)]',
          // Variant tokens
          {
            'bg-[var(--accent)] text-[var(--accent-foreground)] hover:opacity-90':
              variant === 'primary',
            'bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] text-[var(--text-primary)] hover:bg-[color-mix(in_oklab,var(--text-primary)_10%,transparent)]':
              variant === 'secondary',
            'bg-accent text-accent-foreground hover:bg-accent/80':
              variant === 'accent',
          },
          className
        )}
        {...props}
      >
        <span className="inline-flex items-center justify-center [&>svg]:w-6 [&>svg]:h-6 [&>svg]:stroke-[1.5]">
          {icon || children || <Plus />}
        </span>
      </motion.button>
    );
  }
);

FAB.displayName = 'FAB';
