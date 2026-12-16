/**
 * SpendSense v2 - Liquid Glass Styles & Utilities
 */

import type { CSSProperties } from 'react';
import { glassTokens } from './tokens';

export type GlassVariant = 'base' | 'card' | 'header' | 'elevated';

export interface GlassStyleOptions {
  mode?: 'light' | 'dark';
  withSpecular?: boolean;
  withScrim?: boolean;
  radius?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
  customBlur?: string;
}

export const glassClasses = {
  /** Base frosted glass surface */
  surface: 'surface-glass',
  /** Card variant with 24px radius, soft shadow, highlight border */
  card: 'surface-glass-card',
  /** Header variant with sticky positioning and subtle bottom border */
  header: 'surface-glass-header',
  /** Elevated sheets/modals with 36px deeper blur and 28px radius */
  elevated: 'surface-glass-elevated',
  /** Top edge 1px specular highlight glow */
  specular: 'glass-specular',
  /** Underlay scrim layer for guaranteed 4.5:1 text contrast */
  scrim: 'glass-scrim',
  /** Elevated underlay scrim layer */
  scrimElevated: 'glass-scrim-elevated',
  /** High contrast typography helpers */
  text: {
    primary: 'glass-text-primary',
    secondary: 'glass-text-secondary',
    muted: 'glass-text-muted',
    accent: 'glass-text-accent',
  },
  /** Ambient blob classes */
  blobs: {
    container: 'ambient-blobs-container',
    blob: 'ambient-blob',
    emerald: 'blob-emerald',
    cyan: 'blob-cyan',
    violet: 'blob-violet',
    amber: 'blob-amber',
    rose: 'blob-rose',
    float1: 'animate-blob-1',
    float2: 'animate-blob-2',
    float3: 'animate-blob-3',
    pulse: 'animate-blob-pulse',
  },
} as const;

/**
 * Compose glass CSS class names cleanly.
 */
export function getGlassClass(
  variant: GlassVariant = 'base',
  options: {
    specular?: boolean;
    scrim?: boolean;
    className?: string;
  } = {}
): string {
  const classes: string[] = [];

  switch (variant) {
    case 'card':
      classes.push(glassClasses.card);
      break;
    case 'header':
      classes.push(glassClasses.header);
      break;
    case 'elevated':
      classes.push(glassClasses.elevated);
      break;
    case 'base':
    default:
      classes.push(glassClasses.surface);
      break;
  }

  if (options.specular) {
    classes.push(glassClasses.specular);
  }

  if (options.scrim) {
    classes.push(variant === 'elevated' ? glassClasses.scrimElevated : glassClasses.scrim);
  }

  if (options.className) {
    classes.push(options.className);
  }

  return classes.join(' ');
}

/**
 * Generate inline CSSProperties for liquid glass elements (e.g. for dynamic or Framer Motion styles).
 */
export function getGlassStyle(
  variant: GlassVariant = 'base',
  options: GlassStyleOptions = {}
): CSSProperties {
  const mode = options.mode ?? 'dark';
  const tokens = glassTokens[mode];
  const radius = options.radius ? glassTokens.radii[options.radius] : undefined;

  const style: CSSProperties = {
    fontFamily: glassTokens.fontFamily,
    backdropFilter:
      variant === 'elevated'
        ? glassTokens.blur.filterElevated
        : options.customBlur
        ? `blur(${options.customBlur}) ${glassTokens.blur.saturation}`
        : glassTokens.blur.filterDefault,
    WebkitBackdropFilter:
      variant === 'elevated'
        ? glassTokens.blur.filterElevated
        : options.customBlur
        ? `blur(${options.customBlur}) ${glassTokens.blur.saturation}`
        : glassTokens.blur.filterDefault,
    color: tokens.text.primary,
  };

  switch (variant) {
    case 'card':
      style.backgroundColor = tokens.fill.card;
      style.borderRadius = radius ?? glassTokens.radii.lg; // 24px
      style.border = tokens.border.standard;
      style.boxShadow = `${tokens.border.highlight}, ${tokens.shadow.card}`;
      break;

    case 'header':
      style.backgroundColor = tokens.fill.header;
      style.borderBottom = tokens.border.subtle;
      style.boxShadow = tokens.shadow.header;
      break;

    case 'elevated':
      style.backgroundColor = tokens.fill.elevated;
      style.borderRadius = radius ?? glassTokens.radii.xl; // 28px
      style.border = tokens.border.standard;
      style.boxShadow = `${tokens.border.highlight}, ${tokens.shadow.elevated}`;
      break;

    case 'base':
    default:
      style.backgroundColor = tokens.fill.base;
      style.borderRadius = radius ?? glassTokens.radii.md; // 20px
      style.border = `1px solid ${tokens.border.subtle}`;
      style.boxShadow = tokens.border.highlight;
      break;
  }

  return style;
}

/**
 * Calculate relative luminance according to WCAG 2.1 specifications.
 */
export function calculateLuminance(r: number, g: number, b: number): number {
  const a = [r, g, b].map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return a[0] * 0.2126 + a[1] * 0.7152 + a[2] * 0.0722;
}

/**
 * Calculate contrast ratio between two colors (values range from 1:1 to 21:1).
 */
export function calculateContrastRatio(
  rgb1: [number, number, number],
  rgb2: [number, number, number]
): number {
  const lum1 = calculateLuminance(rgb1[0], rgb1[1], rgb1[2]);
  const lum2 = calculateLuminance(rgb2[0], rgb2[1], rgb2[2]);
  const brightest = Math.max(lum1, lum2);
  const darkest = Math.min(lum1, lum2);
  return Number(((brightest + 0.05) / (darkest + 0.05)).toFixed(2));
}

/**
 * Returns true if the contrast ratio satisfies WCAG AA (4.5:1 for normal text).
 */
export function meetsWcagAA(contrastRatio: number): boolean {
  return contrastRatio >= glassTokens.contrastStandards.wcagAA;
}
