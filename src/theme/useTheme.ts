/**
 * SpendSense v2 - useTheme Hook
 */

import { useContext } from 'react';
import { ThemeContext } from './ThemeProvider';
import { ThemeContextValue } from './types';

/**
 * Hook to consume the SpendSense v2 ThemeContext.
 * Returns { theme, setSurface, setBlend, setPalette, setMode, applyPreset }.
 */
export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}
