import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DotsThreeVertical } from '@/ui/icons';
import { cn } from './utils';

export interface RowActionMenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  destructive?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export interface RowActionMenuProps {
  items: RowActionMenuItem[];
  ariaLabel: string;
  className?: string;
}

export const RowActionMenu: React.FC<RowActionMenuProps> = ({
  items,
  ariaLabel,
  className,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const visibleItems = items.filter((item) => !item.disabled);

  const openMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (isOpen) {
      setIsOpen(false);
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 176;
    const estHeight = visibleItems.length * 46 + 12;
    const vw = window.innerWidth || 360;
    const vh = window.innerHeight || 640;

    const left = Math.max(8, Math.min(rect.right - menuWidth, vw - menuWidth - 8));
    const preferBelow = rect.bottom + 4 + estHeight <= vh - 8;
    const top = preferBelow
      ? rect.bottom + 4
      : Math.max(8, rect.top - estHeight - 4);

    setCoords({ top, left });
    setIsOpen(true);
  };

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (ev: MouseEvent | TouchEvent) => {
      const target = ev.target as Node | null;
      if (
        menuRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return;
      }
      setIsOpen(false);
    };

    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleScroll = () => setIsOpen(false);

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
  }, [isOpen]);

  if (visibleItems.length === 0) return null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={openMenu}
        className={cn(
          'min-w-[44px] min-h-[44px] w-11 h-11 rounded-xl flex items-center justify-center shrink-0 touch-pan-y',
          'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-elevated)]',
          'transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer select-none',
          className
        )}
      >
        <DotsThreeVertical size={20} weight="bold" aria-hidden="true" />
      </button>

      {isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            data-ss-popover="true"
            aria-label={ariaLabel}
            style={{
              position: 'fixed',
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              width: '176px',
            }}
            className="z-[75] py-1.5 rounded-2xl bg-[var(--bg-base)] border border-[var(--border-hairline)] shadow-[var(--shadow-elevated)] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {visibleItems.map((item) => (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  setIsOpen(false);
                  item.onSelect();
                }}
                className={cn(
                  'w-full min-h-[44px] px-3.5 py-2 flex items-center gap-2.5 text-left type-subhead font-medium transition-colors cursor-pointer outline-none focus-visible:bg-[var(--bg-surface-elevated)]',
                  item.destructive
                    ? 'text-[var(--semantic-expense-fg)] hover:bg-[var(--semantic-expense-bg)]'
                    : 'text-[var(--text-primary)] hover:bg-[var(--bg-surface-elevated)]'
                )}
              >
                {item.icon && <span className="shrink-0 flex items-center">{item.icon}</span>}
                <span className="flex-1 min-w-0 break-words leading-snug">{item.label}</span>
              </button>
            ))}
          </div>,
          document.body
        )}
    </>
  );
};

export default RowActionMenu;
