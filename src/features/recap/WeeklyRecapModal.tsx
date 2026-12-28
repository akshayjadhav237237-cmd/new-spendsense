/**
 * SpendSense v2.2.0 - Weekly Recap Modal Sheet
 * Visual recap summary sheet with HTML5 Canvas export & native/web sharing.
 * Calm neutral Apple iOS 26 style with tabular figures, Phosphor icons, and refined typography.
 */

import React, { useState, useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  ShareNetwork,
  TrendDown,
  TrendUp,
  Minus,
  ChartBar,
  Flame,
  Stack,
  CalendarBlank,
  CircleNotch,
} from '@/ui/icons';
import type { WeeklyRecapResult, SafeToSpendResult } from './types';
import { formatFit, getActiveCurrencySymbol } from '../../core/format/currency';
import { Money } from '../../ui/Money';
import { renderRecapToCanvas, shareRecapImage } from './canvasShare';
import { cn } from '../../ui/utils';
import { logError } from '@/core/logging';
import { useTheme } from '@/theme/useTheme';

export interface WeeklyRecapModalProps {
  isOpen: boolean;
  onClose: () => void;
  recap: WeeklyRecapResult;
  safeToSpend?: SafeToSpendResult;
}

export const WeeklyRecapModal: React.FC<WeeklyRecapModalProps> = ({
  isOpen,
  onClose,
  recap,
  safeToSpend,
}) => {
  const { theme } = useTheme();
  const [isSharing, setIsSharing] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const handleShare = useCallback(async () => {
    try {
      setIsSharing(true);
      setShareFeedback(null);

      const appearance = theme.resolvedMode;
      // Render high-res canvas matching the app's current appearance
      const canvas = renderRecapToCanvas(recap, safeToSpend, undefined, appearance);

      // Share via Capacitor / Web Share / Download fallback
      const result = await shareRecapImage(canvas, recap, undefined, appearance);

      if (result.success) {
        if (result.method === 'download') {
          setShareFeedback('Saved to Downloads');
        } else if (result.method === 'saved') {
          setShareFeedback('Saved to Documents');
        } else {
          setShareFeedback('Shared');
        }
      } else if (result.error && result.error !== 'Share cancelled') {
        setShareFeedback("Couldn't share recap");
      }
    } catch (err) {
      void logError('APP', err, { where: 'WeeklyRecapModal.WeeklyRecapModal' });
      setShareFeedback("Couldn't share recap");
    } finally {
      setIsSharing(false);
      setTimeout(() => setShareFeedback(null), 3500);
    }
  }, [recap, safeToSpend, theme.resolvedMode]);

  if (!isOpen) return null;

  const isDown = recap.direction === 'down';
  const isUp = recap.direction === 'up';

  // Calculate highest daily amount for proportional bar heights
  const maxDaySpend = Math.max(...recap.dailyBreakdown.map((d) => d.amount), 1);

  return createPortal(
    <AnimatePresence>
      <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-0 sm:p-4">
        {/* Backdrop */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 bg-black/60"
          aria-hidden="true"
        />

        {/* Modal Container */}
        <motion.div
          initial={{ y: '100%', opacity: 0.5 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: '100%', opacity: 0 }}
          transition={{ type: 'spring', damping: 25, stiffness: 220 }}
          className="relative w-full max-w-[440px] max-h-[92vh] flex flex-col rounded-t-[32px] sm:rounded-[32px] glass-strong bg-[var(--bg-sheet)] overflow-hidden text-[var(--text-primary)]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="weekly-recap-title"
        >
          {/* Header Bar */}
          <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-[var(--border-subtle)]">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-[16px] bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] flex items-center justify-center">
                <ChartBar size={20} />
              </div>
              <div>
                <h2 id="weekly-recap-title" className="type-body !font-bold leading-tight">
                  Weekly recap
                </h2>
                <p className="type-caption text-[var(--text-muted)] !font-medium">
                  {recap.dateRangeFormatted}
                </p>
              </div>
            </div>

            {/* Close Button (44px target) */}
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] active:scale-95 transition-all"
              aria-label="Close weekly recap"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Scrollable Content Body */}
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
            {/* 1. Hero Metric Card */}
            <div className="p-4 rounded-[24px] glass-flat space-y-3">
              <span className="type-caption !font-semibold text-[var(--text-muted)]">
                Spent this week
              </span>

              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="min-w-0 type-large-title font-tabular text-[var(--text-primary)]">
                  <Money amount={recap.thisWeekTotal} formatter={formatFit} />
                </span>

                {/* % Change Pill */}
                <div
                  className={cn(
                    'inline-flex items-center gap-1 px-2.5 py-1 rounded-full type-caption !font-semibold border whitespace-nowrap shrink-0',
                    isDown
                      ? 'bg-[var(--semantic-success-subtle)] text-[var(--semantic-success-fg)] border-[var(--semantic-success-border)]'
                      : isUp
                      ? 'bg-[var(--semantic-expense-subtle)] text-[var(--semantic-expense-fg)] border-[var(--semantic-expense-border)]'
                      : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                  )}
                >
                  {isDown ? (
                    <TrendDown className="w-3.5 h-3.5" />
                  ) : isUp ? (
                    <TrendUp className="w-3.5 h-3.5" />
                  ) : (
                    <Minus className="w-3.5 h-3.5" />
                  )}
                  <span className="tabular-nums">
                    {Math.abs(recap.percentageChange)}% vs last week
                  </span>
                </div>
              </div>

              <div className="type-caption text-[var(--text-muted)]">
                Last week total was{' '}
                <span className="font-tabular text-[var(--text-secondary)] tabular-nums">
                  <Money amount={recap.lastWeekTotal} />
                </span>
                {recap.changeAmount !== 0 && (
                  <span>
                    {' '}
                    ({isDown ? 'saved ' : 'spent '}
                    <span className="tabular-nums">
                      <Money amount={Math.abs(recap.changeAmount)} />
                    </span>{' '}
                    {isDown ? 'more' : 'extra'})
                  </span>
                )}
              </div>
            </div>

            {/* 2. 7-Day Spending Breakdown Chart */}
            <div className="p-4 rounded-[24px] glass-flat space-y-3">
              <div className="flex items-center justify-between type-caption">
                <span className="font-semibold text-[var(--text-secondary)]">
                  By day
                </span>
                <span className="type-caption text-[var(--text-muted)]">
                  Best day: <strong className="text-[var(--text-primary)] font-semibold">{recap.bestDay.dayName}</strong>
                </span>
              </div>

              {/* Bar Columns Container */}
              <div className="flex items-end justify-between gap-1.5 h-36 pt-3 pb-1">
                {recap.dailyBreakdown.map((item) => {
                  const heightPercent = Math.max(8, Math.round((item.amount / maxDaySpend) * 100));

                  return (
                    <div
                      key={item.date}
                      className="flex-1 flex flex-col items-center justify-end h-full gap-1 min-w-0"
                    >
                      {/* Bar Value Tooltip / Label */}
                      <span className="shrink-0 type-caption leading-tight font-tabular text-[var(--text-muted)] max-w-full tabular-nums whitespace-nowrap">
                        {item.amount > 0 ? (
                          <Money amount={item.amount} compact />
                        ) : (
                          <span className="text-[var(--text-primary)] font-semibold tabular-nums">
                            <Money formatted={`${getActiveCurrencySymbol()}0`} />
                          </span>
                        )}
                      </span>

                      {/* Bar Pillar */}
                      <div className="w-full max-w-[28px] flex-1 min-h-[24px] flex items-end">
                        <motion.div
                          initial={{ height: 0 }}
                          animate={{ height: `${heightPercent}%` }}
                          transition={{ duration: 0.35, delay: 0.05 }}
                          className={cn(
                            'w-full rounded-t-md transition-colors',
                            item.isBestDay && item.isZeroSpend
                              ? 'bg-[var(--text-primary)]'
                              : item.isBestDay
                              ? 'bg-[var(--text-primary)]'
                              : item.amount === 0
                              ? 'bg-[var(--border-subtle)]'
                              : 'bg-[color-mix(in_srgb,var(--text-muted)_35%,transparent)]'
                          )}
                        />
                      </div>

                      {/* Day Label */}
                      <span
                        className={cn(
                          'shrink-0 type-caption !font-medium leading-none mt-0.5',
                          item.isBestDay
                            ? 'text-[var(--text-primary)] font-bold'
                            : item.isToday
                            ? 'text-[var(--text-primary)] font-semibold'
                            : 'text-[var(--text-muted)]'
                        )}
                      >
                        {item.shortDay}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 3. Key Highlights Grid (Top Category, Best Day, Streak) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {/* Top Category Card */}
              <div className="p-3.5 rounded-[24px] glass-flat flex flex-col justify-between">
                <div className="flex items-center gap-1.5 type-caption text-[var(--text-muted)] mb-1">
                  <Stack className="w-3.5 h-3.5" />
                  <span>Top category</span>
                </div>
                <div className="my-1">
                  <div className="type-footnote !font-bold text-[var(--text-primary)] truncate">
                    {recap.topCategory?.name || 'None'}
                  </div>
                  <div className="type-caption font-tabular !font-medium text-[var(--text-secondary)] tabular-nums">
                    <Money amount={recap.topCategory?.amount || 0} />
                  </div>
                </div>
                <div className="type-caption text-[var(--text-muted)]">
                  {recap.topCategory ? `${recap.topCategory.percentage}% of weekly spend` : 'No spend'}
                </div>
              </div>

              {/* Best Day Card */}
              <div className="p-3.5 rounded-[24px] glass-flat flex flex-col justify-between">
                <div className="flex items-center gap-1.5 type-caption text-[var(--text-secondary)] mb-1">
                  <CalendarBlank className="w-3.5 h-3.5" />
                  <span>Best day</span>
                </div>
                <div className="my-1">
                  <div className="type-footnote !font-bold text-[var(--text-primary)] truncate">
                    {recap.bestDay.dayName}
                  </div>
                  <div className="type-caption font-tabular !font-medium text-[var(--text-secondary)] tabular-nums">
                    <Money amount={recap.bestDay.amount} />
                  </div>
                </div>
                <div className="type-caption text-[var(--text-muted)] !font-medium">
                  {recap.bestDay.isZeroSpend ? 'Zero-spend day' : 'Lowest spending day'}
                </div>
              </div>

              {/* Streak Card */}
              <div className="p-3.5 rounded-[24px] glass-flat flex flex-col justify-between">
                <div className="flex items-center gap-1.5 type-caption text-[var(--text-secondary)] mb-1">
                  <Flame className="w-3.5 h-3.5" />
                  <span>Streak</span>
                </div>
                <div className="my-1">
                  <div className="type-footnote !font-bold text-[var(--text-primary)] tabular-nums">
                    {recap.streakCount} {recap.streakCount === 1 ? 'Day' : 'Days'}
                  </div>
                  <div className="type-caption text-[var(--text-muted)]">
                    {recap.totalTransactionsThisWeek} entries this week
                  </div>
                </div>
                <div className="type-caption text-[var(--text-muted)]">
                  {recap.streakCount > 0 ? 'Active streak' : 'Start logging'}
                </div>
              </div>
            </div>

            {/* 4. Safe-to-Spend Context Footnote */}
            {safeToSpend && (
              <div className="flex flex-wrap items-center justify-between gap-1 p-3 rounded-[16px] glass-flat type-caption">
                <div className="flex items-center gap-2">
                  <CalendarBlank className="w-4 h-4 text-[var(--text-secondary)]" />
                  <span className="text-[var(--text-secondary)] font-medium">
                    Okay to spend today:
                  </span>
                </div>
                <span className="font-tabular font-bold text-[var(--text-primary)] tabular-nums">
                  <Money amount={safeToSpend.safeToSpendToday} />
                  <span className="type-caption text-[var(--text-muted)] font-normal tabular-nums">
                    {' '}({safeToSpend.daysRemainingInMonth}d left)
                  </span>
                </span>
              </div>
            )}
          </div>

          {/* Action Footer Bar (44px min touch targets) */}
          <div className="p-4 space-y-2">
            {shareFeedback && (
              <motion.div
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                className="type-caption text-center !font-medium text-[var(--text-primary)] py-1"
              >
                {shareFeedback}
              </motion.div>
            )}

            <div className="flex items-center gap-2">
              {/* Share Recap Action Button */}
              <button
                type="button"
                disabled={isSharing}
                onClick={handleShare}
                className="flex-1 min-h-[44px] flex items-center justify-center gap-2 px-4 rounded-[16px] bg-[var(--accent)] text-[var(--accent-foreground)] !font-semibold type-caption active:scale-[0.98] transition-all disabled:opacity-50 select-none shadow-sm"
                aria-label="Share recap as image"
              >
                {isSharing ? (
                  <>
                    <CircleNotch className="w-4 h-4 animate-spin" />
                    <span>Making image...</span>
                  </>
                ) : (
                  <>
                    <ShareNetwork className="w-4 h-4" />
                    <span>Share</span>
                  </>
                )}
              </button>

              {/* Dismiss Button */}
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] min-w-[72px] flex items-center justify-center px-4 rounded-[16px] bg-[var(--bg-surface)] hover:bg-[var(--accent-subtle)] border border-[var(--border-subtle)] type-caption !font-semibold text-[var(--text-secondary)] active:scale-[0.98] transition-all select-none"
              >
                Done
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>,
    document.body
  );
};
