import React from 'react';
import { HandCoins } from '@/ui/icons';
import type { IllustrationProps } from './EmptyExpenses';

export const EmptyLendings: React.FC<IllustrationProps> = ({
  size = 24,
  className = '',
  animate: _animate,
  ...props
}) => (
  <HandCoins
    size={size}
    role="img"
    aria-label="No active lendings or debts"
    className={`text-[var(--text-secondary)] ${className}`}
    {...(props as any)}
  />
);
