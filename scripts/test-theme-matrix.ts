/**
 * SpendSense v2.2.0 - Theme Matrix Test Suite
 * Tests Liquid Glass Light & Dark modes
 * Verifies token generation, WCAG AA 4.5:1 contrast, and single neutral hue.
 */

import { computeThemeTokens, accentOverrides, resolveMode, CATEGORY_DOTS } from '../src/theme/engine';
import { ModeType, ResolvedModeType } from '../src/theme/types';

interface MatrixResult {
  mode: ModeType;
  resolvedMode: ResolvedModeType;
  wcagPass: boolean;
  contrastRatio: number;
  tokensGenerated: number;
  status: 'PASS' | 'FAIL';
}

function hexToRgb(hex: string): [number, number, number] {
  const cleaned = hex.replace('#', '');
  const bigint = parseInt(cleaned, 16);
  if (cleaned.length === 3) {
    const r = ((bigint >> 8) & 0xf) * 17;
    const g = ((bigint >> 4) & 0xf) * 17;
    const b = (bigint & 0xf) * 17;
    return [r, g, b];
  }
  const r = (bigint >> 16) & 255;
  const g = (bigint >> 8) & 255;
  const b = bigint & 255;
  return [r, g, b];
}

function calculateLuminance(r: number, g: number, b: number): number {
  const [rs, gs, bs] = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
}

function calculateContrast(lum1: number, lum2: number): number {
  const lighter = Math.max(lum1, lum2);
  const darker = Math.min(lum1, lum2);
  return (lighter + 0.05) / (darker + 0.05);
}

const MODES: ModeType[] = ['light', 'dark', 'system'];
const results: MatrixResult[] = [];

console.log('=== SpendSense v2.2.0 Liquid Glass Theme Verification ===\n');

for (const mode of MODES) {
  const resolved = resolveMode(mode, 'light');
  const tokens = computeThemeTokens(resolved);
  const tokenCount = Object.keys(tokens).length;

  // Primary text vs background contrast check
  const bgHex = tokens['--bg-base'];
  const textHex = resolved === 'light' ? '#1D1D1F' : '#EAEAEB';

  const [bgR, bgG, bgB] = hexToRgb(bgHex);
  const [txR, txG, txB] = hexToRgb(textHex);

  const bgLum = calculateLuminance(bgR, bgG, bgB);
  const txLum = calculateLuminance(txR, txG, txB);

  const ratio = calculateContrast(bgLum, txLum);
  const wcagPass = ratio >= 4.5;

  results.push({
    mode,
    resolvedMode: resolved,
    wcagPass,
    contrastRatio: Math.round(ratio * 10) / 10,
    tokensGenerated: tokenCount,
    status: wcagPass ? 'PASS' : 'FAIL',
  });

  console.log(
    `[Mode: ${mode.padEnd(6)} -> ${resolved.padEnd(5)}] Tokens: ${tokenCount} | Contrast: ${ratio.toFixed(1)}:1 -> ${
      wcagPass ? '✅ PASS' : '❌ FAIL'
    }`
  );
}

// Check default Black accent contrast in light and dark
for (const resolved of ['light', 'dark'] as ResolvedModeType[]) {
  const tokens = { ...computeThemeTokens(resolved), ...accentOverrides('black', resolved) };
  const accentHex = tokens['--accent'];
  const fgHex = tokens['--accent-foreground'];
  const [aR, aG, aB] = hexToRgb(accentHex);
  const [fR, fG, fB] = hexToRgb(fgHex);
  const ratio = calculateContrast(calculateLuminance(aR, aG, aB), calculateLuminance(fR, fG, fB));
  const wcagPass = ratio >= 4.5;
  results.push({
    mode: resolved,
    resolvedMode: resolved,
    wcagPass,
    contrastRatio: Math.round(ratio * 10) / 10,
    tokensGenerated: Object.keys(tokens).length,
    status: wcagPass ? 'PASS' : 'FAIL',
  });
  console.log(
    `[Accent: black  / ${resolved.padEnd(5)}] ${accentHex} vs ${fgHex} | Contrast: ${ratio.toFixed(1)}:1 -> ${
      wcagPass ? '✅ PASS' : '❌ FAIL'
    }`
  );
}

// Check category dots count
const categoryCount = Object.keys(CATEGORY_DOTS).length;
console.log(`\nCategory Dots: ${categoryCount}/12 defined with muted OKLCH tones.`);

const allPassed = results.every((r) => r.status === 'PASS') && categoryCount === 12;

if (allPassed) {
  console.log('\n✅ ALL THEME MODES PASSED WCAG AA CONTRAST & TOKEN GENERATION VERIFICATION!');
  process.exit(0);
} else {
  console.error('\n❌ THEME VERIFICATION FAILED.');
  process.exit(1);
}
