/**
 * SpendSense v2.2.0 - SummaryScreen (Design Reset)
 * 
 * Integrated Summary Screen:
 *  - SummaryStats (Period selector, 2x2 metric grid, MoM trend arrows)
 *  - SummaryInsights (Top category, % shift, pending loans)
 *  - SummaryGraphs (Category trend line & 90-day trajectory)
 *  - GoalsSection (Savings goals with progress bars)
 *  - SpendHeatmap
 *  - CategoryBudgetsList
 *  - WeeklyRecapModal
 *  - SubscriptionsSheet
 * 
 * Liquid glass surfaces, Phosphor icons, strict 7-step typography,
 * token colors only, 52px row heights, and concentric radii.
 */

import React, { useState, useEffect, lazy, Suspense } from 'react';
import { Clock, ChartBar } from '@/ui/icons';
import { SummaryStats } from './SummaryStats';
import { SummaryInsights } from './SummaryInsights';
import { useRecap } from '../recap';
import { Button } from '../../ui/button';
import { useErrorInjection } from '../../core/test/errorInjection';
import type { SummaryPeriod } from './types';

const LazySummaryGraphs = lazy(() =>
  import('./SummaryGraphs').then((m) => ({ default: m.SummaryGraphs }))
);
const LazyGoalsSection = lazy(() =>
  import('./GoalsSection').then((m) => ({ default: m.GoalsSection }))
);
const LazySpendHeatmap = lazy(() =>
  import('../heatmap').then((m) => ({ default: m.SpendHeatmap }))
);
const LazyCategoryBudgetsList = lazy(() =>
  import('../budgets').then((m) => ({ default: m.CategoryBudgetsList }))
);
const LazyWeeklyRecapModal = lazy(() =>
  import('../recap/WeeklyRecapModal').then((m) => ({ default: m.WeeklyRecapModal }))
);
const LazySubscriptionsSheet = lazy(() =>
  import('../subscriptions/SubscriptionsSheet').then((m) => ({ default: m.SubscriptionsSheet }))
);

export interface SummaryScreenProps {
  onNavigateTab?: (tab: 'home' | 'expenses' | 'lend' | 'summary' | 'chat') => void;
}

export const SummaryScreen: React.FC<SummaryScreenProps> = () => {
  useErrorInjection('summary');
  const [period, setPeriod] = useState<SummaryPeriod>('this-month');
  const [isSubscriptionsOpen, setIsSubscriptionsOpen] = useState(false);
  const [hydrationStage, setHydrationStage] = useState<0 | 1 | 2>(0);
  const { weeklyRecap, isRecapModalOpen, openRecapModal, closeRecapModal, safeToSpend } = useRecap();

  useEffect(() => {
    let raf1 = 0;
    let raf2 = 0;
    raf1 = requestAnimationFrame(() => {
      setHydrationStage(1);
      raf2 = requestAnimationFrame(() => {
        setHydrationStage(2);
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, []);

  return (
    <div className="flex flex-col min-h-full w-full max-w-[430px] mx-auto text-foreground">
      {/* iOS Liquid Glass Large Title Header (collapses on scroll) */}
      <div className="pt-[calc(var(--ss-inset-top,env(safe-area-inset-top,0px))+0.5rem)]" aria-hidden="true" />
      <h1 className="sr-only">Spending Summary</h1>

      {/* Main Scrollable Content (staged progressive hydration across frames) */}
      <div className="flex-1 px-4 py-5 space-y-6 pb-32">
        <SummaryStats period={period} onPeriodChange={setPeriod} />
        <SummaryInsights />
        {hydrationStage >= 1 && (
          <Suspense fallback={null}>
            <LazySummaryGraphs />
            <LazyGoalsSection />
          </Suspense>
        )}
        {hydrationStage >= 2 && (
          <Suspense fallback={null}>
            <LazySpendHeatmap />
            <LazyCategoryBudgetsList />
          </Suspense>
        )}

        {/* Subscriptions Section */}
        <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[24px] p-4 flex flex-wrap items-center justify-between gap-3 min-h-[52px]">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="w-10 h-10 rounded-[12px] bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
              <Clock size={20} weight="regular" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="type-subhead font-semibold text-foreground">Subscriptions</h3>
              <p className="type-caption text-muted-foreground break-words">Repeating bills & active recurring services</p>
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setIsSubscriptionsOpen(true)}
            className="min-h-[44px] rounded-[12px] px-4 type-footnote font-semibold shrink-0 max-w-full"
          >
            Manage Subscriptions
          </Button>
        </div>

        {/* Weekly Recap Banner */}
        <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[24px] p-4 flex items-center justify-between min-h-[52px]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-[12px] bg-accent/10 text-accent border border-accent/20 flex items-center justify-center">
              <ChartBar size={20} weight="regular" />
            </div>
            <div>
              <h3 className="type-subhead font-semibold text-foreground">Weekly Recap</h3>
              <p className="type-caption text-muted-foreground">Spending trends & shareable summary</p>
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={openRecapModal}
            className="min-h-[44px] rounded-[12px] px-4 type-footnote font-semibold"
          >
            View Recap
          </Button>
        </div>
      </div>

      {/* Weekly Recap Modal (lazy-mounted on open) */}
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

      {/* Subscriptions Sheet (lazy-mounted on open) */}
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

export default SummaryScreen;
