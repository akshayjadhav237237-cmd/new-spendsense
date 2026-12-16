import React from 'react';
import { Receipt } from '@/ui/icons';

export interface IllustrationProps extends React.SVGProps<SVGSVGElement> {
  size?: number | string;
  className?: string;
  animate?: boolean;
}

export const EmptyExpenses: React.FC<IllustrationProps> = ({
  size = 24,
  className = '',
  animate: _animate,
  ...props
}) => (
  <Receipt
    size={size}
    role="img"
    aria-label="No expenses recorded"
    className={`text-[var(--text-secondary)] ${className}`}
    {...(props as any)}
  />
);
