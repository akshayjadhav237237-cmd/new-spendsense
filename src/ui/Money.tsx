import React, { useCallback, useEffect, useRef, useState } from 'react';
import { usePrivacy } from '@/core/privacy';
import { formatINR } from '@/core/format/currency';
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
  /** Custom screen reader label */
  ariaLabel?: string;
}

/**
 * Shared money display component wired to PrivacyProvider ("Hide amounts").
 * When hidden, blurs inside a rounded overflow-hidden inline container and
 * supports tap/Enter/Space to peek locally for 2 seconds without triggering row clicks.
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
}) => {
  const { isAmountsHidden, isPeeking: isGlobalPeeking } = usePrivacy();
  const [isLocalPeeking, setIsLocalPeeking] = useState(false);
  const peekTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const displayValue =
    formatted !== undefined
      ? formatted
      : formatter
      ? formatter(amount ?? 0)
      : formatINR(amount ?? 0, { showDecimals, compact });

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
  const radiusClass = displayValue.length <= 6 ? 'rounded-full' : 'rounded-[8px]';

  if (!isBlurred) {
    return (
      <span
        className={cn('inline-flex items-baseline font-tabular', className)}
        style={style}
        aria-label={ariaLabel}
      >
        {prefix}
        {displayValue}
        {suffix}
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
        'inline-block overflow-hidden align-baseline px-1 -mx-1 select-none cursor-pointer bg-[color-mix(in_oklab,currentColor_8%,transparent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] active:scale-[0.98] transition-transform',
        radiusClass,
        className
      )}
      style={style}
    >
      <span className="inline-flex items-baseline font-tabular blur-[7px] hover:blur-[4px] transition-[filter] duration-150 pointer-events-none">
        {prefix}
        {displayValue}
        {suffix}
      </span>
    </span>
  );
};
