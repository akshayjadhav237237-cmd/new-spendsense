import fs from 'fs';
import path from 'path';

// Allowed files where tokens or system definitions live
const ALLOWED_FILES = new Set([
  'src/theme/engine.ts',
  'src/index.css',
]);

const HEX_COLOR_REGEX = /#(?:[0-9a-fA-F]{3,4}){1,2}\b/g;
const RGB_COLOR_REGEX = /rgba?\([^)]+\)/g;
const HSL_COLOR_REGEX = /hsla?\([^)]+\)/g;
const TAILWIND_PALETTE_REGEX = /(^|[^a-z-])(bg|text|border|ring|from|to|via|fill|stroke|outline|divide|placeholder|shadow)-(red|rose|amber|emerald|green|blue|yellow|orange|sky|lime|teal|cyan|violet|purple|fuchsia|pink|indigo|slate|gray|zinc|neutral|stone)-[0-9]{2,3}/g;

// "Hide amounts": <Money> can't be used in toasts and accessibility labels, so those must
// go through useMoneyText()/moneyText(). A raw formatINR( there shows or reads out a hidden
// amount. Put `amount-ok: reason` in or just above the expression when the real figure is meant.
const UNMASKED_SPOT_REGEX = /\btoast(?:\.\w+)?\(|\b(?:aria-label|aria-valuetext|aria-description|ariaLabel)=\{/g;
const ALLOW_AMOUNT_REGEX = /amount-ok:\s*\S/;

/** Text from an opening bracket to its partner. Brackets inside strings are paired in practice. */
function bracketBody(src: string, open: number): string {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if ('({['.includes(src[i])) depth++;
    else if (')}]'.includes(src[i]) && --depth === 0) return src.slice(open, i + 1);
  }
  return src.slice(open);
}

function findUnmaskedAmounts(src: string): { line: number; text: string }[] {
  const lines = src.split('\n');
  const found: { line: number; text: string }[] = [];
  for (const m of src.matchAll(UNMASKED_SPOT_REGEX)) {
    const start = m.index ?? 0;
    const body = bracketBody(src, start + m[0].length - 1);
    const at = body.search(/\bformatINR\(/);
    if (at < 0) continue;
    const firstLine = src.slice(0, start).split('\n').length;
    if (ALLOW_AMOUNT_REGEX.test(body) || ALLOW_AMOUNT_REGEX.test(lines[firstLine - 2] ?? '')) continue;
    const line = src.slice(0, start + m[0].length - 1 + at).split('\n').length;
    found.push({ line, text: lines[line - 1].trim() });
  }
  return found;
}

interface Violation {
  file: string;
  line: number;
  match: string;
  lineContent: string;
}

function scanDir(dir: string, violations: Violation[]) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const relPath = fullPath.replace(/\\/g, '/');

    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
      scanDir(fullPath, violations);
    } else if (entry.isFile()) {
      if (!/\.(tsx?|jsx?|css)$/.test(entry.name)) continue;
      if (entry.name.endsWith('.test.ts') || entry.name.endsWith('.test.tsx')) continue;

      const content = fs.readFileSync(fullPath, 'utf8');
      const lines = content.split('\n');

      if (entry.name.endsWith('.tsx')) {
        for (const v of findUnmaskedAmounts(content)) {
          unmasked.push({ file: relPath, line: v.line, match: 'formatINR(', lineContent: v.text });
        }
      }

      if (/\.(tsx?)$/.test(entry.name)) {
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          if (line.trim().startsWith('//') || line.trim().startsWith('*')) continue;

          for (const match of line.matchAll(TAILWIND_PALETTE_REGEX)) {
            const cls = match[0].replace(/^[^a-z]/, '');
            violations.push({ file: relPath, line: i + 1, match: cls, lineContent: line.trim() });
          }
        }
      }

      if (
        relPath.includes('/recap/canvasShare.ts') ||
        relPath.includes('/statement/pdfGenerator.ts') ||
        relPath.includes('/statement/statementGenerator.ts') ||
        relPath.includes('/statement/statementThemes.ts') ||
        relPath.includes('/features/data/') ||
        relPath.includes('/debug/')
      ) continue;
      if (ALLOWED_FILES.has(relPath)) continue;

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        // Ignore comments, imports, or SVG path data
        if (line.trim().startsWith('//') || line.trim().startsWith('*')) continue;
        if (line.includes('d="') || line.includes("d='")) continue; // SVG path data

        const hexMatches = line.match(HEX_COLOR_REGEX);
        if (hexMatches) {
          for (const m of hexMatches) {
            // Exclude common non-color hex like charset or entities
            if (m === '#0' || m === '#1') continue;
            violations.push({ file: relPath, line: i + 1, match: m, lineContent: line.trim() });
          }
        }
      }
    }
  }
}

const unmasked: Violation[] = [];
const violations: Violation[] = [];
scanDir('src', violations);

if (unmasked.length > 0) {
  console.log(`[check-no-literals] ${unmasked.length} amounts bypass "Hide amounts". Use useMoneyText()/moneyText():`);
  for (const v of unmasked) console.log(`  ${v.file}:${v.line} -> ${v.lineContent}`);
  process.exit(1);
}

console.log(`[check-no-literals] Total violations found: ${violations.length}`);
if (violations.length > 0) {
  console.log('Sample violations (up to 20):');
  for (const v of violations.slice(0, 20)) {
    console.log(`  ${v.file}:${v.line} -> ${v.match} in "${v.lineContent}"`);
  }
}

if (violations.length === 0) {
  console.log('✅ ZERO hardcoded color literals found outside token definitions!');
  process.exit(0);
} else {
  console.log(`❌ FAILED: ${violations.length} color literals need replacement with CSS variables.`);
  process.exit(1);
}
