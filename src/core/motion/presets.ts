import { useEffect, useState, useRef } from 'react';
import type { Transition, Variants } from 'framer-motion';

/**
 * SpendSense v2 Physics Springs (W3-16 Standardized)
 */
export const springGentle: Transition = {
  type: 'spring',
  stiffness: 200,
  damping: 25,
};

export const springStandard: Transition = {
  type: 'spring',
  stiffness: 350,
  damping: 30,
};

export const springTight: Transition = {
  type: 'spring',
  stiffness: 500,
  damping: 35,
};

export const springBouncy: Transition = {
  type: 'spring',
  stiffness: 400,
  damping: 30,
};

/**
 * SpendSense v2.2.0 Restrained Button/Card Press (0.98 scale, no overshoot)
 */
export const pressVariants: Variants = {
  initial: { scale: 1 },
  tap: (custom?: MotionCustomProps) => {
    const isReduced = custom?.reducedMotion ?? prefersReducedMotion();
    return {
      scale: isReduced ? 1 : 0.98,
      transition: { duration: 0.1 },
    };
  },
};

/**
 * SpendSense v2.2.0 Theme Switch Crossfade (200ms)
 */
export const themeCrossfade: Transition = {
  duration: 0.2,
  ease: 'easeInOut',
};

// Aliases for backward compatibility
export const springSnappy: Transition = springStandard;
export const springStiff: Transition = springTight;

/**
 * Checks if the user has requested reduced motion at the OS or browser level
 */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * React hook that monitors and returns whether reduced motion is requested
 */
export function useReducedMotion(): boolean {
  const [shouldReduce, setShouldReduce] = useState<boolean>(() => prefersReducedMotion());

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;

    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event: MediaQueryListEvent) => {
      setShouldReduce(event.matches);
    };

    // Modern browsers
    if (mediaQuery.addEventListener) {
      mediaQuery.addEventListener('change', onChange);
      return () => mediaQuery.removeEventListener('change', onChange);
    } else {
      // Legacy fallback
      mediaQuery.addListener(onChange);
      return () => mediaQuery.removeListener(onChange);
    }
  }, []);

  return shouldReduce;
}

/**
 * Hook to determine if a component is in its first mount lifecycle.
 * Useful for ensuring skeletons and list entrance staggers only animate once.
 */
export function useFirstMount(): boolean {
  const isFirstRef = useRef<boolean>(true);
  const [isFirst, setIsFirst] = useState<boolean>(true);

  useEffect(() => {
    isFirstRef.current = false;
    setIsFirst(false);
  }, []);

  return isFirst;
}

/**
 * Strips position/scale movement from variants when reduced motion is preferred,
 * leaving pure opacity transitions.
 */
export function getReducedMotionVariants(variants: Variants): Variants {
  const reduced: Variants = {};

  for (const [key, variant] of Object.entries(variants)) {
    if (typeof variant === 'function') {
      reduced[key] = (custom, current, velocity) => {
        const resolved = variant(custom, current, velocity);
        const opacity =
          resolved && typeof resolved === 'object' && 'opacity' in resolved
            ? (resolved as any).opacity
            : 1;
        return {
          opacity,
          x: 0,
          y: 0,
          scale: 1,
          rotate: 0,
          transition: { duration: 0.15 },
        };
      };
    } else if (variant && typeof variant === 'object') {
      const opacity = 'opacity' in variant ? (variant as any).opacity : 1;
      reduced[key] = {
        opacity,
        x: 0,
        y: 0,
        scale: 1,
        rotate: 0,
        transition: { duration: 0.15 },
      };
    } else {
      reduced[key] = variant;
    }
  }

  return reduced;
}

export interface MotionCustomProps {
  reducedMotion?: boolean;
  isFirstMount?: boolean;
}

/**
 * FadeIn Variant: 0 -> 1 opacity
 */
export const fadeIn: Variants = {
  initial: { opacity: 0 },
  animate: (custom?: MotionCustomProps) => {
    const isReduced = custom?.reducedMotion ?? prefersReducedMotion();
    return {
      opacity: 1,
      transition: isReduced ? { duration: 0.15 } : springGentle,
    };
  },
  exit: {
    opacity: 0,
    transition: { duration: 0.15 },
  },
};

/**
 * SlideUp Variant: y: 20, opacity: 0 -> y: 0, opacity: 1
 * Automatically eliminates vertical displacement if reduced motion is preferred.
 */
export const slideUp: Variants = {
  initial: (custom?: MotionCustomProps) => {
    const isReduced = custom?.reducedMotion ?? prefersReducedMotion();
    return {
      opacity: 0,
      y: isReduced ? 0 : 20,
    };
  },
  animate: (custom?: MotionCustomProps) => {
    const isReduced = custom?.reducedMotion ?? prefersReducedMotion();
    return {
      opacity: 1,
      y: 0,
      transition: isReduced ? { duration: 0.15 } : springStandard,
    };
  },
  exit: (custom?: MotionCustomProps) => {
    const isReduced = custom?.reducedMotion ?? prefersReducedMotion();
    return {
      opacity: 0,
      y: isReduced ? 0 : 15,
      transition: { duration: 0.15 },
    };
  },
};

/**
 * SlideDown Variant: y: -20, opacity: 0 -> y: 0, opacity: 1
 * Automatically eliminates vertical displacement if reduced motion is preferred.
 */
export const slideDown: Variants = {
  initial: (custom?: MotionCustomProps) => {
    const isReduced = custom?.reducedMotion ?? prefersReducedMotion();
    return {
      opacity: 0,
      y: isReduced ? 0 : -20,
    };
  },
  animate: (custom?: MotionCustomProps) => {
    const isReduced = custom?.reducedMotion ?? prefersReducedMotion();
    return {
      opacity: 1,
      y: 0,
      transition: isReduced ? { duration: 0.15 } : springStandard,
    };
  },
  exit: (custom?: MotionCustomProps) => {
    const isReduced = custom?.reducedMotion ?? prefersReducedMotion();
    return {
      opacity: 0,
      y: isReduced ? 0 : -15,
      transition: { duration: 0.15 },
    };
  },
};

/**
 * ScaleIn Variant: scale: 0.95, opacity: 0 -> scale: 1, opacity: 1
 * Automatically eliminates scale distortion if reduced motion is preferred.
 */
export const scaleIn: Variants = {
  initial: (custom?: MotionCustomProps) => {
    const isReduced = custom?.reducedMotion ?? prefersReducedMotion();
    return {
      opacity: 0,
      scale: isReduced ? 1 : 0.95,
    };
  },
  animate: (custom?: MotionCustomProps) => {
    const isReduced = custom?.reducedMotion ?? prefersReducedMotion();
    return {
      opacity: 1,
      scale: 1,
      transition: isReduced ? { duration: 0.15 } : springStandard,
    };
  },
  exit: (custom?: MotionCustomProps) => {
    const isReduced = custom?.reducedMotion ?? prefersReducedMotion();
    return {
      opacity: 0,
      scale: isReduced ? 1 : 0.95,
      transition: { duration: 0.15 },
    };
  },
};

/**
 * PopIn Variant: scale: 0.85 -> 1 with playful bouncy spring
 */
export const popIn: Variants = {
  initial: (custom?: MotionCustomProps) => {
    const isReduced = custom?.reducedMotion ?? prefersReducedMotion();
    return {
      opacity: 0,
      scale: isReduced ? 1 : 0.85,
    };
  },
  animate: (custom?: MotionCustomProps) => {
    const isReduced = custom?.reducedMotion ?? prefersReducedMotion();
    return {
      opacity: 1,
      scale: 1,
      transition: isReduced ? { duration: 0.15 } : springBouncy,
    };
  },
  exit: (custom?: MotionCustomProps) => {
    const isReduced = custom?.reducedMotion ?? prefersReducedMotion();
    return {
      opacity: 0,
      scale: isReduced ? 1 : 0.9,
      transition: { duration: 0.15 },
    };
  },
};

/**
 * Stagger container for list items.
 * Supports disabling stagger on subsequent renders (first-mount-only behavior).
 */
export function staggerContainer(
  staggerChildren: number = 0.05,
  delayChildren: number = 0,
  firstMountOnly: boolean = false
): Variants {
  return {
    initial: {},
    animate: (custom?: MotionCustomProps) => {
      const isReduced = custom?.reducedMotion ?? prefersReducedMotion();
      const isFirst = custom?.isFirstMount ?? true;

      // If firstMountOnly is active and this is a subsequent render, skip stagger
      const shouldStagger = !isReduced && (!firstMountOnly || isFirst);

      return {
        transition: {
          staggerChildren: shouldStagger ? staggerChildren : 0,
          delayChildren: shouldStagger ? delayChildren : 0,
        },
      };
    },
  };
}

/**
 * First-mount only stagger container
 */
export function firstMountStaggerContainer(
  staggerChildren: number = 0.05,
  delayChildren: number = 0
): Variants {
  return staggerContainer(staggerChildren, delayChildren, true);
}

/**
 * Stagger item variant for individual items inside a staggerContainer
 */
export const staggerItem: Variants = {
  initial: (custom?: MotionCustomProps) => {
    const isReduced = custom?.reducedMotion ?? prefersReducedMotion();
    const isFirst = custom?.isFirstMount ?? true;
    return {
      opacity: 0,
      y: isReduced || !isFirst ? 0 : 15,
    };
  },
  animate: (custom?: MotionCustomProps) => {
    const isReduced = custom?.reducedMotion ?? prefersReducedMotion();
    const isFirst = custom?.isFirstMount ?? true;
    return {
      opacity: 1,
      y: 0,
      transition: isReduced || !isFirst ? { duration: 0.15 } : springStandard,
    };
  },
  exit: (custom?: MotionCustomProps) => {
    const isReduced = custom?.reducedMotion ?? prefersReducedMotion();
    return {
      opacity: 0,
      y: isReduced ? 0 : -10,
      transition: { duration: 0.12 },
    };
  },
};

/**
 * Skeleton pulse variant for loaders:
 * Smooth, subtle shimmer that stays static when reduced motion is preferred.
 */
export const skeletonPulse: Variants = {
  initial: { opacity: 0.6 },
  animate: (custom?: MotionCustomProps) => {
    const isReduced = custom?.reducedMotion ?? prefersReducedMotion();
    if (isReduced) {
      return { opacity: 0.7, transition: { duration: 0 } };
    }
    return {
      opacity: [0.5, 0.9, 0.5],
      transition: {
        duration: 1.5,
        repeat: Infinity,
        ease: 'easeInOut',
      },
    };
  },
};

/**
 * Skeleton entrance variant that only fades in on first mount
 */
export const skeletonFirstMount: Variants = {
  initial: (custom?: MotionCustomProps) => {
    const isFirst = custom?.isFirstMount ?? true;
    return { opacity: isFirst ? 0 : 1 };
  },
  animate: {
    opacity: 1,
    transition: { duration: 0.2 },
  },
};

/**
 * BottomSheet Variants: slides up from bottom
 */
export const bottomSheetVariants: Variants = {
  initial: (custom?: MotionCustomProps) => {
    const isReduced = custom?.reducedMotion ?? prefersReducedMotion();
    return {
      opacity: 0,
      y: isReduced ? 0 : '100%',
    };
  },
  animate: (custom?: MotionCustomProps) => {
    const isReduced = custom?.reducedMotion ?? prefersReducedMotion();
    return {
      opacity: 1,
      y: 0,
      transition: isReduced ? { duration: 0.2 } : springStandard,
    };
  },
  exit: (custom?: MotionCustomProps) => {
    const isReduced = custom?.reducedMotion ?? prefersReducedMotion();
    return {
      opacity: 0,
      y: isReduced ? 0 : '100%',
      transition: { duration: 0.2, ease: 'easeIn' },
    };
  },
};
