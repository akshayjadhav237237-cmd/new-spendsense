import React, { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from './utils';

export interface HorizontalScrollFadeProps extends React.HTMLAttributes<HTMLDivElement> {
  fadePx?: number;
  scrollerClassName?: string;
}

/**
 * Horizontal scroll container that clips cleanly to its bounds and applies
 * soft edge fades only on sides that have more items to scroll.
 */
export const HorizontalScrollFade: React.FC<HorizontalScrollFadeProps> = ({
  fadePx = 24,
  className,
  scrollerClassName,
  children,
  ...rest
}) => {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState<{ left: boolean; right: boolean }>({
    left: false,
    right: false,
  });

  const updateEdges = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  const childCount = React.Children.count(children);
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    // The observer reports once right after the first layout, so mounting never forces one.
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateEdges) : null;
    if (ro) ro.observe(el);
    else updateEdges();
    window.addEventListener('resize', updateEdges);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateEdges);
    };
  }, [updateEdges, childCount]);

  const leftStop = edges.left ? `transparent, black ${fadePx}px` : 'black 0px';
  const rightStop = edges.right
    ? `black calc(100% - ${fadePx}px), transparent`
    : 'black 100%';
  const maskImage =
    edges.left || edges.right
      ? `linear-gradient(to right, ${leftStop}, ${rightStop})`
      : undefined;

  return (
    <div
      className={cn('relative overflow-hidden', className)}
      style={
        maskImage
          ? {
              WebkitMaskImage: maskImage,
              maskImage,
            }
          : undefined
      }
    >
      <div
        ref={scrollerRef}
        onScroll={updateEdges}
        className={cn(
          'no-scrollbar flex items-center overflow-x-auto touch-pan-x',
          scrollerClassName
        )}
        {...rest}
      >
        {children}
      </div>
    </div>
  );
};
