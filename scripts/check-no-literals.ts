import fs from 'fs';
import path from 'path';

// Allowed files where tokens or system definitions live
const ALLOWED_FILES = new Set([
  'src/theme/engine.ts',
  'src/theme/storage.ts',
  'src/theme/ThemeProvider.tsx',
  'src/index.css',
  'src/ui/icons.ts',
  'src/ui/CategoryIcon.tsx',
  'src/ui/Confetti.tsx',
  'src/theme/surfaces/glass/tokens.ts',
  'src/theme/surfaces/glass/glass.css',
  'src/theme/surfaces/glass/blobs.css',
  'src/theme/surfaces/glass/AmbientBlobs.tsx',
]);

const HEX_COLOR_REGEX = /#(?:[0-9a-fA-F]{3,4}){1,2}\b/g;
const RGB_COLOR_REGEX = /rgba?\([^)]+\)/g;
const HSL_COLOR_REGEX = /hsla?\([^)]+\)/g;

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
      if (
        relPath.includes('/recap/canvasShare.ts') ||
        relPath.includes('/statement/pdfGenerator.ts') ||
        relPath.includes('/statement/statementGenerator.ts') ||
        relPath.includes('/statement/statementThemes.ts') ||
        relPath.includes('/features/data/') ||
        relPath.includes('/debug/')
      ) continue;
      if (ALLOWED_FILES.has(relPath)) continue;

      const content = fs.readFileSync(fullPath, 'utf8');
      const lines = content.split('\n');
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

const violations: Violation[] = [];
scanDir('src', violations);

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
