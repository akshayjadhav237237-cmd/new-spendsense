import React from 'react';
import { Scan } from '@/ui/icons';
import type { IllustrationProps } from './EmptyExpenses';

export const EmptyReceipts: React.FC<IllustrationProps> = ({
  size = 24,
  className = '',
  animate: _animate,
  ...props
}) => (
  <Scan
    size={size}
    role="img"
    aria-label="No receipts scanned"
    className={`text-[var(--text-secondary)] ${className}`}
    {...(props as any)}
  />
);
