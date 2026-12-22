/**
 * Renders feature-graphic.html to a 1024x500 PNG. Capture the screenshots
 * first: the graphic shows 01-home.png.
 *
 * Usage: npx tsx scripts/play-store/render-feature-graphic.ts [outFile]
 */
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { resolveChromeExecutablePath } from '../stage1/browserHarness';

async function main() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const out = path.resolve(process.argv[2] ?? 'docs/play-store/feature-graphic.png');
  const browser = await chromium.launch({ executablePath: resolveChromeExecutablePath(), args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1024, height: 500 }, deviceScaleFactor: 1 });
    await page.goto(pathToFileURL(path.join(here, 'feature-graphic.html')).href, { waitUntil: 'load' });
    await page.evaluate(async () => { await document.fonts.ready; });
    await page.screenshot({ path: out });
    console.log('saved', path.relative(process.cwd(), out));
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
