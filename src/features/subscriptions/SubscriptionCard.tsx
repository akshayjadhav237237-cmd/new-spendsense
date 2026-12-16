/**
 * SpendSense v2 - SubscriptionCard Component
 * 
 * Displays an active, paused, or detected subscription with:
 * - Merchant name and amount
 * - Interval frequency badge
 * - Next due date countdown badge ("Due in 4 days")
 * - Action buttons with accessible touch targets
 * - Liquid Glass look with design tokens and Phosphor icons
 */

import React from 'react';
import {
  ArrowsClockwise,
  Calendar,
  Repeat,
  Pause,
  Play,
  Check,
  X,
  Clock,
} from '@/ui/icons';
import { formatINR } from '../../core/format/currency';
import { formatDueCountdown } from './intervalMatcher';
import { Pill } from '../../ui/Pill';
import { cn } from '../../ui/utils';
import type { Subscription, DetectedCandidate, SubscriptionItem } from './types';

export interface SubscriptionCardProps {
  item: Subscription | DetectedCandidate | SubscriptionItem;
  onConvert?: (item: any) => void;
  onDismiss?: (item: any) => void;
  onPause?: (id: string) => void;
  onResume?: (id: string) => void;
  className?: string;
  isProcessing?: boolean;
}

export const SubscriptionCard: React.FC<SubscriptionCardProps> = ({
  item,
  onConvert,
  onDismiss,
  onPause,
  onResume,
  className,
  isProcessing = false,
}) => {
  const isCandidate = 'isNewCandidate' in item ? item.isNewCandidate : 'isCandidate' in item ? item.isCandidate : false;
  const status = 'status' in item ? item.status : isCandidate ? 'candidate' : 'active';
  const intervalDays = 'intervalDays' in item ? item.intervalDays : item.interval_days || 30;
  const nextDue = 'nextDue' in item ? item.nextDue : item.next_due || Date.now();
  const occurrences = 'occurrences' in item ? item.occurrences : undefined;
  const confidence = 'confidence' in item ? item.confidence : undefined;

  // Interval display label
  const intervalLabel = (() => {
    if (intervalDays <= 9) return 'Weekly';
    if (intervalDays >= 25 && intervalDays <= 35) return 'Monthly';
    if (intervalDays >= 85 && intervalDays <= 95) return 'Quarterly';
    if (intervalDays >= 350) return 'Yearly';
    return `Every ${intervalDays}d`;
  })();

  // Countdown text
  const countdownText = formatDueCountdown(nextDue);
  const isOverdue = countdownText.startsWith('Overdue');
  const isDueToday = countdownText === 'Due today' || countdownText === 'Due tomorrow';

  const countdownVariant = isOverdue
    ? 'overdue'
    : isDueToday
    ? 'warning'
    : 'neutral';

  return (
    <div
      className={cn(
        'group relative rounded-2xl border p-4 transition-all duration-200',
        'bg-[var(--bg-glass)] text-[var(--text-primary)] border-[var(--border-hairline)] shadow-xs',
        isCandidate && 'border-[var(--accent)] bg-[var(--accent-subtle)]',
        status === 'paused' && 'opacity-70 bg-[var(--bg-glass)]/40',
        className
      )}
    >
      {/* Top Header: Merchant, Status Pill, Amount */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="type-body font-semibold tracking-tight truncate text-[var(--text-primary)]">
              {item.merchant}
            </h3>

            {isCandidate ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full type-caption font-medium bg-[var(--accent-subtle)] text-[var(--accent)] border border-[var(--accent)]">
                <Repeat size={20} />
                Detected {occurrences ? `(${occurrences}x)` : ''}
              </span>
            ) : status === 'paused' ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full type-caption font-medium bg-[var(--bg-glass-elevated)] text-[var(--text-secondary)] border border-[var(--border-hairline)]">
                <Pause className="w-3 h-3" />
                Paused
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full type-caption font-medium bg-[var(--semantic-success-subtle)] text-[var(--semantic-success)] border border-[var(--semantic-success)]">
                <ArrowsClockwise className="w-3 h-3" />
                Active
              </span>
            )}
          </div>

          {/* Subtext: Interval & Confidence */}
          <div className="mt-1 flex items-center gap-2 type-caption text-[var(--text-secondary)] flex-wrap">
            <span className="inline-flex items-center gap-1 font-medium">
              <Calendar className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
              {intervalLabel}
            </span>
            {confidence !== undefined && (
              <>
                <span>•</span>
                <span>{Math.round(confidence * 100)}% match</span>
              </>
            )}
          </div>
        </div>

        {/* Amount display */}
        <div className="text-right shrink-0">
          <div className="type-title font-bold text-[var(--text-primary)] font-tabular">
            {formatINR(item.amount, { showDecimals: false })}
          </div>
          <div className="type-caption text-[var(--text-secondary)]">
            /{intervalLabel.toLowerCase()}
          </div>
        </div>
      </div>

      {/* Due Date Countdown Row */}
      <div className="mt-3 flex items-center justify-between border-t border-[var(--border-hairline)] pt-2.5">
        <div className="flex items-center gap-1.5 type-caption">
          <Clock className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
          <span className="text-[var(--text-secondary)]">Next payment:</span>
        </div>
        <Pill
          variant={countdownVariant}
          size="sm"
          dot
          className={cn(
            'font-medium type-caption',
            isOverdue && 'animate-pulse font-semibold'
          )}
        >
          {countdownText}
        </Pill>
      </div>

      {/* Actions Toolbar */}
      <div className="mt-3 flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
        {isCandidate ? (
          <>
            <button
              type="button"
              onClick={() => onDismiss?.(item)}
              disabled={isProcessing}
              className={cn(
                'inline-flex items-center justify-center gap-1.5 px-3 py-1.5 type-caption font-medium rounded-xl',
                'min-h-[38px] cursor-pointer transition-colors',
                'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-glass-elevated)]'
              )}
              aria-label={`Dismiss ${item.merchant}`}
            >
              <X className="w-3.5 h-3.5" />
              <span>Dismiss</span>
            </button>

            <button
              type="button"
              onClick={() => onConvert?.(item)}
              disabled={isProcessing}
              className={cn(
                'inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 type-caption font-medium rounded-xl',
                'min-h-[38px] cursor-pointer transition-all shadow-xs',
                'bg-[var(--accent)] text-[var(--accent-foreground)] hover:bg-[var(--accent)]/90'
              )}
              aria-label={`Convert ${item.merchant}`}
            >
              <Check className="w-3.5 h-3.5" weight="bold" />
              <span>Convert</span>
            </button>
          </>
        ) : status === 'paused' ? (
          <>
            <button
              type="button"
              onClick={() => onDismiss?.(item)}
              disabled={isProcessing}
              className={cn(
                'inline-flex items-center justify-center gap-1.5 px-3 py-1.5 type-caption font-medium rounded-xl',
                'min-h-[38px] cursor-pointer transition-colors',
                'text-[var(--text-secondary)] hover:text-[var(--semantic-expense)] hover:bg-[var(--semantic-expense-subtle)]'
              )}
              aria-label={`Dismiss ${item.merchant}`}
            >
              <X className="w-3.5 h-3.5" />
              <span>Dismiss</span>
            </button>

            <button
              type="button"
              onClick={() => onResume?.(item.id)}
              disabled={isProcessing}
              className={cn(
                'inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 type-caption font-medium rounded-xl',
                'min-h-[38px] cursor-pointer transition-colors',
                'bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-glass)] border border-[var(--border-hairline)]'
              )}
              aria-label={`Resume ${item.merchant}`}
            >
              <Play className="w-3.5 h-3.5" />
              <span>Resume</span>
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => onDismiss?.(item)}
              disabled={isProcessing}
              className={cn(
                'inline-flex items-center justify-center gap-1.5 px-3 py-1.5 type-caption font-medium rounded-xl',
                'min-h-[38px] cursor-pointer transition-colors',
                'text-[var(--text-secondary)] hover:text-[var(--semantic-expense)] hover:bg-[var(--semantic-expense-subtle)]'
              )}
              aria-label={`Dismiss ${item.merchant}`}
            >
              <X className="w-3.5 h-3.5" />
              <span>Dismiss</span>
            </button>

            <button
              type="button"
              onClick={() => onPause?.(item.id)}
              disabled={isProcessing}
              className={cn(
                'inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 type-caption font-medium rounded-xl',
                'min-h-[38px] cursor-pointer transition-colors',
                'bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-glass)] border border-[var(--border-hairline)]'
              )}
              aria-label={`Pause ${item.merchant}`}
            >
              <Pause className="w-3.5 h-3.5" />
              <span>Pause</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
};
