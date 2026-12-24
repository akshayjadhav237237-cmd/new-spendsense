import { openPro, usePro } from '../pro/Pro';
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
import { Clock, ChartBar, CaretRight } from '@/ui/icons';
import { SummaryStats } from './SummaryStats';
import { SummaryInsights } from './SummaryInsights';
import { useRecap } from '../recap/useRecap';
import { useErrorInjection } from '../../core/test/errorInjection';
import type { SummaryPeriod } from './types';

const LazySummaryGraphs = lazy(() =>
  import('./SummaryGraphs').then((m) => ({ default: m.SummaryGraphs }))
);
const LazyGoalsSection = lazy(() =>
  import('./GoalsSection').then((m) => ({ default: m.GoalsSection }))
);
const LazySpendHeatmap = lazy(() =>
  import('../heatmap/SpendHeatmap').then((m) => ({ default: m.SpendHeatmap }))
);
const LazyCategoryBudgetsList = lazy(() =>
  import('../budgets/CategoryBudgetsList').then((m) => ({ default: m.CategoryBudgetsList }))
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
  const pro = usePro();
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
    <div className="flex flex-col min-h-full w-full max-w-[430px] mx-auto text-[var(--text-primary)]">
      {/* iOS Liquid Glass Large Title Header (collapses on scroll) */}
      <div className="pt-[calc(var(--ss-inset-top,env(safe-area-inset-top,0px))+0.5rem)]" aria-hidden="true" />
      <h1 className="sr-only">Spending summary</h1>

      {/* Main Scrollable Content (staged progressive hydration across frames) */}
      <div className="flex-1 px-4 py-5 space-y-4 pb-4 ss-screen-pad">
        <SummaryStats period={period} onPeriodChange={setPeriod} />
        {pro ? <SummaryInsights period={period} /> : <button className="glass-flat rounded-2xl min-h-[48px] w-full type-subhead" onClick={openPro}>Advanced insights - SpendSense Pro</button>}
        {hydrationStage >= 1 && (
          <Suspense fallback={null}>
            {pro && <LazySummaryGraphs period={period} />}
            <LazyGoalsSection />
          </Suspense>
        )}
        {hydrationStage >= 2 && (
          <Suspense fallback={null}>
            <LazySpendHeatmap />
            <LazyCategoryBudgetsList />
          </Suspense>
        )}

        {/* Quick links: one glass list */}
        <div className="glass-flat rounded-[24px] divide-y divide-[var(--border-subtle)] overflow-hidden">
          <button
            type="button"
            onClick={() => setIsSubscriptionsOpen(true)}
            className="w-full flex items-center gap-3 px-4 min-h-[60px] text-left active:bg-[var(--accent-subtle)] transition-colors"
          >
            <span className="w-10 h-10 rounded-full bg-[var(--accent-subtle)] text-[var(--accent)] flex items-center justify-center shrink-0">
              <Clock size={20} weight="regular" />
            </span>
            <span className="flex-1 min-w-0 type-subhead font-semibold text-[var(--text-primary)] truncate">Subscriptions</span>
            <CaretRight size={16} className="text-[var(--text-secondary)] shrink-0" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={openRecapModal}
            className="w-full flex items-center gap-3 px-4 min-h-[60px] text-left active:bg-[var(--accent-subtle)] transition-colors"
          >
            <span className="w-10 h-10 rounded-full bg-[var(--accent-subtle)] text-[var(--accent)] flex items-center justify-center shrink-0">
              <ChartBar size={20} weight="regular" />
            </span>
            <span className="flex-1 min-w-0 type-subhead font-semibold text-[var(--text-primary)] truncate">Weekly recap</span>
            <CaretRight size={16} className="text-[var(--text-secondary)] shrink-0" aria-hidden="true" />
          </button>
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
