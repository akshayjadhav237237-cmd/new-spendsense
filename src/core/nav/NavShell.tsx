import React, { useState, useRef, useEffect, useCallback, Suspense, lazy } from 'react';
import { TabId, TAB_ORDER } from './types';
import { BottomNav } from './BottomNav';
import { PageTransition } from './PageTransition';
import { executeBackButtonPolicy, BackButtonOutcome } from './backButtonPolicy';
import { resolveWidgetDeepLinkRoute } from '../data/dataEvents';
import { HomeScreen } from '../../features/home';
import { cn } from '../../ui/utils';

// Lazy route chunks for non-Home tabs (direct files so barrels don't pull sheets into tab chunks)
const ExpensesScreen = lazy(() => import('../../features/expenses/ExpensesScreen').then(m => ({ default: m.ExpensesScreen })));
const LendScreen = lazy(() => import('../../features/lend/LendScreen').then(m => ({ default: m.LendScreen })));
const SummaryScreen = lazy(() => import('../../features/summary/SummaryScreen').then(m => ({ default: m.SummaryScreen })));
const ChatScreen = lazy(() => import('../../features/chat/ChatScreen').then(m => ({ default: m.ChatScreen })));

// Glass Skeleton Loader during chunk resolution
const TabChunkFallback: React.FC = () => (
  <div className="flex-1 flex flex-col p-4 space-y-4">
    <div className="h-16 w-full rounded-[24px] bg-[var(--bg-surface-elevated)] opacity-60" />
    <div className="h-32 w-full rounded-[24px] bg-[var(--bg-surface-elevated)] opacity-50" />
    <div className="h-48 w-full rounded-[24px] bg-[var(--bg-surface-elevated)] opacity-40" />
  </div>
);

export interface NavShellProps {
  initialTab?: TabId;
  activeTab?: TabId;
  onTabChange?: (tab: TabId) => void;
  className?: string;
  onOpenThemeSettings?: () => void;
}

export const NavShell: React.FC<NavShellProps> = ({
  initialTab = 'home' as TabId,
  activeTab: controlledTab,
  onTabChange,
  className,
  onOpenThemeSettings,
}) => {
  const [internalTab, setInternalTab] = useState<TabId>(initialTab);

  const currentTab = controlledTab !== undefined ? controlledTab : internalTab;

  // Track previous tab for directional page slide transitions
  const prevTabRef = useRef<TabId>(currentTab);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [direction, setDirection] = useState<number>(0);

  const handleTabChange = useCallback(
    (nextTab: TabId) => {
      if (nextTab !== prevTabRef.current) {
        const prevIdx = TAB_ORDER[prevTabRef.current] ?? 0;
        const nextIdx = TAB_ORDER[nextTab] ?? 0;
        const dir = nextIdx > prevIdx ? 1 : nextIdx < prevIdx ? -1 : 0;
        setDirection(dir);
        prevTabRef.current = nextTab;
      }
      if (controlledTab === undefined) {
        setInternalTab(nextTab);
      }
      onTabChange?.(nextTab);
    },
    [controlledTab, onTabChange]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const win = window as Window & { __ssHandleBackButton?: () => BackButtonOutcome };
    const handler = () => executeBackButtonPolicy();
    win.__ssHandleBackButton = handler;
    return () => {
      if (win.__ssHandleBackButton === handler) {
        delete win.__ssHandleBackButton;
      }
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const applyDeepLink = (detail: any) => {
      if (!detail) return;
      const target = resolveWidgetDeepLinkRoute(detail);
      const win = window as any;
      delete win.__SpendSensePendingDeepLink__;
      handleTabChange(target.tab as TabId);
      if (target.modal) {
        win.__SpendSensePendingExpenseModal__ = target.modal;
        win.dispatchEvent(new CustomEvent('spendsense:open-expense-action', { detail: { modal: target.modal, categoryId: target.categoryId } }));
      }
    };

    const pending = (window as any).__SpendSensePendingDeepLink__;
    if (pending) {
      applyDeepLink(pending);
    }

    const onDeepLink = (ev: Event) => {
      applyDeepLink((ev as CustomEvent).detail);
    };
    const closeOpenSheets = () => {
      window.dispatchEvent(new CustomEvent('spendsense:close-overlays'));
      const sheets = document.querySelectorAll('[data-sheet-root="true"]');
      sheets.forEach((sheet) => {
        const closeBtn = sheet.querySelector<HTMLButtonElement>(
          'button[aria-label="Close sheet"], button[aria-label="Close"], button[aria-label="Dismiss"], [data-ss-close]'
        );
        if (closeBtn) {
          closeBtn.click();
        } else {
          sheet.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        }
      });
    };

    const onOpenTab = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail || {};
      const tab = detail.tab;
      if (detail.closeOverlays || detail.subView === 'sms') {
        closeOpenSheets();
      }
      if (tab === 'home' || tab === 'expenses' || tab === 'lend' || tab === 'summary' || tab === 'chat') {
        handleTabChange(tab as TabId);
      }
      if (detail.subView === 'sms') {
        const smsView = {
          section: detail.section === 'review' ? 'review' : 'auto',
          highlightIds: Array.isArray(detail.highlightIds) ? detail.highlightIds : [],
          ts: Date.now(),
        };
        (window as any).__SpendSensePendingSmsView__ = smsView;
        window.dispatchEvent(new CustomEvent('spendsense:open-sms-activity', { detail: smsView }));
      }
    };
    window.addEventListener('spendsense:deep-link', onDeepLink);
    window.addEventListener('spendsense:open-tab', onOpenTab);
    return () => {
      window.removeEventListener('spendsense:deep-link', onDeepLink);
      window.removeEventListener('spendsense:open-tab', onOpenTab);
    };
  }, []);

  useEffect(() => {
    if (controlledTab !== undefined && controlledTab !== prevTabRef.current) {
      const prevIdx = TAB_ORDER[prevTabRef.current] ?? 0;
      const nextIdx = TAB_ORDER[controlledTab] ?? 0;
      const dir = nextIdx > prevIdx ? 1 : nextIdx < prevIdx ? -1 : 0;
      setDirection(dir);
      prevTabRef.current = controlledTab;
    }
  }, [controlledTab]);

  // Each tab starts at the top instead of inheriting the previous tab's scroll position
  useEffect(() => {
    if (scrollerRef.current) scrollerRef.current.scrollTop = 0;
  }, [currentTab]);

  const renderScreen = () => {
    switch (currentTab) {
      case 'home':
        return <HomeScreen onNavigateTab={handleTabChange} onOpenThemeSettings={onOpenThemeSettings} />;
      case 'expenses':
        return <ExpensesScreen />;
      case 'lend':
        return <LendScreen />;
      case 'summary':
        return <SummaryScreen />;
      case 'chat':
        return <ChatScreen />;
      default:
        return <HomeScreen onNavigateTab={handleTabChange} onOpenThemeSettings={onOpenThemeSettings} />;
    }
  };

  return (
    <div className={cn('flex justify-center h-full w-full ss-ambient text-[var(--text-primary)] overflow-hidden', className)}>
      <main
        data-active-tab={currentTab}
        className="w-full max-w-[430px] h-full flex flex-col relative mx-auto overflow-hidden"
      >
        {/* Main scrollable page screen container with animated directional page transitions */}
        <div
          ref={scrollerRef}
          role="tabpanel"
          id={`nav-tabpanel-${currentTab}`}
          aria-labelledby={`nav-tab-${currentTab}`}
          className={cn(
            'flex-1 min-h-0 min-w-0 relative flex flex-col',
            currentTab === 'chat' ? 'overflow-hidden' : 'overflow-y-auto overflow-x-hidden no-scrollbar'
          )}
        >
          <PageTransition
            tabKey={currentTab}
            direction={direction}
            className={cn('flex-1 flex flex-col w-full', currentTab === 'chat' ? 'min-h-0 pb-[calc(5.5rem+var(--ss-inset-bottom,0px))]' : 'ss-screen-pad')}
          >
            <Suspense fallback={<TabChunkFallback />}>
              {renderScreen()}
            </Suspense>
          </PageTransition>
        </div>

        {/* Bottom 5-Tab Navigation Bar with Glass Blur and Safe Insets */}
        <BottomNav
          activeTab={currentTab}
          onTabChange={handleTabChange}
          className="absolute bottom-0 inset-x-0"
        />
      </main>
    </div>
  );
};

export default NavShell;
