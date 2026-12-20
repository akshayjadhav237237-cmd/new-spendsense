import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Plus, Receipt, ArrowUpRight, ArrowDownLeft, Microphone } from '@/ui/icons';
import { hapticImpact } from '@/core/haptics';

const LazyExpenseFormSheet = lazy(() =>
  import('../expenses/ExpenseFormSheet').then((m) => ({ default: m.ExpenseFormSheet }))
);
const LazyLendingFormSheet = lazy(() =>
  import('../lend/LendingFormSheet').then((m) => ({ default: m.LendingFormSheet }))
);

type Sheet = null | { kind: 'expense'; quick: 'add_expense' | 'voice' } | { kind: 'lend'; type: 'lent' | 'borrowed' };

const RADIAL_ANGLES_DEG = [-65, -22, 22, 65] as const;
const RADIAL_RADIUS_PX = 92;

function getRadialOffset(angleDeg: number): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: Math.round(RADIAL_RADIUS_PX * Math.sin(rad) * 10) / 10,
    y: Math.round(-RADIAL_RADIUS_PX * Math.cos(rad) * 10) / 10,
  };
}

export interface HomeQuickAddProps {
  active: boolean;
}

/**
 * Semicircle trigger docked to the top centre of the bottom navigation pill (Home tab only).
 * Opens a portal-rendered radial menu with icon-only actions for Expense, Lent, Borrowed, and Voice.
 */
export const HomeQuickAdd: React.FC<HomeQuickAddProps> = ({ active }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const prefersReducedMotion = useReducedMotion();

  // Hide and close menu when leaving the Home tab.
  useEffect(() => {
    if (!active && menuOpen) {
      setMenuOpen(false);
    }
  }, [active, menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        buttonRef.current?.focus();
      }
    };
    const updateAnchor = () => {
      if (buttonRef.current) {
        setAnchor(buttonRef.current.getBoundingClientRect());
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', updateAnchor);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', updateAnchor);
    };
  }, [menuOpen]);

  const toggleMenu = () => {
    hapticImpact('medium');
    if (!menuOpen && buttonRef.current) {
      setAnchor(buttonRef.current.getBoundingClientRect());
    }
    setMenuOpen((open) => !open);
  };

  const openFlow = (next: Exclude<Sheet, null>) => {
    hapticImpact('light');
    setMenuOpen(false);
    setSheet(next);
  };

  const actions = [
    {
      id: 'expense',
      label: 'Add expense',
      icon: <Receipt size={22} weight="regular" aria-hidden="true" />,
      angle: RADIAL_ANGLES_DEG[0],
      onSelect: () => openFlow({ kind: 'expense', quick: 'add_expense' }),
    },
    {
      id: 'lent',
      label: 'I lent money',
      icon: <ArrowUpRight size={22} weight="regular" aria-hidden="true" />,
      angle: RADIAL_ANGLES_DEG[1],
      onSelect: () => openFlow({ kind: 'lend', type: 'lent' }),
    },
    {
      id: 'borrowed',
      label: 'I borrowed money',
      icon: <ArrowDownLeft size={22} weight="regular" aria-hidden="true" />,
      angle: RADIAL_ANGLES_DEG[2],
      onSelect: () => openFlow({ kind: 'lend', type: 'borrowed' }),
    },
    {
      id: 'voice',
      label: 'Add by voice',
      icon: <Microphone size={22} weight="regular" aria-hidden="true" />,
      angle: RADIAL_ANGLES_DEG[3],
      onSelect: () => openFlow({ kind: 'expense', quick: 'voice' }),
    },
  ];

  // Centre of the semicircle docked on the nav pill's top edge.
  const originX = anchor ? anchor.left + anchor.width / 2 : 0;
  const originY = anchor ? anchor.bottom - 14 : 0;

  return (
    <>
      {active && (
        <button
          ref={buttonRef}
          type="button"
          data-testid="home-radial-trigger"
          aria-label={menuOpen ? 'Close add menu' : 'Add expense or loan'}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={toggleMenu}
          // Hit area is 56x44 extending strictly ABOVE the nav pill so it never steals taps from the Lend tab below.
          className="pointer-events-auto absolute left-1/2 bottom-full z-10 flex h-[44px] w-[56px] -translate-x-1/2 items-end justify-center bg-transparent outline-none cursor-pointer group"
        >
          <span
            className={`glass-hero ss-semicircle-shadow flex h-[28px] w-[56px] items-center justify-center rounded-t-full group-focus-visible:ring-2 group-focus-visible:ring-[var(--accent)] ${
              menuOpen ? 'opacity-0' : 'opacity-100'
            }`}
          >
            <Plus
              size={20}
              weight="bold"
              aria-hidden="true"
              className={`translate-y-[1px] text-[var(--hero-foreground)] ${
                prefersReducedMotion ? '' : 'transition-transform duration-200'
              } ${menuOpen ? 'rotate-45' : ''}`}
            />
          </span>
        </button>
      )}

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {active && menuOpen && anchor && (
              <React.Fragment key="home-radial-menu">
                {/* Scrim with subtle blur — tapping anywhere outside closes the menu */}
                <motion.button
                  type="button"
                  aria-label="Close add menu"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: prefersReducedMotion ? 0.12 : 0.18 }}
                  onClick={() => setMenuOpen(false)}
                  className="fixed inset-0 z-[51] cursor-default bg-[var(--bg-scrim)] backdrop-blur-[2px]"
                />

                {/* 4 round 48px icon-only buttons arcing upward behind the semicircle */}
                <div
                  role="menu"
                  aria-label="Quick add"
                  className="pointer-events-none fixed inset-0 z-[52]"
                >
                  {actions.map((action, idx) => {
                    const target = getRadialOffset(action.angle);
                    return (
                      <motion.button
                        key={action.id}
                        type="button"
                        role="menuitem"
                        aria-label={action.label}
                        data-testid={`home-radial-${action.id}`}
                        initial={
                          prefersReducedMotion
                            ? { opacity: 0, x: target.x, y: target.y }
                            : { opacity: 0, x: 0, y: 0, scale: 0.4 }
                        }
                        animate={
                          prefersReducedMotion
                            ? { opacity: 1, x: target.x, y: target.y }
                            : { opacity: 1, x: target.x, y: target.y, scale: 1 }
                        }
                        exit={
                          prefersReducedMotion
                            ? { opacity: 0, x: target.x, y: target.y }
                            : { opacity: 0, x: 0, y: 0, scale: 0.4 }
                        }
                        transition={
                          prefersReducedMotion
                            ? { duration: 0.14 }
                            : {
                                type: 'spring',
                                stiffness: 460,
                                damping: 28,
                                delay: idx * 0.03,
                              }
                        }
                        onClick={action.onSelect}
                        style={{
                          position: 'fixed',
                          left: `${originX - 24}px`,
                          top: `${originY - 24}px`,
                        }}
                        className="pointer-events-auto flex h-12 w-12 min-h-[48px] min-w-[48px] items-center justify-center rounded-full glass-strong text-[var(--text-primary)] outline-none cursor-pointer transition-colors hover:text-[var(--accent)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                      >
                        {action.icon}
                      </motion.button>
                    );
                  })}
                </div>

                {/* Active semicircle rendered above the scrim so + stays crisp and rotated 45° into × */}
                <button
                  type="button"
                  aria-label="Close add menu"
                  onClick={() => setMenuOpen(false)}
                  style={{
                    position: 'fixed',
                    left: `${anchor.left}px`,
                    top: `${anchor.top}px`,
                    width: `${anchor.width}px`,
                    height: `${anchor.height}px`,
                  }}
                  className="pointer-events-auto z-[53] flex items-end justify-center bg-transparent outline-none cursor-pointer focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  <span className="glass-hero ss-semicircle-shadow flex h-[28px] w-[56px] items-center justify-center rounded-t-full">
                    <Plus
                      size={20}
                      weight="bold"
                      aria-hidden="true"
                      className={`translate-y-[1px] rotate-45 text-[var(--hero-foreground)] ${
                        prefersReducedMotion ? '' : 'transition-transform duration-200'
                      }`}
                    />
                  </span>
                </button>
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
