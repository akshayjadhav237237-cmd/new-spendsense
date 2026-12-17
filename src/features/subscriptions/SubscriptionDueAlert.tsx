/**
 * SpendSense v2 - SubscriptionDueAlert
 *
 * One quiet glass row on Home for bills due within 3 days. Tap to open subscriptions.
 */

import React, { useState } from 'react';
import { Calendar, X } from '@/ui/icons';
import { useSubscriptions } from './useSubscriptions';
import { formatINR } from '../../core/format/currency';
import { formatDueCountdown } from './intervalMatcher';
import { cn } from '../../ui/utils';

export interface SubscriptionDueAlertProps {
  onViewSubscriptions?: () => void;
  className?: string;
}

export const SubscriptionDueAlert: React.FC<SubscriptionDueAlertProps> = ({
  onViewSubscriptions,
  className,
}) => {
  const { upcomingSubscriptions, dueSoonCount } = useSubscriptions();
  const [isDismissed, setIsDismissed] = useState(false);

  if (dueSoonCount === 0 || isDismissed) {
    return null;
  }

  const primaryItem = upcomingSubscriptions[0];
  const countdownText = formatDueCountdown(primaryItem.next_due);
  const totalAmount = upcomingSubscriptions.reduce((sum, s) => sum + s.amount, 0);
  const title =
    dueSoonCount === 1 ? primaryItem.merchant : `${primaryItem.merchant} +${dueSoonCount - 1}`;

  return (
    <div
      role="alert"
      className={cn('glass flex items-center gap-1 rounded-[24px] pl-3 pr-1', className)}
    >
      <button
        type="button"
        onClick={onViewSubscriptions}
        aria-label="View subscriptions"
        className="flex min-h-[56px] min-w-0 flex-1 items-center gap-3 rounded-[20px] py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--semantic-warning-bg)] text-[var(--semantic-warning)]">
          <Calendar className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate type-subhead font-medium text-[var(--text-primary)]">{title}</span>
          <span className="block truncate type-caption text-[var(--text-tertiary)]">
            {countdownText} · <span className="font-tabular">{formatINR(totalAmount, { showDecimals: false })}</span>
          </span>
        </span>
      </button>
      <button
        type="button"
        onClick={() => setIsDismissed(true)}
        aria-label="Dismiss alert"
        className="flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full text-[var(--text-tertiary)] outline-none transition-colors hover:text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
};
