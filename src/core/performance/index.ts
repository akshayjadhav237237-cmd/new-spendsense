/**
 * SpendSense v2 - Performance & Responsive Sanity Core Module (W3-20, W3-21)
 *
 * Public exports:
 * - Backdrop-Filter Layer Budget Manager & Hooks
 * - React Lazy-Loaded Route & Heavyweight Modal Helpers
 * - VirtualList Windowing Component for 200+ items
 * - Responsive Viewport (360px, 411px, 430px) & 1.3x Font Scale Sanity Utilities
 */

import './performance.css';

export * from './backdropBudget';
export * from './useBackdropBudget';
export * from './BudgetedGlassSurface';
export * from './lazyModals';
export * from './responsive';
export { VirtualList, type VirtualListProps, type VirtualListHandle } from '../../ui/VirtualList';
