/**
 * SpendSense v2 - SplitBadge Component
 * Linked badge component to show on expense rows and lending cards.
 * Liquid Glass styling with strict tokens, Phosphor icons, and font-tabular numbers.
 */

import React from 'react';
import { Users } from '@/ui/icons';
import { useSplit } from './useSplit';
import { formatINR } from '../../core/format';
import { cn } from '../../ui/utils';
import type { SplitMode } from './types';

export interface SplitBadgeProps extends React.HTMLAttributes<HTMLButtonElement | HTMLSpanElement> {
  expenseId?: string;
  lendingId?: string;
  /** Optional pre-computed participant count */
  participantCount?: number;
  /** Optional pre-computed total amount */
  total?: number;
  /** Optional split mode */
  mode?: SplitMode;
  /** Size variant */
  size?: 'sm' | 'md';
  /** Click handler to trigger split review or edit */
  onClick?: () => void;
  /** Custom label override */
  label?: string;
  /** Render only the icon (text stays in aria-label) */
  iconOnly?: boolean;
  /** Show total amount in badge */
  showTotal?: boolean;
}

export const SplitBadge: React.FC<SplitBadgeProps> = ({
  expenseId,
  lendingId,
  participantCount,
  total,
  mode,
  size = 'sm',
  onClick,
  label,
  showTotal = false,
  iconOnly = false,
  className,
  ...props
}) => {
  // If IDs are provided, reactively fetch split details
  const { splitDetails, isSplit, loading } = useSplit({
    expenseId,
    lendingId,
  });

  // If explicit props are provided, use them; otherwise fallback to reactive hook
  const effectiveIsSplit =
    participantCount !== undefined || total !== undefined ? true : isSplit;

  if (loading && !effectiveIsSplit) {
    return null;
  }

  if (!effectiveIsSplit && !loading) {
    return null;
  }

  const effectiveCount =
    participantCount ??
    (splitDetails ? splitDetails.shares.length : undefined);

  const effectiveTotal =
    total ?? (splitDetails ? splitDetails.total : undefined);

  // Build display label
  let displayText = label;
  if (!displayText) {
    if (showTotal && effectiveTotal !== undefined) {
      displayText = `Split (${formatINR(effectiveTotal, { compact: true })})`;
    } else if (effectiveCount !== undefined && effectiveCount > 0) {
      displayText = `Split • ${effectiveCount} ${effectiveCount === 1 ? 'person' : 'people'}`;
    } else {
      displayText = 'Split';
    }
  }

  const isInteractive = Boolean(onClick);
  const Component = isInteractive ? 'button' : 'span';

  return (
    <Component
      type={isInteractive ? 'button' : undefined}
      onClick={onClick}
      role={isInteractive ? 'button' : undefined}
      aria-label={`Split with friends: ${displayText}`}
      className={cn(
        'inline-flex items-center gap-1 font-medium rounded-full border border-transparent transition-all select-none',
        'bg-[var(--accent-subtle)] text-[var(--accent)] hover:opacity-90',
        {
          'px-2 py-0.5 type-caption leading-tight font-tabular': size === 'sm',
          '!px-1.5': iconOnly,
          'px-2.5 py-1 type-footnote leading-normal font-tabular': size === 'md',
        },
        // Ensure accessible 44px touch target if interactive
        isInteractive &&
          'min-h-[44px] px-3 cursor-pointer active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2',
        className
      )}
      {...(props as any)}
    >
      <Users size={size === 'sm' ? 12 : 14} weight="regular" className="shrink-0" aria-hidden="true" />
      {!iconOnly && <span className="truncate">{displayText}</span>}
    </Component>
  );
};
