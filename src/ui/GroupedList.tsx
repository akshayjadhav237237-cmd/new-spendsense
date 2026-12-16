import React from 'react';
import { CaretRight } from '@/ui/icons';

export interface GroupedListProps {
  title?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  footer?: string;
}

export const GroupedList: React.FC<GroupedListProps> = ({
  title,
  action,
  children,
  className = '',
  footer,
}) => (
  <div className={`space-y-2 ${className}`}>
    {(title || action) && (
      <div className="flex items-center justify-between px-3">
        {title && (
          <h2 className="type-caption font-semibold tracking-wider uppercase text-[var(--text-tertiary)] select-none">
            {title}
          </h2>
        )}
        {action}
      </div>
    )}
    <div className="glass-card rounded-[24px] overflow-hidden divide-y divide-[var(--border-hairline)]">
      {children}
    </div>
    {footer && (
      <p className="type-footnote text-[var(--text-tertiary)] px-3 pt-1 select-none">
        {footer}
      </p>
    )}
  </div>
);

export interface GroupedRowProps {
  icon?: React.ReactNode;
  iconBg?: string;
  title: string;
  subtitle?: string;
  rightElement?: React.ReactNode;
  onClick?: () => void;
  clickable?: boolean;
  className?: string;
}

export const GroupedRow: React.FC<GroupedRowProps> = ({
  icon,
  iconBg = 'bg-[var(--accent-subtle)] text-[var(--accent)] border-[var(--border-hairline)]',
  title,
  subtitle,
  rightElement,
  onClick,
  clickable = false,
  className = '',
}) => {
  const isInteractive = clickable || Boolean(onClick);

  return (
    <div
      role={isInteractive ? 'button' : undefined}
      tabIndex={isInteractive ? 0 : undefined}
      onClick={onClick}
      onKeyDown={
        isInteractive
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick?.();
              }
            }
          : undefined
      }
      className={`px-4 min-h-[52px] flex items-center justify-between gap-3 transition-colors select-none ${
        isInteractive
          ? 'hover:bg-[rgba(0,0,0,0.02)] dark:hover:bg-[rgba(255,255,255,0.03)] active:bg-[rgba(0,0,0,0.04)] dark:active:bg-[rgba(255,255,255,0.06)] cursor-pointer focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:outline-none'
          : ''
      } ${className}`}
    >
      <div className="flex items-start gap-3 flex-1 min-w-0 py-2">
        {icon && (
          <div
            className={`w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0 border border-[var(--border-hairline)] ${iconBg}`}
          >
            {icon}
          </div>
        )}
        <div className="flex-1 min-w-0">
          <div className="type-subhead font-medium text-[var(--text-primary)] break-words leading-snug">{title}</div>
          {subtitle && (
            <div className="type-footnote text-[var(--text-secondary)] break-words leading-snug mt-0.5">{subtitle}</div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0 max-w-[48%] min-w-0">
        {rightElement}
        {isInteractive && (
          <CaretRight className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" weight="bold" />
        )}
      </div>
    </div>
  );
};

// Aliases for compatibility
export const IOSGroupedSection = GroupedList;
export const IOSGroupedRow = GroupedRow;
