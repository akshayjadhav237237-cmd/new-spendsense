import fs from 'fs';
import path from 'path';

const CONSOLE_REGEX = /\bconsole\.(log|info|debug|warn|error)\(/g;

interface Violation {
  file: string;
  line: number;
  match: string;
  lineContent: string;
}

function isExcluded(relPath: string): boolean {
  if (relPath.includes('/__tests__/')) return true;
  if (/\.test\.tsx?$/.test(relPath)) return true;
  if (relPath.startsWith('src/debug/')) return true;
  if (relPath.startsWith('src/core/test/')) return true;
  if (relPath.startsWith('src/core/logging/')) return true;
  if (relPath === 'src/features/recap/loader.mjs') return true;
  return false;
}

function scanDir(dir: string, violations: Violation[]) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const relPath = fullPath.replace(/\\/g, '/');

    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
      if (isExcluded(`${relPath}/`)) continue;
      scanDir(fullPath, violations);
    } else if (entry.isFile()) {
      if (!/\.(tsx?)$/.test(entry.name)) continue;
      if (isExcluded(relPath)) continue;

      const content = fs.readFileSync(fullPath, 'utf8');
      const lines = content.split(/\r?\n/);

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;

        CONSOLE_REGEX.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = CONSOLE_REGEX.exec(line)) !== null) {
          violations.push({
            file: relPath,
            line: i + 1,
            match: match[0].slice(0, -1),
            lineContent: trimmed,
          });
        }
      }
    }
  }
}

const violations: Violation[] = [];
scanDir('src', violations);

console.log(`[check-no-console] Total violations found: ${violations.length}`);
if (violations.length > 0) {
  for (const v of violations.slice(0, 20)) {
    console.log(`  ${v.file}:${v.line} -> ${v.match} in "${v.lineContent}"`);
  }
  console.log(`❌ FAILED: ${violations.length} raw console call(s) must use src/core/logging.`);
  process.exit(1);
}

console.log('✅ ZERO raw console calls found outside excluded files!');
process.exit(0);
