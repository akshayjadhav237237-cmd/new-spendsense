import React, { Suspense, lazy, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Receipt, Microphone } from '@/ui/icons';
import { hapticImpact } from '@/core/haptics';

const LazyExpenseFormSheet = lazy(() =>
  import('../expenses/ExpenseFormSheet').then((m) => ({ default: m.ExpenseFormSheet }))
);
const LazyLendingFormSheet = lazy(() =>
  import('../lend/LendingFormSheet').then((m) => ({ default: m.LendingFormSheet }))
);

type Sheet = null | { kind: 'expense'; quick: 'add_expense' | 'voice' } | { kind: 'lend'; type: 'lent' | 'borrowed' };

const RADIAL_ANGLES_DEG = [-65, -22, 22, 65] as const;
const RADIAL_RADIUS_PX = 104;

function getRadialOffset(angleDeg: number): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: Math.round(RADIAL_RADIUS_PX * Math.sin(rad) * 10) / 10,
    y: Math.round(-RADIAL_RADIUS_PX * Math.cos(rad) * 10) / 10,
  };
}

/**
 * Monochrome line-art banknote with a centered circle and outgoing up-right arrow
 * at the bottom-right corner, matching the Lend tab icon stroke weight.
 */
const LendBanknoteIcon: React.FC = () => {
  const maskId = useId();
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <defs>
        <mask id={maskId}>
          <rect x="0" y="0" width="24" height="24" fill="white" />
          <rect x="14.5" y="12.25" width="8.5" height="9" rx="1.5" fill="black" />
        </mask>
      </defs>
      <g mask={`url(#${maskId})`}>
        <rect x="2.5" y="4.5" width="18" height="11.5" rx="2" />
        <circle cx="11.5" cy="10.25" r="2" />
      </g>
      <path d="M16 19.5L21 14.5" />
      <path d="M17 14.5H21V18.5" />
    </svg>
  );
};

/**
 * Matching monochrome line-art banknote with a centered circle and incoming down-left
 * arrow at the bottom-left corner.
 */
const BorrowBanknoteIcon: React.FC = () => {
  const maskId = useId();
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <defs>
        <mask id={maskId}>
          <rect x="0" y="0" width="24" height="24" fill="white" />
          <rect x="1" y="12.25" width="8.5" height="9" rx="1.5" fill="black" />
        </mask>
      </defs>
      <g mask={`url(#${maskId})`}>
        <rect x="3.5" y="4.5" width="18" height="11.5" rx="2" />
        <circle cx="12.5" cy="10.25" r="2" />
      </g>
      <path d="M8 14.5L3 19.5" />
      <path d="M7 19.5H3V15.5" />
    </svg>
  );
};

export interface HomeQuickAddProps {
  active: boolean;
}

/**
 * Semicircle trigger docked flush to the top center of the bottom navigation pill (Home tab only).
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
      icon: <LendBanknoteIcon />,
      angle: RADIAL_ANGLES_DEG[1],
      onSelect: () => openFlow({ kind: 'lend', type: 'lent' }),
    },
    {
      id: 'borrowed',
      label: 'I borrowed money',
      icon: <BorrowBanknoteIcon />,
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

  // Center of the semicircle's flat base docked flush on the nav pill's top edge.
  const originX = anchor ? anchor.left + anchor.width / 2 : 0;
  const originY = anchor ? anchor.bottom : 0;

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
          // 96x48 upward semicircle sits strictly ABOVE the nav pill so it never steals taps from the Lend tab below.
          className="glass-hero ss-semicircle-shadow pointer-events-auto absolute left-1/2 bottom-full z-10 flex h-12 w-24 -translate-x-1/2 items-center justify-center rounded-t-full outline-none cursor-pointer focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={`w-6 h-6 translate-y-[4px] text-[var(--hero-foreground)] ${
              prefersReducedMotion ? '' : 'transition-transform duration-200'
            } ${menuOpen ? 'rotate-45' : ''}`}
          >
            <path d="M12 5v14" />
            <path d="M5 12h14" />
          </svg>
        </button>
      )}

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {active && menuOpen && anchor && (
              <React.Fragment key="home-radial-menu">
                {/* Scrim sits at z-40 so it dims/blurs only page content behind the z-50 bottom nav bar */}
                <motion.button
                  type="button"
                  aria-label="Close add menu"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: prefersReducedMotion ? 0.12 : 0.18 }}
                  onClick={() => setMenuOpen(false)}
                  className="fixed inset-0 z-40 cursor-default bg-[var(--bg-scrim)] backdrop-blur-[2px]"
                />

                {/* 4 round 48px icon-only buttons stay sharp at z-50 above the z-40 scrim */}
                <div
                  role="menu"
                  aria-label="Quick add"
                  data-ss-popover="true"
                  className="pointer-events-none fixed inset-0 z-50"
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
