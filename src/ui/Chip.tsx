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

  return (
    <div
      role={onSelect ? 'button' : undefined}
      tabIndex={isInteractive ? 0 : undefined}
      aria-pressed={onSelect ? selected : undefined}
      aria-disabled={disabled}
      onClick={isInteractive ? onSelect : undefined}
      onKeyDown={
        isInteractive
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelect();
              }
            }
          : undefined
      }
      className={cn(
        'inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[44px] rounded-full type-footnote font-medium transition-all select-none border',
        isInteractive &&
          'cursor-pointer active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2',
        disabled && 'opacity-50 pointer-events-none cursor-not-allowed',
        selected
          ? 'bg-[var(--accent)] text-[var(--accent-foreground)] border-transparent shadow-sm'
          : variant === 'outline'
          ? 'bg-transparent text-[var(--text-primary)] border-[var(--border-hairline)] hover:bg-[rgba(0,0,0,0.04)] dark:hover:bg-[rgba(255,255,255,0.04)]'
          : 'bg-[var(--color-surface-subtle,rgba(0,0,0,0.05))] dark:bg-[rgba(255,255,255,0.08)] text-[var(--text-primary)] border-[var(--border-hairline)] hover:bg-[rgba(0,0,0,0.08)] dark:hover:bg-[rgba(255,255,255,0.12)]',
        className
      )}
      {...props}
    >
      {icon && (
        <span className="inline-flex items-center justify-center shrink-0 [&>svg]:w-3.5 [&>svg]:h-3.5">
          {icon}
        </span>
      )}
      <span className="truncate">{children || label}</span>
      {onRemove && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (!disabled) onRemove();
          }}
          disabled={disabled}
          aria-label={removeAriaLabel}
          className="ml-1 -mr-1 w-6 h-6 min-w-[24px] min-h-[24px] rounded-full inline-flex items-center justify-center hover:bg-[rgba(0,0,0,0.1)] dark:hover:bg-[rgba(255,255,255,0.15)] text-current transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer"
        >
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
};
