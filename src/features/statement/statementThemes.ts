/**
 * SpendSense v2.2.0 - Statement Color Themes
 * Calm neutral Apple iOS 26 style palettes for light and dark statement documents.
 * Strict neutral tokens: Primary #1D1D1F, Secondary rgba(29,29,31,0.62), Border rgba(0,0,0,0.08),
 * Background #FFFFFF/#F5F5F7, Accent #4B5563. Zero vibrant rainbow gradients.
 */

import type { StatementColorPalette, StatementThemeMode } from './types';

export const LIGHT_PALETTE: StatementColorPalette = {
  mode: 'light',
  background: '#FFFFFF',
  cardBackground: '#F5F5F7',
  cardBorder: 'rgba(0,0,0,0.08)',
  textPrimary: '#1D1D1F',
  textSecondary: 'rgba(29,29,31,0.62)',
  textMuted: 'rgba(29,29,31,0.45)',
  brandPrimary: '#1D1D1F',
  brandSecondary: 'rgba(29,29,31,0.62)',
  accent: '#4B5563',
  lentColor: '#1D1D1F',
  paidColor: '#4B5563',
  outstandingColor: '#1D1D1F',
  tableHeaderBg: '#F5F5F7',
  tableRowAlt: '#FAFAFC',
  tableBorder: 'rgba(0,0,0,0.08)',
  badgeLentBg: 'rgba(0,0,0,0.04)',
  badgeLentText: '#1D1D1F',
  badgePaidBg: 'rgba(0,0,0,0.04)',
  badgePaidText: '#1D1D1F',
  noteBg: '#F5F5F7',
  noteBorder: 'rgba(0,0,0,0.08)',
  noteText: '#1D1D1F',
};

export const DARK_PALETTE: StatementColorPalette = {
  mode: 'dark',
  background: '#121214',
  cardBackground: '#1C1C1E',
  cardBorder: 'rgba(255,255,255,0.08)',
  textPrimary: '#F8FAFC',
  textSecondary: 'rgba(235,235,245,0.60)',
  textMuted: 'rgba(235,235,245,0.40)',
  brandPrimary: '#F5F5F7',
  brandSecondary: 'rgba(235,235,245,0.60)',
  accent: '#9CA3AF',
  lentColor: '#F5F5F7',
  paidColor: '#9CA3AF',
  outstandingColor: '#F5F5F7',
  tableHeaderBg: '#1C1C1E',
  tableRowAlt: '#18181A',
  tableBorder: 'rgba(255,255,255,0.08)',
  badgeLentBg: 'rgba(255,255,255,0.08)',
  badgeLentText: '#F5F5F7',
  badgePaidBg: 'rgba(255,255,255,0.08)',
  badgePaidText: '#F5F5F7',
  noteBg: 'rgba(255,255,255,0.04)',
  noteBorder: 'rgba(255,255,255,0.10)',
  noteText: '#F5F5F7',
};

export function getStatementPalette(mode: StatementThemeMode = 'light'): StatementColorPalette {
  return mode === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;
}
