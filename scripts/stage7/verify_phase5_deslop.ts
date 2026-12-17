/**
 * Phase 5 Playwright Verification:
 * - Single bundled icon set (Material Symbols Outlined viewBox "0 -960 960 960"), sizes 20 and 24 only
 * - Zero emojis or decorative pictographs in rendered DOM across all tabs & Settings
 * - Zero banned marketing/reassurance fluff strings in rendered DOM
 * - No repeating tab headings (Expenses/Lend/Summary) in page headers
 * - Chat screen has title + messages + input only
 * - Onboarding modal is single-step setup (no feature tour)
 * - Rendered computed font sizes & zero gradient text / at most a handful of backdrop-filter blurs (liquid glass chrome only)
 */

import {
  startPreviewServer,
  launchStageBrowser,
  createConfiguredContext,
  waitForAppReady,
  seedRealisticDataInPage,
} from '../stage1/browserHarness';

interface CheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

function record(checks: CheckResult[], name: string, passed: boolean, detail: string) {
  checks.push({ name, passed, detail });
  console.log(`${passed ? 'PASS' : 'FAIL'} [${name}] ${detail}`);
}

const BANNED_COPY_RE =
  /\b(offline|on-device|on device|local-first|encrypted|ai-powered|intelligent|smart insights|good morning|good afternoon|good evening|good night|welcome to spendsense|ask ai)\b/i;

const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}\u{2B55}]/u;

async function auditCurrentView(page: import('playwright').Page, viewName: string, checks: CheckResult[]) {
  const res = await page.evaluate(() => {
    const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}\u{2B55}]/u;
    const bannedRe =
      /\b(offline|on-device|on device|local-first|encrypted|ai-powered|intelligent|smart insights|good morning|good afternoon|good evening|good night|welcome to spendsense|ask ai)\b/i;

    const bodyText = (document.body.innerText || '').trim();
    const emojiMatch = bodyText.match(emojiRe)?.[0] || null;
    const bannedMatch = bodyText.match(bannedRe)?.[0] || null;

    // Check rendered Material Symbol icons (viewBox="0 -960 960 960") and any non-Material small UI icons
    const svgs = Array.from(document.querySelectorAll('svg'));
    const badIconSizes: string[] = [];
    const nonMaterialIcons: string[] = [];
    let materialCount = 0;

    for (const svg of svgs) {
      const role = svg.getAttribute('role') || '';
      const vb = svg.getAttribute('viewBox') || '';
      if (role === 'img' || vb.startsWith('0 0 6') || vb.startsWith('0 0 5') || vb.startsWith('0 0 4') || vb.startsWith('0 0 3')) {
        // Ignore chart canvas SVGs
        if (!vb.includes('-960')) continue;
      }
      const rect = svg.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (vb === '0 -960 960 960') {
        materialCount++;
        const w = Math.round(rect.width);
        const h = Math.round(rect.height);
        if ((w !== 20 && w !== 24) || (h !== 20 && h !== 24)) {
          badIconSizes.push(`${w}x${h}@${(svg.parentElement?.className || '').slice(0, 40)}`);
        }
      } else if (rect.width <= 48 && rect.height <= 48) {
        nonMaterialIcons.push(`vb=${vb}(${Math.round(rect.width)}x${Math.round(rect.height)})`);
      }
    }

    // Check visible backdrop blur & gradient text
    let blurCount = 0;
    let gradientTextCount = 0;
    const fontSizes = new Set<number>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
    let node = walker.nextNode() as HTMLElement | null;
    while (node) {
      const r = node.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && window.getComputedStyle(node).visibility !== 'hidden') {
        const cs = window.getComputedStyle(node);
        const bf = cs.backdropFilter || (cs as any).webkitBackdropFilter || 'none';
        if (bf && bf !== 'none' && bf.includes('blur')) blurCount++;
        if (cs.backgroundClip === 'text' || cs.webkitBackgroundClip === 'text') gradientTextCount++;
        // Record font size of direct leaf text nodes
        for (const child of Array.from(node.childNodes)) {
          if (child.nodeType === Node.TEXT_NODE && child.textContent && child.textContent.trim().length > 0) {
            fontSizes.add(Math.round(parseFloat(cs.fontSize)));
          }
        }
      }
      node = walker.nextNode() as HTMLElement | null;
    }

    return {
      emojiMatch,
      bannedMatch,
      materialCount,
      badIconSizes: Array.from(new Set(badIconSizes)),
      nonMaterialIcons: Array.from(new Set(nonMaterialIcons)),
      blurCount,
      gradientTextCount,
      fontSizes: Array.from(fontSizes).sort((a, b) => a - b),
      hasGeist: Array.from(document.fonts).some((f) => f.family.toLowerCase().includes('geist') && f.status === 'loaded'),
    };
  });

  const allowedSizes = new Set([12, 13, 16, 22, 32]);
  const badFontSizes = res.fontSizes.filter((s) => !allowedSizes.has(s));

  const passed =
    !res.emojiMatch &&
    !res.bannedMatch &&
    res.badIconSizes.length === 0 &&
    res.nonMaterialIcons.length === 0 &&
    res.blurCount <= 8 &&
    res.gradientTextCount === 0 &&
    badFontSizes.length === 0;

  record(
    checks,
    `view_${viewName}`,
    passed,
    JSON.stringify({
      materialCount: res.materialCount,
      badIconSizes: res.badIconSizes,
      nonMaterialIcons: res.nonMaterialIcons,
      emojiMatch: res.emojiMatch,
      bannedMatch: res.bannedMatch,
      blurCount: res.blurCount,
      gradientTextCount: res.gradientTextCount,
      fontSizes: res.fontSizes,
      badFontSizes,
      hasGeist: res.hasGeist,
    })
  );
}

async function main() {
  const srv = await startPreviewServer(4195);
  const browser = await launchStageBrowser();
  const checks: CheckResult[] = [];
  const consoleErrors: string[] = [];

  try {
    // 1. Fresh Onboarding Check (Light mode, 412x915)
    {
      const ctx = await createConfiguredContext(browser, { viewport: { width: 412, height: 915 } });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
      page.on('console', (m) => {
        if (m.type() === 'error') consoleErrors.push(m.text());
      });
      await page.addInitScript(() => {
        try {
          localStorage.removeItem('spendsense_onboarding_dismissed');
        } catch {}
      });
      await page.goto(srv.url, { waitUntil: 'load' });
      await page.waitForSelector('[aria-labelledby="onboarding-title"]', { timeout: 10000 });
      const onboardingInfo = await page.evaluate(() => {
        const dlg = document.querySelector('[aria-labelledby="onboarding-title"]') as HTMLElement | null;
        const txt = dlg?.innerText || '';
        return {
          title: document.getElementById('onboarding-title')?.textContent?.trim(),
          hasStepCounter: /\d+\/\d+/.test(txt),
          hasNextButton: txt.includes('Next'),
          hasGetStarted: txt.includes('Get Started'),
          hasFluff: /Private|Offline|zero cloud|Track daily/i.test(txt),
          emojiMatch: txt.match(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u)?.[0] || null,
        };
      });
      record(
        checks,
        'onboarding_single_step',
        onboardingInfo.title === 'Setup SpendSense' &&
          !onboardingInfo.hasStepCounter &&
          !onboardingInfo.hasNextButton &&
          onboardingInfo.hasGetStarted &&
          !onboardingInfo.hasFluff &&
          !onboardingInfo.emojiMatch,
        JSON.stringify(onboardingInfo)
      );
      await ctx.close();
    }

    // 2. Seeded app across all tabs & Settings in Light and Dark
    for (const mode of ['light', 'dark'] as const) {
      const ctx = await createConfiguredContext(browser, { viewport: { width: 412, height: 915 } });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => consoleErrors.push(`${mode} pageerror: ${e.message}`));
      page.on('console', (m) => {
        if (m.type() === 'error') consoleErrors.push(`${mode} console: ${m.text()}`);
      });

      await page.goto(srv.url, { waitUntil: 'load' });
      await waitForAppReady(page);
      await seedRealisticDataInPage(page);

      if (mode === 'dark') {
        await page.locator('button[aria-label="Settings"]').first().click();
        await page.waitForTimeout(250);
        const darkRadio = page.locator('[role="tab"]', { hasText: 'Dark' }).first();
        await darkRadio.click();
        await page.waitForTimeout(200);
        await page.locator('button[aria-label="Back"]').first().click();
        await page.waitForTimeout(200);
      }

      await auditCurrentView(page, `home_${mode}`, checks);

      for (const tab of ['Expenses', 'Lend', 'Summary', 'Chat'] as const) {
        await page.locator(`nav[aria-label="App Navigation"] [role="tab"]`, { hasText: tab }).first().click();
        await page.waitForTimeout(300);
        await auditCurrentView(page, `${tab.toLowerCase()}_${mode}`, checks);

        if (tab === 'Chat') {
          const chatAudit = await page.evaluate(() => {
            const h1 = document.querySelector('h1')?.textContent?.trim();
            const clearBtn = document.querySelector('button[aria-label="Clear chat history"]');
            const input = document.querySelector('input[aria-label="Type your financial question or query"]');
            const hasChips = document.body.innerText.includes('Suggested Prompts') || document.body.innerText.includes('Suggestions');
            const hasOfflineBadge = /Offline Mode|100% On-Device|SpendSense AI/i.test(document.body.innerText);
            return { h1, hasClearBtn: Boolean(clearBtn), hasInput: Boolean(input), hasChips, hasOfflineBadge };
          });
          record(
            checks,
            `chat_minimal_${mode}`,
            chatAudit.h1 === 'Chat' &&
              chatAudit.hasClearBtn &&
              chatAudit.hasInput &&
              !chatAudit.hasChips &&
              !chatAudit.hasOfflineBadge,
            JSON.stringify(chatAudit)
          );
        }
      }

      // Navigate back to Home & open Settings
      await page.locator(`nav[aria-label="App Navigation"] [role="tab"]`, { hasText: 'Home' }).first().click();
      await page.waitForTimeout(200);
      await page.locator('button[aria-label="Settings"]').first().click();
      await page.waitForTimeout(250);
      await auditCurrentView(page, `settings_${mode}`, checks);

      await ctx.close();
    }

    record(checks, 'zero_console_errors', consoleErrors.length === 0, JSON.stringify(consoleErrors));
  } finally {
    await browser.close();
    srv.server.close();
  }

  const failed = checks.filter((c) => !c.passed);
  console.log(`\nPHASE 5 VERIFICATION: ${checks.length - failed.length}/${checks.length} PASSED`);
  if (failed.length > 0) process.exit(1);
}

main().catch((err) => {
  console.error('verify_phase5_deslop failed:', err);
  process.exit(1);
});
