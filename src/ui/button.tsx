import React from 'react';
import { CircleNotch } from '@/ui/icons';
import { cn } from './utils';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline' | 'destructive';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  fullWidth?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = 'primary',
      size = 'md',
      isLoading = false,
      leftIcon,
      rightIcon,
      fullWidth = false,
      disabled,
      children,
      ...props
    },
    ref
  ) => {
    const isDestructive = variant === 'danger' || variant === 'destructive';

    return (
      <button
        ref={ref}
        disabled={disabled || isLoading}
        className={cn(
          'inline-flex items-center justify-center font-medium transition-all select-none rounded-[16px] cursor-pointer',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2',
          'disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98] motion-reduce:transform-none motion-reduce:transition-none',
          {
            'bg-[var(--accent)] text-[var(--accent-foreground)] hover:opacity-95 shadow-[0_6px_18px_-6px_var(--accent-glow)]':
              variant === 'primary',
            'bg-[var(--bg-glass-elevated)] border border-[var(--glass-border)] text-[var(--text-primary)] hover:bg-[var(--bg-glass-strong)]':
              variant === 'secondary',
            'border border-[var(--border-hairline)] bg-transparent text-[var(--text-primary)] hover:bg-[rgba(0,0,0,0.04)] dark:hover:bg-[rgba(255,255,255,0.04)]':
              variant === 'outline',
            'text-[var(--text-primary)] hover:bg-[rgba(0,0,0,0.04)] dark:hover:bg-[rgba(255,255,255,0.04)]':
              variant === 'ghost',
            'bg-[var(--semantic-expense)] text-[var(--semantic-expense-foreground)] hover:opacity-95 shadow-sm focus-visible:ring-[var(--semantic-expense)]':
              isDestructive,
          },
          {
            'h-11 min-h-[44px] min-w-[44px] px-3.5 type-footnote gap-1.5': size === 'sm',
            'h-11 min-h-[44px] px-4 type-subhead gap-2': size === 'md',
            'h-12 min-h-[48px] px-6 type-headline gap-2.5': size === 'lg',
          },
          fullWidth && 'w-full',
          className
        )}
        {...props}
      >
        {isLoading ? (
          <>
            <CircleNotch size={16} className="animate-spin text-current shrink-0" aria-hidden="true" />
            <span>{children}</span>
          </>
        ) : (
          <>
            {leftIcon && <span className="inline-flex shrink-0 items-center justify-center">{leftIcon}</span>}
            {children && <span>{children}</span>}
            {rightIcon && <span className="inline-flex shrink-0 items-center justify-center">{rightIcon}</span>}
          </>
        )}
      </button>
    );
  }
);

Button.displayName = 'Button';
