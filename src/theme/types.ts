/**
 * SpendSense v2.2.0 - Theme Engine Types & Interfaces
 * Fixed Decision: ONLY Liquid Glass with Light mode and Dark mode.
 */

export type ModeType = 'light' | 'dark' | 'system';

export type ResolvedModeType = 'light' | 'dark';

export interface ThemeState {
  mode: ModeType;
  resolvedMode: ResolvedModeType;
  reducedMotion: boolean;
  reducedTransparency: boolean;
}

export interface ThemeContextValue {
  theme: ThemeState;
  setMode: (mode: ModeType) => void;
  toggleTheme: () => void;
  resolvedTheme: ResolvedModeType;
}

export const DEFAULT_THEME_STATE: ThemeState = {
  // Light until the user picks Dark or System in Settings.
  mode: 'light',
  resolvedMode: 'light',
  reducedMotion: false,
  reducedTransparency: false,
};
