import React from 'react';
import { CircleNotch } from '@/ui/icons';
import { cn } from './utils';

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  'aria-label': string; // Accessible aria-label is strictly required
  variant?: 'primary' | 'secondary' | 'ghost' | 'outline' | 'danger' | 'destructive';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
}

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  (
    {
      className,
      variant = 'ghost',
      size = 'md',
      isLoading = false,
      disabled,
      children,
      'aria-label': ariaLabel,
      ...props
    },
    ref
  ) => {
    const isDestructive = variant === 'danger' || variant === 'destructive';

    return (
      <button
        ref={ref}
        aria-label={ariaLabel}
        disabled={disabled || isLoading}
        className={cn(
          'inline-flex items-center justify-center rounded-[12px] transition-all select-none cursor-pointer',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2',
          'disabled:pointer-events-none disabled:opacity-50 active:scale-95',
          {
            'bg-[var(--accent)] text-[var(--accent-foreground)] hover:opacity-95 shadow-sm':
              variant === 'primary',
            'bg-[var(--color-surface-subtle,rgba(0,0,0,0.05))] dark:bg-[rgba(255,255,255,0.08)] text-[var(--text-primary)] hover:bg-[rgba(0,0,0,0.08)] dark:hover:bg-[rgba(255,255,255,0.12)]':
              variant === 'secondary',
            'border border-[var(--border-hairline)] bg-transparent text-[var(--text-primary)] hover:bg-[rgba(0,0,0,0.04)] dark:hover:bg-[rgba(255,255,255,0.04)]':
              variant === 'outline',
            'text-[var(--text-primary)] hover:bg-[rgba(0,0,0,0.04)] dark:hover:bg-[rgba(255,255,255,0.04)]':
              variant === 'ghost',
            'bg-[var(--semantic-expense)] text-[var(--semantic-expense-foreground)] hover:opacity-95 shadow-sm focus-visible:ring-[var(--semantic-expense)]':
              isDestructive,
          },
          {
            'w-11 h-11 min-w-[44px] min-h-[44px] p-2 text-sm': size === 'sm',
            'w-11 h-11 min-w-[44px] min-h-[44px] p-2.5 text-base': size === 'md',
            'w-12 h-12 min-w-[48px] min-h-[48px] p-3 text-lg': size === 'lg',
          },
          className
        )}
        {...props}
      >
        {isLoading ? (
          <CircleNotch className="w-5 h-5 animate-spin text-current" aria-hidden="true" />
        ) : (
          <span className="inline-flex items-center justify-center [&>svg]:w-5 [&>svg]:h-5 [&>svg]:stroke-[1.5]">
            {children}
          </span>
        )}
      </button>
    );
  }
);

IconButton.displayName = 'IconButton';
