/**
 * SpendSense v2.2.0 - Theme Token Engine
 *
 * Implements an iOS-style "Liquid Glass" token architecture (v2.4):
 * - Two modes only: Light and Dark.
 * - Translucent glass surfaces over a static ambient colour wash.
 * - One indigo accent (OKLCH hue 277) plus clear success / expense / warning semantics.
 * - 12 category dots (chroma <= 0.16).
 */

import { ModeType, ResolvedModeType, ThemeState } from './types';

export interface CSSVariableDictionary {
  [key: string]: string;
}

export const CATEGORY_DOTS: Record<string, string> = {
  Food: 'oklch(0.68 0.09 45)',
  Transport: 'oklch(0.66 0.09 235)',
  Study: 'oklch(0.64 0.09 285)',
  Health: 'oklch(0.68 0.09 165)',
  Shopping: 'oklch(0.66 0.09 345)',
  Entertainment: 'oklch(0.72 0.09 85)',
  Utilities: 'oklch(0.68 0.09 120)',
  Rent: 'oklch(0.62 0.09 265)',
  Gym: 'oklch(0.66 0.09 195)',
  Coffee: 'oklch(0.62 0.09 60)',
  Recharge: 'oklch(0.68 0.09 215)',
  Other: 'oklch(0.66 0.03 260)',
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
      '--bg-base': '#0A0A0D',
      '--bg-grad-end': '#0F0F13',
      '--bg-ambient':
        'radial-gradient(100% 38% at 50% 0%, rgba(255, 255, 255, 0.05) 0%, transparent 70%), #0A0A0D',
      '--bg-surface': '#131317',
      '--bg-surface-elevated': '#1B1B20',
      '--bg-glass': 'rgba(255, 255, 255, 0.06)',
      '--bg-glass-elevated': 'rgba(255, 255, 255, 0.10)',
      '--bg-glass-strong': 'rgba(28, 28, 32, 0.72)',
      '--bg-sheet': 'rgba(22, 22, 26, 0.88)',
      '--bg-elevated': '#1B1B20',
      '--glass-border': 'rgba(255, 255, 255, 0.12)',
      '--glass-highlight': 'rgba(255, 255, 255, 0.14)',
      '--glass-shadow': '0 10px 30px rgba(0, 0, 0, 0.40)',
      '--border-glass': 'rgba(255, 255, 255, 0.12)',
      '--border-subtle': 'rgba(255, 255, 255, 0.09)',
      '--border-highlight': 'rgba(255, 255, 255, 0.18)',
      '--border-hairline': 'rgba(255, 255, 255, 0.08)',
      '--separator': 'rgba(255, 255, 255, 0.10)',

      '--text-primary': 'rgba(255, 255, 255, 0.94)',
      '--text-secondary': 'rgba(255, 255, 255, 0.76)',
      '--text-tertiary': 'rgba(255, 255, 255, 0.62)',
      '--text-muted': 'rgba(255, 255, 255, 0.66)',
      '--text-chart-tick': '#F0F0F5',

      '--accent': 'oklch(0.80 0.07 277)',
      '--accent-hover': 'oklch(0.84 0.07 277)',
      '--accent-subtle': 'oklch(0.80 0.07 277 / 0.14)',
      '--accent-foreground': '#0B0B14',
      '--accent-glow': 'oklch(0.80 0.07 277 / 0.35)',
      '--semantic-expense-foreground': '#0B0B14',
      '--semantic-success-foreground': '#0B0B14',
      '--semantic-warning-foreground': '#0B0B14',
      '--grad-hero': 'linear-gradient(160deg, #2B2B33 0%, #1B1B21 100%)',
      '--hero-foreground': '#FFFFFF',
      '--hero-foreground-soft': 'rgba(255, 255, 255, 0.78)',
      '--hero-track': 'rgba(255, 255, 255, 0.22)',

      '--semantic-expense': 'oklch(0.76 0.11 22)',
      '--semantic-expense-fg': 'oklch(0.76 0.11 22)',
      '--semantic-expense-bg': 'oklch(0.70 0.15 22 / 0.09)',
      '--semantic-expense-border': 'oklch(0.70 0.15 22 / 0.16)',
      '--semantic-expense-subtle': 'oklch(0.70 0.15 22 / 0.09)',

      '--semantic-success': 'oklch(0.80 0.11 155)',
      '--semantic-success-fg': 'oklch(0.80 0.11 155)',
      '--semantic-success-bg': 'oklch(0.74 0.15 155 / 0.09)',
      '--semantic-success-border': 'oklch(0.74 0.15 155 / 0.16)',
      '--semantic-success-subtle': 'oklch(0.74 0.15 155 / 0.09)',

      '--semantic-warning': 'oklch(0.84 0.13 80)',
      '--semantic-warning-fg': 'oklch(0.84 0.13 80)',
      '--semantic-warning-bg': 'oklch(0.82 0.14 80 / 0.09)',
      '--semantic-warning-border': 'oklch(0.82 0.14 80 / 0.16)',
      '--semantic-warning-subtle': 'oklch(0.82 0.14 80 / 0.09)',

      '--semantic-info': 'oklch(0.80 0.07 277)',
      '--semantic-info-fg': 'oklch(0.80 0.07 277)',
      '--semantic-info-bg': 'oklch(0.80 0.07 277 / 0.09)',
      '--semantic-info-border': 'oklch(0.80 0.07 277 / 0.16)',
      '--semantic-info-subtle': 'oklch(0.80 0.07 277 / 0.09)',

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

      '--blur-amount': '24px',
      '--shadow-glass': '0 10px 30px rgba(0, 0, 0, 0.40)',
      '--shadow-elevated': '0 12px 36px rgba(0, 0, 0, 0.50)',

      // Tailwind bridge variables
      '--background': '231 27% 5%',
      '--foreground': '0 0% 98%',
      '--card': '229 20% 9%',
      '--card-foreground': '0 0% 98%',
      '--popover': '229 20% 9%',
      '--popover-foreground': '0 0% 98%',
      '--primary': '245 60% 84%',
      '--primary-foreground': '240 40% 6%',
      '--secondary': '231 14% 15%',
      '--secondary-foreground': '0 0% 98%',
      '--muted': '231 14% 15%',
      '--muted-foreground': '231 12% 72%',
      '--border': '231 12% 16%',
      '--input': '231 12% 16%',
      '--ring': '245 60% 84%',
    };
  }

  // Light Mode Tokens (translucent glass over a soft ambient colour wash)
  return {
    '--bg-base': '#F2F2F6',
    '--bg-grad-end': '#F7F7FA',
    '--bg-ambient':
      'radial-gradient(100% 38% at 50% 0%, rgba(255, 255, 255, 0.9) 0%, transparent 70%), #F2F2F6',
    '--bg-surface': '#FFFFFF',
    '--bg-surface-elevated': '#FFFFFF',
    '--bg-glass': 'rgba(255, 255, 255, 0.62)',
    '--bg-glass-elevated': 'rgba(255, 255, 255, 0.82)',
    '--bg-glass-strong': 'rgba(255, 255, 255, 0.78)',
    '--bg-sheet': 'rgba(250, 250, 252, 0.92)',
    '--bg-elevated': '#FFFFFF',
    '--glass-border': 'rgba(255, 255, 255, 0.85)',
    '--glass-highlight': 'rgba(255, 255, 255, 0.95)',
    '--glass-shadow': '0 6px 24px rgba(0, 0, 0, 0.06)',
    '--border-glass': 'rgba(255, 255, 255, 0.85)',
    '--border-subtle': 'rgba(0, 0, 0, 0.09)',
    '--border-highlight': 'rgba(255, 255, 255, 0.95)',
    '--border-hairline': 'rgba(0, 0, 0, 0.08)',
    '--separator': 'rgba(0, 0, 0, 0.09)',

    '--text-primary': '#14141F',
    '--text-secondary': 'rgba(20, 20, 31, 0.72)',
    '--text-tertiary': 'rgba(20, 20, 31, 0.62)',
    '--text-muted': 'rgba(20, 20, 31, 0.66)',
    '--text-chart-tick': '#1F1F2E',

    '--accent': 'oklch(0.48 0.13 277)',
    '--accent-hover': 'oklch(0.43 0.13 277)',
    '--accent-subtle': 'oklch(0.48 0.13 277 / 0.09)',
    '--accent-foreground': '#FFFFFF',
    '--accent-glow': 'oklch(0.48 0.13 277 / 0.35)',
    '--semantic-expense-foreground': '#FFFFFF',
    '--semantic-success-foreground': '#FFFFFF',
    '--semantic-warning-foreground': '#FFFFFF',
    '--grad-hero': 'linear-gradient(160deg, #26262D 0%, #14141A 100%)',
    '--hero-foreground': '#FFFFFF',
    '--hero-foreground-soft': 'rgba(255, 255, 255, 0.80)',
    '--hero-track': 'rgba(255, 255, 255, 0.24)',

    '--semantic-expense': 'oklch(0.54 0.16 22)',
    '--semantic-expense-fg': 'oklch(0.54 0.16 22)',
    '--semantic-expense-bg': 'oklch(0.60 0.19 22 / 0.09)',
    '--semantic-expense-border': 'oklch(0.54 0.19 22 / 0.16)',
    '--semantic-expense-subtle': 'oklch(0.60 0.19 22 / 0.09)',

    '--semantic-success': 'oklch(0.50 0.13 155)',
    '--semantic-success-fg': 'oklch(0.50 0.13 155)',
    '--semantic-success-bg': 'oklch(0.60 0.15 155 / 0.09)',
    '--semantic-success-border': 'oklch(0.50 0.13 155 / 0.16)',
    '--semantic-success-subtle': 'oklch(0.60 0.15 155 / 0.09)',

    '--semantic-warning': 'oklch(0.50 0.12 65)',
    '--semantic-warning-fg': 'oklch(0.50 0.12 65)',
    '--semantic-warning-bg': 'oklch(0.78 0.15 80 / 0.09)',
    '--semantic-warning-border': 'oklch(0.50 0.12 65 / 0.16)',
    '--semantic-warning-subtle': 'oklch(0.78 0.15 80 / 0.09)',

    '--semantic-info': 'oklch(0.48 0.13 277)',
    '--semantic-info-fg': 'oklch(0.48 0.13 277)',
    '--semantic-info-bg': 'oklch(0.48 0.13 277 / 0.09)',
    '--semantic-info-border': 'oklch(0.48 0.13 277 / 0.16)',
    '--semantic-info-subtle': 'oklch(0.48 0.13 277 / 0.09)',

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

    '--blur-amount': '24px',
    '--shadow-glass': '0 6px 24px rgba(0, 0, 0, 0.06)',
    '--shadow-elevated': '0 12px 32px rgba(40, 44, 120, 0.16)',

    // Tailwind bridge variables
    '--background': '230 40% 96%',
    '--foreground': '240 20% 10%',
    '--card': '0 0% 100%',
    '--card-foreground': '240 20% 10%',
    '--popover': '0 0% 100%',
    '--popover-foreground': '240 20% 10%',
    '--primary': '244 35% 42%',
    '--primary-foreground': '0 0% 100%',
    '--secondary': '230 30% 93%',
    '--secondary-foreground': '240 20% 10%',
    '--muted': '230 30% 93%',
    '--muted-foreground': '236 10% 38%',
    '--border': '232 25% 89%',
    '--input': '232 25% 89%',
    '--ring': '244 35% 42%',
  };
}

export type AccentPalette = 'indigo' | 'black';
export const ACCENT_STORAGE_KEY = 'spendsense_accent';

export function loadAccentPalette(): AccentPalette {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(ACCENT_STORAGE_KEY) === 'black'
      ? 'black'
      : 'indigo';
  } catch {
    return 'indigo';
  }
}

export function saveAccentPalette(palette: AccentPalette): void {
  try {
    localStorage.setItem(ACCENT_STORAGE_KEY, palette);
  } catch {
    // storage unavailable
  }
}

/**
 * The Black palette keeps every surface the same and swaps the indigo accent
 * for near-black (light mode) or near-white (dark mode).
 */
export function accentOverrides(palette: AccentPalette, mode: ResolvedModeType): CSSVariableDictionary {
  if (palette !== 'black') return {};
  if (mode === 'dark') {
    return {
      '--accent': '#EDEDF0',
      '--accent-hover': '#FFFFFF',
      '--accent-subtle': 'rgba(255, 255, 255, 0.10)',
      '--accent-foreground': '#0B0B0D',
      // a light accent must not cast a white halo, so Black dark uses a plain dark shadow
      '--accent-glow': 'rgba(0, 0, 0, 0.60)',
      '--semantic-info': '#EDEDF0',
      '--semantic-info-fg': '#EDEDF0',
      '--semantic-info-bg': 'rgba(255, 255, 255, 0.08)',
      '--semantic-info-border': 'rgba(255, 255, 255, 0.16)',
      '--semantic-info-subtle': 'rgba(255, 255, 255, 0.08)',
      '--primary': '0 0% 93%',
      '--primary-foreground': '240 10% 4%',
      '--ring': '0 0% 93%',
      // neutral greys for the older Tailwind tokens (the defaults carry a blue-violet tint)
      '--background': '240 6% 5%',
      '--card': '240 5% 9%',
      '--popover': '240 5% 9%',
      '--secondary': '240 4% 15%',
      '--muted': '240 4% 15%',
      '--muted-foreground': '240 4% 72%',
      '--border': '240 4% 16%',
      '--input': '240 4% 16%',
    };
  }
  return {
    '--accent': '#1C1C22',
    '--accent-hover': '#000000',
    '--accent-subtle': 'rgba(28, 28, 34, 0.07)',
    '--accent-foreground': '#FFFFFF',
    '--accent-glow': 'rgba(0, 0, 0, 0.28)',
    '--semantic-info': '#1C1C22',
    '--semantic-info-fg': '#1C1C22',
    '--semantic-info-bg': 'rgba(28, 28, 34, 0.06)',
    '--semantic-info-border': 'rgba(28, 28, 34, 0.14)',
    '--semantic-info-subtle': 'rgba(28, 28, 34, 0.06)',
    '--primary': '240 10% 12%',
    '--primary-foreground': '0 0% 100%',
    '--ring': '240 10% 12%',
    // the default light shadow carries an indigo tint
    '--shadow-elevated': '0 12px 32px rgba(0, 0, 0, 0.12)',
    '--background': '240 5% 96%',
    '--secondary': '240 5% 93%',
    '--muted': '240 5% 93%',
    '--muted-foreground': '240 4% 38%',
    '--border': '240 5% 89%',
    '--input': '240 5% 89%',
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

  const palette = loadAccentPalette();
  const tokens = { ...computeThemeTokens(theme), ...accentOverrides(palette, theme.resolvedMode) };
  root.setAttribute('data-accent', palette);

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
    themeColorMeta.setAttribute('content', theme.resolvedMode === 'dark' ? '#0A0A0D' : '#F2F2F6');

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
