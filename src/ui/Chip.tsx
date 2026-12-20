import React from 'react';
import { X } from '@/ui/icons';
import { cn } from './utils';

export interface ChipProps extends React.HTMLAttributes<HTMLDivElement> {
  selected?: boolean;
  onSelect?: () => void;
  onRemove?: () => void;
  icon?: React.ReactNode;
  variant?: 'default' | 'primary' | 'outline' | 'accent';
  disabled?: boolean;
  label?: string;
  removeAriaLabel?: string;
}

export const Chip: React.FC<ChipProps> = ({
  className,
  selected = false,
  onSelect,
  onRemove,
  icon,
  variant = 'default',
  disabled = false,
  label,
  children,
  removeAriaLabel = 'Remove',
  ...props
}) => {
  const isInteractive = !!onSelect && !disabled;

  const surface = cn(
    'inline-flex items-center min-h-[44px] rounded-full type-footnote font-medium transition-all select-none border whitespace-nowrap',
    disabled && 'opacity-50 pointer-events-none cursor-not-allowed',
    selected
      ? 'bg-[var(--accent)] text-[var(--accent-foreground)] border-transparent shadow-sm'
      : variant === 'outline'
      ? 'bg-transparent text-[var(--text-primary)] border-[var(--border-hairline)] hover:bg-[rgba(0,0,0,0.04)] dark:hover:bg-[rgba(255,255,255,0.04)]'
      : 'bg-[var(--bg-glass)] text-[var(--text-primary)] border-[var(--glass-border)] hover:bg-[var(--bg-glass-elevated)]'
  );

  const content = (
    <>
      {icon && (
        <span className="inline-flex items-center justify-center shrink-0 [&>svg]:w-3.5 [&>svg]:h-3.5">{icon}</span>
      )}
      <span className="truncate">{children || label}</span>
    </>
  );

  // No remove button: the chip itself is the one control (a button when selectable).
  if (!onRemove) {
    if (onSelect) {
      return (
        <button
          type="button"
          onClick={isInteractive ? onSelect : undefined}
          disabled={disabled}
          aria-pressed={selected}
          className={cn(
            surface,
            'gap-1.5 px-3 py-1.5 cursor-pointer active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-base)]',
            className
          )}
          {...(props as React.ButtonHTMLAttributes<HTMLButtonElement>)}
        >
          {content}
        </button>
      );
    }
    return (
      <div className={cn(surface, 'gap-1.5 px-3 py-1.5', className)} {...props}>
        {content}
      </div>
    );
  }

  // With a remove button: label and remove are sibling controls, never nested.
  return (
    <div className={cn(surface, 'pl-3', className)} {...props}>
      {onSelect ? (
        <button
          type="button"
          onClick={isInteractive ? onSelect : undefined}
          disabled={disabled}
          aria-pressed={selected}
          className="inline-flex items-center gap-1.5 min-h-[44px] min-w-0 pr-1 cursor-pointer active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-full"
        >
          {content}
        </button>
      ) : (
        <span className="inline-flex items-center gap-1.5 min-w-0 pr-1">{content}</span>
      )}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (!disabled) onRemove();
        }}
        disabled={disabled}
        aria-label={removeAriaLabel}
        className="min-w-[44px] min-h-[44px] rounded-full inline-flex items-center justify-center hover:bg-[rgba(0,0,0,0.1)] dark:hover:bg-[rgba(255,255,255,0.15)] text-current transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer"
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
};
