/**
 * SpendSense v2.2.0 - Theme Engine
 * Clean Liquid Glass Light & Dark API
 */

export * from './types';
export {
  ThemeProvider,
  ThemeContext,
  THEME_CHANGE_EVENT,
  THEME_CHANGED_EVENT,
} from './ThemeProvider';
export type { ThemeProviderProps } from './ThemeProvider';
export { useTheme } from './useTheme';

export {
  applyThemeTokens,
  computeThemeTokens,
  resolveMode,
  CATEGORY_DOTS,
  loadAccentPalette,
  saveAccentPalette,
  accentOverrides,
} from './engine';
export type { CSSVariableDictionary, AccentPalette } from './engine';

export {
  benchmarkFramePerformance,
  detectHardwareLowPerf,
  detectInitialLowPerf,
  detectReducedMotion,
  detectReducedTransparency,
  detectSystemColorScheme,
  getInitialCapabilities,
  subscribeToReducedMotion,
  subscribeToReducedTransparency,
  subscribeToSystemColorScheme,
} from './performance';

export {
  loadStoredAppearance,
  saveStoredAppearance,
  mapLegacyAppearance,
  APPEARANCE_STORAGE_KEY,
  LEGACY_THEME_KEYS,
} from './storage';
