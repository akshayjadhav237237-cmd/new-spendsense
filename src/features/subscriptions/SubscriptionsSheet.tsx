/**
 * SpendSense v2 - SubscriptionsSheet Component
 * 
 * Interactive BottomSheet modal showing:
 * - Monthly recurring cost total pill
 * - Filter tabs: Active, Detected Candidates, Paused
 * - List of SubscriptionCards
 * - One-click Convert to Recurring, Pause, Dismiss
 *
 * Complies with:
 * - Liquid Glass look with Light and Dark mode
 * - Tokens only (CSS variables)
 * - Phosphor icons only
 * - 7-step typography scale + .font-tabular
 */

import React, { useState } from 'react';
import {
  ArrowsClockwise,
  Repeat,
  Pause,
} from '@/ui/icons';
import { BottomSheet } from '../../ui/BottomSheet';
import { Pill } from '../../ui/Pill';
import { SubscriptionCard } from './SubscriptionCard';
import { useSubscriptions } from './useSubscriptions';
import { formatINR } from '../../core/format/currency';
import { cn } from '../../ui/utils';

export interface SubscriptionsSheetProps {
  isOpen: boolean;
  onClose: () => void;
}

type TabType = 'active' | 'detected' | 'paused';

export const SubscriptionsSheet: React.FC<SubscriptionsSheetProps> = ({
  isOpen,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<TabType>('active');
  const [processingId, setProcessingId] = useState<string | null>(null);

  const {
    activeSubscriptions,
    pausedSubscriptions,
    candidates,
    monthlyCost,
    loading,
    refresh,
    convertToRecurring,
    dismissCandidate,
    pauseSubscription,
    resumeSubscription,
  } = useSubscriptions();

  const handleConvert = async (item: any) => {
    try {
      setProcessingId(item.id);
      await convertToRecurring(item);
    } finally {
      setProcessingId(null);
    }
  };

  const handleDismiss = async (item: any) => {
    try {
      setProcessingId(item.id);
      await dismissCandidate(item);
    } finally {
      setProcessingId(null);
    }
  };

  const handlePause = async (id: string) => {
    try {
      setProcessingId(id);
      await pauseSubscription(id);
    } finally {
      setProcessingId(null);
    }
  };

  const handleResume = async (id: string) => {
    try {
      setProcessingId(id);
      await resumeSubscription(id);
    } finally {
      setProcessingId(null);
    }
  };

  const detectedCount = candidates.length;
  const activeCount = activeSubscriptions.length;
  const pausedCount = pausedSubscriptions.length;

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2">
          <ArrowsClockwise className="w-5 h-5 text-[var(--accent)]" />
          <span className="type-headline text-[var(--text-primary)]">Subscriptions</span>
        </div>
      }
      description="Recurring bills and services"
      className="max-w-xl mx-auto"
    >
      <div className="space-y-4 pb-6">
        {/* Monthly Cost & Summary Pill */}
        <div className="flex items-center justify-between p-3.5 rounded-2xl bg-[var(--bg-glass)] border border-[var(--border-hairline)] shadow-xs">
          <div>
            <div className="type-caption font-medium text-[var(--text-secondary)]">
              Monthly Cost
            </div>
            <div className="type-title font-bold text-[var(--text-primary)] mt-0.5 font-tabular">
              {formatINR(monthlyCost, { showDecimals: false })}
              <span className="type-caption font-normal text-[var(--text-secondary)] ml-1.5">
                / month
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Pill variant="neutral" size="md" className="font-semibold type-caption font-tabular">
              {activeCount} {activeCount === 1 ? 'Active' : 'Active'}
            </Pill>
            <button
              type="button"
              onClick={() => refresh()}
              disabled={loading}
              className={cn(
                'inline-flex items-center justify-center p-2 rounded-xl border border-[var(--border-hairline)]',
                'min-h-[44px] min-w-[44px] w-11 h-11 cursor-pointer text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-glass-elevated)] transition-colors'
              )}
              aria-label="Refresh"
            >
              <ArrowsClockwise
                className={cn('w-4 h-4', loading && 'animate-spin')}
              />
            </button>
          </div>
        </div>

        {/* Tab Selector */}
        <div className="flex items-center gap-2 p-1 rounded-xl bg-[var(--bg-glass)] border border-[var(--border-hairline)]">
          <button
            type="button"
            onClick={() => setActiveTab('active')}
            className={cn(
              'flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg type-subhead font-medium transition-all',
              'min-h-[44px] cursor-pointer',
              activeTab === 'active'
                ? 'bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] shadow-xs font-semibold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            )}
          >
            <ArrowsClockwise className="w-3.5 h-3.5" />
            <span>Active</span>
            {activeCount > 0 && (
              <span className="ml-1 px-1.5 py-0.2 rounded-full type-caption font-tabular bg-[var(--bg-glass)] text-[var(--text-primary)]">
                {activeCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('detected')}
            className={cn(
              'flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg type-subhead font-medium transition-all',
              'min-h-[44px] cursor-pointer',
              activeTab === 'detected'
                ? 'bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] shadow-xs font-semibold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            )}
          >
            <Repeat size={20} className="text-[var(--accent)]" />
            <span>Detected</span>
            {detectedCount > 0 && (
              <span className="ml-1 px-1.5 py-0.2 rounded-full type-caption font-tabular bg-[var(--accent-subtle)] text-[var(--accent)] font-bold">
                {detectedCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('paused')}
            className={cn(
              'flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg type-subhead font-medium transition-all',
              'min-h-[44px] cursor-pointer',
              activeTab === 'paused'
                ? 'bg-[var(--bg-glass-elevated)] text-[var(--text-primary)] shadow-xs font-semibold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            )}
          >
            <Pause size={20} />
            <span>Paused</span>
            {pausedCount > 0 && (
              <span className="ml-1 px-1.5 py-0.2 rounded-full type-caption font-tabular bg-[var(--bg-glass)] text-[var(--text-primary)]">
                {pausedCount}
              </span>
            )}
          </button>
        </div>

        {/* Tab Content */}
        <div className="space-y-3 pt-1">
          {activeTab === 'active' && (
            <>
              {activeSubscriptions.length === 0 ? (
                <div className="text-center py-10 px-4 rounded-2xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-glass)]">
                  <ArrowsClockwise size={24} className="mx-auto text-[var(--text-tertiary)] mb-2" />
                  <p className="font-semibold text-[var(--text-primary)] type-body">
                    No active subscriptions
                  </p>
                  <p className="type-caption text-[var(--text-secondary)] mt-1 max-w-xs mx-auto">
                    Check Detected for recurring charges.
                  </p>
                </div>
              ) : (
                activeSubscriptions.map((sub) => (
                  <SubscriptionCard
                    key={sub.id}
                    item={sub}
                    onPause={handlePause}
                    onDismiss={handleDismiss}
                    isProcessing={processingId === sub.id}
                  />
                ))
              )}
            </>
          )}

          {activeTab === 'detected' && (
            <>
              {candidates.length === 0 ? (
                <div className="text-center py-10 px-4 rounded-2xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-glass)]">
                  <Repeat size={24} className="mx-auto text-[var(--text-tertiary)] mb-2" />
                  <p className="font-semibold text-[var(--text-primary)] type-body">
                    No detected patterns
                  </p>
                  <p className="type-caption text-[var(--text-secondary)] mt-1 max-w-xs mx-auto">
                    Regular payments appear here as expenses are recorded.
                  </p>
                </div>
              ) : (
                candidates.map((cand) => (
                  <SubscriptionCard
                    key={cand.id}
                    item={cand}
                    onConvert={handleConvert}
                    onDismiss={handleDismiss}
                    isProcessing={processingId === cand.id}
                  />
                ))
              )}
            </>
          )}

          {activeTab === 'paused' && (
            <>
              {pausedSubscriptions.length === 0 ? (
                <div className="text-center py-10 px-4 rounded-2xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-glass)]">
                  <Pause className="w-10 h-10 mx-auto text-[var(--text-tertiary)] mb-2" />
                  <p className="font-semibold text-[var(--text-primary)] type-body">
                    No paused subscriptions
                  </p>
                  <p className="type-caption text-[var(--text-secondary)] mt-1 max-w-xs mx-auto">
                    Paused subscriptions will appear here and won&apos;t count toward monthly totals.
                  </p>
                </div>
              ) : (
                pausedSubscriptions.map((sub) => (
                  <SubscriptionCard
                    key={sub.id}
                    item={sub}
                    onResume={handleResume}
                    onDismiss={handleDismiss}
                    isProcessing={processingId === sub.id}
                  />
                ))
              )}
            </>
          )}
        </div>
      </div>
    </BottomSheet>
  );
};
