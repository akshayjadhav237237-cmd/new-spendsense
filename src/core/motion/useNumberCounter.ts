import { useState, useEffect, useRef } from 'react';
import { prefersReducedMotion } from './presets';

export interface NumberCounterOptions {
  /** Initial number to count from on first mount. Defaults to 0 or targetValue if reduced motion */
  startValue?: number;
  /** Explicit number of decimal places to maintain. If omitted, smart detection is used */
  decimals?: number;
  /** Custom easing function (0 <= t <= 1). Defaults to easeOutCubic */
  easing?: (t: number) => number;
  /** Callback fired when the counter completes its animation */
  onComplete?: () => void;
}

/**
 * Standard cubic ease-out curve for fluid, deceleration-based number count-up
 */
function defaultEaseOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

/**
 * React hook for fluid count-up or count-down numbers.
 * Respects OS reduced-motion preferences (instantly sets target value if reduced).
 *
 * @param targetValue The destination number to animate towards
 * @param durationMs Animation duration in milliseconds (default: 800ms)
 * @param options Additional configuration (startValue, decimals, easing, onComplete)
 * @returns The currently animated number
 *
 * @example
 * const count = useNumberCounter(125000, 800);
 * return <span>₹{count.toLocaleString('en-IN')}</span>;
 */
export function useNumberCounter(
  targetValue: number,
  durationMs: number = 800,
  options?: NumberCounterOptions
): number {
  const safeTarget = Number.isFinite(targetValue) ? targetValue : 0;
  const isReduced = prefersReducedMotion();

  // If reduced motion is requested or duration is 0, start and stay at targetValue
  const initialValue = isReduced
    ? safeTarget
    : (options?.startValue !== undefined && Number.isFinite(options.startValue)
        ? options.startValue
        : 0);

  const [currentValue, setCurrentValue] = useState<number>(initialValue);
  const currentRef = useRef<number>(initialValue);
  const animationFrameRef = useRef<number | null>(null);
  const isFirstMountRef = useRef<boolean>(true);

  // Keep options in a ref to avoid resetting effect unnecessarily
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    // If reduced motion is preferred, jump instantly without animating
    if (prefersReducedMotion() || durationMs <= 0) {
      setCurrentValue(safeTarget);
      currentRef.current = safeTarget;
      optionsRef.current?.onComplete?.();
      return;
    }

    // Cancel any running animation
    if (animationFrameRef.current !== null) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }

    const startVal = currentRef.current;
    const diff = safeTarget - startVal;

    // If already at target value, no animation required
    if (Math.abs(diff) < 0.0001) {
      setCurrentValue(safeTarget);
      currentRef.current = safeTarget;
      return;
    }

    const startTime = performance.now();
    const easingFn = optionsRef.current?.easing || defaultEaseOutCubic;
    const specifiedDecimals = optionsRef.current?.decimals;

    // Detect decimal precision if not explicitly provided
    const isTargetInteger = Number.isInteger(safeTarget) && Number.isInteger(startVal);
    const targetDecimals = specifiedDecimals !== undefined
      ? specifiedDecimals
      : (isTargetInteger ? 0 : 2);

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / durationMs, 1);
      const easedProgress = easingFn(progress);

      const nextRaw = startVal + diff * easedProgress;

      let formattedValue: number;
      if (targetDecimals === 0) {
        formattedValue = Math.round(nextRaw);
      } else {
        formattedValue = Number(nextRaw.toFixed(targetDecimals));
      }

      currentRef.current = formattedValue;
      setCurrentValue(formattedValue);

      if (progress < 1) {
        animationFrameRef.current = requestAnimationFrame(step);
      } else {
        // Guarantee final exact value on completion
        setCurrentValue(safeTarget);
        currentRef.current = safeTarget;
        animationFrameRef.current = null;
        optionsRef.current?.onComplete?.();
      }
    };

    animationFrameRef.current = requestAnimationFrame(step);

    return () => {
      if (animationFrameRef.current !== null) {
        cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
      }
    };
  }, [safeTarget, durationMs]);

  useEffect(() => {
    isFirstMountRef.current = false;
  }, []);

  return currentValue;
}
