import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Plus, Receipt, HandCoins, ArrowDownLeft, Microphone } from '@/ui/icons';
import { hapticImpact } from '@/core/haptics';

const LazyExpenseFormSheet = lazy(() =>
  import('../expenses/ExpenseFormSheet').then((m) => ({ default: m.ExpenseFormSheet }))
);
const LazyLendingFormSheet = lazy(() =>
  import('../lend/LendingFormSheet').then((m) => ({ default: m.LendingFormSheet }))
);

type Sheet = null | { kind: 'expense'; quick: 'add_expense' | 'voice' } | { kind: 'lend'; type: 'lent' | 'borrowed' };

/** Menu sits under the button, or above it when there isn't room below. */
function menuPosition(anchor: DOMRect): { left: number; width: number; top?: number; bottom?: number } {
  const MENU_H = 4 * 56 + 12;
  const below = anchor.bottom + 8;
  const fitsBelow = below + MENU_H < window.innerHeight - 96;
  return {
    left: anchor.left,
    width: anchor.width,
    ...(fitsBelow ? { top: below } : { bottom: window.innerHeight - anchor.top + 8 }),
  };
}

/**
 * The "Add" button on Home, between the balances and Recent. Opens a short
 * list (expense, voice, lent, borrowed) and the matching form right here.
 */
export const HomeQuickAdd: React.FC<{ className?: string }> = ({ className = '' }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [sheet, setSheet] = useState<Sheet>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const open = (next: Exclude<Sheet, null>) => {
    hapticImpact('light');
    setMenuOpen(false);
    setSheet(next);
  };

  const items = [
    { id: 'expense', label: 'Add expense', hint: 'Type it in', icon: <Receipt size={20} />, go: () => open({ kind: 'expense', quick: 'add_expense' }) },
    { id: 'voice', label: 'Say it', hint: 'One or many at once', icon: <Microphone size={20} />, go: () => open({ kind: 'expense', quick: 'voice' }) },
    { id: 'lent', label: 'I lent money', hint: 'Someone owes you', icon: <HandCoins size={20} />, go: () => open({ kind: 'lend', type: 'lent' }) },
    { id: 'borrowed', label: 'I borrowed', hint: 'You owe someone', icon: <ArrowDownLeft size={20} />, go: () => open({ kind: 'lend', type: 'borrowed' }) },
  ];

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={menuOpen ? 'Close add menu' : 'Add expense or loan'}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => {
          hapticImpact('medium');
          if (!menuOpen && buttonRef.current) setAnchor(buttonRef.current.getBoundingClientRect());
          setMenuOpen((o) => !o);
        }}
        className={`flex h-12 w-full items-center justify-center gap-1.5 rounded-full bg-[var(--accent)] type-subhead font-semibold text-[var(--accent-foreground)] outline-none transition-transform active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 ${className}`}
      >
        <Plus size={20} weight="bold" className={`transition-transform duration-200 ${menuOpen ? 'rotate-45' : ''}`} />
        Add
      </button>

      {createPortal(
        <AnimatePresence>
          {menuOpen && anchor && (
            <React.Fragment key="add-menu">
              <motion.button
                type="button"
                aria-label="Close"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
                onClick={() => setMenuOpen(false)}
                className="fixed inset-0 z-[51] cursor-default bg-black/25"
              />
              <motion.div
                role="menu"
                aria-label="Add"
                initial={{ opacity: 0, y: -8, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.98 }}
                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                style={menuPosition(anchor)}
                className="fixed z-[52] origin-top rounded-[24px] glass-strong p-1.5"
              >
                {items.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    role="menuitem"
                    onClick={it.go}
                    className="flex w-full min-h-[56px] items-center gap-3 rounded-[18px] px-3 text-left outline-none transition-colors hover:bg-[var(--accent-subtle)] focus-visible:bg-[var(--accent-subtle)] active:scale-[0.98]"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent-subtle)] text-[var(--accent)]">
                      {it.icon}
                    </span>
                    <span className="min-w-0">
                      <span className="block type-subhead font-semibold text-[var(--text-primary)]">{it.label}</span>
                      <span className="block type-caption text-[var(--text-tertiary)]">{it.hint}</span>
                    </span>
                  </button>
                ))}
              </motion.div>
            </React.Fragment>
          )}
        </AnimatePresence>,
        document.body
      )}

      <Suspense fallback={null}>
        {sheet?.kind === 'expense' && (
          <LazyExpenseFormSheet isOpen onClose={() => setSheet(null)} initialQuickAction={sheet.quick} />
        )}
        {sheet?.kind === 'lend' && (
          <LazyLendingFormSheet isOpen onClose={() => setSheet(null)} defaultType={sheet.type} />
        )}
      </Suspense>
    </>
  );
};

export default HomeQuickAdd;
