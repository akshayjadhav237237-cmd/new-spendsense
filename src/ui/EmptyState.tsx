import React from 'react';
import { Button, ButtonProps } from './button';
import { cn } from './utils';

export interface EmptyStateProps extends React.HTMLAttributes<HTMLDivElement> {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: {
    label: string;
    onClick: () => void;
    variant?: ButtonProps['variant'];
    icon?: React.ReactNode;
    isLoading?: boolean;
  };
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  className,
  icon,
  title,
  description,
  action,
  children,
  ...props
}) => {
  return (
    <div
      className={cn(
        'w-full flex flex-col items-center justify-center text-center p-8 rounded-[24px]',
        'glass-card border border-[var(--border-hairline)]',
        className
      )}
      {...props}
    >
      {icon && (
        <div className="w-12 h-12 rounded-[16px] bg-[rgba(0,0,0,0.03)] dark:bg-[rgba(255,255,255,0.06)] border border-[var(--border-hairline)] flex items-center justify-center text-[var(--text-tertiary)] mb-3 select-none [&>svg]:w-6 [&>svg]:h-6">
          {icon}
        </div>
      )}

      <h3 className="type-subhead font-semibold text-[var(--text-primary)]">
        {title || 'No records found'}
      </h3>

      {description && (
        <p className="mt-1 type-footnote text-[var(--text-secondary)] max-w-[260px] leading-relaxed">
          {description}
        </p>
      )}

      {action && (
        <div className="mt-4">
          <Button
            size="md"
            variant={action.variant || 'primary'}
            onClick={action.onClick}
            isLoading={action.isLoading}
            leftIcon={action.icon}
          >
            {action.label || 'Add Entry'}
          </Button>
        </div>
      )}

      {children}
    </div>
  );
};
