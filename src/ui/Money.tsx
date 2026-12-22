import React, { useCallback, useEffect, useRef, useState } from 'react';
import { usePrivacy } from '@/core/privacy';
import { formatINR, getActiveCurrencySymbol } from '@/core/format/currency';
import { hapticImpact } from '@/core/haptics';
import { cn } from './utils';

export interface MoneyProps {
  /** Numerical value to format when `formatted` is not provided */
  amount?: number;
  /** Pre-formatted monetary string (e.g. "₹1,200") */
  formatted?: string;
  /** Custom formatter for numerical amount */
  formatter?: (val: number) => string;
  /** Show decimals when using default formatINR (default: false) */
  showDecimals?: boolean;
  /** Use compact suffixes (K/L/Cr or K/M/B) when using default formatINR */
  compact?: boolean;
  /** Optional prefix (e.g. "-" or "+") */
  prefix?: React.ReactNode;
  /** Optional suffix */
  suffix?: React.ReactNode;
  /** Additional classes applied to the wrapper */
  className?: string;
  /** Inline style applied to the wrapper */
  style?: React.CSSProperties;
  /** Screen reader label. Never put the amount in it: it is read out while amounts are hidden. */
  ariaLabel?: string;
  /** No tap-to-peek while hidden. For amounts inside a button, where a second button can't go. */
  noPeek?: boolean;
}

/**
 * Shared money display component wired to PrivacyProvider ("Hide amounts").
 * When hidden, shows the currency symbol and dots in the same text style (no blur
 * filter: it smeared into grey blobs on Android and cost GPU time) and supports
 * tap/Enter/Space to peek locally for 2 seconds without triggering row clicks.
 */
export const Money: React.FC<MoneyProps> = ({
  amount,
  formatted,
  formatter,
  showDecimals = false,
  compact = false,
  prefix,
  suffix,
  className,
  style,
  ariaLabel,
  noPeek = false,
}) => {
  const { isAmountsHidden, isPeeking: isGlobalPeeking } = usePrivacy();
  const [isLocalPeeking, setIsLocalPeeking] = useState(false);
  const peekTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const displayValue =
    formatted !== undefined
      ? formatted
      : formatter
      ? formatter(amount ?? 0)
      : compact
      ? // Keep up to two decimals: 1.25 crore must not read as "1Cr".
        formatINR(amount ?? 0, { compact })
      : formatINR(amount ?? 0, { showDecimals });

  useEffect(() => {
    if (!isAmountsHidden && isLocalPeeking) {
      setIsLocalPeeking(false);
    }
  }, [isAmountsHidden, isLocalPeeking]);

  useEffect(() => {
    return () => {
      if (peekTimerRef.current) clearTimeout(peekTimerRef.current);
    };
  }, []);

  const triggerPeek = useCallback(
    (e?: React.MouseEvent | React.KeyboardEvent) => {
      if (!isAmountsHidden) return;
      if (e) e.stopPropagation();
      try {
        hapticImpact('light');
      } catch {
        // Ignore in headless tests
      }
      setIsLocalPeeking(true);
      if (peekTimerRef.current) clearTimeout(peekTimerRef.current);
      peekTimerRef.current = setTimeout(() => {
        setIsLocalPeeking(false);
        peekTimerRef.current = null;
      }, 2000);
    },
    [isAmountsHidden]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (isAmountsHidden && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        triggerPeek(e);
      }
    },
    [isAmountsHidden, triggerPeek]
  );

  const isBlurred = isAmountsHidden && !isLocalPeeking && !isGlobalPeeking;

  if (!isBlurred) {
    return (
      <span
        className={cn('font-tabular', className)}
        style={style}
        aria-label={ariaLabel}
      >
        {prefix}
        {displayValue}
        {suffix}
      </span>
    );
  }

  const dots = (
    <span aria-hidden="true" className="pointer-events-none whitespace-nowrap">
      {getActiveCurrencySymbol()}
      <span className="tracking-[0.08em]">{'\u2022\u2022\u2022\u2022'}</span>
    </span>
  );

  if (noPeek) {
    return (
      <span className={cn('font-tabular', className)} style={style}>
        {dots}
        <span className="sr-only">Amount hidden</span>
      </span>
    );
  }

  return (
    <span
      role="button"
      tabIndex={0}
      onClick={triggerPeek}
      onKeyDown={handleKeyDown}
      title="Tap to reveal amount for 2s"
      aria-label={ariaLabel || 'Amount hidden. Tap to reveal for 2 seconds.'}
      className={cn(
        // The invisible ::before makes the short dots a comfortable tap target.
        "relative before:absolute before:-inset-x-1.5 before:-inset-y-3.5 before:content-['']",
        'font-tabular select-none cursor-pointer rounded-[6px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:opacity-70 transition-opacity',
        className
      )}
      style={style}
    >
      {dots}
    </span>
  );
};
