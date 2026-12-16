import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useSettings } from '../../core/data/useSettings';
import { formatINR } from '../../core/format/currency';
import { hapticImpact } from '../../core/haptics';
import { useCountUp } from './useCountUp';
import { cn } from '../../ui/utils';

export interface PrivacyAmountProps {
  /** Numerical value to format and optionally count up */
  amount?: number;
  /** Or pre-formatted monetary string */
  formatted?: string;
  /** Custom formatter for numerical amount. Defaults to formatINR(amount, { showDecimals: false }) */
  formatter?: (val: number) => string;
  /** Whether to animate count-up on initial screen mount */
  countUp?: boolean;
  /** Duration for count-up animation in ms. Defaults to 600ms */
  countUpDuration?: number;
  /** Prefix node (e.g. "-" or "+") */
  prefix?: React.ReactNode;
  /** Suffix node */
  suffix?: React.ReactNode;
  /** Custom CSS classes */
  className?: string;
  /** Custom inline style */
  style?: React.CSSProperties;
  /** Screen reader label */
  ariaLabel?: string;
}

/**
 * SpendSense v2 - PrivacyAmount Component
 *
 * Wraps displayed monetary values with privacy hide-amounts support:
 * - Automatically blurs text when `hide_amounts` is active in user settings
 * - Tap-and-hold (or click/press) reveals the value for 2 seconds with haptic feedback
 * - Supports smooth count-up animation on initial mount
 * - Full WCAG AA contrast, keyboard accessibility (Enter/Space), and screen reader support
 */
export const PrivacyAmount: React.FC<PrivacyAmountProps> = ({
  amount,
  formatted,
  formatter,
  countUp = false,
  countUpDuration = 600,
  prefix,
  suffix,
  className,
  style,
  ariaLabel,
}) => {
  const { getSetting } = useSettings();
  const hideSetting = getSetting('hide_amounts');
  const isHidden = hideSetting === '1' || hideSetting === 'true';

  const [isPeeking, setIsPeeking] = useState(false);
  const peekTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Animated value if countUp is enabled
  const targetNumber = amount ?? 0;
  const animatedNumber = useCountUp(
    targetNumber,
    countUpDuration,
    { disabled: !countUp }
  );

  const displayValue = formatted
    ? formatted
    : formatter
    ? formatter(countUp ? animatedNumber : targetNumber)
    : formatINR(countUp ? animatedNumber : targetNumber, { showDecimals: false });

  // Clean up timer on unmount
  useEffect(() => {
    return () => {
      if (peekTimerRef.current) {
        clearTimeout(peekTimerRef.current);
      }
    };
  }, []);

  const triggerPeek = useCallback(() => {
    if (!isHidden) return;

    hapticImpact('light');
    setIsPeeking(true);

    if (peekTimerRef.current) {
      clearTimeout(peekTimerRef.current);
    }

    peekTimerRef.current = setTimeout(() => {
      setIsPeeking(false);
      peekTimerRef.current = null;
    }, 2000);
  }, [isHidden]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (isHidden && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        triggerPeek();
      }
    },
    [isHidden, triggerPeek]
  );

  const isBlurred = isHidden && !isPeeking;

  return (
    <span
      role={isBlurred ? 'button' : undefined}
      tabIndex={isBlurred ? 0 : undefined}
      onClick={isBlurred ? triggerPeek : undefined}
      onKeyDown={handleKeyDown}
      title={isBlurred ? 'Tap to reveal amount for 2s' : undefined}
      aria-label={
        ariaLabel ||
        (isBlurred
          ? 'Amount hidden for privacy. Tap to reveal for 2 seconds.'
          : displayValue)
      }
      className={cn(
        'inline-flex items-center transition-all duration-200 font-tabular',
        isBlurred &&
          'select-none blur-[7px] hover:blur-[4px] cursor-pointer active:scale-98 relative rounded',
        className
      )}
      style={style}
    >
      {prefix && <span className="mr-0.5">{prefix}</span>}
      <span>{displayValue}</span>
      {suffix && <span className="ml-0.5">{suffix}</span>}
    </span>
  );
};
