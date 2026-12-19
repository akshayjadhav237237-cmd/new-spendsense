import React, { useState, lazy, Suspense } from 'react';
import { HomeHeader } from './HomeHeader';
import { HomeStats } from './HomeStats';
import { HomeFeed } from './HomeFeed';
import { useRecap } from '../recap';
import { SubscriptionDueAlert } from '../subscriptions';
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

  return (
    <div className="relative mx-auto flex min-h-full w-full max-w-[430px] flex-col text-[var(--text-primary)]">
      <HomeHeader onOpenThemeSettings={onOpenThemeSettings} />

      <div className="relative z-10 flex-1 space-y-5 px-4 pt-3">
        <HomeStats
          onNavigateTab={onNavigateTab}
          safeToSpend={safeToSpend}
          onOpenRecap={openRecapModal}
        />
        <SubscriptionDueAlert onViewSubscriptions={() => setIsSubscriptionsOpen(true)} />
        <HomeFeed onNavigateTab={onNavigateTab} />
        {/* Room for the floating + button above the bottom bar */}
        <div aria-hidden="true" className="h-16" />
      </div>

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
