/**
 * SpendSense v2 - Ambient Blobs Configuration & Utilities
 *
 * Ambient gradient blobs placed behind content with slow subtle float/pulse animation.
 * Colors are derived from the active palette (emerald primary, cyan secondary,
 * indigo accent, amber borrow, and red expense).
 */

export interface BlobColorStop {
  color: string;
  stop?: string;
}

export interface BlobDefinition {
  id: string;
  name: string;
  role: 'primary' | 'secondary' | 'accent' | 'warm' | 'danger';
  /** Base CSS color for dark mode (higher saturation/opacity) */
  darkColor: string;
  /** Base CSS color for light mode (soft pastels to maintain text contrast) */
  lightColor: string;
  /** Size in pixels or percentage, e.g. '360px' or '45vw' */
  size: {
    width: string;
    height: string;
  };
  /** Viewport positioning */
  position: {
    top?: string;
    bottom?: string;
    left?: string;
    right?: string;
  };
  /** Blur radius for the blob itself (typically 80px - 140px) */
  blur: string;
  /** Opacity multipliers */
  opacity: {
    dark: number;
    light: number;
  };
  /** Animation profile */
  animation: {
    name: 'blob-float-1' | 'blob-float-2' | 'blob-float-3' | 'blob-pulse';
    duration: string;
    delay: string;
  };
}

export interface BlobPalette {
  emerald: { dark: string; light: string };
  cyan: { dark: string; light: string };
  violet: { dark: string; light: string };
  amber: { dark: string; light: string };
  rose: { dark: string; light: string };
}

export interface BlobConfig {
  palette: BlobPalette;
  defaultBlobs: BlobDefinition[];
  containerClass: string;
  blobBaseClass: string;
}

export const blobPalette: BlobPalette = {
  emerald: {
    dark: 'rgba(16, 185, 129, 0.28)', // Emerald 500
    light: 'rgba(16, 185, 129, 0.16)',
  },
  cyan: {
    dark: 'rgba(6, 182, 212, 0.22)', // Cyan 500
    light: 'rgba(6, 182, 212, 0.14)',
  },
  violet: {
    dark: 'rgba(129, 140, 248, 0.20)', // Indigo/Violet
    light: 'rgba(129, 140, 248, 0.12)',
  },
  amber: {
    dark: 'rgba(245, 158, 11, 0.18)', // Amber 500
    light: 'rgba(245, 158, 11, 0.12)',
  },
  rose: {
    dark: 'rgba(244, 63, 94, 0.18)', // Rose 500
    light: 'rgba(244, 63, 94, 0.10)',
  },
};

export const defaultBlobDefinitions: BlobDefinition[] = [
  {
    id: 'blob-primary',
    name: 'Top Left Emerald Orb',
    role: 'primary',
    darkColor: blobPalette.emerald.dark,
    lightColor: blobPalette.emerald.light,
    size: { width: '380px', height: '380px' },
    position: { top: '-100px', left: '-100px' },
    blur: '100px',
    opacity: { dark: 0.85, light: 0.65 },
    animation: {
      name: 'blob-float-1',
      duration: '22s',
      delay: '0s',
    },
  },
  {
    id: 'blob-secondary',
    name: 'Top Right Cyan Aura',
    role: 'secondary',
    darkColor: blobPalette.cyan.dark,
    lightColor: blobPalette.cyan.light,
    size: { width: '340px', height: '340px' },
    position: { top: '5%', right: '-80px' },
    blur: '90px',
    opacity: { dark: 0.80, light: 0.60 },
    animation: {
      name: 'blob-float-2',
      duration: '26s',
      delay: '-4s',
    },
  },
  {
    id: 'blob-accent',
    name: 'Bottom Left Violet Glow',
    role: 'accent',
    darkColor: blobPalette.violet.dark,
    lightColor: blobPalette.violet.light,
    size: { width: '420px', height: '420px' },
    position: { bottom: '10%', left: '-120px' },
    blur: '110px',
    opacity: { dark: 0.75, light: 0.55 },
    animation: {
      name: 'blob-float-3',
      duration: '28s',
      delay: '-8s',
    },
  },
  {
    id: 'blob-warm',
    name: 'Bottom Right Ambient Warmth',
    role: 'warm',
    darkColor: blobPalette.amber.dark,
    lightColor: blobPalette.amber.light,
    size: { width: '320px', height: '320px' },
    position: { bottom: '-60px', right: '-60px' },
    blur: '95px',
    opacity: { dark: 0.70, light: 0.50 },
    animation: {
      name: 'blob-pulse',
      duration: '18s',
      delay: '-2s',
    },
  },
];

export const blobConfig: BlobConfig = {
  palette: blobPalette,
  defaultBlobs: defaultBlobDefinitions,
  containerClass: 'ambient-blobs-container',
  blobBaseClass: 'ambient-blob',
};
