import React from 'react';
import { cn } from './utils';

export type PillVariant =
  | 'paid'
  | 'pending'
  | 'overdue'
  | 'income'
  | 'expense'
  | 'lend'
  | 'borrow'
  | 'neutral'
  | 'success'
  | 'danger'
  | 'warning';

export interface PillProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: PillVariant;
  size?: 'sm' | 'md';
  dot?: boolean;
  icon?: React.ReactNode;
}

export const Pill: React.FC<PillProps> = ({
  className,
  variant = 'neutral',
  size = 'sm',
  dot = false,
  icon,
  children,
  ...props
}) => {
  const getVariantStyles = (v: PillVariant) => {
    switch (v) {
      case 'paid':
      case 'income':
      case 'success':
        return {
          container:
            'bg-[var(--semantic-success-subtle)] text-[var(--semantic-success)] border-[var(--border-hairline)]',
          dot: 'bg-[var(--semantic-success)]',
        };
      case 'overdue':
      case 'expense':
      case 'danger':
        return {
          container:
            'bg-[var(--semantic-expense-subtle)] text-[var(--semantic-expense)] border-[var(--border-hairline)]',
          dot: 'bg-[var(--semantic-expense)]',
        };
      case 'lend':
        return {
          container:
            'bg-[var(--accent-subtle)] text-[var(--accent)] border-[var(--border-hairline)]',
          dot: 'bg-[var(--accent)]',
        };
      case 'pending':
      case 'borrow':
      case 'warning':
        return {
          container:
            'bg-[var(--semantic-warning-subtle)] text-[var(--semantic-warning)] border-[var(--border-hairline)]',
          dot: 'bg-[var(--semantic-warning)]',
        };
      case 'neutral':
      default:
        return {
          container:
            'bg-[var(--bg-glass-elevated)] text-[var(--text-secondary)] border-[var(--border-hairline)]',
          dot: 'bg-[var(--text-tertiary)]',
        };
    }
  };

  const { container, dot: dotColor } = getVariantStyles(variant);

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 font-medium rounded-full border tracking-wide select-none transition-colors',
        {
          'px-2 py-0.5 text-[12px] leading-tight': size === 'sm',
          'px-2.5 py-1 text-xs leading-normal': size === 'md',
        },
        container,
        className
      )}
      {...props}
    >
      {dot && <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', dotColor)} aria-hidden="true" />}
      {icon && (
        <span className="inline-flex shrink-0 items-center justify-center">
          {icon}
        </span>
      )}
      <span>{children}</span>
    </span>
  );
};
