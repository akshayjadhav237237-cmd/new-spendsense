import fs from 'fs';
import path from 'path';

// Allowed 5-step typography scale in px:
// Large title: 32px
// Title: 22px
// Body / Headline / Subhead: 16px
// Footnote: 13px
// Caption: 12px
const ALLOWED_PX_SIZES = new Set([12, 13, 16, 22, 32]);

const ARBITRARY_TEXT_REGEX = /text-\[(\d+)px\]/g;

interface ScaleViolation {
  file: string;
  line: number;
  size: number;
  match: string;
  lineContent: string;
}

function scanDir(dir: string, violations: ScaleViolation[]) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const relPath = fullPath.replace(/\\/g, '/');

    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
      scanDir(fullPath, violations);
    } else if (entry.isFile()) {
      if (!/\.(tsx?|jsx?)$/.test(entry.name)) continue;

      const content = fs.readFileSync(fullPath, 'utf8');
      const lines = content.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.trim().startsWith('//') || line.trim().startsWith('*')) continue;

        let match: RegExpExecArray | null;
        while ((match = ARBITRARY_TEXT_REGEX.exec(line)) !== null) {
          const size = parseInt(match[1], 10);
          if (!ALLOWED_PX_SIZES.has(size)) {
            violations.push({
              file: relPath,
              line: i + 1,
              size,
              match: match[0],
              lineContent: line.trim(),
            });
          }
        }
      }
    }
  }
}

const violations: ScaleViolation[] = [];
scanDir('src', violations);

console.log(`[check-type-scale] Scanning src/ for arbitrary text-[Npx] font sizes outside strict 5-step scale...`);
console.log(`Allowed sizes: 12px, 13px, 16px, 22px, 32px (Minimum: 12px)\n`);

if (violations.length === 0) {
  console.log(`✅ Zero arbitrary font size violations found! Strict 5-step typography enforced.`);
  process.exit(0);
} else {
  console.log(`Found ${violations.length} arbitrary font size violations:`);
  for (const v of violations.slice(0, 25)) {
    console.log(`  ${v.file}:${v.line} -> ${v.match} (${v.size}px) in "${v.lineContent.slice(0, 80)}"`);
  }
  if (violations.length > 25) {
    console.log(`  ... and ${violations.length - 25} more.`);
  }
  process.exit(1);
}
