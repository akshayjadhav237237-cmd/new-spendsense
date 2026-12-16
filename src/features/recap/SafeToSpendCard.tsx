/**
 * SpendSense v2.2.0 - Safe-to-Spend Home Card
 * Calm neutral Apple iOS 26 Liquid Glass card displaying today's safe allowance, remaining month days,
 * and status indicators (Comfortable / Tight / Exceeded) with tabular numbers and Phosphor icons.
 *
 * Complies with:
 * - Liquid Glass look with Light and Dark mode
 * - Tokens only (CSS variables)
 * - Phosphor icons only
 * - 7-step typography scale + .font-tabular
 */

import React from 'react';
import {
  CheckCircle,
  WarningCircle,
  Warning,
  Calendar,
  ChartBar,
  CaretRight,
  TrendDown,
  Coins,
} from '@/ui/icons';
import type { SafeToSpendResult } from './types';
import { formatINR } from '../../core/format/currency';
import { cn } from '../../ui/utils';

export interface SafeToSpendCardProps {
  safeToSpend: SafeToSpendResult;
  onOpenRecap?: () => void;
  className?: string;
}

export const SafeToSpendCard: React.FC<SafeToSpendCardProps> = ({
  safeToSpend,
  onOpenRecap,
  className,
}) => {
  const {
    safeToSpendToday,
    daysRemainingInMonth,
    status,
    statusLabel,
    isBudgetSet,
    remainingBudget,
    pendingRecurringDueThisMonth,
    averageDailySpendGuideline,
  } = safeToSpend;

  const statusConfig = {
    comfortable: {
      badgeBg: 'bg-[var(--semantic-success-subtle)]',
      badgeBorder: 'border-[var(--semantic-success)]',
      badgeText: 'text-[var(--semantic-success)]',
      heroColor: 'text-[var(--text-primary)]',
      icon: CheckCircle,
      headline: 'On track',
    },
    tight: {
      badgeBg: 'bg-[var(--semantic-warning-subtle)]',
      badgeBorder: 'border-[var(--semantic-warning)]',
      badgeText: 'text-[var(--semantic-warning)]',
      heroColor: 'text-[var(--text-primary)]',
      icon: WarningCircle,
      headline: 'Pacing high',
    },
    exceeded: {
      badgeBg: 'bg-[var(--semantic-expense-subtle)]',
      badgeBorder: 'border-[var(--semantic-expense)]',
      badgeText: 'text-[var(--semantic-expense)]',
      heroColor: 'text-[var(--semantic-expense)]',
      icon: Warning,
      headline: 'Limit reached',
    },
  }[status];

  const StatusIcon = statusConfig.icon;

  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-3xl glass-card p-4 sm:p-5 transition-colors',
        className
      )}
    >
      {/* Top Bar: Title & Status Badge */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-1.5 type-caption uppercase tracking-wider text-[var(--text-secondary)] min-w-0">
          <Coins className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
          <span>Safe to Spend Today</span>
        </div>

        {/* Status Pill Badge */}
        <div
          className={cn(
            'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full type-caption font-semibold border shrink-0',
            statusConfig.badgeBg,
            statusConfig.badgeBorder,
            statusConfig.badgeText
          )}
        >
          <StatusIcon className="w-3.5 h-3.5" weight={status === 'comfortable' ? 'fill' : 'regular'} />
          <span>{statusLabel}</span>
        </div>
      </div>

      {/* Main Safe Allowance Hero Metric */}
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 mb-3 min-w-0">
        <span
          className={cn(
            'type-large-title font-tabular break-words',
            status === 'exceeded' ? 'text-[var(--semantic-expense)]' : 'text-[var(--text-primary)]'
          )}
        >
          {formatINR(safeToSpendToday, { showDecimals: false })}
        </span>
        <span className="type-caption text-[var(--text-secondary)] shrink-0">/ today</span>
      </div>

      {/* Secondary Context Row */}
      <div className="flex flex-wrap items-center justify-between gap-y-1.5 py-1.5 type-caption text-[var(--text-secondary)]">
        {/* Days Remaining in Month */}
        <div className="flex items-center gap-1.5 font-medium">
          <Calendar className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
          <span>
            {daysRemainingInMonth} {daysRemainingInMonth === 1 ? 'day left' : 'days left'}
          </span>
        </div>

        {/* Budget breakdown or historical guideline note */}
        {isBudgetSet ? (
          <div className="flex items-center gap-1 font-tabular text-[var(--text-secondary)]">
            <span>Rem: {formatINR(Math.max(0, remainingBudget), { showDecimals: false })}</span>
            {pendingRecurringDueThisMonth > 0 && (
              <span className="text-[var(--semantic-warning)] font-tabular" title="Upcoming bills">
                (-{formatINR(pendingRecurringDueThisMonth, { showDecimals: false })})
              </span>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-1 font-tabular text-[var(--text-secondary)]">
            <TrendDown className="w-3 h-3 text-[var(--text-secondary)]" />
            <span>
              ~{formatINR(averageDailySpendGuideline || 0, { showDecimals: false })}/d avg
            </span>
          </div>
        )}
      </div>

      {/* Optional Weekly Recap Shortcut Trigger */}
      {onOpenRecap && (
        <button
          type="button"
          onClick={onOpenRecap}
          className="mt-2 w-full min-h-[44px] min-w-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[var(--bg-glass-elevated)] hover:bg-[var(--accent-subtle)] border border-[var(--border-hairline)] active:scale-[0.99] transition-all type-caption font-medium text-[var(--text-primary)] select-none"
        >
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-lg bg-[var(--accent-subtle)] text-[var(--accent)] flex items-center justify-center">
              <ChartBar size={20} />
            </div>
            <span>Weekly Recap</span>
          </div>
          <div className="flex items-center gap-1 text-[var(--text-secondary)]">
            <span className="type-caption">Insights</span>
            <CaretRight size={20} />
          </div>
          <span className="sr-only"> — View weekly recap breakdown</span>
        </button>
      )}
    </div>
  );
};
