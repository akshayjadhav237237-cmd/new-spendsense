import React from 'react';

export interface LargeTitleHeaderProps {
  title: string;
  subtitle?: string;
  rightAction?: React.ReactNode;
  className?: string;
}

/**
 * Static, flat screen header (no scroll-linked collapse or layout listeners).
 */
export const LargeTitleHeader: React.FC<LargeTitleHeaderProps> = ({
  title,
  subtitle,
  rightAction,
  className = '',
}) => {
  return (
    <header
      className={`sticky top-0 z-20 w-full bg-[var(--bg-base)] border-b border-[var(--border-hairline)] pt-[calc(var(--ss-inset-top,0px)+0.75rem)] pb-3 ${className}`}
    >
      <div className="max-w-[430px] mx-auto px-4 flex items-center justify-between min-h-[44px]">
        <div className="min-w-0 flex-1">
          <h1 className="type-title text-[var(--text-primary)] truncate">
            {title}
          </h1>
          {subtitle && (
            <p className="type-footnote text-[var(--text-secondary)] truncate mt-0.5">
              {subtitle}
            </p>
          )}
        </div>
        {rightAction && <div className="flex items-center gap-2 shrink-0 ml-3">{rightAction}</div>}
      </div>
    </header>
  );
};
