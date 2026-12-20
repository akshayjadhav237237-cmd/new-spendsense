import { useEffect, useRef, type RefObject } from 'react';

export interface UseFocusTrapOptions {
  /** Element to focus shortly after activation. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Only move initial focus if focus is not already inside containerRef (or sits on containerRef itself). */
  onlyFocusIfOutside?: boolean;
  /** CSS selector matching focusable elements inside containerRef. */
  focusableSelector?: string;
  /** Attach the Tab listener in the capture phase. */
  capture?: boolean;
  /** Stop propagation (and immediate propagation) on Tab events handled by the trap. */
  stopPropagation?: boolean;
  /** Focus the container when no focusables exist or pull focus back if outside the container. */
  fallbackToContainer?: boolean;
}

const DEFAULT_SELECTOR =
  'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

export function useFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  active: boolean,
  options: UseFocusTrapOptions = {}
): void {
  const previousActiveElement = useRef<HTMLElement | null>(null);
  const wasActive = useRef(false);
  // Record the opener while rendering, before an autoFocus child takes focus on commit.
  if (active && !wasActive.current && typeof document !== 'undefined') {
    previousActiveElement.current = document.activeElement as HTMLElement | null;
  }
  wasActive.current = active;
  const {
    initialFocusRef,
    onlyFocusIfOutside = false,
    focusableSelector = DEFAULT_SELECTOR,
    capture = false,
    stopPropagation = false,
    fallbackToContainer = false,
  } = options;

  useEffect(() => {
    if (!active) return;

    const timer = setTimeout(() => {
      if (!onlyFocusIfOutside) {
        initialFocusRef?.current?.focus();
        return;
      }
      if (
        containerRef.current &&
        (!containerRef.current.contains(document.activeElement) ||
          document.activeElement === containerRef.current)
      ) {
        initialFocusRef?.current?.focus();
      }
    }, 50);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !containerRef.current) return;

      if (stopPropagation) {
        e.stopPropagation();
        e.stopImmediatePropagation();
      }

      const focusableElements =
        containerRef.current.querySelectorAll<HTMLElement>(focusableSelector);

      if (fallbackToContainer && focusableElements.length === 0) {
        e.preventDefault();
        containerRef.current.focus();
        return;
      }

      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];

      if (fallbackToContainer && !containerRef.current.contains(document.activeElement)) {
        e.preventDefault();
        (e.shiftKey ? lastElement : firstElement)?.focus();
        return;
      }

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
    };

    window.addEventListener('keydown', handleKeyDown, capture);

    return () => {
      window.removeEventListener('keydown', handleKeyDown, capture);
      clearTimeout(timer);
      if (previousActiveElement.current) {
        previousActiveElement.current.focus();
      }
    };
  }, [
    active,
    containerRef,
    initialFocusRef,
    onlyFocusIfOutside,
    focusableSelector,
    capture,
    stopPropagation,
    fallbackToContainer,
  ]);
}
