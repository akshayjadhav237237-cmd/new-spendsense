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
import type { SummaryPeriod } from './types';
import { CategoryGraph } from './CategoryGraph';
import { SpendHistoryGraph } from './SpendHistoryGraph';

export type GraphMode = 'category' | '90day';

export interface SummaryGraphsProps {
  period?: SummaryPeriod;
}

export const SummaryGraphs: React.FC<SummaryGraphsProps> = ({ period = 'this-month' }) => {
  const [graphMode, setGraphMode] = useState<GraphMode>('category');

  const tabCls = (on: boolean) =>
    `flex-1 min-h-[44px] px-3 flex items-center justify-center type-footnote font-semibold rounded-[16px] transition-all duration-200 select-none whitespace-nowrap ${
      on ? 'bg-[var(--bg-glass-strong)] text-[var(--accent)] shadow-[var(--glass-shadow)]' : 'text-muted-foreground'
    }`;

  return (
    <div className="glass-flat rounded-[24px] p-4 space-y-4">
      <div
        role="tablist"
        aria-label="Chart mode selection"
        className="flex p-1 rounded-[20px] bg-[var(--accent-subtle)]"
      >
        <button type="button" role="tab" aria-selected={graphMode === 'category'} onClick={() => setGraphMode('category')} className={tabCls(graphMode === 'category')}>
          By category
        </button>
        <button type="button" role="tab" aria-selected={graphMode === '90day'} onClick={() => setGraphMode('90day')} className={tabCls(graphMode === '90day')}>
          Last 90 days
        </button>
      </div>

      {/* Render active graph with stroke draw-in & liquid glass day popup */}
      <div className="relative z-10 w-full">
        {graphMode === 'category' ? (
          <CategoryGraph height={220} period={period} />
        ) : (
          <SpendHistoryGraph height={220} />
        )}
      </div>
    </div>
  );
};
