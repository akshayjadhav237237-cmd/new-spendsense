import React, { useState, useEffect, lazy, Suspense } from 'react';
import { HomeHeader } from './HomeHeader';
import { HomeStats } from './HomeStats';
import { HomeFeed } from './HomeFeed';
import { SmsSetupCard } from './SmsSetupCard';
import { requestSettingsFocus } from '../settings/settingsFocus';
import { useRecap } from '../recap/useRecap';
import { SubscriptionDueAlert } from '../subscriptions/SubscriptionDueAlert';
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

  useEffect(() => {
    if (
      typeof performance !== 'undefined' &&
      typeof performance.mark === 'function' &&
      performance.getEntriesByName('ss:home-rendered').length === 0
    ) {
      performance.mark('ss:home-rendered');
    }
  }, []);

  return (
    // The page itself stays put; only the Recent list scrolls. On very short
    // screens Recent keeps a minimum height and the page scrolls instead.
    <div className="relative mx-auto flex w-full max-w-[430px] flex-1 flex-col text-[var(--text-primary)]">
      <HomeHeader onOpenThemeSettings={onOpenThemeSettings} />

      <div className="relative z-10 flex flex-1 flex-col gap-3 px-4 pt-2 pb-4">
        <HomeStats
          onNavigateTab={onNavigateTab}
          safeToSpend={safeToSpend}
          onOpenRecap={openRecapModal}
          onSetBudget={
            onOpenThemeSettings &&
            (() => {
              requestSettingsFocus('budget');
              onOpenThemeSettings();
            })
          }
        />
        <SubscriptionDueAlert onViewSubscriptions={() => setIsSubscriptionsOpen(true)} />
        <SmsSetupCard />
        <HomeFeed onNavigateTab={onNavigateTab} className="flex min-h-[160px] flex-1 basis-0 flex-col" />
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
