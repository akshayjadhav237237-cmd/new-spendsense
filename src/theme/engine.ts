/**
 * SpendSense v2.2.0 - Theme Token Engine
 *
 * Implements Apple iOS 26 / macOS Tahoe "Liquid Glass" Token Architecture:
 * - Two modes only: Light and Dark.
 * - Single cool neutral hue (OKLCH hue 260, chroma <= 0.006).
 * - Single desaturated accent (OKLCH hue 250, chroma <= 0.05).
 * - Muted semantic tokens.
 * - 12 muted category dots (chroma <= 0.05).
 */

import { ModeType, ResolvedModeType, ThemeState } from './types';

export interface CSSVariableDictionary {
  [key: string]: string;
}

export const CATEGORY_DOTS: Record<string, string> = {
  Food: 'oklch(0.60 0.04 35)',
  Transport: 'oklch(0.60 0.04 240)',
  Study: 'oklch(0.60 0.04 280)',
  Health: 'oklch(0.60 0.04 160)',
  Shopping: 'oklch(0.60 0.04 330)',
  Entertainment: 'oklch(0.60 0.04 80)',
  Utilities: 'oklch(0.60 0.04 100)',
  Rent: 'oklch(0.60 0.04 260)',
  Gym: 'oklch(0.60 0.04 190)',
  Coffee: 'oklch(0.60 0.04 50)',
  Recharge: 'oklch(0.60 0.04 210)',
  Other: 'oklch(0.60 0.02 260)',
};

/**
 * Resolves mode against detected OS system scheme.
 */
export function resolveMode(
  mode: ModeType,
  systemScheme: 'light' | 'dark'
): ResolvedModeType {
  if (mode === 'system') {
    return systemScheme;
  }
  const normalized = String(mode).toLowerCase();
  return normalized === 'dark' || normalized === 'amoled' ? 'dark' : 'light';
}

/**
 * Computes all CSS variable tokens for the active theme state.
 */
export function computeThemeTokens(themeOrMode: ThemeState | ResolvedModeType): CSSVariableDictionary {
  const resolvedMode: ResolvedModeType =
    typeof themeOrMode === 'string' ? themeOrMode : themeOrMode.resolvedMode;
  const isDark = resolvedMode === 'dark';

  if (isDark) {
    return {
      '--bg-base': '#0B0B0D',
      '--bg-grad-end': '#151518',
      '--bg-surface': '#151518',
      '--bg-surface-elevated': '#1C1C21',
      '--bg-glass': '#151518',
      '--bg-glass-elevated': '#1C1C21',
      '--bg-elevated': '#1C1C21',
      '--border-glass': 'rgba(255, 255, 255, 0.10)',
      '--border-subtle': 'rgba(255, 255, 255, 0.08)',
      '--border-highlight': 'rgba(255, 255, 255, 0.16)',
      '--border-hairline': 'rgba(255, 255, 255, 0.06)',
      '--separator': 'rgba(255, 255, 255, 0.10)',

      '--text-primary': 'rgba(255, 255, 255, 0.92)',
      '--text-secondary': 'rgba(255, 255, 255, 0.78)',
      '--text-tertiary': 'rgba(255, 255, 255, 0.60)',
      '--text-muted': 'rgba(255, 255, 255, 0.66)',
      '--text-chart-tick': '#F0F0F5',

      '--accent': 'oklch(0.76 0.05 250)',
      '--accent-hover': 'oklch(0.80 0.05 250)',
      '--accent-subtle': 'oklch(0.68 0.05 250 / 0.15)',
      '--accent-foreground': '#0B0B0D',

      '--semantic-expense': 'oklch(0.76 0.09 25)',
      '--semantic-expense-fg': 'oklch(0.76 0.09 25)',
      '--semantic-expense-bg': 'oklch(0.68 0.09 25 / 0.15)',
      '--semantic-expense-border': 'oklch(0.68 0.09 25 / 0.25)',
      '--semantic-expense-subtle': 'oklch(0.68 0.09 25 / 0.15)',

      '--semantic-success': 'oklch(0.76 0.07 150)',
      '--semantic-success-fg': 'oklch(0.76 0.07 150)',
      '--semantic-success-bg': 'oklch(0.72 0.07 150 / 0.15)',
      '--semantic-success-border': 'oklch(0.76 0.07 150 / 0.25)',
      '--semantic-success-subtle': 'oklch(0.72 0.07 150 / 0.15)',

      '--semantic-warning': 'oklch(0.80 0.08 80)',
      '--semantic-warning-fg': 'oklch(0.80 0.08 80)',
      '--semantic-warning-bg': 'oklch(0.80 0.08 80 / 0.15)',
      '--semantic-warning-border': 'oklch(0.80 0.08 80 / 0.25)',
      '--semantic-warning-subtle': 'oklch(0.80 0.08 80 / 0.15)',

      '--semantic-info': 'oklch(0.74 0.05 250)',
      '--semantic-info-fg': 'oklch(0.74 0.05 250)',
      '--semantic-info-bg': 'oklch(0.74 0.05 250 / 0.15)',
      '--semantic-info-border': 'oklch(0.74 0.05 250 / 0.25)',
      '--semantic-info-subtle': 'oklch(0.74 0.05 250 / 0.15)',

      // Category dots
      '--cat-food': CATEGORY_DOTS.Food,
      '--cat-transport': CATEGORY_DOTS.Transport,
      '--cat-study': CATEGORY_DOTS.Study,
      '--cat-health': CATEGORY_DOTS.Health,
      '--cat-shopping': CATEGORY_DOTS.Shopping,
      '--cat-entertainment': CATEGORY_DOTS.Entertainment,
      '--cat-utilities': CATEGORY_DOTS.Utilities,
      '--cat-rent': CATEGORY_DOTS.Rent,
      '--cat-gym': CATEGORY_DOTS.Gym,
      '--cat-coffee': CATEGORY_DOTS.Coffee,
      '--cat-recharge': CATEGORY_DOTS.Recharge,
      '--cat-other': CATEGORY_DOTS.Other,

      '--blur-amount': '0px',
      '--shadow-glass': 'none',
      '--shadow-elevated': '0 2px 10px rgba(0, 0, 0, 0.35)',

      // Tailwind bridge variables
      '--background': '240 7% 4%',
      '--foreground': '0 0% 98%',
      '--card': '240 7% 6%',
      '--card-foreground': '0 0% 98%',
      '--popover': '240 7% 6%',
      '--popover-foreground': '0 0% 98%',
      '--primary': '215 15% 65%',
      '--primary-foreground': '0 0% 5%',
      '--secondary': '240 5% 15%',
      '--secondary-foreground': '0 0% 98%',
      '--muted': '240 5% 15%',
      '--muted-foreground': '240 5% 68%',
      '--border': '240 5% 16%',
      '--input': '240 5% 16%',
      '--ring': '215 15% 65%',
    };
  }

  // Light Mode Tokens (flat, crisp surfaces — zero blur)
  return {
    '--bg-base': '#F5F5F7',
    '--bg-grad-end': '#F5F5F7',
    '--bg-surface': '#FFFFFF',
    '--bg-surface-elevated': '#FFFFFF',
    '--bg-glass': '#FFFFFF',
    '--bg-glass-elevated': '#FFFFFF',
    '--bg-elevated': '#FFFFFF',
    '--border-glass': 'rgba(255, 255, 255, 0.70)',
    '--border-subtle': 'rgba(0, 0, 0, 0.06)',
    '--border-highlight': 'rgba(255, 255, 255, 0.85)',
    '--border-hairline': 'rgba(0, 0, 0, 0.06)',
    '--separator': 'rgba(0, 0, 0, 0.08)',

    '--text-primary': '#1D1D1F',
    '--text-secondary': 'rgba(29, 29, 31, 0.78)',
    '--text-tertiary': 'rgba(29, 29, 31, 0.64)',
    '--text-muted': 'rgba(29, 29, 31, 0.68)',
    '--text-chart-tick': '#1F1F24',

    '--accent': 'oklch(0.50 0.05 250)',
    '--accent-hover': 'oklch(0.45 0.05 250)',
    '--accent-subtle': 'oklch(0.50 0.05 250 / 0.10)',
    '--accent-foreground': '#FFFFFF',

    '--semantic-expense': 'oklch(0.52 0.09 25)',
    '--semantic-expense-fg': 'oklch(0.52 0.09 25)',
    '--semantic-expense-bg': 'oklch(0.52 0.09 25 / 0.12)',
    '--semantic-expense-border': 'oklch(0.52 0.09 25 / 0.20)',
    '--semantic-expense-subtle': 'oklch(0.52 0.09 25 / 0.12)',

    '--semantic-success': 'oklch(0.50 0.07 150)',
    '--semantic-success-fg': 'oklch(0.50 0.07 150)',
    '--semantic-success-bg': 'oklch(0.50 0.07 150 / 0.12)',
    '--semantic-success-border': 'oklch(0.50 0.07 150 / 0.20)',
    '--semantic-success-subtle': 'oklch(0.50 0.07 150 / 0.12)',

    '--semantic-warning': 'oklch(0.48 0.08 80)',
    '--semantic-warning-fg': 'oklch(0.48 0.08 80)',
    '--semantic-warning-bg': 'oklch(0.74 0.08 80 / 0.12)',
    '--semantic-warning-border': 'oklch(0.48 0.08 80 / 0.20)',
    '--semantic-warning-subtle': 'oklch(0.74 0.08 80 / 0.12)',

    '--semantic-info': 'oklch(0.50 0.05 250)',
    '--semantic-info-fg': 'oklch(0.50 0.05 250)',
    '--semantic-info-bg': 'oklch(0.50 0.05 250 / 0.10)',
    '--semantic-info-border': 'oklch(0.50 0.05 250 / 0.20)',
    '--semantic-info-subtle': 'oklch(0.50 0.05 250 / 0.10)',

    // Category dots
    '--cat-food': CATEGORY_DOTS.Food,
    '--cat-transport': CATEGORY_DOTS.Transport,
    '--cat-study': CATEGORY_DOTS.Study,
    '--cat-health': CATEGORY_DOTS.Health,
    '--cat-shopping': CATEGORY_DOTS.Shopping,
    '--cat-entertainment': CATEGORY_DOTS.Entertainment,
    '--cat-utilities': CATEGORY_DOTS.Utilities,
    '--cat-rent': CATEGORY_DOTS.Rent,
    '--cat-gym': CATEGORY_DOTS.Gym,
    '--cat-coffee': CATEGORY_DOTS.Coffee,
    '--cat-recharge': CATEGORY_DOTS.Recharge,
    '--cat-other': CATEGORY_DOTS.Other,

    '--blur-amount': '0px',
    '--shadow-glass': 'none',
    '--shadow-elevated': '0 2px 8px rgba(0, 0, 0, 0.08)',

    // Tailwind bridge variables
    '--background': '240 5% 96%',
    '--foreground': '240 5% 12%',
    '--card': '0 0% 100%',
    '--card-foreground': '240 5% 12%',
    '--popover': '0 0% 100%',
    '--popover-foreground': '240 5% 12%',
    '--primary': '215 15% 40%',
    '--primary-foreground': '0 0% 100%',
    '--secondary': '240 5% 92%',
    '--secondary-foreground': '240 5% 12%',
    '--muted': '240 5% 92%',
    '--muted-foreground': '240 4% 36%',
    '--border': '240 6% 90%',
    '--input': '240 6% 90%',
    '--ring': '215 15% 40%',
  };
}

/**
 * Applies all CSS variables, data attributes, meta tags, and color-scheme to document root.
 */
export function applyThemeTokens(
  theme: ThemeState,
  targetElement?: HTMLElement | null
): void {
  if (typeof document === 'undefined') return;

  const root = targetElement || document.documentElement;
  if (!root) return;

  const tokens = computeThemeTokens(theme);

  // Apply all CSS variables
  for (const [prop, val] of Object.entries(tokens)) {
    root.style.setProperty(prop, val);
  }

  // Sync CSS color-scheme property so native inputs, selects, and scrollbars match Light vs Dark
  root.style.colorScheme = theme.resolvedMode;
  root.style.setProperty('color-scheme', theme.resolvedMode);

  // Set standardized data attributes
  root.setAttribute('data-surface', 'glass');
  root.setAttribute('data-mode', theme.resolvedMode);
  root.setAttribute('data-theme', theme.resolvedMode);
  root.setAttribute('data-reduced-motion', String(theme.reducedMotion));
  root.setAttribute('data-reduced-transparency', String(theme.reducedTransparency));

  // Sync Tailwind class
  if (theme.resolvedMode === 'dark') {
    root.classList.add('dark');
    root.classList.remove('light', 'amoled');
  } else {
    root.classList.add('light');
    root.classList.remove('dark', 'amoled');
  }

  // Update meta theme-color and color-scheme
  try {
    let themeColorMeta = document.querySelector('meta[name="theme-color"]');
    if (!themeColorMeta) {
      themeColorMeta = document.createElement('meta');
      themeColorMeta.setAttribute('name', 'theme-color');
      document.head.appendChild(themeColorMeta);
    }
    themeColorMeta.setAttribute('content', theme.resolvedMode === 'dark' ? '#0B0B0D' : '#F5F5F7');

    let colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
    if (!colorSchemeMeta) {
      colorSchemeMeta = document.createElement('meta');
      colorSchemeMeta.setAttribute('name', 'color-scheme');
      document.head.appendChild(colorSchemeMeta);
    }
    colorSchemeMeta.setAttribute('content', theme.resolvedMode);
  } catch (err) {
    console.warn('[Theme Engine] Failed to update meta tags:', err);
  }
}
