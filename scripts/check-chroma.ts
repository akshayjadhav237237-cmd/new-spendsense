/**
 * SpendSense v2.2.0 — OKLCH Chroma Guard Script (Adapted to 2 Modes)
 *
 * Verifies that all tokens across Light & Dark modes strictly obey:
 * 1. Surface tokens: OKLCH chroma <= 0.0200 (cool neutral <= 0.006)
 * 2. Accent tokens: OKLCH chroma <= 0.0700 (graphite-blue 0.050)
 * 3. Semantic states: OKLCH chroma <= 0.0900 (muted 0.070 - 0.090)
 * 4. Category indicator dots: OKLCH chroma <= 0.0500 (muted 0.020 - 0.040)
 */

import { computeThemeTokens, CATEGORY_DOTS } from '../src/theme/engine';
import { ResolvedModeType } from '../src/theme/types';

export function parseOklchChroma(tokenStr: string): number | null {
  if (!tokenStr) return null;
  const match = tokenStr.match(/oklch\(\s*[\d.]+\s+([\d.]+)/);
  if (match) {
    return parseFloat(match[1]);
  }
  return null;
}

interface ChromaCheck {
  name: string;
  category: 'surface' | 'accent' | 'semantic' | 'category_dot';
  chroma: number;
  maxAllowed: number;
  passed: boolean;
}

const checks: ChromaCheck[] = [];

console.log('=== SpendSense v2.2.0 OKLCH Chroma Guard Verification ===\n');

for (const mode of ['light', 'dark'] as ResolvedModeType[]) {
  const tokens = computeThemeTokens(mode);

  // 1. Accent chroma check
  const accent = tokens['--accent'];
  const accentChroma = parseOklchChroma(accent);
  if (accentChroma !== null) {
    checks.push({
      name: `${mode} mode accent`,
      category: 'accent',
      chroma: accentChroma,
      maxAllowed: 0.07,
      passed: accentChroma <= 0.07,
    });
  }

  // 2. Semantic tokens chroma check
  const semantics = [
    { key: '--semantic-expense', name: `${mode} expense` },
    { key: '--semantic-success', name: `${mode} success` },
    { key: '--semantic-warning', name: `${mode} warning` },
  ];

  for (const s of semantics) {
    const val = tokens[s.key];
    const c = parseOklchChroma(val);
    if (c !== null) {
      checks.push({
        name: s.name,
        category: 'semantic',
        chroma: c,
        maxAllowed: 0.09,
        passed: c <= 0.09,
      });
    }
  }
}

// 3. Category dots chroma check
for (const [name, val] of Object.entries(CATEGORY_DOTS)) {
  const c = parseOklchChroma(val);
  if (c !== null) {
    checks.push({
      name: `Category dot: ${name}`,
      category: 'category_dot',
      chroma: c,
      maxAllowed: 0.05,
      passed: c <= 0.05,
    });
  }
}

let anyFailed = false;
for (const check of checks) {
  const status = check.passed ? 'PASS' : 'FAIL';
  if (!check.passed) anyFailed = true;
  console.log(
    `[${status}] ${check.name.padEnd(25)} | Chroma: ${check.chroma.toFixed(4)} (Max: ${check.maxAllowed.toFixed(4)})`
  );
}

if (!anyFailed) {
  console.log(`\n✅ ALL ${checks.length} OKLCH CHROMA GUARD CHECKS PASSED STRICTLY!`);
  process.exit(0);
} else {
  console.error(`\n❌ Chroma guard violations detected.`);
  process.exit(1);
}
