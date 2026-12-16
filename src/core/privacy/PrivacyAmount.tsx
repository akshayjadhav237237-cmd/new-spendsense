import React, { useState, useRef, useEffect, useCallback } from 'react';
import { usePrivacy } from './usePrivacy';
import { formatINR, parseINR } from '../format/currency';
import { hapticSelect } from '../haptics/haptics';

export interface PrivacyAmountProps extends React.HTMLAttributes<HTMLElement> {
  /** Numerical value or pre-formatted string amount */
  amount: number | string;

  /**
   * Formatting mode or custom render function:
   * - 'inr' (default): Full standard Indian formatting (e.g. ₹1,00,000.00)
   * - 'compact': Compact Indian suffix formatting (e.g. ₹1.5L, ₹45K)
   * - 'raw': Raw string output without currency conversion
   * - Custom function: (val) => ReactNode
   */
  format?: 'inr' | 'compact' | 'raw' | ((amount: number | string) => React.ReactNode);

  /** Whether to show decimals when format is 'inr' (defaults to true) */
  showDecimals?: boolean;

  /** HTML element to render as (default: 'span') */
  as?: React.ElementType;

  /** Duration in milliseconds to keep the amount revealed on tap (default: 2000) */
  peekDurationMs?: number;

  /** Whether tap-and-hold / click peek is enabled (default: true) */
  allowPeek?: boolean;

  /** Force blur even if global hide amounts is disabled */
  alwaysBlur?: boolean;

  /** Disable blur even if global hide amounts is active */
  disableBlur?: boolean;

  /** Callback triggered when peek state changes */
  onPeekChange?: (peeking: boolean) => void;
}

export const PRIVACY_BLUR_STYLE: React.CSSProperties = {
  filter: 'blur(8px)',
  WebkitFilter: 'blur(8px)',
  userSelect: 'none',
  WebkitUserSelect: 'none',
  transition: 'filter 200ms cubic-bezier(0.4, 0, 0.2, 1)',
};

export const PRIVACY_PEEK_STYLE: React.CSSProperties = {
  filter: 'none',
  WebkitFilter: 'none',
  transition: 'filter 200ms cubic-bezier(0.4, 0, 0.2, 1)',
};

export const PRIVACY_BLUR_CLASS = 'filter blur-[8px] select-none transition-[filter] duration-200 cursor-pointer';
export const PRIVACY_PEEK_CLASS = 'filter-none transition-[filter] duration-200';

export const PrivacyAmount: React.FC<PrivacyAmountProps> = ({
  amount,
  format = 'inr',
  showDecimals = true,
  as: Component = 'span',
  peekDurationMs = 2000,
  allowPeek = true,
  alwaysBlur = false,
  disableBlur = false,
  onPeekChange,
  className = '',
  style,
  onClick,
  onKeyDown,
  ...restProps
}) => {
  const { isAmountsHidden, isPeeking: isGlobalPeeking } = usePrivacy();
  const [isLocalPeeking, setIsLocalPeeking] = useState<boolean>(false);
  const timerRef = useRef<number | null>(null);

  const shouldBlur = (isAmountsHidden || alwaysBlur) && !disableBlur;
  const isRevealed = !shouldBlur || isGlobalPeeking || isLocalPeeking;

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearTimer();
    };
  }, [clearTimer]);

  const triggerPeek = useCallback(() => {
    if (!shouldBlur || !allowPeek) return;

    clearTimer();
    setIsLocalPeeking(true);
    onPeekChange?.(true);
    hapticSelect();

    timerRef.current = window.setTimeout(() => {
      setIsLocalPeeking(false);
      onPeekChange?.(false);
      timerRef.current = null;
    }, peekDurationMs);
  }, [shouldBlur, allowPeek, peekDurationMs, onPeekChange, clearTimer]);

  const handleClick = (e: React.MouseEvent<HTMLElement>) => {
    onClick?.(e);
    if (shouldBlur && allowPeek) {
      triggerPeek();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    onKeyDown?.(e);
    if ((e.key === 'Enter' || e.key === ' ') && shouldBlur && allowPeek) {
      e.preventDefault();
      triggerPeek();
    }
  };

  // Render formatted amount content
  let content: React.ReactNode;
  if (typeof format === 'function') {
    content = format(amount);
  } else if (format === 'raw') {
    content = String(amount);
  } else if (format === 'compact') {
    const num = typeof amount === 'number' ? amount : parseINR(amount);
    content = formatINR(num, { compact: true });
  } else {
    // Standard 'inr'
    const num = typeof amount === 'number' ? amount : parseINR(amount);
    content = formatINR(num, { showDecimals });
  }

  const combinedStyle: React.CSSProperties = {
    ...style,
    ...(shouldBlur ? (isRevealed ? PRIVACY_PEEK_STYLE : PRIVACY_BLUR_STYLE) : {}),
  };

  return (
    <Component
      className={`inline-block relative ${shouldBlur ? (isRevealed ? PRIVACY_PEEK_CLASS : PRIVACY_BLUR_CLASS) : ''} ${className}`}
      style={combinedStyle}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      role={shouldBlur && allowPeek ? 'button' : restProps.role}
      tabIndex={shouldBlur && allowPeek ? 0 : restProps.tabIndex}
      aria-label={
        shouldBlur && !isRevealed
          ? 'Amount hidden. Tap and hold to reveal.'
          : undefined
      }
      title={shouldBlur && !isRevealed ? 'Tap to reveal for 2 seconds' : undefined}
      {...restProps}
    >
      {content}
    </Component>
  );
};
