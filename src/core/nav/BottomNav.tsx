import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  House,
  Receipt,
  HandCoins,
  ChartPieSlice,
  ChatCircleDots,
} from '../../ui/icons';
import { TabId, TabItem } from './types';
import { cn } from '../../ui/utils';
import { HomeQuickAdd } from '../../features/home/HomeQuickAdd';

export const NAV_TABS: TabItem[] = [
  { id: 'home', label: 'Home', icon: House },
  { id: 'expenses', label: 'Expenses', icon: Receipt },
  { id: 'lend', label: 'Lend', icon: HandCoins },
  { id: 'summary', label: 'Summary', icon: ChartPieSlice },
  { id: 'chat', label: 'Chat', icon: ChatCircleDots },
];

export interface BottomNavProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  className?: string;
  hideOnScroll?: boolean;
}

interface NavItemProps {
  tab: TabItem;
  isActive: boolean;
  onSelect: (id: TabId) => void;
}

const NavItem: React.FC<NavItemProps> = ({ tab, isActive, onSelect }) => {
  const Icon = tab.icon;

  return (
    <button
      type="button"
      role="tab"
      id={`nav-tab-${tab.id}`}
      aria-controls={isActive ? `nav-tabpanel-${tab.id}` : undefined}
      aria-selected={isActive}
      aria-label={tab.label}
      tabIndex={isActive ? 0 : -1}
      onClick={() => onSelect(tab.id)}
      className={cn(
        'relative z-10 flex-1 min-h-[52px] min-w-[44px] h-[52px] py-1 px-1 flex flex-col items-center justify-center rounded-[22px] transition-colors duration-150 group outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer select-none'
      )}
    >

      {/* Material Symbols Outlined Icon */}
      <div className="relative z-10 flex flex-col items-center justify-center pointer-events-none">
        <Icon
          size={24}
          weight={isActive ? 'fill' : 'regular'}
          className={cn(
            'transition-colors duration-150',
            isActive
              ? 'text-[var(--accent)]'
              : 'text-[var(--text-tertiary)] group-hover:text-[var(--text-secondary)]'
          )}
        />
      </div>

      {/* Label with typography token */}
      <span
        className={cn(
          'relative z-10 type-caption tracking-tight mt-0.5 transition-colors duration-150 pointer-events-none',
          isActive
            ? 'text-[var(--accent)] font-semibold'
            : 'text-[var(--text-tertiary)] group-hover:text-[var(--text-secondary)]'
        )}
      >
        {tab.label}
      </span>
    </button>
  );
};

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  onTabChange,
  className,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const activeIndex = Math.max(0, NAV_TABS.findIndex((t) => t.id === activeTab));

  const handleKeyDown = (e: React.KeyboardEvent) => {
    const currentIndex = NAV_TABS.findIndex((t) => t.id === activeTab);
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIndex = (currentIndex + 1) % NAV_TABS.length;
      onTabChange(NAV_TABS[nextIndex].id);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      const prevIndex = (currentIndex - 1 + NAV_TABS.length) % NAV_TABS.length;
      onTabChange(NAV_TABS[prevIndex].id);
    }
  };

  return (
    <nav
      role="tablist"
      aria-label="App navigation"
      onKeyDown={handleKeyDown}
      className={cn(
        'w-full px-4 pt-1 pb-[calc(var(--ss-inset-bottom,env(safe-area-inset-bottom,0px))+12px)] select-none z-50 pointer-events-none',
        className
      )}
    >
      {/* Solid strip from the middle of the bar to the screen edge, so lists don't peek out underneath. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 top-[45%] bg-gradient-to-b from-transparent to-[var(--bg-base)] to-[18%]"
      />
      <div className="relative pointer-events-none max-w-[400px] mx-auto">
        <HomeQuickAdd active={activeTab === 'home'} />
        <div className="glass-strong relative pointer-events-auto rounded-[28px] p-1.5">
          <div className="relative flex w-full items-center">
            <motion.span
              aria-hidden="true"
              initial={false}
              animate={{ x: `${activeIndex * 100}%` }}
              transition={prefersReducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 500, damping: 40 }}
              style={{ width: `${100 / NAV_TABS.length}%` }}
              className="pointer-events-none absolute inset-y-0 left-0 rounded-[22px] bg-[var(--accent-subtle)]"
            />
            {NAV_TABS.map((tab) => (
              <NavItem
                key={tab.id}
                tab={tab}
                isActive={activeTab === tab.id}
                onSelect={onTabChange}
              />
            ))}
          </div>
        </div>
      </div>
    </nav>
  );
};

export default BottomNav;
