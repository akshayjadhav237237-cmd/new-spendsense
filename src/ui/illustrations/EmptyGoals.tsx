import React from 'react';
import { Target } from '@/ui/icons';
import type { IllustrationProps } from './EmptyExpenses';

export const EmptyGoals: React.FC<IllustrationProps> = ({
  size = 24,
  className = '',
  animate: _animate,
  ...props
}) => (
  <Target
    size={size}
    role="img"
    aria-label="No goals set"
    className={`text-[var(--text-secondary)] ${className}`}
    {...(props as any)}
  />
);
