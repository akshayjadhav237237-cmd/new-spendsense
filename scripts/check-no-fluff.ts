/**
 * SpendSense v2.3.0 - Anti-Fluff, Emoji & Slop-Icon Guard
 * Enforced in `npm run lint`:
 *  1. Fails on emoji / decorative unicode pictographs in src/ and Android resources.
 *  2. Fails on marketing/reassurance fluff phrases in user-visible strings across src/ and Android resources.
 *  3. Fails on banned decorative slop icon names (Sparkle, Sparkles, Robot, Rocket, MagicWand, ShieldCheck, Trophy, Medal).
 *
 * Includes a short, explicitly reasoned allowlist ONLY for non-fluff domain/legacy tokens.
 */

import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

interface AllowlistEntry {
  filePattern: RegExp;
  matchPattern: RegExp;
  reason: string;
}

// Short allowlist: ONLY genuine non-marketing technical/domain patterns
const ALLOWLIST: AllowlistEntry[] = [
  {
    filePattern: /^src\/features\/accounts\/accountIcons\.tsx$/,
    matchPattern: /\bShieldCheck\b/,
    reason: 'Backward-compatible DB icon key aliasing stored "ShieldCheck" metadata to neutral Lock icon',
  },
  {
    filePattern: /^src\/debug\/DevSeeder\.ts$/,
    matchPattern: /PRIVATE LIMITED/i,
    reason: 'Realistic Indian merchant corporate tax invoice fixture for OCR dev seeding',
  },
  {
    filePattern: /^src\/features\/ocr\/ScanReceiptModal\.tsx$/,
    matchPattern: /STARBUCKS PRIVATE LIMITED/i,
    reason: 'Built-in sample paper receipt fixture matching standard Indian GST invoice header',
  },
];

const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}\u{2B55}\u{23E9}-\u{23FA}]/u;

const BANNED_PHRASE_RE =
  /\b(offline|on-device|on device|local-first|private|secure|encrypted|ai-powered|intelligent|smart insights|magic|sparkle|rocket)\b/i;

const SLOP_ICON_RE =
  /\b(Sparkle|Sparkles|Robot|Rocket|MagicWand|ShieldCheck|Trophy|Medal)\b/;

const VISIBLE_ATTR_NAMES = new Set([
  'label',
  'placeholder',
  'title',
  'subtitle',
  'subtext',
  'description',
  'helperText',
  'confirmText',
  'cancelText',
  'emptyStateTitle',
  'emptyStateDescription',
  'action',
  'badge',
  'heading',
  'aria-label',
  'alt',
  'ariaLabel',
]);

const VISIBLE_PROP_NAMES = new Set([
  'label',
  'title',
  'subtitle',
  'text',
  'description',
  'name',
  'placeholder',
  'message',
  'rationale',
  'benefits',
  'actionLabel',
]);

interface Violation {
  kind: 'EMOJI' | 'FLUFF_COPY' | 'SLOP_ICON';
  file: string;
  line: number;
  detail: string;
}

function walkFiles(dir: string, exts: RegExp): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git' || entry.name === '__tests__') {
        continue;
      }
      results.push(...walkFiles(full, exts));
    } else if (entry.isFile() && exts.test(entry.name) && !/\.test\.|\.spec\./.test(entry.name)) {
      results.push(full.replace(/\\/g, '/'));
    }
  }
  return results;
}

function isAllowlisted(relPath: string, snippet: string): boolean {
  return ALLOWLIST.some(
    (entry) => entry.filePattern.test(relPath) && entry.matchPattern.test(snippet)
  );
}

function scanTsxSource(relPath: string, code: string, violations: Violation[]): void {
  const lines = code.split(/\r?\n/);

  // 1. Line-by-line emoji check (non-comment) & slop-icon symbol check (non-comment)
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) {
      return;
    }
    const stripped = trimmed.replace(/\/\/.*$/, '');
    if (EMOJI_RE.test(stripped) && !isAllowlisted(relPath, stripped)) {
      violations.push({
        kind: 'EMOJI',
        file: relPath,
        line: idx + 1,
        detail: stripped.slice(0, 120),
      });
    }
    const slopMatch = SLOP_ICON_RE.exec(stripped);
    if (slopMatch && !isAllowlisted(relPath, stripped)) {
      violations.push({
        kind: 'SLOP_ICON',
        file: relPath,
        line: idx + 1,
        detail: `Disallowed icon reference "${slopMatch[1]}" in: ${stripped.slice(0, 100)}`,
      });
    }
  });

  // 2. AST user-visible string extraction for banned phrases
  const kind = relPath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(relPath, code, ts.ScriptTarget.Latest, true, kind);

  const reportString = (text: string, node: ts.Node) => {
    const clean = text.trim();
    if (!clean) return;
    const match = BANNED_PHRASE_RE.exec(clean);
    if (!match) return;
    if (isAllowlisted(relPath, clean)) return;
    const pos = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
    violations.push({
      kind: 'FLUFF_COPY',
      file: relPath,
      line: pos.line + 1,
      detail: `Banned phrase "${match[1]}" in user-visible string: ${JSON.stringify(clean.slice(0, 110))}`,
    });
  };

  const collectStringsFromNode = (n: ts.Node) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      reportString(n.text, n);
    } else if (ts.isConditionalExpression(n)) {
      collectStringsFromNode(n.whenTrue);
      collectStringsFromNode(n.whenFalse);
    } else if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      collectStringsFromNode(n.left);
      collectStringsFromNode(n.right);
    } else if (ts.isTemplateExpression(n)) {
      reportString(n.head.text, n);
      for (const span of n.templateSpans) {
        reportString(span.literal.text, span);
      }
    } else if (ts.isJsxExpression(n) && n.expression) {
      collectStringsFromNode(n.expression);
    } else if (ts.isObjectLiteralExpression(n)) {
      for (const prop of n.properties) {
        if (ts.isPropertyAssignment(prop)) {
          const propName = prop.name.getText(sourceFile);
          if (VISIBLE_PROP_NAMES.has(propName) || VISIBLE_ATTR_NAMES.has(propName)) {
            collectStringsFromNode(prop.initializer);
          }
        }
      }
    } else if (ts.isArrayLiteralExpression(n)) {
      for (const el of n.elements) {
        collectStringsFromNode(el);
      }
    }
  };

  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      reportString(node.getText(sourceFile), node);
    } else if (ts.isJsxAttribute(node)) {
      const attrName = node.name.getText(sourceFile);
      if (VISIBLE_ATTR_NAMES.has(attrName) && node.initializer) {
        collectStringsFromNode(node.initializer);
      }
    } else if (
      ts.isJsxExpression(node) &&
      (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))
    ) {
      if (node.expression) collectStringsFromNode(node.expression);
    } else if (ts.isPropertyAssignment(node)) {
      const propName = node.name.getText(sourceFile);
      if (VISIBLE_PROP_NAMES.has(propName)) {
        collectStringsFromNode(node.initializer);
      }
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression.getText(sourceFile);
      if (
        /^(?:toast\.(?:success|error|info|warning)|ctx\.fillText|drawText|new Notification)$/.test(callee) &&
        node.arguments.length > 0
      ) {
        collectStringsFromNode(node.arguments[0]);
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
}

function scanAndroidResources(violations: Violation[]): void {
  const xmlFiles = walkFiles('android/app/src/main/res', /\.xml$/);
  for (const relPath of xmlFiles) {
    const content = fs.readFileSync(relPath, 'utf8');
    const lines = content.split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (EMOJI_RE.test(line)) {
        violations.push({
          kind: 'EMOJI',
          file: relPath,
          line: idx + 1,
          detail: line.trim().slice(0, 120),
        });
      }
      if (/values.*\/strings\.xml$/.test(relPath) || /android:(?:text|contentDescription)=/.test(line)) {
        const match = BANNED_PHRASE_RE.exec(line);
        if (match && !isAllowlisted(relPath, line)) {
          violations.push({
            kind: 'FLUFF_COPY',
            file: relPath,
            line: idx + 1,
            detail: `Banned phrase "${match[1]}" in Android XML: ${line.trim().slice(0, 100)}`,
          });
        }
      }
    });
  }

  const nativeFiles = walkFiles('android/app/src/main/java', /\.(?:kt|java)$/);
  for (const relPath of nativeFiles) {
    const lines = fs.readFileSync(relPath, 'utf8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
      if (EMOJI_RE.test(trimmed) && !isAllowlisted(relPath, trimmed)) {
        violations.push({
          kind: 'EMOJI',
          file: relPath,
          line: idx + 1,
          detail: trimmed.slice(0, 120),
        });
      }
      if (/(?:setContentTitle|setContentText|setTextViewText|Toast\.makeText)\(/.test(trimmed)) {
        const match = BANNED_PHRASE_RE.exec(trimmed);
        if (match && !isAllowlisted(relPath, trimmed)) {
          violations.push({
            kind: 'FLUFF_COPY',
            file: relPath,
            line: idx + 1,
            detail: `Banned phrase "${match[1]}" in native UI string: ${trimmed.slice(0, 100)}`,
          });
        }
      }
    });
  }
}

const violations: Violation[] = [];

for (const relPath of walkFiles('src', /\.(?:ts|tsx|css)$/)) {
  const content = fs.readFileSync(relPath, 'utf8');
  if (relPath.endsWith('.css')) {
    content.split(/\r?\n/).forEach((line, idx) => {
      if (EMOJI_RE.test(line)) {
        violations.push({ kind: 'EMOJI', file: relPath, line: idx + 1, detail: line.trim().slice(0, 120) });
      }
    });
  } else {
    scanTsxSource(relPath, content, violations);
  }
}

scanAndroidResources(violations);

console.log(`[check-no-fluff] Checked src/ and Android resources (allowlist entries: ${ALLOWLIST.length})`);
if (violations.length === 0) {
  console.log('✅ ZERO emojis, slop icons, or fluff phrases found!');
  process.exit(0);
}

console.error(`❌ Found ${violations.length} fluff/emoji/slop-icon violation(s):`);
for (const v of violations) {
  console.error(`  [${v.kind}] ${v.file}:${v.line} -> ${v.detail}`);
}
process.exit(1);
