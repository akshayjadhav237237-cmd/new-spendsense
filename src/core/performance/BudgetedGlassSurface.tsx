/**
 * SpendSense v2 - BudgetedGlassSurface Component (W3-20)
 *
 * Glass surface container that strictly obeys the 3-layer backdrop-filter budget.
 * Automatically flattens to a solid opaque card when the budget is reached,
 * maintaining a consistent 60fps frame budget on mid-range Android hardware.
 */

import React, { forwardRef } from 'react';
import { useBackdropBudget } from './useBackdropBudget';
import type { SurfacePriority } from './backdropBudget';
import { cn } from '../../ui/utils';

export interface BudgetedGlassSurfaceProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Surface priority tier (critical, nav, card, subordinate) */
  priority?: SurfacePriority;
  /** Explicitly marks as a subordinate element that flattens first */
  subordinate?: boolean;
  /** Top specular edge highlight */
  specular?: boolean;
  /** Base HTML tag or element to render (default 'div') */
  as?: React.ElementType;
  /** Children to render inside */
  children?: React.ReactNode;
}

export const BudgetedGlassSurface = forwardRef<HTMLDivElement, BudgetedGlassSurfaceProps>(
  (
    {
      priority = 'card',
      subordinate = false,
      specular = true,
      as: Component = 'div',
      className = '',
      children,
      ...props
    },
    ref
  ) => {
    const effectivePriority: SurfacePriority = subordinate ? 'subordinate' : priority;

    const { canBlur, isFlattened, surfaceClass } = useBackdropBudget(undefined, {
      priority: effectivePriority,
    });

    const baseGlassClasses = 'bg-card border border-border surface-budget-flattened';

    const classes = cn(
      'relative transition-all duration-200 rounded-[24px]',
      baseGlassClasses,
      subordinate && 'surface-subordinate-glass',
      specular && canBlur && 'glass-specular',
      surfaceClass,
      className
    );

    return (
      <Component ref={ref} className={classes} data-flattened={isFlattened} {...props}>
        {children}
      </Component>
    );
  }
);

BudgetedGlassSurface.displayName = 'BudgetedGlassSurface';
