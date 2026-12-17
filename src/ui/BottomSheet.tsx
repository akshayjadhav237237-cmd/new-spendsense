import React, { useEffect, useRef, useId } from 'react';
import { createPortal } from 'react-dom';
import {
  motion,
  AnimatePresence,
  PanInfo,
  useReducedMotion,
  useDragControls,
  useMotionValue,
} from 'framer-motion';
import { X } from '@/ui/icons';
import { IconButton } from './IconButton';
import { cn } from './utils';

export type SheetDetent = 'half' | 'full';

export interface KeyboardSheetMetrics {
  keyboardInset: number;
  isKeyboardOpen: boolean;
  topOffsetPx: number;
  bottomOffsetPx: number;
  maxHeightPx: number;
  maxHeight: string;
  height?: string;
  visibleTopPx: number;
  visibleBottomPx: number;
}

const KEYBOARD_OPEN_THRESHOLD_PX = 80;
const VIEWPORT_TOP_MARGIN_PX = 16;
const COMPACT_VIEWPORT_HEIGHT_PX = 460;
const HALF_DETENT_RATIO = 0.52;

function parseHeightCssToPx(value: string, referenceHeight: number): number {
  const trimmed = value.trim();
  const num = parseFloat(trimmed);
  if (!Number.isFinite(num) || num <= 0) {
    return referenceHeight * 0.9;
  }
  if (trimmed.endsWith('vh') || trimmed.endsWith('dvh') || trimmed.endsWith('svh') || trimmed.endsWith('lvh') || trimmed.endsWith('%')) {
    return (num / 100) * referenceHeight;
  }
  if (trimmed.endsWith('px')) {
    return num;
  }
  return num;
}

function readCssInsetPx(varName: string): number {
  if (typeof window === 'undefined' || typeof document === 'undefined') return 0;
  const raw = window.getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/**
 * Computes visual-viewport-aware sheet bounds so scrollable inputs and the footer
 * stay strictly above the soft keyboard and system insets on small viewports.
 */
export function computeKeyboardSheetMetrics(
  innerHeight: number,
  visualViewportHeight?: number | null,
  visualViewportOffsetTop = 0,
  defaultMaxHeight = '90vh',
  detent?: SheetDetent,
  hasDetents = false,
  insetTopPx = 0,
  insetBottomPx = 0
): KeyboardSheetMetrics {
  const safeInnerHeight = Number.isFinite(innerHeight) && innerHeight > 0 ? innerHeight : 640;
  const vvHeight =
    typeof visualViewportHeight === 'number' &&
    Number.isFinite(visualViewportHeight) &&
    visualViewportHeight > 0
      ? visualViewportHeight
      : safeInnerHeight;
  const vvOffsetTop =
    typeof visualViewportOffsetTop === 'number' &&
    Number.isFinite(visualViewportOffsetTop) &&
    visualViewportOffsetTop >= 0
      ? visualViewportOffsetTop
      : 0;
  const safeInsetTop = Number.isFinite(insetTopPx) && insetTopPx > 0 ? insetTopPx : 0;
  const safeInsetBottom = Number.isFinite(insetBottomPx) && insetBottomPx > 0 ? insetBottomPx : 0;

  const keyboardInset = Math.max(0, safeInnerHeight - (vvHeight + vvOffsetTop));
  const isKeyboardOpen = keyboardInset >= KEYBOARD_OPEN_THRESHOLD_PX;
  const isCompactViewport = vvHeight < COMPACT_VIEWPORT_HEIGHT_PX;

  const topOffsetPx = Math.max(safeInsetTop, isKeyboardOpen || vvOffsetTop > 0 ? vvOffsetTop : 0);
  const bottomOffsetPx = Math.max(keyboardInset, safeInsetBottom);
  const extraTopInset = Math.max(0, safeInsetTop - vvOffsetTop);
  const extraBottomInset = Math.max(0, safeInsetBottom - keyboardInset);
  const usableHeight = Math.max(0, vvHeight - extraTopInset - extraBottomInset);

  const viewportCapPx =
    usableHeight > VIEWPORT_TOP_MARGIN_PX
      ? Math.floor(usableHeight - VIEWPORT_TOP_MARGIN_PX)
      : Math.max(0, Math.floor(usableHeight));

  const visibleTopPx = Math.max(vvOffsetTop, safeInsetTop);
  const visibleBottomPx = Math.min(vvOffsetTop + vvHeight, safeInnerHeight - bottomOffsetPx);

  const resolvedDefaultMaxHeight = defaultMaxHeight || (hasDetents ? '92vh' : '90vh');
  const parsedDefaultMaxPx = parseHeightCssToPx(resolvedDefaultMaxHeight, safeInnerHeight);
  const clampedMaxPx = Math.max(200, Math.min(Math.floor(parsedDefaultMaxPx), viewportCapPx || Math.floor(usableHeight)));

  if (detent === 'half') {
    const halfPx = HALF_DETENT_RATIO * safeInnerHeight;
    if (isKeyboardOpen || isCompactViewport) {
      const cappedHalfPx = isKeyboardOpen
        ? Math.min(Math.floor(halfPx), viewportCapPx)
        : viewportCapPx;
      return {
        keyboardInset,
        isKeyboardOpen,
        topOffsetPx,
        bottomOffsetPx,
        maxHeightPx: cappedHalfPx,
        maxHeight: `${cappedHalfPx}px`,
        height: undefined,
        visibleTopPx,
        visibleBottomPx,
      };
    }

    const closedHalfMaxPx = Math.min(Math.round(halfPx), viewportCapPx);
    return {
      keyboardInset,
      isKeyboardOpen,
      topOffsetPx,
      bottomOffsetPx,
      maxHeightPx: closedHalfMaxPx,
      maxHeight: `${closedHalfMaxPx}px`,
      height: `${closedHalfMaxPx}px`,
      visibleTopPx,
      visibleBottomPx,
    };
  }

  if (isKeyboardOpen || parsedDefaultMaxPx > viewportCapPx) {
    const constrainedMaxPx = Math.min(Math.floor(parsedDefaultMaxPx), viewportCapPx);
    return {
      keyboardInset,
      isKeyboardOpen,
      topOffsetPx,
      bottomOffsetPx,
      maxHeightPx: constrainedMaxPx,
      maxHeight: `${constrainedMaxPx}px`,
      height: undefined,
      visibleTopPx,
      visibleBottomPx,
    };
  }

  return {
    keyboardInset,
    isKeyboardOpen,
    topOffsetPx,
    bottomOffsetPx,
    maxHeightPx: clampedMaxPx,
    maxHeight: `${clampedMaxPx}px`,
    height: hasDetents && !isCompactViewport ? `${clampedMaxPx}px` : undefined,
    visibleTopPx,
    visibleBottomPx,
  };
}

function readViewportMetrics(
  defaultMaxHeight: string,
  detent: SheetDetent | undefined,
  hasDetents: boolean
): KeyboardSheetMetrics {
  if (typeof window === 'undefined') {
    return computeKeyboardSheetMetrics(640, 640, 0, defaultMaxHeight, detent, hasDetents);
  }
  const innerHeight = window.innerHeight || 640;
  const vv = window.visualViewport;
  const insetTopPx = readCssInsetPx('--ss-inset-top');
  const insetBottomPx = readCssInsetPx('--ss-inset-bottom');
  return computeKeyboardSheetMetrics(
    innerHeight,
    vv ? vv.height : innerHeight,
    vv ? vv.offsetTop : 0,
    defaultMaxHeight,
    detent,
    hasDetents,
    insetTopPx,
    insetBottomPx
  );
}

export interface BottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  contentClassName?: string;
  showHandle?: boolean;
  showCloseButton?: boolean;
  maxHeight?: string;
  detents?: SheetDetent[];
  defaultDetent?: SheetDetent;
  detent?: SheetDetent;
  onDetentChange?: (detent: SheetDetent) => void;
}

export const BottomSheet: React.FC<BottomSheetProps> = ({
  isOpen,
  onClose,
  title,
  description,
  children,
  footer,
  className,
  contentClassName,
  showHandle = true,
  showCloseButton = true,
  maxHeight = '90vh',
  detents,
  defaultDetent,
  detent: controlledDetent,
  onDetentChange,
}) => {
  const hasDetents = Boolean(detents && detents.length > 1);
  const [internalDetent, setInternalDetent] = React.useState<SheetDetent>(
    controlledDetent || defaultDetent || (detents && detents[0]) || 'full'
  );

  const currentDetent = controlledDetent || internalDetent;

  React.useEffect(() => {
    if (controlledDetent) {
      setInternalDetent(controlledDetent);
    }
  }, [controlledDetent]);

  const dragControls = useDragControls();
  const dragY = useMotionValue(0);

  const prevIsOpenRef = React.useRef(isOpen);
  React.useEffect(() => {
    if (!prevIsOpenRef.current && isOpen) {
      setInternalDetent(controlledDetent || defaultDetent || (detents && detents[0]) || 'full');
      dragY.set(0);
    }
    prevIsOpenRef.current = isOpen;
  }, [isOpen, controlledDetent, defaultDetent, dragY]);
  const sheetId = useId();
  const titleId = `${sheetId}-title`;
  const descId = `${sheetId}-desc`;

  const sheetRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const previousActiveElement = useRef<HTMLElement | null>(null);
  const focusScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const shouldReduceMotion = useReducedMotion();
  const [shouldRender, setShouldRender] = React.useState(isOpen);

  useEffect(() => {
    if (isOpen) {
      setShouldRender(true);
      return;
    }
    const timer = setTimeout(() => {
      setShouldRender(false);
    }, shouldReduceMotion ? 120 : 380);
    return () => clearTimeout(timer);
  }, [isOpen, shouldReduceMotion]);

  const [viewportMetrics, setViewportMetrics] = React.useState<KeyboardSheetMetrics>(() =>
    readViewportMetrics(maxHeight, currentDetent, hasDetents)
  );

  const scheduleFocusedControlScroll = React.useCallback(
    (target: Element | null) => {
      if (!(target instanceof HTMLElement)) return;
      if (!target.matches('input, textarea, select')) return;
      if (target instanceof HTMLInputElement && target.type === 'hidden') return;
      if (!sheetRef.current?.contains(target)) return;

      if (focusScrollTimerRef.current) {
        clearTimeout(focusScrollTimerRef.current);
      }

      focusScrollTimerRef.current = setTimeout(() => {
        focusScrollTimerRef.current = null;
        if (!sheetRef.current?.contains(target)) return;
        if (typeof target.scrollIntoView === 'function') {
          target.scrollIntoView({
            block: 'nearest',
            behavior: shouldReduceMotion ? 'auto' : 'smooth',
          });
        }
      }, 180);
    },
    [shouldReduceMotion]
  );

  // Track window.visualViewport changes while sheet is open so keyboard stays non-occluding on 360x640
  useEffect(() => {
    if (!isOpen) return;

    let prevVisibleHeight = viewportMetrics.maxHeightPx;

    const updateMetrics = () => {
      const next = readViewportMetrics(maxHeight, currentDetent, hasDetents);
      setViewportMetrics((prev) => {
        if (
          prev.keyboardInset === next.keyboardInset &&
          prev.isKeyboardOpen === next.isKeyboardOpen &&
          prev.topOffsetPx === next.topOffsetPx &&
          prev.bottomOffsetPx === next.bottomOffsetPx &&
          prev.maxHeightPx === next.maxHeightPx &&
          prev.maxHeight === next.maxHeight &&
          prev.height === next.height
        ) {
          return prev;
        }
        return next;
      });

      if (next.maxHeightPx < prevVisibleHeight && typeof document !== 'undefined') {
        scheduleFocusedControlScroll(document.activeElement);
      }
      prevVisibleHeight = next.maxHeightPx;
    };

    updateMetrics();

    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    vv?.addEventListener('resize', updateMetrics);
    vv?.addEventListener('scroll', updateMetrics);
    window.addEventListener('resize', updateMetrics);

    return () => {
      vv?.removeEventListener('resize', updateMetrics);
      vv?.removeEventListener('scroll', updateMetrics);
      window.removeEventListener('resize', updateMetrics);
      if (focusScrollTimerRef.current) {
        clearTimeout(focusScrollTimerRef.current);
        focusScrollTimerRef.current = null;
      }
    };
  }, [isOpen, maxHeight, currentDetent, hasDetents, scheduleFocusedControlScroll]);

  // Keep data-state="closed" synchronous on exiting AnimatePresence nodes so Back handler never double-fires
  useEffect(() => {
    if (sheetRef.current) {
      sheetRef.current.setAttribute('data-state', isOpen ? 'open' : 'closed');
      if (sheetRef.current.parentElement) {
        sheetRef.current.parentElement.style.pointerEvents = isOpen ? 'auto' : 'none';
      }
    }
    if (backdropRef.current) {
      backdropRef.current.style.pointerEvents = isOpen ? 'auto' : 'none';
    }
  }, [isOpen]);

  // Focus trap, Escape key listener, body scroll lock, and focus restoration
  useEffect(() => {
    if (!isOpen) return;

    previousActiveElement.current = document.activeElement as HTMLElement | null;

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const timer = setTimeout(() => {
      if (
        sheetRef.current &&
        (!sheetRef.current.contains(document.activeElement) ||
          document.activeElement === sheetRef.current)
      ) {
        closeBtnRef.current?.focus();
      }
    }, 50);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }

      if (e.key === 'Tab' && sheetRef.current) {
        const focusableElements = sheetRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];

        if (e.shiftKey) {
          if (document.activeElement === firstElement) {
            e.preventDefault();
            lastElement?.focus();
          }
        } else {
          if (document.activeElement === lastElement) {
            e.preventDefault();
            firstElement?.focus();
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      clearTimeout(timer);
      if (previousActiveElement.current) {
        previousActiveElement.current.focus();
      }
    };
  }, [isOpen, onClose]);

  const handleToggleDetent = () => {
    if (!hasDetents) return;
    const next: SheetDetent = currentDetent === 'half' ? 'full' : 'half';
    setInternalDetent(next);
    onDetentChange?.(next);
  };

  const handleDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (hasDetents) {
      if (info.offset.y > 70 || info.velocity.y > 350) {
        if (currentDetent === 'full' && detents!.includes('half')) {
          setInternalDetent('half');
          onDetentChange?.('half');
          dragY.set(0);
        } else {
          onClose();
        }
        return;
      } else if (info.offset.y < -40 || info.velocity.y < -250) {
        if (currentDetent === 'half' && detents!.includes('full')) {
          setInternalDetent('full');
          onDetentChange?.('full');
        }
      }
      dragY.set(0);
    } else {
      if (info.offset.y > 100 || info.velocity.y > 400) {
        onClose();
      } else {
        dragY.set(0);
      }
    }
  };

  const handleStripPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (shouldReduceMotion) return;
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('button[aria-label="Close sheet"], a, input, select, textarea')) {
      return;
    }
    dragY.stop();
    dragControls.start(e);
  };

  const springTransition = shouldReduceMotion
    ? { duration: 0 }
    : { duration: 0.15, ease: 'easeOut' as const };

  const isKeyboardOpen = viewportMetrics.isKeyboardOpen;

  if (!isOpen && !shouldRender) {
    return null;
  }

  const sheetElement = (
    <AnimatePresence onExitComplete={() => { if (!isOpen) setShouldRender(false); }}>
      {isOpen && (
        <motion.div
          key="bottom-sheet-root"
          data-sheet-root="true"
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: shouldReduceMotion ? 0 : 0.12 } }}
          className="fixed z-[70] flex items-end justify-center"
          style={{
            top: `${viewportMetrics.topOffsetPx}px`,
            bottom: `${viewportMetrics.bottomOffsetPx}px`,
            left: 'var(--ss-inset-left, 0px)',
            right: 'var(--ss-inset-right, 0px)',
            pointerEvents: isOpen ? 'auto' : 'none',
          }}
        >
          {/* Scrim Backdrop (flat, zero blur) */}
          <motion.div
            ref={backdropRef}
            initial={shouldReduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: shouldReduceMotion ? 0 : 0.15, ease: 'easeOut' }}
            onClick={isOpen ? onClose : undefined}
            style={{ pointerEvents: isOpen ? 'auto' : 'none' }}
            className="fixed inset-0 bg-black/30 dark:bg-black/60"
            aria-hidden="true"
          />

          {/* Bottom Sheet Drawer (opacity/transform only, <= 150ms) */}
          <motion.div
            ref={sheetRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={title ? titleId : undefined}
            aria-describedby={description ? descId : undefined}
            data-detent={hasDetents ? currentDetent : undefined}
            data-keyboard-open={isKeyboardOpen ? 'true' : undefined}
            initial={shouldReduceMotion ? false : { opacity: 0, y: 28 }}
            animate={shouldReduceMotion ? { opacity: 1, y: 0 } : { opacity: 1, y: 0 }}
            exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 28 }}
            transition={springTransition}
            drag="y"
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: Math.max(180, Math.round(viewportMetrics.maxHeightPx)) }}
            dragElastic={0}
            onDrag={() => {
              if (dragY.get() < 0) dragY.set(0);
            }}
            onDragEnd={handleDragEnd}
            onFocus={(e) => scheduleFocusedControlScroll(e.target)}
            style={{ y: dragY, maxHeight: viewportMetrics.maxHeight, height: viewportMetrics.height }}
            className={cn(
              'relative z-10 w-full max-w-[430px] mx-auto rounded-t-[32px] overflow-hidden flex flex-col',
              'bg-[var(--bg-sheet)] border-t border-x border-[var(--glass-border)] shadow-[var(--shadow-elevated)] backdrop-blur-[32px] backdrop-saturate-[1.8]',
              'focus:outline-none',
              className
            )}
            tabIndex={-1}
          >
            {/* Tactile Grabber (drag-to-dismiss ONLY from handle/header strip) */}
            {showHandle && (
              <div
                onPointerDown={handleStripPointerDown}
                data-sheet-drag-handle="true"
                className="w-full touch-none shrink-0"
              >
                {hasDetents ? (
                  <button
                    type="button"
                    onClick={handleToggleDetent}
                    className="w-full min-h-[44px] flex items-center justify-center cursor-pointer select-none group bg-transparent border-0 outline-none shrink-0"
                    aria-label={`Toggle sheet size (current: ${currentDetent})`}
                  >
                    <div className="w-10 h-1 rounded-full bg-[var(--text-tertiary)] opacity-40 group-hover:opacity-70 group-active:scale-95 transition-all duration-200" />
                  </button>
                ) : (
                  <div
                    aria-hidden="true"
                    className={cn(
                      'w-full flex items-center justify-center select-none shrink-0',
                      isKeyboardOpen ? 'pt-2 pb-1' : 'pt-3 pb-2'
                    )}
                  >
                    <div className="w-10 h-1 rounded-full bg-[var(--text-tertiary)] opacity-40" />
                  </div>
                )}
              </div>
            )}

            {/* Header (also accepts drag-to-dismiss gesture except close button) */}
            {(title || showCloseButton) && (
              <div
                onPointerDown={handleStripPointerDown}
                data-sheet-drag-header="true"
                className={cn(
                  'flex items-center justify-between border-b border-[var(--border-hairline)] shrink-0 touch-none select-none',
                  isKeyboardOpen ? 'px-4 py-2' : 'px-5 py-3'
                )}
              >
                <div className="flex-1 min-w-0 pr-2">
                  {title && (
                    <h2 id={titleId} className="type-headline font-semibold text-[var(--text-primary)] truncate">
                      {title}
                    </h2>
                  )}
                  {description && (
                    <p id={descId} className="type-footnote text-[var(--text-secondary)] truncate mt-0.5">
                      {description}
                    </p>
                  )}
                </div>

                {showCloseButton && (
                  <IconButton
                    ref={closeBtnRef}
                    aria-label="Close sheet"
                    variant="ghost"
                    size="sm"
                    onClick={onClose}
                    className="-mr-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    <X size={18} className="stroke-[1.5]" />
                  </IconButton>
                )}
              </div>
            )}

            {/* Scrollable Content Area (never steals drag-to-dismiss) */}
            <div
              ref={scrollContainerRef}
              className={cn(
                'flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y scroll-py-3 type-body text-[var(--text-primary)] space-y-4',
                isKeyboardOpen ? 'px-4 py-3' : 'px-5 py-4',
                contentClassName
              )}
            >
              {children}
            </div>

            {/* Modal Footer */}
            {footer && (
              <div
                className={cn(
                  'relative z-30 border-t border-[var(--border-hairline)] bg-transparent shrink-0',
                  isKeyboardOpen
                    ? 'px-4 pt-2.5 pb-2.5'
                    : 'px-5 pt-3.5 pb-[max(1.25rem,calc(var(--ss-inset-bottom,env(safe-area-inset-bottom,0px))+1rem))]'
                )}
              >
                {footer}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (typeof document !== 'undefined') {
    return createPortal(sheetElement, document.body);
  }
  return sheetElement;
};
