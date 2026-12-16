import React, { useState, useEffect, lazy, Suspense } from 'react';
import { Receipt, Plus, HandCoins, ChatCircleDots } from '../../ui/icons';
import { HomeHeader } from './HomeHeader';
import { HomeStats } from './HomeStats';
import { HomeGraph } from './HomeGraph';
import { HomeFeed } from './HomeFeed';
import { SafeToSpendCard, useRecap } from '../recap';
import { SubscriptionDueAlert } from '../subscriptions';
import {
  GLASS_CARD_BASE_CLASS,
  GLASS_CARD_INTERACTIVE_CLASS,
  GLASS_INNER_HIGHLIGHT_STYLE,
} from './homeStyles';
import { cn } from '../../ui/utils';
import { useErrorInjection } from '../../core/test/errorInjection';

const LazyWeeklyRecapModal = lazy(() =>
  import('../recap/WeeklyRecapModal').then((m) => ({ default: m.WeeklyRecapModal }))
);
const LazySubscriptionsSheet = lazy(() =>
  import('../subscriptions/SubscriptionsSheet').then((m) => ({ default: m.SubscriptionsSheet }))
);

export interface HomeScreenProps {
  onNavigateTab?: (tab: 'home' | 'expenses' | 'lend' | 'summary' | 'chat') => void;
  onOpenThemeSettings?: () => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  onNavigateTab,
  onOpenThemeSettings,
}) => {
  useErrorInjection('home');
  const { safeToSpend, weeklyRecap, isRecapModalOpen, openRecapModal, closeRecapModal } = useRecap();
  const [isSubscriptionsOpen, setIsSubscriptionsOpen] = useState(false);
  const [showFoldSections, setShowFoldSections] = useState(false);

  useEffect(() => {
    const id = requestAnimationFrame(() => setShowFoldSections(true));
    return () => cancelAnimationFrame(id);
  }, []);

  return (
    <div className="flex flex-col min-h-full w-full max-w-[430px] mx-auto text-[var(--text-primary)] relative">
      {/* W1-1 Header: Greeting, User Avatar, Streak Badge, Privacy Toggle & Settings */}
      <HomeHeader onOpenThemeSettings={onOpenThemeSettings} />

      {/* Main Content Area: Elevated z-10 so ambient blobs float seamlessly underneath with >4.5:1 contrast */}
      <div className="flex-1 px-4 py-4 space-y-6 pb-32 relative z-10">
        {/* W2-26 Subscription Due Alert Banner */}
        <SubscriptionDueAlert onViewSubscriptions={() => setIsSubscriptionsOpen(true)} />

        {/* W1-1 Stats: Monthly Budget Bar & Stat Cards */}
        <HomeStats onNavigateTab={onNavigateTab} />

        {/* W2-25 Safe-To-Spend Card */}
        <SafeToSpendCard
          safeToSpend={safeToSpend}
          onOpenRecap={openRecapModal}
        />

        {/* Quick Action Shortcuts with Layered Glass Styling */}
        <section className="space-y-2">
          <div className="flex items-center justify-between type-caption font-medium text-[var(--text-tertiary)] px-0.5">
            <span>Quick Actions</span>
          </div>

          <div className="grid grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab?.('expenses')}
              aria-label="Expense: add new expense"
              className={cn(
                GLASS_CARD_BASE_CLASS,
                GLASS_CARD_INTERACTIVE_CLASS,
                'rounded-[16px] flex flex-col items-center gap-1.5 p-2 px-1 min-h-[72px] min-w-[44px] text-[var(--text-primary)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]'
              )}
              style={GLASS_INNER_HIGHLIGHT_STYLE}
            >
              <div className="w-10 h-10 rounded-[12px] bg-[var(--semantic-expense-bg)] text-[var(--semantic-expense)] border border-[var(--semantic-expense-border)] flex items-center justify-center">
                <Receipt size={20} weight="regular" />
              </div>
              <span className="type-caption font-medium text-center leading-none w-full truncate px-0.5">Expense</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab?.('expenses')}
              aria-label="Income: add new income"
              className={cn(
                GLASS_CARD_BASE_CLASS,
                GLASS_CARD_INTERACTIVE_CLASS,
                'rounded-[16px] flex flex-col items-center gap-1.5 p-2 px-1 min-h-[72px] min-w-[44px] text-[var(--text-primary)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]'
              )}
              style={GLASS_INNER_HIGHLIGHT_STYLE}
            >
              <div className="w-10 h-10 rounded-[12px] bg-[var(--semantic-success-bg)] text-[var(--semantic-success)] border border-[var(--semantic-success-border)] flex items-center justify-center">
                <Plus size={20} weight="regular" />
              </div>
              <span className="type-caption font-medium text-center leading-none w-full truncate px-0.5">Income</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab?.('lend')}
              aria-label="Lend: lend or borrow money"
              className={cn(
                GLASS_CARD_BASE_CLASS,
                GLASS_CARD_INTERACTIVE_CLASS,
                'rounded-[16px] flex flex-col items-center gap-1.5 p-2 px-1 min-h-[72px] min-w-[44px] text-[var(--text-primary)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]'
              )}
              style={GLASS_INNER_HIGHLIGHT_STYLE}
            >
              <div className="w-10 h-10 rounded-[12px] bg-[var(--accent-subtle)] text-[var(--accent)] border border-[var(--border-hairline)] flex items-center justify-center">
                <HandCoins size={20} weight="regular" />
              </div>
              <span className="type-caption font-medium text-center leading-none w-full truncate px-0.5">Lend</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab?.('chat')}
              aria-label="Chat: open queries"
              className={cn(
                GLASS_CARD_BASE_CLASS,
                GLASS_CARD_INTERACTIVE_CLASS,
                'rounded-[16px] flex flex-col items-center gap-1.5 p-2 px-1 min-h-[72px] min-w-[44px] text-[var(--text-primary)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]'
              )}
              style={GLASS_INNER_HIGHLIGHT_STYLE}
            >
              <div className="w-10 h-10 rounded-[12px] bg-[var(--accent-subtle)] text-[var(--accent)] border border-[var(--border-hairline)] flex items-center justify-center">
                <ChatCircleDots size={20} weight="regular" />
              </div>
              <span className="type-caption font-medium text-center leading-none w-full truncate px-0.5">Chat</span>
            </button>
          </div>
        </section>

        {/* W1-2 Graph + Feed deferred across next frame for instant tab switch */}
        {showFoldSections && (
          <>
            <HomeGraph />
            <HomeFeed onNavigateTab={onNavigateTab} />
          </>
        )}
      </div>

      {/* W2-25 Weekly Recap Modal (lazy-mounted when opened) */}
      {isRecapModalOpen && weeklyRecap && (
        <Suspense fallback={null}>
          <LazyWeeklyRecapModal
            isOpen={isRecapModalOpen}
            onClose={closeRecapModal}
            recap={weeklyRecap}
            safeToSpend={safeToSpend}
          />
        </Suspense>
      )}

      {/* W2-26 Subscriptions Sheet (lazy-mounted when opened) */}
      {isSubscriptionsOpen && (
        <Suspense fallback={null}>
          <LazySubscriptionsSheet
            isOpen={isSubscriptionsOpen}
            onClose={() => setIsSubscriptionsOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
};

export default HomeScreen;
