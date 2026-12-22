/**
 * Builds docs/play-store/privacy-site/index.html from PRIVACY.md, so the web
 * page and the policy in the repository can't drift apart.
 *
 * Usage: npx tsx scripts/play-store/build-privacy-page.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const PAGE_PATH = path.join(ROOT, 'docs/play-store/privacy-site/index.html');

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inline(text: string): string {
  return escapeHtml(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/https:\/\/[^\s<]+[^\s<.,]/g, (url) => `<a href="${url}">${url}</a>`);
}

/** Covers only what PRIVACY.md uses: headings, paragraphs, flat lists, bold, code and bare links. */
function renderBody(markdown: string): string {
  const out: string[] = [];
  for (const block of markdown.replace(/\r\n/g, '\n').trim().split(/\n{2,}/)) {
    const heading = block.match(/^(#{1,2}) (.+)$/);
    if (heading) {
      const level = heading[1].length;
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
    } else if (block.startsWith('- ')) {
      const items = block.split('\n').map((line) => {
        if (!line.startsWith('- ')) throw new Error(`Unsupported list line: ${line}`);
        return `  <li>${inline(line.slice(2))}</li>`;
      });
      out.push(`<ul>\n${items.join('\n')}\n</ul>`);
    } else if (/^[#>|*]|^\d+\. |\n/.test(block) && !block.startsWith('**')) {
      throw new Error(`Unsupported Markdown: ${block.slice(0, 80)}`);
    } else {
      out.push(`<p>${inline(block)}</p>`);
    }
  }
  return out.join('\n');
}

export function renderPrivacyPage(): string {
  const body = renderBody(fs.readFileSync(path.join(ROOT, 'PRIVACY.md'), 'utf8'));
  return `<!doctype html>
<!-- Built from PRIVACY.md by scripts/play-store/build-privacy-page.ts. Edit that file, not this one. -->
<html lang="en-IN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>Sovane privacy policy</title>
<meta name="description" content="Privacy policy for Sovane, an Android expense tracker.">
<link rel="icon" href="data:,">
<style>
:root { color-scheme: light dark; --bg: #ffffff; --text: #1c1c21; --muted: #5c5c66; --line: #e2e2e8; --code: #f1f1f5; }
@media (prefers-color-scheme: dark) {
  :root { --bg: #121215; --text: #ececf1; --muted: #a9a9b5; --line: #2e2e36; --code: #222229; }
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body { margin: 0; background: var(--bg); color: var(--text); font: 1.0625rem/1.65 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
main { max-width: 42rem; margin: 0 auto; padding: 2.5rem 1.25rem 4rem; overflow-wrap: break-word; }
h1 { margin: 0; font-size: 1.875rem; line-height: 1.2; letter-spacing: -0.02em; }
h1 + p { margin-top: 0.5rem; color: var(--muted); }
h2 { margin: 2.25rem 0 0.5rem; padding-top: 1.5rem; border-top: 1px solid var(--line); font-size: 1.25rem; line-height: 1.3; }
p, ul { margin: 0.75rem 0; }
ul { padding-left: 1.25rem; }
li { margin: 0.375rem 0; }
code { padding: 0.1em 0.35em; border-radius: 4px; background: var(--code); font-size: 0.9em; }
a { color: inherit; text-underline-offset: 0.15em; }
a:focus-visible { outline: 2px solid currentColor; outline-offset: 3px; }
</style>
</head>
<body>
<main>
${body}
</main>
</body>
</html>
`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.writeFileSync(PAGE_PATH, renderPrivacyPage());
  console.log('Wrote', path.relative(process.cwd(), PAGE_PATH));
}
