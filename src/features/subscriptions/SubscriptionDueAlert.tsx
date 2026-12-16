/**
 * SpendSense v2 - SubscriptionDueAlert Component
 * 
 * Home banner / alert component displaying subscriptions due in the next 3 days.
 * Includes quick action to view/manage subscriptions.
 *
 * Complies with:
 * - Liquid Glass look with Light and Dark mode
 * - Tokens only (CSS variables)
 * - Phosphor icons only
 * - 7-step typography scale + .font-tabular
 */

import React, { useState } from 'react';
import { Calendar, ArrowRight, X } from '@/ui/icons';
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

  // If no subscriptions due in <= 3 days or manually dismissed for session, don't show banner
  if (dueSoonCount === 0 || isDismissed) {
    return null;
  }

  // Primary item to highlight
  const primaryItem = upcomingSubscriptions[0];
  const countdownText = formatDueCountdown(primaryItem.next_due);
  const totalAmount = upcomingSubscriptions.reduce((sum, s) => sum + s.amount, 0);

  return (
    <div
      role="alert"
      className={cn(
        'relative overflow-hidden rounded-2xl border p-4 transition-all duration-200',
        'bg-[var(--semantic-warning-subtle)] border-[var(--semantic-warning)] text-[var(--text-primary)] shadow-xs',
        className
      )}
    >
      <div className="flex items-start gap-3.5">
        {/* Alert Icon */}
        <div className="p-2 rounded-xl bg-[var(--bg-glass-elevated)] text-[var(--semantic-warning)] shrink-0 mt-0.5 border border-[var(--border-hairline)]">
          <Calendar className="w-5 h-5" />
        </div>

        {/* Content */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="type-caption font-bold uppercase tracking-wider text-[var(--semantic-warning)]">
              Upcoming Bill
            </span>
            <span className="type-caption text-[var(--text-secondary)]">•</span>
            <span className="type-caption font-semibold text-[var(--text-primary)]">
              {countdownText}
            </span>
          </div>

          <p className="mt-1 type-body font-medium text-[var(--text-primary)]">
            {dueSoonCount === 1 ? (
              <>
                <span className="font-bold">{primaryItem.merchant}</span> (
                <span className="font-tabular">{formatINR(primaryItem.amount, { showDecimals: false })}</span>)
              </>
            ) : (
              <>
                <span className="font-bold">{primaryItem.merchant}</span> and{' '}
                {dueSoonCount - 1} more (<span className="font-tabular">{formatINR(totalAmount, { showDecimals: false })}</span>)
              </>
            )}
          </p>

          {/* Action Row */}
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={onViewSubscriptions}
              className={cn(
                'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl type-caption font-semibold',
                'min-h-[44px] min-w-[44px] cursor-pointer transition-all',
                'bg-[var(--accent)] text-[var(--accent-foreground)] hover:bg-[var(--accent)]/90'
              )}
            >
              <span>View Subscriptions</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setIsDismissed(true)}
              className={cn(
                'inline-flex items-center justify-center p-2.5 rounded-xl type-caption font-medium',
                'min-h-[44px] min-w-[44px] w-11 h-11 cursor-pointer transition-colors text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-glass-elevated)]'
              )}
              aria-label="Dismiss alert"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
