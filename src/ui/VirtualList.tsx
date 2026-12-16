/**
 * SpendSense v2 - VirtualList Windowing Component (W3-20)
 *
 * High-performance list virtualization helper designed for lists exceeding 200 items.
 * Renders only the visible subset of items (+ overscan buffer) using a spacer layout,
 * keeping the DOM tree tiny and maintaining 60fps scrolling on mid-range mobile devices.
 */

import React, {
  useState,
  useRef,
  useEffect,
  useCallback,
  useMemo,
  useImperativeHandle,
  forwardRef,
} from 'react';

export interface VirtualListHandle {
  scrollToIndex: (index: number, behavior?: ScrollBehavior) => void;
  scrollToOffset: (offset: number, behavior?: ScrollBehavior) => void;
  getScrollOffset: () => number;
}

export interface VirtualListProps<T> {
  /** Array of items to render */
  items: T[];
  /** Render function for each item */
  renderItem: (item: T, index: number) => React.ReactNode;
  /** Estimated or fixed height in pixels for each row (default: 72) */
  itemHeight?: number | ((index: number, item: T) => number);
  /** Threshold item count before virtualization engages (default: 200) */
  threshold?: number;
  /** Extra rows to render above and below visible viewport (default: 5) */
  overscan?: number;
  /** Custom key extractor for list items */
  getItemKey?: (item: T, index: number) => string | number;
  /** Component rendered when list has zero items */
  emptyComponent?: React.ReactNode;
  /** Header rendered inside scroll container above virtualized rows */
  headerComponent?: React.ReactNode;
  /** Footer rendered inside scroll container below virtualized rows */
  footerComponent?: React.ReactNode;
  /** Additional container CSS class */
  className?: string;
  /** Additional inner scroll track CSS class */
  contentClassName?: string;
  /** Fixed container height or '100%' for flex parent */
  height?: number | string;
  /** Callback fired on scroll */
  onScroll?: (scrollTop: number) => void;
}

function VirtualListInner<T>(
  {
    items,
    renderItem,
    itemHeight = 72,
    threshold = 200,
    overscan = 5,
    getItemKey,
    emptyComponent,
    headerComponent,
    footerComponent,
    className = '',
    contentClassName = '',
    height = '100%',
    onScroll,
  }: VirtualListProps<T>,
  ref: React.Ref<VirtualListHandle>
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState<number>(0);
  const [containerHeight, setContainerHeight] = useState<number>(600);
  const rafHandleRef = useRef<number | null>(null);

  // Measure container height dynamically on mount & resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateHeight = () => {
      if (el.clientHeight > 0) {
        setContainerHeight(el.clientHeight);
      }
    };

    updateHeight();

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => {
        updateHeight();
      });
      ro.observe(el);
      return () => ro.disconnect();
    } else {
      window.addEventListener('resize', updateHeight);
      return () => window.removeEventListener('resize', updateHeight);
    }
  }, []);

  // Expose imperatively controlled scroll methods
  useImperativeHandle(
    ref,
    () => ({
      scrollToIndex: (index: number, behavior: ScrollBehavior = 'smooth') => {
        if (!containerRef.current) return;
        const targetOffset =
          typeof itemHeight === 'function'
            ? Array.from({ length: index }).reduce<number>(
                (acc, _, i) => acc + (itemHeight as (i: number, item: T) => number)(i, items[i]),
                0
              )
            : index * (itemHeight as number);

        containerRef.current.scrollTo({ top: targetOffset, behavior });
      },
      scrollToOffset: (offset: number, behavior: ScrollBehavior = 'smooth') => {
        containerRef.current?.scrollTo({ top: offset, behavior });
      },
      getScrollOffset: () => containerRef.current?.scrollTop || 0,
    }),
    [itemHeight, items]
  );

  // Throttled scroll listener using requestAnimationFrame for buttery 60fps
  const handleScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      const currentTop = e.currentTarget.scrollTop;

      if (rafHandleRef.current !== null) {
        cancelAnimationFrame(rafHandleRef.current);
      }

      rafHandleRef.current = requestAnimationFrame(() => {
        setScrollTop(currentTop);
        onScroll?.(currentTop);
        rafHandleRef.current = null;
      });
    },
    [onScroll]
  );

  // Cleanup pending RAF on unmount
  useEffect(() => {
    return () => {
      if (rafHandleRef.current !== null) {
        cancelAnimationFrame(rafHandleRef.current);
      }
    };
  }, []);

  const totalCount = items.length;

  // Compute heights & cumulative offsets
  const isDynamicHeight = typeof itemHeight === 'function';

  const { totalHeight, itemOffsets, getItemH } = useMemo(() => {
    const getItemH = (index: number): number => {
      if (isDynamicHeight) {
        return (itemHeight as (i: number, it: T) => number)(index, items[index]);
      }
      return itemHeight as number;
    };

    if (!isDynamicHeight) {
      const fixedH = itemHeight as number;
      return {
        totalHeight: totalCount * fixedH,
        itemOffsets: null,
        getItemH,
      };
    }

    const offsets: number[] = new Array(totalCount);
    let runningTotal = 0;
    for (let i = 0; i < totalCount; i++) {
      offsets[i] = runningTotal;
      runningTotal += getItemH(i);
    }

    return {
      totalHeight: runningTotal,
      itemOffsets: offsets,
      getItemH,
    };
  }, [totalCount, itemHeight, isDynamicHeight, items]);

  // If item count is below the threshold, render directly without windowing spacers
  const shouldVirtualize = totalCount >= threshold;

  // Windowing range calculations
  const { startIndex, endIndex, topSpacerHeight, bottomSpacerHeight } = useMemo(() => {
    if (!shouldVirtualize || totalCount === 0) {
      return {
        startIndex: 0,
        endIndex: totalCount,
        topSpacerHeight: 0,
        bottomSpacerHeight: 0,
      };
    }

    let start = 0;
    let end = totalCount;

    if (!isDynamicHeight) {
      const fixedH = itemHeight as number;
      start = Math.max(0, Math.floor(scrollTop / fixedH) - overscan);
      const visibleCount = Math.ceil(containerHeight / fixedH);
      end = Math.min(totalCount, start + visibleCount + overscan * 2);

      const topSpacer = start * fixedH;
      const bottomSpacer = Math.max(0, (totalCount - end) * fixedH);

      return {
        startIndex: start,
        endIndex: end,
        topSpacerHeight: topSpacer,
        bottomSpacerHeight: bottomSpacer,
      };
    } else {
      // Binary search for dynamic start offset
      const offsets = itemOffsets || [];
      let low = 0;
      let high = totalCount - 1;
      while (low <= high) {
        const mid = Math.floor((low + high) / 2);
        if (offsets[mid] < scrollTop) {
          start = mid;
          low = mid + 1;
        } else {
          high = mid - 1;
        }
      }

      start = Math.max(0, start - overscan);

      let currentOffset = offsets[start] || 0;
      let i = start;
      const maxOffset = scrollTop + containerHeight;

      while (i < totalCount && currentOffset < maxOffset) {
        currentOffset += getItemH(i);
        i++;
      }

      end = Math.min(totalCount, i + overscan);

      const topSpacer = offsets[start] || 0;
      const bottomSpacer = Math.max(0, totalHeight - (offsets[end] || totalHeight));

      return {
        startIndex: start,
        endIndex: end,
        topSpacerHeight: topSpacer,
        bottomSpacerHeight: bottomSpacer,
      };
    }
  }, [
    shouldVirtualize,
    totalCount,
    isDynamicHeight,
    itemHeight,
    scrollTop,
    overscan,
    containerHeight,
    itemOffsets,
    totalHeight,
    getItemH,
  ]);

  if (totalCount === 0 && emptyComponent) {
    return <div className={className}>{emptyComponent}</div>;
  }

  const visibleItems = items.slice(startIndex, endIndex);

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      className={`overflow-y-auto overflow-x-hidden no-scrollbar overscroll-contain relative ${className}`}
      style={{
        height,
        WebkitOverflowScrolling: 'touch',
      }}
    >
      {headerComponent}

      <div
        className={contentClassName}
        style={
          shouldVirtualize
            ? {
                minHeight: totalHeight,
                position: 'relative',
              }
            : undefined
        }
      >
        {/* Top spacer maintaining scroll position */}
        {shouldVirtualize && topSpacerHeight > 0 && (
          <div
            aria-hidden="true"
            style={{ height: topSpacerHeight }}
            className="w-full shrink-0 pointer-events-none"
          />
        )}

        {/* Visible slice of items */}
        {visibleItems.map((item, localIndex) => {
          const globalIndex = startIndex + localIndex;
          const key = getItemKey ? getItemKey(item, globalIndex) : globalIndex;
          return (
            <React.Fragment key={key}>
              {renderItem(item, globalIndex)}
            </React.Fragment>
          );
        })}

        {/* Bottom spacer maintaining total track scroll height */}
        {shouldVirtualize && bottomSpacerHeight > 0 && (
          <div
            aria-hidden="true"
            style={{ height: bottomSpacerHeight }}
            className="w-full shrink-0 pointer-events-none"
          />
        )}
      </div>

      {footerComponent}
    </div>
  );
}

export const VirtualList = forwardRef(VirtualListInner) as <T>(
  props: VirtualListProps<T> & { ref?: React.Ref<VirtualListHandle> }
) => React.ReactElement;
