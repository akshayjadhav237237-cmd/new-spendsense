import { useEffect, type RefObject } from 'react';

export interface UseDismissOnOutsideOptions {
  /** Ref to restore focus to when dismissed with Escape. */
  returnFocusRef?: RefObject<HTMLElement | null>;
  /** Ignore scroll events whose target lives inside this ref. */
  ignoreScrollInsideRef?: RefObject<HTMLElement | null>;
}

export function useDismissOnOutside(
  refs: ReadonlyArray<RefObject<HTMLElement | null>>,
  open: boolean,
  onDismiss: () => void,
  options: UseDismissOnOutsideOptions = {}
): void {
  const { returnFocusRef, ignoreScrollInsideRef } = options;

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (ev: MouseEvent | TouchEvent) => {
      const target = ev.target as Node | null;
      if (refs.some((r) => r.current?.contains(target))) {
        return;
      }
      onDismiss();
    };

    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        onDismiss();
        returnFocusRef?.current?.focus();
      }
    };

    const handleScroll = (ev: Event) => {
      if (ignoreScrollInsideRef?.current?.contains(ev.target as Node)) {
        return;
      }
      onDismiss();
    };

    document.addEventListener('mousedown', handlePointerDown, true);
    document.addEventListener('touchstart', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('scroll', handleScroll, true);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown, true);
      document.removeEventListener('touchstart', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [open, onDismiss, refs, returnFocusRef, ignoreScrollInsideRef]);
}
