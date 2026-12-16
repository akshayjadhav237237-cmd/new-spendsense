import React from 'react';
import { Repeat } from '@/ui/icons';
import type { IllustrationProps } from './EmptyExpenses';

export const EmptySubscriptions: React.FC<IllustrationProps> = ({
  size = 24,
  className = '',
  animate: _animate,
  ...props
}) => (
  <Repeat
    size={size}
    role="img"
    aria-label="No recurring subscriptions"
    className={`text-[var(--text-secondary)] ${className}`}
    {...(props as any)}
  />
);
