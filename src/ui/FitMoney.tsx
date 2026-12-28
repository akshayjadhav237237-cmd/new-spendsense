import React, { useLayoutEffect, useRef, useState } from 'react';
import { Money, type MoneyProps } from './Money';
import { useMoneyText } from '@/core/privacy';
import { cn } from './utils';

export interface FitMoneyProps extends Omit<MoneyProps, 'formatted' | 'formatter' | 'compact' | 'ariaLabel'> {
  amount: number;
}

/**
 * An amount that is never cut in the middle of its digits. It shows the full
 * figure when there is room and the short form (1.25Cr, 3.4M) when there isn't.
 * The parent decides the width, so it must not shrink to fit its content.
 */
export const FitMoney: React.FC<FitMoneyProps> = ({ amount, showDecimals = false, className, ...rest }) => {
  const money = useMoneyText();
  const full = money(amount, { showDecimals });
  const boxRef = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState(0);
  const [tooWideFor, setTooWideFor] = useState<string | null>(null);

  // A new amount or a new width always gets another try at the full figure.
  const key = `${full}|${width}`;
  const compact = tooWideFor === key;

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    setWidth(box.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setWidth(box.clientWidth));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (box && !compact && box.scrollWidth > box.clientWidth) setTooWideFor(key);
  }, [key, compact]);

  return (
    <span ref={boxRef} title={compact ? full : undefined} className={cn('block truncate', className)}>
      <Money amount={amount} showDecimals={showDecimals} compact={compact} {...rest} />
    </span>
  );
};
