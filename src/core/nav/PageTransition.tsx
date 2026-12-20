import React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { TabId } from './types';
import { cn } from '../../ui/utils';

export interface PageTransitionProps {
  tabKey: TabId | string;
  direction?: number;
  children: React.ReactNode;
  className?: string;
}

// Directional slide: the old tab slides out and fades towards the side away from the
// tab you tapped, then the new tab slides in from the side you tapped. The two never
// overlap, so the frosted-glass cards don't show the other screen through them.
const EASE_OUT = [0.32, 0.72, 0, 1] as const;
const EASE_IN = [0.4, 0, 1, 1] as const;

const variants = {
  enter: (dir: number) => ({ x: `${dir * 22}%`, opacity: 0 }),
  center: { x: 0, opacity: 1, transition: { duration: 0.26, ease: EASE_OUT } },
  exit: (dir: number) => ({ x: `${dir * -12}%`, opacity: 0, transition: { duration: 0.12, ease: EASE_IN } }),
};

/**
 * Animated tab panel. The outer tabpanel element in NavShell carries the ARIA role;
 * this only animates the content. Respects the system "reduce motion" setting.
 */
export const PageTransition: React.FC<PageTransitionProps> = ({
  tabKey,
  direction = 0,
  children,
  className,
}) => {
  const reduceMotion = useReducedMotion();

  if (reduceMotion) {
    return (
      <div key={tabKey} className={cn('w-full flex-1 flex flex-col min-h-0', className)}>
        {children}
      </div>
    );
  }

  return (
    <AnimatePresence initial={false} custom={direction} mode="wait">
      <motion.div
        key={tabKey}
        custom={direction}
        variants={variants}
        initial="enter"
        animate="center"
        exit="exit"
        className={cn('w-full flex-1 flex flex-col min-h-0', className)}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
};

export default PageTransition;
