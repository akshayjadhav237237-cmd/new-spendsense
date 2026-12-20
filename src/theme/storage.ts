/**
 * SpendSense v2.2.0 - Theme Storage & Migration
 * Single key: 'spendsense_appearance' ('light' | 'dark' | 'system')
 * Backwards migration: maps legacy objects or modes ('dark', 'amoled' -> 'dark', else 'light').
 */

import { ModeType } from './types';
import { logWarn } from '@/core/logging';

export const APPEARANCE_STORAGE_KEY = 'spendsense_appearance';
export const LEGACY_THEME_KEYS = [
  'spendsense_theme_v2',
  'spendsense_theme_state',
  'spendsense_theme',
];

const LEGACY_DARK_TOKENS = new Set([
  'dark',
  'amoled',
  'oled',
  'obsidian',
  'midnight',
  'noir',
  'night',
]);

const LEGACY_LIGHT_TOKENS = new Set([
  'light',
  'day',
  'frost',
  'paper',
  'solar',
]);

function mapModeToken(token: string, fallbackToLight: boolean): ModeType | null {
  const normalized = token.trim().toLowerCase();
  if (!normalized) return fallbackToLight ? 'light' : null;
  if (normalized === 'system' || normalized === 'auto') return 'system';
  if (LEGACY_DARK_TOKENS.has(normalized)) return 'dark';
  if (LEGACY_LIGHT_TOKENS.has(normalized)) return 'light';
  if (
    normalized.includes('dark') ||
    normalized.includes('amoled') ||
    normalized.includes('obsidian') ||
    normalized.includes('midnight')
  ) {
    return 'dark';
  }
  if (normalized.includes('light') || normalized.includes('frost')) {
    return 'light';
  }
  return fallbackToLight ? 'light' : null;
}

/**
 * Deterministically maps legacy theme strings or persisted theme objects
 * to canonical ModeType ('light' | 'dark' | 'system').
 * Legacy dark/amoled variants map to 'dark'; other valid legacy objects fall back to 'light'.
 */
export function mapLegacyAppearance(
  raw: unknown,
  options: { allowObjectFallback?: boolean } = {}
): ModeType | null {
  const allowObjectFallback = options.allowObjectFallback ?? true;
  if (raw == null) return null;

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;

    const directMatch = mapModeToken(trimmed, false);
    if (directMatch) return directMatch;

    if (trimmed.startsWith('{') || trimmed.startsWith('"')) {
      try {
        return mapLegacyAppearance(JSON.parse(trimmed), options);
      } catch {
        return null;
      }
    }
    return null;
  }

  if (typeof raw === 'object' && !Array.isArray(raw)) {
    const record = raw as Record<string, unknown>;
    const candidate =
      record.mode ??
      record.resolvedMode ??
      record.theme ??
      record.appearance ??
      record.activePreset;

    if (typeof candidate === 'string') {
      return mapModeToken(candidate, allowObjectFallback);
    }

    if (
      allowObjectFallback &&
      ('surface' in record || 'palette' in record || 'blend' in record || 'activePreset' in record)
    ) {
      return 'light';
    }
  }

  return null;
}

/**
 * Loads stored appearance mode or migrates legacy storage.
 */
export function loadStoredAppearance(): ModeType | null {
  if (typeof window === 'undefined') return null;

  try {
    // 1. Direct canonical appearance key
    const direct = localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (direct === 'light' || direct === 'dark' || direct === 'system') {
      return direct;
    }
    if (direct) {
      const mappedDirect = mapLegacyAppearance(direct, { allowObjectFallback: true });
      if (mappedDirect) {
        saveStoredAppearance(mappedDirect);
        return mappedDirect;
      }
    }

    // 2. Migration from legacy keys
    for (const key of LEGACY_THEME_KEYS) {
      const raw = localStorage.getItem(key);
      if (raw) {
        const mappedLegacy = mapLegacyAppearance(raw, { allowObjectFallback: true });
        if (mappedLegacy) {
          saveStoredAppearance(mappedLegacy);
          return mappedLegacy;
        }
      }
    }
  } catch (err) {
    void logWarn('APP', '[Theme Storage] Failed to load appearance preference:', { where: 'storage.loadStoredAppearance' });
  }

  return null;
}

/**
 * Persists appearance mode.
 */
export function saveStoredAppearance(mode: ModeType): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(APPEARANCE_STORAGE_KEY, mode);
  } catch (err) {
    void logWarn('APP', '[Theme Storage] Failed to save appearance preference:', { where: 'storage.saveStoredAppearance' });
  }
}
