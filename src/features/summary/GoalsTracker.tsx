/**
 * SpendSense v2 - GoalsTracker (W3-4)
 * 
 * Re-exports GoalsSection as GoalsTracker for complete naming coverage.
 */

import React from 'react';
import { GoalsSection } from './GoalsSection';

export const GoalsTracker: React.FC = () => {
  return <GoalsSection />;
};

export default GoalsTracker;
