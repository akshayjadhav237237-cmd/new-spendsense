import React from 'react';
import { motion } from 'framer-motion';
import { cn } from './utils';
import { formatINR, getActiveCurrencySymbol } from '@/core/format/currency';
import { Money } from './Money';

export interface ProgressBarProps extends React.HTMLAttributes<HTMLDivElement> {
  value: number;
  max?: number;
  showValue?: boolean;
  valueFormat?: 'percentage' | 'currency' | 'fraction' | 'none';
  label?: string;
  variant?: 'primary' | 'income' | 'expense' | 'lend' | 'borrow';
  size?: 'sm' | 'md' | 'lg';
  animate?: boolean;
}

export const ProgressBar: React.FC<ProgressBarProps> = ({
  className,
  value,
  max = 100,
  showValue = false,
  valueFormat = 'percentage',
  label,
  variant = 'primary',
  size = 'md',
  animate = true,
  ...props
}) => {
  const safeMax = max > 0 ? max : 100;
  const clampedValue = Math.min(Math.max(value, 0), safeMax);
  const percentage = Math.round((clampedValue / safeMax) * 100);

  const formatText = () => {
    switch (valueFormat) {
      case 'percentage':
        return `${percentage}%`;
      case 'currency':
        return formatINR(clampedValue, { showDecimals: false });
      case 'fraction': {
        const locale = getActiveCurrencySymbol() === '₹' ? 'en-IN' : 'en-US';
        return `${clampedValue.toLocaleString(locale)} / ${safeMax.toLocaleString(locale)}`;
      }
      default:
        return '';
    }
  };

  const getVariantBarClass = () => {
    switch (variant) {
      case 'income':
        return 'bg-[var(--semantic-success)] text-white';
      case 'expense':
        return 'bg-[var(--semantic-expense)] text-white';
      case 'lend':
        return 'bg-[var(--accent)] text-[var(--accent-foreground)]';
      case 'borrow':
        return 'bg-[var(--semantic-warning)] text-white';
      case 'primary':
      default:
        return 'bg-[var(--accent)] text-[var(--accent-foreground)]';
    }
  };

  return (
    <div className={cn('w-full flex flex-col gap-1.5', className)} {...props}>
      {(label || showValue) && (
        <div className="flex items-center justify-between type-caption !font-medium text-[var(--text-secondary)] select-none">
          {label && <span className="truncate">{label}</span>}
          {showValue && (
            <span className="font-semibold text-[var(--text-primary)] ml-auto">
              {valueFormat === 'currency' ? <Money formatted={formatText()} /> : formatText()}
            </span>
          )}
        </div>
      )}

      <div
        role="progressbar"
        aria-valuenow={clampedValue}
        aria-valuemin={0}
        aria-valuemax={safeMax}
        aria-label={label || 'Progress'}
        className={cn(
          'w-full bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] rounded-full overflow-hidden relative shadow-inner',
          {
            'h-1.5': size === 'sm',
            'h-2.5': size === 'md',
            'h-4': size === 'lg',
          }
        )}
      >
        {animate ? (
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${percentage}%` }}
            transition={{ type: 'spring', damping: 20, stiffness: 100 }}
            className={cn('h-full rounded-full transition-colors', getVariantBarClass())}
          />
        ) : (
          <div
            style={{ width: `${percentage}%` }}
            className={cn('h-full rounded-full transition-all duration-300', getVariantBarClass())}
          />
        )}
      </div>
    </div>
  );
};
