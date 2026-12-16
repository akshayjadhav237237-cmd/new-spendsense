/**
 * SpendSense v2.2.0 - Weekly Recap Modal Sheet
 * Visual recap summary sheet with HTML5 Canvas export & native/web sharing.
 * Calm neutral Apple iOS 26 style with tabular figures, Phosphor icons, and refined typography.
 */

import React, { useState, useCallback, useEffect } from 'react';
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
import { formatINR } from '../../core/format/currency';
import { renderRecapToCanvas, shareRecapImage } from './canvasShare';
import { cn } from '../../ui/utils';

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

      // Render high-res canvas in light Apple iOS style
      const canvas = renderRecapToCanvas(recap, safeToSpend);

      // Share via Capacitor / Web Share / Download fallback
      const result = await shareRecapImage(canvas, recap);

      if (result.success) {
        if (result.method === 'download') {
          setShareFeedback('Recap image saved to downloads!');
        } else {
          setShareFeedback('Shared successfully!');
        }
      } else if (result.error && result.error !== 'Share cancelled') {
        setShareFeedback('Sharing unavailable. Image downloaded.');
      }
    } catch (err) {
      console.error('[WeeklyRecapModal] Share failed:', err);
      setShareFeedback('Unable to share recap');
    } finally {
      setIsSharing(false);
      setTimeout(() => setShareFeedback(null), 3500);
    }
  }, [recap, safeToSpend]);

  if (!isOpen) return null;

  const isDown = recap.direction === 'down';
  const isUp = recap.direction === 'up';

  // Calculate highest daily amount for proportional bar heights
  const maxDaySpend = Math.max(...recap.dailyBreakdown.map((d) => d.amount), 1);

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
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
          className="relative w-full max-w-[440px] max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden text-[var(--text-primary)]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="weekly-recap-title"
        >
          {/* Header Bar */}
          <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-[var(--border-subtle)]">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] flex items-center justify-center">
                <ChartBar size={20} />
              </div>
              <div>
                <h2 id="weekly-recap-title" className="text-base font-bold leading-tight">
                  Weekly Recap
                </h2>
                <p className="text-[12px] text-[var(--text-muted)] font-medium">
                  {recap.dateRangeFormatted}
                </p>
              </div>
            </div>

            {/* Close Button (44px target) */}
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] active:scale-95 transition-all"
              aria-label="Close Weekly Recap"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Scrollable Content Body */}
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
            {/* 1. Hero Metric Card */}
            <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3">
              <span className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                Total Spent This Week
              </span>

              <div className="flex items-baseline justify-between gap-2">
                <span className="text-3xl font-extrabold font-mono tracking-tight text-[var(--text-primary)] tabular-nums">
                  {formatINR(recap.thisWeekTotal, { showDecimals: false })}
                </span>

                {/* % Change Pill */}
                <div
                  className={cn(
                    'inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold border',
                    isDown
                      ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20'
                      : isUp
                      ? 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20'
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

              <div className="text-xs text-[var(--text-muted)]">
                Last week total was{' '}
                <span className="font-mono text-[var(--text-secondary)] tabular-nums">
                  {formatINR(recap.lastWeekTotal, { showDecimals: false })}
                </span>
                {recap.changeAmount !== 0 && (
                  <span>
                    {' '}
                    ({isDown ? 'saved ' : 'spent '}
                    <span className="tabular-nums">
                      {formatINR(Math.abs(recap.changeAmount), { showDecimals: false })}
                    </span>{' '}
                    {isDown ? 'more' : 'extra'})
                  </span>
                )}
              </div>
            </div>

            {/* 2. 7-Day Spending Breakdown Chart */}
            <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--text-secondary)]">
                  Daily Spending Pattern
                </span>
                <span className="text-[12px] text-[var(--text-muted)]">
                  Best Day: <strong className="text-[var(--text-primary)] font-semibold">{recap.bestDay.dayName}</strong>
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
                      <span className="shrink-0 text-[12px] leading-tight font-mono text-[var(--text-muted)] max-w-full tabular-nums">
                        {item.amount > 0 ? (
                          formatINR(item.amount, { compact: true, showDecimals: false })
                        ) : (
                          <span className="text-[var(--text-primary)] font-semibold tabular-nums">₹0</span>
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
                              : 'bg-[var(--text-muted)]/35 hover:bg-[var(--text-primary)]'
                          )}
                        />
                      </div>

                      {/* Day Label */}
                      <span
                        className={cn(
                          'shrink-0 text-[12px] font-medium leading-none mt-0.5',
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
              <div className="p-3.5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-col justify-between">
                <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)] mb-1">
                  <Stack className="w-3.5 h-3.5" />
                  <span>Top Category</span>
                </div>
                <div className="my-1">
                  <div className="text-sm font-bold text-[var(--text-primary)] truncate">
                    {recap.topCategory?.name || 'None'}
                  </div>
                  <div className="text-xs font-mono font-medium text-[var(--text-secondary)] tabular-nums">
                    {formatINR(recap.topCategory?.amount || 0, { showDecimals: false })}
                  </div>
                </div>
                <div className="text-[12px] text-[var(--text-muted)]">
                  {recap.topCategory ? `${recap.topCategory.percentage}% of weekly spend` : 'No spend'}
                </div>
              </div>

              {/* Best Day Card */}
              <div className="p-3.5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-col justify-between">
                <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] mb-1">
                  <CalendarBlank className="w-3.5 h-3.5" />
                  <span>Best Day</span>
                </div>
                <div className="my-1">
                  <div className="text-sm font-bold text-[var(--text-primary)] truncate">
                    {recap.bestDay.dayName}
                  </div>
                  <div className="text-xs font-mono font-medium text-[var(--text-secondary)] tabular-nums">
                    {formatINR(recap.bestDay.amount, { showDecimals: false })}
                  </div>
                </div>
                <div className="text-[12px] text-[var(--text-muted)] font-medium">
                  {recap.bestDay.isZeroSpend ? 'Zero-spend day' : 'Lowest spending day'}
                </div>
              </div>

              {/* Streak Card */}
              <div className="p-3.5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-col justify-between">
                <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] mb-1">
                  <Flame className="w-3.5 h-3.5" />
                  <span>Logging Streak</span>
                </div>
                <div className="my-1">
                  <div className="text-sm font-bold text-[var(--text-primary)] tabular-nums">
                    {recap.streakCount} {recap.streakCount === 1 ? 'Day' : 'Days'}
                  </div>
                  <div className="text-xs text-[var(--text-muted)]">
                    {recap.totalTransactionsThisWeek} entries this week
                  </div>
                </div>
                <div className="text-[12px] text-[var(--text-muted)]">
                  {recap.streakCount > 0 ? 'Active streak' : 'Start logging'}
                </div>
              </div>
            </div>

            {/* 4. Safe-to-Spend Context Footnote */}
            {safeToSpend && (
              <div className="flex items-center justify-between p-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs">
                <div className="flex items-center gap-2">
                  <CalendarBlank className="w-4 h-4 text-[var(--text-secondary)]" />
                  <span className="text-[var(--text-secondary)] font-medium">
                    Safe allowance today:
                  </span>
                </div>
                <span className="font-mono font-bold text-[var(--text-primary)] tabular-nums">
                  {formatINR(safeToSpend.safeToSpendToday, { showDecimals: false })}
                  <span className="text-[12px] text-[var(--text-muted)] font-normal tabular-nums">
                    {' '}({safeToSpend.daysRemainingInMonth}d left)
                  </span>
                </span>
              </div>
            )}
          </div>

          {/* Action Footer Bar (44px min touch targets) */}
          <div className="p-4 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] space-y-2">
            {shareFeedback && (
              <motion.div
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                className="text-xs text-center font-medium text-[var(--text-primary)] py-1"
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
                className="flex-1 min-h-[44px] flex items-center justify-center gap-2 px-4 rounded-xl bg-[var(--primary)] text-[var(--primary-foreground)] font-semibold text-xs active:scale-[0.98] transition-all disabled:opacity-50 select-none shadow-sm"
                aria-label="Share Weekly Recap as Image"
              >
                {isSharing ? (
                  <>
                    <CircleNotch className="w-4 h-4 animate-spin" />
                    <span>Generating Image...</span>
                  </>
                ) : (
                  <>
                    <ShareNetwork className="w-4 h-4" />
                    <span>Share Recap Graphic</span>
                  </>
                )}
              </button>

              {/* Dismiss Button */}
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] min-w-[72px] flex items-center justify-center px-4 rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] active:scale-[0.98] transition-all select-none"
              >
                Done
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
