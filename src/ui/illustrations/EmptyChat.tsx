import React from 'react';
import { ChatCircleDots } from '@/ui/icons';
import type { IllustrationProps } from './EmptyExpenses';

export const EmptyChat: React.FC<IllustrationProps> = ({
  size = 24,
  className = '',
  animate: _animate,
  ...props
}) => (
  <ChatCircleDots
    size={size}
    role="img"
    aria-label="No chat messages"
    className={`text-[var(--text-secondary)] ${className}`}
    {...(props as any)}
  />
);
