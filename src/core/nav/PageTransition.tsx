import React from 'react';
import { TabId } from './types';
import { cn } from '../../ui/utils';

export interface PageTransitionProps {
  tabKey: TabId | string;
  direction?: number;
  children: React.ReactNode;
  className?: string;
}

/**
 * Instant tab panel switcher without AnimatePresence or spring layout animations.
 */
export const PageTransition: React.FC<PageTransitionProps> = ({
  tabKey,
  children,
  className,
}) => {
  return (
    <div
      key={tabKey}
      role="tabpanel"
      id={`nav-tabpanel-${tabKey}`}
      aria-labelledby={`nav-tab-${tabKey}`}
      className={cn('w-full flex-1 flex flex-col min-h-0', className)}
    >
      {children}
    </div>
  );
};

export default PageTransition;
