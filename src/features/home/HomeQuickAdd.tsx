import React, { Suspense, lazy, useEffect, useState } from 'react';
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

/**
 * Round "+" that floats just above the bottom bar on Home. Opens a short
 * list (expense, voice, lent, borrowed) and the matching form right here.
 */
export const HomeQuickAdd: React.FC = () => {
  const [menuOpen, setMenuOpen] = useState(false);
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
      <AnimatePresence>
        {menuOpen && (
          <motion.button
            key="scrim"
            type="button"
            aria-label="Close"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={() => setMenuOpen(false)}
            className="absolute inset-0 z-[51] cursor-default bg-black/25"
          />
        )}
      </AnimatePresence>

      <div className="pointer-events-none absolute inset-x-0 bottom-[calc(var(--ss-inset-bottom,env(safe-area-inset-bottom,0px))+86px)] z-[52] flex flex-col items-center gap-3">
        <AnimatePresence>
          {menuOpen && (
            <motion.div
              key="menu"
              role="menu"
              aria-label="Add"
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              className="pointer-events-auto w-[min(320px,calc(100vw-48px))] rounded-[24px] glass-strong p-1.5"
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
          )}
        </AnimatePresence>

        <button
          type="button"
          aria-label={menuOpen ? 'Close add menu' : 'Add expense or loan'}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => {
            hapticImpact('medium');
            setMenuOpen((o) => !o);
          }}
          className="pointer-events-auto flex h-14 w-14 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-foreground)] shadow-[0_10px_24px_-8px_var(--accent-glow)] ring-4 ring-[var(--bg-base)] outline-none transition-transform active:scale-90 focus-visible:ring-[var(--accent-subtle)]"
        >
          <Plus size={26} weight="bold" className={`transition-transform duration-200 ${menuOpen ? 'rotate-45' : ''}`} />
        </button>
      </div>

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
