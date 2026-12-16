/**
 * SpendSense v2 - useBackdropBudget Hook (W3-20)
 *
 * React hook connecting components to the BackdropBudgetManager.
 * Enforces max 3 active blur layers and auto-flattens subordinate cards.
 */

import { useState, useEffect, useId, useMemo } from 'react';
import {
  backdropBudgetManager,
  type SurfacePriority,
} from './backdropBudget';

export interface UseBackdropBudgetOptions {
  /** Surface category determining its ranking against the 3-layer budget */
  priority?: SurfacePriority;
  /** Explicit custom priority weight (overrides standard priority weights) */
  customWeight?: number;
  /** Disable registration (e.g. if component is currently closed/invisible) */
  disabled?: boolean;
  /** Base class name to append fallback / blur classes to */
  className?: string;
}

export interface UseBackdropBudgetResult {
  /** Whether this surface is currently approved to use backdrop-filter: blur() */
  canBlur: boolean;
  /** Whether this surface was flattened to a solid fallback due to budget limit or low-perf */
  isFlattened: boolean;
  /** CSS class to apply to the container */
  surfaceClass: string;
  /** Inline style fallbacks if backdrop-filter is disabled */
  style?: React.CSSProperties;
}

export function useBackdropBudget(
  surfaceId?: string,
  options: UseBackdropBudgetOptions = {}
): UseBackdropBudgetResult {
  const generatedId = useId();
  const id = surfaceId || generatedId;
  const {
    priority = 'card',
    customWeight,
    disabled = false,
    className = '',
  } = options;

  const [canBlur, setCanBlur] = useState<boolean>(() => {
    if (disabled) return false;
    return backdropBudgetManager.canBlur(id);
  });

  useEffect(() => {
    if (disabled) {
      backdropBudgetManager.unregisterSurface(id);
      setCanBlur(false);
      return;
    }

    // Register this surface with the budget manager
    const unregister = backdropBudgetManager.registerSurface(
      id,
      priority,
      customWeight
    );

    // Initial state check
    setCanBlur(backdropBudgetManager.canBlur(id));

    // Subscribe to budget recomputations
    const unsubscribe = backdropBudgetManager.subscribe((approvedIds) => {
      setCanBlur(approvedIds.has(id));
    });

    return () => {
      unsubscribe();
      unregister();
    };
  }, [id, priority, customWeight, disabled]);

  const isFlattened = !canBlur && !disabled;

  const surfaceClass = useMemo(() => {
    const classes = [className];
    if (isFlattened) {
      classes.push('surface-budget-flattened');
    }
    return classes.filter(Boolean).join(' ');
  }, [isFlattened, className]);

  return {
    canBlur,
    isFlattened,
    surfaceClass,
  };
}
