/**
 * SpendSense v2 - Subscription Interval Matcher & Amount Proximity
 */

import type { SubscriptionInterval, IntervalMatchResult } from './types';

export const INTERVAL_CONFIG: Record<
  SubscriptionInterval,
  { baseDays: number; tolerance: number; minDays: number; maxDays: number }
> = {
  weekly: {
    baseDays: 7,
    tolerance: 2,
    minDays: 5,
    maxDays: 9,
  },
  monthly: {
    baseDays: 30,
    tolerance: 3,
    minDays: 27,
    maxDays: 33,
  },
  quarterly: {
    baseDays: 90,
    tolerance: 5,
    minDays: 85,
    maxDays: 95,
  },
  yearly: {
    baseDays: 365,
    tolerance: 5,
    minDays: 360,
    maxDays: 370,
  },
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Checks if two amounts are near-equal within a percentage threshold (default ±5%).
 */
export function isNearEqualAmount(
  amount1: number,
  amount2: number,
  tolerancePercent: number = 0.05
): boolean {
  if (amount1 === amount2) return true;
  const max = Math.max(amount1, amount2);
  if (max === 0) return true;
  const diff = Math.abs(amount1 - amount2);
  return diff / max <= tolerancePercent;
}

/**
 * Classifies an individual duration (in days) into a supported interval.
 */
export function classifySingleInterval(days: number): SubscriptionInterval | null {
  for (const [interval, config] of Object.entries(INTERVAL_CONFIG) as [
    SubscriptionInterval,
    typeof INTERVAL_CONFIG[SubscriptionInterval],
  ][]) {
    if (days >= config.minDays && days <= config.maxDays) {
      return interval;
    }
  }
  return null;
}

/**
 * Evaluates whether a sequence of sorted timestamps matches a regular repeating interval.
 * Returns match details with confidence score.
 */
export function matchIntervalSequence(timestamps: number[]): IntervalMatchResult {
  const result: IntervalMatchResult = {
    matched: false,
    interval: 'monthly',
    intervalDays: 30,
    toleranceDays: 3,
    meanIntervalDays: 0,
    confidence: 0,
  };

  if (timestamps.length < 2) {
    return result;
  }

  // Ensure timestamps are sorted ascending
  const sorted = [...timestamps].sort((a, b) => a - b);

  // Compute intervals between consecutive transactions in fractional days
  const intervals: number[] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const diffDays = (sorted[i + 1] - sorted[i]) / MS_PER_DAY;
    intervals.push(diffDays);
  }

  // Calculate mean interval
  const totalDays = intervals.reduce((acc, val) => acc + val, 0);
  const meanDays = totalDays / intervals.length;
  result.meanIntervalDays = Math.round(meanDays * 10) / 10;

  // Check which frequency bucket best fits
  for (const [intervalKey, config] of Object.entries(INTERVAL_CONFIG) as [
    SubscriptionInterval,
    typeof INTERVAL_CONFIG[SubscriptionInterval],
  ][]) {
    // Check if mean matches interval tolerance
    const meanMatches = meanDays >= config.minDays && meanDays <= config.maxDays;

    // Check individual intervals
    const matchCount = intervals.filter(
      (d) => d >= config.minDays && d <= config.maxDays
    ).length;
    const matchRatio = matchCount / intervals.length;

    if (meanMatches && matchRatio >= 0.6) {
      // High confidence if most intervals match
      let confidence = 0.7 + matchRatio * 0.2;
      // Bonus confidence for 3+ occurrences
      if (timestamps.length >= 3) confidence += 0.05;
      if (timestamps.length >= 4) confidence += 0.05;

      return {
        matched: true,
        interval: intervalKey,
        intervalDays: config.baseDays,
        toleranceDays: config.tolerance,
        meanIntervalDays: result.meanIntervalDays,
        confidence: Math.min(0.99, Math.round(confidence * 100) / 100),
      };
    }
  }

  return result;
}

/**
 * Calculates the next due timestamp for a subscription given its last transaction date and interval.
 * If the computed date has long passed (over 7 days ago), iteratively advances it to the next upcoming cycle.
 */
export function calculateNextDue(
  lastDate: number,
  intervalDays: number,
  referenceNow: number = Date.now()
): number {
  const stepMs = intervalDays * MS_PER_DAY;
  let nextDue = lastDate + stepMs;

  // If the next due date is already more than 7 days in the past, advance to next cycle
  while (nextDue < referenceNow - 7 * MS_PER_DAY) {
    nextDue += stepMs;
  }

  return nextDue;
}

/**
 * Returns human-readable relative due text ("Due today", "Due in 3 days", "Overdue by 2 days").
 */
export function formatDueCountdown(nextDueTimestamp: number, now: number = Date.now()): string {
  const diffMs = nextDueTimestamp - now;
  const diffDays = Math.round(diffMs / MS_PER_DAY);

  if (diffDays === 0) return 'Due today';
  if (diffDays === 1) return 'Due tomorrow';
  if (diffDays === -1) return 'Overdue by 1 day';
  if (diffDays < -1) return `Overdue by ${Math.abs(diffDays)} days`;
  return `Due in ${diffDays} days`;
}
