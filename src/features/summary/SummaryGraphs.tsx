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
import { SegmentedControl } from '../../ui/SegmentedControl';
import type { SummaryPeriod } from './types';
import { CategoryGraph } from './CategoryGraph';
import { SpendHistoryGraph } from './SpendHistoryGraph';

export type GraphMode = 'category' | '90day';

export interface SummaryGraphsProps {
  period?: SummaryPeriod;
}

export const SummaryGraphs: React.FC<SummaryGraphsProps> = ({ period = 'this-month' }) => {
  const [graphMode, setGraphMode] = useState<GraphMode>('category');

  return (
    <div className="glass-flat rounded-[24px] p-4 space-y-4">
      <SegmentedControl<GraphMode>
        ariaLabel="Chart mode selection"
        value={graphMode}
        onChange={setGraphMode}
        options={[
          { value: 'category', label: 'By category' },
          { value: '90day', label: 'Last 90 days' },
        ]}
      />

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
