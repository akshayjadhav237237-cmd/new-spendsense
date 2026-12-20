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
 * Tab panel with a directional slide-in (see .ss-tab-enter-* in index.css).
 *
 * This is a plain CSS animation on purpose. The animation only defines its starting
 * frame, so the panel's resting state is always fully visible: if Android pauses or
 * drops the animation (app in background, keyboard open, busy main thread) the screen
 * still shows. It also runs on the compositor thread, so it stays smooth while the new
 * screen is still rendering. The old panel is removed straight away, so the two never
 * overlap through the frosted-glass cards.
 */
export const PageTransition: React.FC<PageTransitionProps> = ({
  tabKey,
  direction = 0,
  children,
  className,
}) => {
  const enterClass =
    direction > 0 ? 'ss-tab-enter-right' : direction < 0 ? 'ss-tab-enter-left' : undefined;

  return (
    <div key={tabKey} className={cn('w-full flex-1 flex flex-col min-h-0', enterClass, className)}>
      {children}
    </div>
  );
};

export default PageTransition;
