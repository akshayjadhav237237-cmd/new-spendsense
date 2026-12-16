/**
 * SpendSense v2 - Responsive Sanity & Small-Screen Utilities (W3-21)
 *
 * Provides detection, hooks, and automated auditing for:
 * - 360px (compact Android / Galaxy A-series)
 * - 411px (Pixel standard)
 * - 430px (iPhone Pro Max / flagship phones)
 * - 1.3x OS font scaling without text clipping
 * - Zero horizontal scrollbar leaks
 * - Minimum 44px interactive touch target enforcement
 */

import { useState, useEffect, useCallback } from 'react';

export type DeviceTier = 'compact' | 'standard' | 'flagship' | 'wide';

export interface ResponsiveSanityState {
  width: number;
  height: number;
  deviceTier: DeviceTier;
  isCompact: boolean;       // <= 360px
  isStandard: boolean;      // 361px - 411px
  isFlagship: boolean;      // 412px - 430px
  isWide: boolean;          // > 430px
  fontScale: number;        // Computed font scaling factor (1.0 = baseline 16px)
  isLargeFontScale: boolean; // fontScale >= 1.3x
  hasHorizontalLeak: boolean;
}

/**
 * Measure the current OS/browser font scaling factor relative to 16px baseline
 */
export function detectFontScaling(): number {
  if (typeof window === 'undefined' || typeof document === 'undefined') return 1.0;

  try {
    const computedFontSize = parseFloat(
      window.getComputedStyle(document.documentElement).fontSize || '16'
    );
    return Math.round((computedFontSize / 16) * 100) / 100;
  } catch {
    return 1.0;
  }
}

/**
 * Determine device tier from viewport width
 */
export function getDeviceTier(width: number): DeviceTier {
  if (width <= 360) return 'compact';
  if (width <= 411) return 'standard';
  if (width <= 430) return 'flagship';
  return 'wide';
}

/**
 * Check if the document currently leaks horizontal scrollbar
 */
export function detectHorizontalScrollLeak(): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false;

  const docEl = document.documentElement;
  const body = document.body;

  const scrollW = Math.max(docEl.scrollWidth, body ? body.scrollWidth : 0);
  const clientW = docEl.clientWidth;

  return scrollW > clientW + 1; // 1px threshold for subpixel rounding
}

/**
 * React hook providing live responsive sanity information
 */
export function useResponsiveSanity(): ResponsiveSanityState {
  const [state, setState] = useState<ResponsiveSanityState>(() => {
    const width = typeof window !== 'undefined' ? window.innerWidth : 390;
    const height = typeof window !== 'undefined' ? window.innerHeight : 844;
    const tier = getDeviceTier(width);
    const fontScale = detectFontScaling();

    return {
      width,
      height,
      deviceTier: tier,
      isCompact: tier === 'compact',
      isStandard: tier === 'standard',
      isFlagship: tier === 'flagship',
      isWide: tier === 'wide',
      fontScale,
      isLargeFontScale: fontScale >= 1.3,
      hasHorizontalLeak: false,
    };
  });

  const checkSanity = useCallback(() => {
    if (typeof window === 'undefined') return;

    const width = window.innerWidth;
    const height = window.innerHeight;
    const tier = getDeviceTier(width);
    const fontScale = detectFontScaling();
    const hasHorizontalLeak = detectHorizontalScrollLeak();

    setState({
      width,
      height,
      deviceTier: tier,
      isCompact: tier === 'compact',
      isStandard: tier === 'standard',
      isFlagship: tier === 'flagship',
      isWide: tier === 'wide',
      fontScale,
      isLargeFontScale: fontScale >= 1.3,
      hasHorizontalLeak,
    });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    checkSanity();

    window.addEventListener('resize', checkSanity, { passive: true });
    window.addEventListener('orientationchange', checkSanity, { passive: true });

    return () => {
      window.removeEventListener('resize', checkSanity);
      window.removeEventListener('orientationchange', checkSanity);
    };
  }, [checkSanity]);

  return state;
}

export interface TouchTargetIssue {
  element: HTMLElement;
  tagName: string;
  className: string;
  width: number;
  height: number;
  ariaLabel: string | null;
}

export interface OverflowElementIssue {
  element: HTMLElement;
  tagName: string;
  className: string;
  scrollWidth: number;
  clientWidth: number;
  overflowAmount: number;
}

export interface ResponsiveAuditReport {
  viewportWidth: number;
  viewportHeight: number;
  deviceTier: DeviceTier;
  fontScale: number;
  hasHorizontalLeak: boolean;
  totalInteractiveElements: number;
  compliantTouchTargets: number;
  sub44pxTargets: TouchTargetIssue[];
  overflowingElements: OverflowElementIssue[];
  passed: boolean;
}

/**
 * Performs a comprehensive DOM audit of touch targets, horizontal scroll leaks,
 * and text clipping across current viewport width.
 */
export function auditResponsiveSanity(options: { minTouchTarget?: number } = {}): ResponsiveAuditReport {
  const minTarget = options.minTouchTarget ?? 44;

  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return {
      viewportWidth: 0,
      viewportHeight: 0,
      deviceTier: 'standard',
      fontScale: 1.0,
      hasHorizontalLeak: false,
      totalInteractiveElements: 0,
      compliantTouchTargets: 0,
      sub44pxTargets: [],
      overflowingElements: [],
      passed: true,
    };
  }

  const width = window.innerWidth;
  const height = window.innerHeight;
  const tier = getDeviceTier(width);
  const fontScale = detectFontScaling();
  const hasHorizontalLeak = detectHorizontalScrollLeak();

  // 1. Audit Interactive Touch Targets
  const interactiveSelector = 'button, a[href], input:not([type="hidden"]), select, [role="button"], [role="tab"]';
  const elements = Array.from(document.querySelectorAll<HTMLElement>(interactiveSelector));

  const sub44pxTargets: TouchTargetIssue[] = [];
  let compliantTouchTargets = 0;

  for (const el of elements) {
    // Skip hidden or unmounted elements
    if (el.offsetParent === null && el.offsetWidth === 0 && el.offsetHeight === 0) {
      continue;
    }

    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;

    // Check if element or parent has touch expansion wrapper
    const hasTouchExpansion =
      el.classList.contains('touch-expand-44') ||
      el.classList.contains('touch-target-safe') ||
      el.closest('.touch-expand-44') !== null;

    const isCompliant =
      hasTouchExpansion ||
      (rect.width >= minTarget - 0.5 && rect.height >= minTarget - 0.5);

    if (isCompliant) {
      compliantTouchTargets++;
    } else {
      sub44pxTargets.push({
        element: el,
        tagName: el.tagName.toLowerCase(),
        className: el.className,
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        ariaLabel: el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 30) || null,
      });
    }
  }

  // 2. Audit Overflowing Elements (Horizontal Leaks)
  const allElements = Array.from(document.querySelectorAll<HTMLElement>('*'));
  const overflowingElements: OverflowElementIssue[] = [];

  for (const el of allElements) {
    if (el.offsetWidth === 0 || el.offsetHeight === 0) continue;

    const scrollW = el.scrollWidth;
    const clientW = el.clientWidth;

    // Check elements that overflow their container horizontally
    if (scrollW > clientW + 2 && clientW > 0) {
      const style = window.getComputedStyle(el);
      // Legitimate horizontal scroll areas (e.g. chip sliders) are excluded from failure
      const isAllowedScroll =
        style.overflowX === 'auto' ||
        style.overflowX === 'scroll' ||
        el.classList.contains('overflow-x-auto') ||
        el.classList.contains('no-scrollbar');

      if (!isAllowedScroll && scrollW > width) {
        overflowingElements.push({
          element: el,
          tagName: el.tagName.toLowerCase(),
          className: el.className,
          scrollWidth: scrollW,
          clientWidth: clientW,
          overflowAmount: scrollW - clientW,
        });
      }
    }
  }

  const passed = !hasHorizontalLeak && overflowingElements.length === 0 && sub44pxTargets.length === 0;

  return {
    viewportWidth: width,
    viewportHeight: height,
    deviceTier: tier,
    fontScale,
    hasHorizontalLeak,
    totalInteractiveElements: compliantTouchTargets + sub44pxTargets.length,
    compliantTouchTargets,
    sub44pxTargets,
    overflowingElements,
    passed,
  };
}
