/**
 * SpendSense v2.2.0 - SummaryGraphs (Design Reset)
 * 
 * Interactive Category line graph for current month & 90-day daily spend trajectory graph.
 * Embeds CategoryGraph and SpendHistoryGraph with:
 *  - Stroke Draw-In Animation on first render
 *  - Liquid Glass Day Inspection Tooltips
 *  - 44px min touch target controls & concentric radii
 *  - Phosphor icons, strict tokens only, no color literals
 */

import React, { useState } from 'react';
import { Stack, ChartLine } from '@/ui/icons';
import { CategoryGraph } from './CategoryGraph';
import { SpendHistoryGraph } from './SpendHistoryGraph';

export type GraphMode = 'category' | '90day';

export const SummaryGraphs: React.FC = () => {
  const [graphMode, setGraphMode] = useState<GraphMode>('category');

  return (
    <div className="surface-glass-card rounded-[24px] p-4 space-y-4 shadow-sm">
      {/* Header & Graph Mode Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 relative z-10">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-[12px] bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shadow-xs">
            {graphMode === 'category' ? (
              <Stack size={18} weight="regular" />
            ) : (
              <ChartLine size={18} weight="regular" />
            )}
          </div>
          <div>
            <h3 className="type-headline text-foreground">
              {graphMode === 'category' ? 'Category Trends' : '90-Day Trajectory'}
            </h3>
            <p className="type-caption text-muted-foreground">
              {graphMode === 'category'
                ? 'Category daily spend curve'
                : 'Daily spend trajectory over 90 days'}
            </p>
          </div>
        </div>

        {/* Tab switch buttons - Min 44px touch targets, concentric control radii */}
        <div
          role="tablist"
          aria-label="Chart mode selection"
          className="flex p-1 rounded-[16px] surface-glass border border-border self-start sm:self-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={graphMode === 'category'}
            onClick={() => setGraphMode('category')}
            className={`min-h-[44px] px-3.5 flex items-center justify-center type-footnote font-semibold rounded-[12px] transition-all duration-200 select-none ${
              graphMode === 'category'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted/30'
            }`}
          >
            Category Lines
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={graphMode === '90day'}
            onClick={() => setGraphMode('90day')}
            className={`min-h-[44px] px-3.5 flex items-center justify-center type-footnote font-semibold rounded-[12px] transition-all duration-200 select-none ${
              graphMode === '90day'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted/30'
            }`}
          >
            90-Day Trend
          </button>
        </div>
      </div>

      {/* Render active graph with stroke draw-in & liquid glass day popup */}
      <div className="relative z-10 w-full">
        {graphMode === 'category' ? (
          <CategoryGraph height={220} />
        ) : (
          <SpendHistoryGraph height={220} />
        )}
      </div>
    </div>
  );
};
