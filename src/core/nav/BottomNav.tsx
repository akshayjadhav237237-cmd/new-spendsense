import React from 'react';
import {
  House,
  Receipt,
  HandCoins,
  ChartPieSlice,
  ChatCircleDots,
} from '../../ui/icons';
import { TabId, TabItem } from './types';
import { cn } from '../../ui/utils';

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
        'relative flex-1 min-h-[48px] min-w-[44px] h-12 py-1 px-1 flex flex-col items-center justify-center rounded-full transition-colors duration-150 group outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer select-none',
        isActive && 'bg-[var(--accent-subtle)] border border-[var(--border-hairline)]'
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
      aria-label="App Navigation"
      onKeyDown={handleKeyDown}
      className={cn(
        'w-full px-4 pt-1 pb-[calc(var(--ss-inset-bottom,env(safe-area-inset-bottom,0px))+12px)] select-none z-50 bg-[var(--bg-base)] border-t border-[var(--border-hairline)]',
        className
      )}
    >
      <div className="flex items-center justify-around max-w-[400px] mx-auto bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-full p-1">
        {NAV_TABS.map((tab) => (
          <NavItem
            key={tab.id}
            tab={tab}
            isActive={activeTab === tab.id}
            onSelect={onTabChange}
          />
        ))}
      </div>
    </nav>
  );
};

export default BottomNav;
