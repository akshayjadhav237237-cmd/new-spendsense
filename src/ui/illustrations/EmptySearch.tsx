import React from 'react';
import { MagnifyingGlass } from '@/ui/icons';
import type { IllustrationProps } from './EmptyExpenses';

export const EmptySearch: React.FC<IllustrationProps> = ({
  size = 24,
  className = '',
  animate: _animate,
  ...props
}) => (
  <MagnifyingGlass
    size={size}
    role="img"
    aria-label="No search results found"
    className={`text-[var(--text-secondary)] ${className}`}
    {...(props as any)}
  />
);
