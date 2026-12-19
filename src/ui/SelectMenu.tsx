import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CaretDown, Check } from '@/ui/icons';
import { hapticSelection } from '@/core/haptics';
import { cn } from './utils';

export interface SelectMenuOption<T extends string = string> {
  value: T;
  label: string;
  hint?: string;
}

export interface SelectMenuProps<T extends string = string> {
  value: T;
  options: SelectMenuOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
  /** Classes for the trigger button. */
  className?: string;
  /** Show a leading icon inside the trigger. */
  icon?: React.ReactNode;
  /** Minimum width of the popup, in px. Defaults to the trigger's width (at least 180). */
  menuWidth?: number;
  placeholder?: string;
}

/**
 * App-styled replacement for a native <select>. Android draws native selects
 * as a full-width black dialog that ignores the app theme, so every dropdown
 * in the app goes through this instead.
 */
export function SelectMenu<T extends string = string>({
  value,
  options,
  onChange,
  ariaLabel,
  className,
  icon,
  menuWidth,
  placeholder = 'Choose',
}: SelectMenuProps<T>) {
  const [isOpen, setIsOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number; maxHeight: number }>({
    top: 0,
    left: 0,
    width: 200,
    maxHeight: 320,
  });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const current = options.find((o) => o.value === value);

  const place = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth || 360;
    const vh = window.innerHeight || 640;
    const width = Math.min(vw - 16, Math.max(menuWidth ?? rect.width, 180));
    const left = Math.max(8, Math.min(rect.right - width, vw - width - 8, rect.left));
    const wanted = options.length * 48 + 12;
    const below = vh - rect.bottom - 16;
    const above = rect.top - 16;
    const openBelow = below >= Math.min(wanted, 240) || below >= above;
    const maxHeight = Math.max(120, Math.min(wanted, openBelow ? below : above));
    const top = openBelow ? rect.bottom + 6 : rect.top - 6 - maxHeight;
    setCoords({ top, left, width, maxHeight });
  };

  useLayoutEffect(() => {
    if (isOpen) place();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onDown = (ev: MouseEvent | TouchEvent) => {
      const t = ev.target as Node | null;
      if (menuRef.current?.contains(t) || triggerRef.current?.contains(t)) return;
      setIsOpen(false);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onScroll = (ev: Event) => {
      if (menuRef.current?.contains(ev.target as Node)) return;
      setIsOpen(false);
    };
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('touchstart', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', place);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('touchstart', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', place);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const selected = menuRef.current?.querySelector<HTMLElement>('[aria-checked="true"]');
    selected?.focus();
  }, [isOpen]);

  const pick = (v: T) => {
    setIsOpen(false);
    if (v !== value) {
      try {
        hapticSelection();
      } catch {
        // ignore outside the app
      }
      onChange(v);
    }
    triggerRef.current?.focus();
  };

  const onMenuKey = (e: React.KeyboardEvent) => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? []);
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[(i + 1) % items.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      items[(i - 1 + items.length) % items.length]?.focus();
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen((o) => !o);
        }}
        className={cn(
          'inline-flex min-h-[44px] items-center gap-2 text-left outline-none cursor-pointer select-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
          className
        )}
      >
        {icon && <span className="shrink-0 flex items-center">{icon}</span>}
        <span className="flex-1 min-w-0 truncate">{current?.label ?? placeholder}</span>
        <CaretDown
          size={14}
          weight="bold"
          aria-hidden="true"
          className={cn('shrink-0 text-[var(--text-tertiary)] transition-transform', isOpen && 'rotate-180')}
        />
      </button>

      {isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={ariaLabel}
            data-ss-popover="true"
            onKeyDown={onMenuKey}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: coords.width,
              maxHeight: coords.maxHeight,
            }}
            className="z-[90] overflow-y-auto overscroll-contain rounded-[20px] glass-strong py-1.5"
          >
            {options.map((o) => {
              const selected = o.value === value;
              return (
                <button
                  key={o.value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  onClick={() => pick(o.value)}
                  className={cn(
                    'flex w-full min-h-[44px] items-center gap-3 px-4 py-2 text-left type-subhead outline-none transition-colors cursor-pointer',
                    'focus-visible:bg-[var(--accent-subtle)] hover:bg-[var(--accent-subtle)]',
                    selected ? 'font-semibold text-[var(--accent)]' : 'font-medium text-[var(--text-primary)]'
                  )}
                >
                  <span className="flex-1 min-w-0">
                    <span className="block truncate">{o.label}</span>
                    {o.hint && (
                      <span className="block truncate type-caption font-normal text-[var(--text-tertiary)]">
                        {o.hint}
                      </span>
                    )}
                  </span>
                  {selected && <Check size={16} weight="bold" aria-hidden="true" className="shrink-0" />}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}

export default SelectMenu;
