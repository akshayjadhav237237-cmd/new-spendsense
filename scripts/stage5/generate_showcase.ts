import fs from 'fs';
import path from 'path';
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { preview, PreviewServer } from 'vite';
import { chromium, Browser, Page } from 'playwright';
import { resolveChromeExecutablePath } from '../stage1/browserHarness';

const PKG_VERSION: string = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')).version;
const PORT = 4178;
const BASE_URL = `http://localhost:${PORT}/`;
const OUT_DIR = path.resolve('docs/showcase');
const TEMP_DIR = path.resolve('docs/showcase/.tmp_stage5');

function delay(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

import { seedShowcaseData } from './seedShowcaseData';


function statusBarSvg(mode: 'light' | 'dark') {
  const bg = mode === 'light' ? '#F2F2F6' : '#0A0A0D';
  const fg = mode === 'light' ? '#18181B' : '#F4F4F5';
  return `
    <div class="status-bar" style="background:${bg};color:${fg};height:32px;width:430px;padding:0 20px;box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;font-family:'Geist',sans-serif;font-size:13px;font-weight:600;letter-spacing:-0.01em;">
      <span>12:00</span>
      <div style="display:flex;align-items:center;gap:7px;">
        <!-- Full 4-bar Signal -->
        <svg width="16" height="12" viewBox="0 0 16 12" fill="${fg}">
          <rect x="0" y="9" width="2.8" height="3" rx="0.7"/>
          <rect x="4.2" y="6.5" width="2.8" height="5.5" rx="0.7"/>
          <rect x="8.4" y="3.5" width="2.8" height="8.5" rx="0.7"/>
          <rect x="12.6" y="0.5" width="2.8" height="11.5" rx="0.7"/>
        </svg>
        <!-- Full Wi-Fi -->
        <svg width="15" height="12" viewBox="0 0 16 12" fill="none" stroke="${fg}" stroke-width="1.7" stroke-linecap="round">
          <path d="M1.5 4.2C5.1 1.2 10.9 1.2 14.5 4.2"/>
          <path d="M4 7C6.3 5 9.7 5 12 7"/>
          <circle cx="8" cy="10.2" r="1.2" fill="${fg}" stroke="none"/>
        </svg>
        <!-- Full 100% Battery -->
        <div style="display:flex;align-items:center;gap:4px;">
          <span style="font-size:12px;">100%</span>
          <svg width="24" height="12" viewBox="0 0 24 12" fill="none">
            <rect x="0.75" y="1" width="19.5" height="10" rx="2.5" stroke="${fg}" stroke-width="1.3"/>
            <rect x="2.5" y="2.8" width="16" height="6.4" rx="1.2" fill="${fg}"/>
            <rect x="21.2" y="4" width="2" height="4" rx="0.8" fill="${fg}"/>
          </svg>
        </div>
      </div>
    </div>
  `;
}

async function frameWithStatusBar(browser: Browser, rawPng: string, outPng: string, mode: 'light' | 'dark') {
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    body { margin: 0; padding: 0; width: 430px; height: 964px; overflow: hidden; background: ${mode === 'light' ? '#F2F2F6' : '#0A0A0D'}; }
    .wrap { display: flex; flex-direction: column; width: 430px; height: 964px; }
    img.screen { width: 430px; height: 932px; display: block; }
  </style></head><body><div class="wrap">${statusBarSvg(mode)}<img class="screen" src="file://${rawPng.replace(/\\/g, '/')}" /></div></body></html>`;

  const tmpHtml = path.join(TEMP_DIR, `frame-${path.basename(outPng)}.html`);
  fs.writeFileSync(tmpHtml, html, 'utf8');
  const p = await browser.newPage({ viewport: { width: 430, height: 964 }, deviceScaleFactor: 1 });
  await p.goto(`file://${tmpHtml.replace(/\\/g, '/')}`, { waitUntil: 'load' });
  await delay(100);
  await p.screenshot({ path: outPng });
  await p.close();
  fs.unlinkSync(tmpHtml);
}

async function renderMockupRow(browser: Browser, mode: 'light' | 'dark', screens: Array<{ file: string; caption: string }>, outPng: string) {
  const bg = mode === 'light' ? '#ECEEF2' : '#090A0D';
  const cardText = mode === 'light' ? '#18181B' : '#F4F4F5';
  const subText = mode === 'light' ? '#52525B' : '#A1A1AA';
  const bezel = mode === 'light' ? '#1F2937' : '#27272A';

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    body { margin: 0; padding: 48px 56px; background: ${bg}; font-family: 'Geist', sans-serif; color: ${cardText}; width: 2240px; box-sizing: border-box; }
    .hdr { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 36px; }
    .title { font-size: 36px; font-weight: 700; letter-spacing: -0.02em; margin: 0; }
    .sub { font-size: 18px; color: ${subText}; font-weight: 500; margin: 0; }
    .row { display: grid; grid-template-columns: repeat(5, 1fr); gap: 36px; }
    .col { display: flex; flex-direction: column; align-items: center; gap: 18px; }
    .phone { padding: 12px; background: ${bezel}; border-radius: 42px; box-shadow: 0 24px 50px rgba(0,0,0,0.28); }
    .phone img { width: 380px; height: auto; border-radius: 32px; display: block; }
    .cap { font-size: 18px; font-weight: 600; letter-spacing: 0.01em; color: ${cardText}; }
  </style></head><body>
    <div class="hdr">
      <h1 class="title">SpendSense v${PKG_VERSION} — ${mode === 'light' ? 'Light' : 'Dark'} Experience</h1>
      <p class="sub">100% Offline • On-Device AI &amp; OCR • Peer Lending &amp; Split Bills</p>
    </div>
    <div class="row">
      ${screens.map((s) => `<div class="col"><div class="phone"><img src="file://${path.join(OUT_DIR, s.file).replace(/\\/g, '/')}" /></div><div class="cap">${s.caption}</div></div>`).join('')}
    </div>
  </body></html>`;

  const tmpHtml = path.join(TEMP_DIR, `mockup-${mode}.html`);
  fs.writeFileSync(tmpHtml, html, 'utf8');
  const p = await browser.newPage({ viewport: { width: 2240, height: 1180 }, deviceScaleFactor: 1 });
  await p.goto(`file://${tmpHtml.replace(/\\/g, '/')}`, { waitUntil: 'load' });
  await delay(300);
  await p.screenshot({ path: outPng, fullPage: true });
  await p.close();
  fs.unlinkSync(tmpHtml);
}

async function captureShowcaseScreens(browser: Browser) {
  for (const mode of ['light', 'dark'] as const) {
    const context = await browser.newContext({
      viewport: { width: 430, height: 932 },
      deviceScaleFactor: 1,
      hasTouch: true,
      isMobile: true,
    });
    await context.addInitScript((m) => {
      (window as any).__name = (window as any).__name || function (fn: any) { return fn; };
      localStorage.setItem('spendsense_onboarding_dismissed', 'true');
      localStorage.setItem('spendsense_has_onboarded', 'true');
      localStorage.setItem('spendsense_appearance', m);
      localStorage.setItem('spendsense_theme', m);
    }, mode);

    const page = await context.newPage();
    await page.goto(BASE_URL, { waitUntil: 'load' });
    await page.waitForSelector('#root', { timeout: 15000 });
    await delay(1100);
    await page.evaluate(() => (window as any).__SpendSense__?.closeIntegrityAlert?.());
    await seedShowcaseData(page);

    const snap = async (baseName: string) => {
      await delay(450);
      const rawPath = path.join(TEMP_DIR, `${baseName}-${mode}-raw.png`);
      await page.screenshot({ path: rawPath });
      const finalPath = path.join(OUT_DIR, `${baseName}-${mode}.png`);
      await frameWithStatusBar(browser, rawPath, finalPath, mode);
      fs.unlinkSync(rawPath);
      console.log(`  [showcase] ${path.basename(finalPath)}`);
    };

    // 5 primary tabs
    for (const tab of ['home', 'expenses', 'lend', 'summary', 'chat']) {
      await page.locator(`#nav-tab-${tab}`).click();
      await delay(350);
      await snap(tab);
    }

    // Settings + SMS Inbox
    await page.locator('#nav-tab-home').click();
    await delay(250);
    await page.locator('button[aria-label="Settings"]').first().click();
    await delay(450);
    await snap('settings');

    const closeModals = async () => {
      for (let i = 0; i < 3; i++) {
        await page.keyboard.press('Escape');
        await page.evaluate(() => {
          const btns = Array.from(document.querySelectorAll('[role="dialog"] button[aria-label*="Close"], [role="dialog"] button[aria-label*="close"]'));
          btns.forEach((b) => (b as HTMLElement).click());
        });
        await delay(250);
        const remaining = await page.locator('[role="dialog"]').count();
        if (remaining === 0) break;
      }
      await delay(250);
    };

    const smsRow = page.locator('text="Detected SMS Inbox"').first();
    assert(await smsRow.isVisible(), 'SMS Inbox row should be visible inside Settings');
    await smsRow.click();
    await delay(450);
    await snap('sms-inbox');
    await closeModals();

    // Add Expense + Split Bill
    await page.locator('#nav-tab-expenses').click();
    await delay(350);
    await page.locator('button[aria-label="Add"]').first().click();
    await delay(450);
    await snap('add-sheet');
    await closeModals();

    await page.locator('button[aria-haspopup="menu"]').first().click();
    await delay(300);
    const splitItem = page.getByRole('menuitem', { name: /Split/ }).first();
    assert(await splitItem.isVisible(), 'Split action should be available on Toast Bistro Dinner');
    await splitItem.click();
    await delay(450);
    await snap('split-bill');
    await closeModals();

    // Borrower Profile
    await page.locator('#nav-tab-lend').click();
    await delay(500);
    const profileBtn = page.locator('[data-testid="borrower-profile-btn"]').first();
    await profileBtn.waitFor({ state: 'visible', timeout: 5000 });
    await profileBtn.click();
    await delay(450);
    await snap('borrower-profile');
    await closeModals();

    await context.close();
  }

  // Row mockups
  await renderMockupRow(
    browser,
    'light',
    [
      { file: 'home-light.png', caption: '1. Offline Dashboard' },
      { file: 'expenses-light.png', caption: '2. Expense Feed & Splits' },
      { file: 'lend-light.png', caption: '3. Peer Loan Tracker' },
      { file: 'summary-light.png', caption: '4. Analytics & Budgets' },
      { file: 'chat-light.png', caption: '5. On-Device AI Advisor' },
    ],
    path.join(OUT_DIR, 'mockup-light-row.png')
  );
  await renderMockupRow(
    browser,
    'dark',
    [
      { file: 'home-dark.png', caption: '1. Offline Dashboard' },
      { file: 'expenses-dark.png', caption: '2. Expense Feed & Splits' },
      { file: 'lend-dark.png', caption: '3. Peer Loan Tracker' },
      { file: 'summary-dark.png', caption: '4. Analytics & Budgets' },
      { file: 'chat-dark.png', caption: '5. On-Device AI Advisor' },
    ],
    path.join(OUT_DIR, 'mockup-dark-row.png')
  );
  console.log('  [showcase] mockup-light-row.png & mockup-dark-row.png generated');
}

async function recordDemoWalkthrough(browser: Browser) {
  console.log('\n=== Recording Chrome CDP Walkthrough (DEMO_SCRIPT.md) ===');
  const framesDir = path.join(TEMP_DIR, 'frames');
  fs.mkdirSync(framesDir, { recursive: true });

  // 432x932 divisible by 2 for libx264 yuv420p
  const context = await browser.newContext({
    viewport: { width: 432, height: 932 },
    deviceScaleFactor: 1,
    hasTouch: true,
    isMobile: true,
  });
  await context.addInitScript(() => {
    (window as any).__name = (window as any).__name || function (fn: any) { return fn; };
    localStorage.setItem('spendsense_onboarding_dismissed', 'true');
    localStorage.setItem('spendsense_has_onboarded', 'true');
    localStorage.setItem('spendsense_appearance', 'light');
    localStorage.setItem('spendsense_theme', 'light');
  });

  const page = await context.newPage();
  await page.goto(BASE_URL, { waitUntil: 'load' });
  await page.waitForSelector('#root', { timeout: 15000 });
  await delay(900);
  await page.evaluate(() => (window as any).__SpendSense__?.closeIntegrityAlert?.());
  await seedShowcaseData(page);

  const cdp = await context.newCDPSession(page);
  const rawFrames: Array<{ ts: number; buf: Buffer }> = [];
  const startMs = Date.now();
  rawFrames.push({ ts: 0, buf: await page.screenshot() });

  cdp.on('Page.screencastFrame', async (ev: { data: string; sessionId: number }) => {
    rawFrames.push({ ts: Date.now() - startMs, buf: Buffer.from(ev.data, 'base64') });
    await cdp.send('Page.screencastFrameAck', { sessionId: ev.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });

  // Scene 1: Home overview
  await delay(1500);

  // Scene 2: Expenses tab -> Add Expense -> Voice fallback + Sample Receipt OCR
  await page.locator('#nav-tab-expenses').click();
  await delay(900);
  await page.locator('button[aria-label="Add"]').first().click();
  await delay(800);
  await page.locator('button:has-text("Voice Entry")').first().click();
  await delay(700);
  const voiceInput = page.locator('#voice-manual-input');
  if (await voiceInput.isVisible().catch(() => false)) {
    await voiceInput.fill('200 chai via UPI');
    await delay(500);
    await page.locator('button[aria-label="Parse expense phrase"]').first().click();
    await delay(1000);
  }
  // Close VoiceEntryModal safely (Escape closes stacked sheets, so re-open Add if needed)
  await page.locator('[role="dialog"] button[aria-label*="Close"]').last().click().catch(async () => {
    await page.keyboard.press('Escape');
  });
  await delay(500);
  if (!(await page.locator('button:has-text("Scan Receipt")').first().isVisible().catch(() => false))) {
    await page.locator('button[aria-label="Add"]').first().click();
    await delay(600);
  }

  // Scan Receipt -> Sample Receipt
  await page.locator('button:has-text("Scan Receipt")').first().click();
  await delay(700);
  const sampleBtn = page.locator('button:has-text("Sample")').first();
  if (await sampleBtn.isVisible().catch(() => false)) {
    await sampleBtn.click();
    await delay(1600);
    const applyBtn = page.locator('button:has-text("Apply to Expense")').first();
    if (await applyBtn.isVisible().catch(() => false)) {
      await applyBtn.click();
      await delay(700);
    }
  }
  const recordExpBtn = page.locator('button:has-text("Record Expense")').first();
  if (await recordExpBtn.isVisible().catch(() => false)) {
    await recordExpBtn.click();
    await delay(800);
  } else {
    await page.keyboard.press('Escape');
    await delay(400);
  }

  // Scene 3: Expenses feed
  await page.locator('#nav-tab-expenses').click();
  await delay(1300);

  // Scene 4: Lend -> Record Partial Payment on Rahul Sharma
  await page.locator('#nav-tab-lend').click();
  await delay(1100);
  const payRahul = page.locator('button[aria-label="Record payment for Rahul Sharma"]').first();
  if (await payRahul.isVisible().catch(() => false)) {
    await payRahul.click();
    await delay(800);
    const chip1k = page.locator('button:has-text("₹1,000")').first();
    if (await chip1k.isVisible().catch(() => false)) {
      await chip1k.click();
      await delay(500);
    }
    const confirmPay = page.locator('button:has-text("Confirm Settlement")').first();
    if (await confirmPay.isVisible().catch(() => false)) {
      await confirmPay.click();
      await delay(1200);
    } else {
      await page.keyboard.press('Escape');
    }
  }

  // Scene 5: Summary & AI Chat
  await page.locator('#nav-tab-summary').click();
  await delay(1200);
  await page.locator('#nav-tab-chat').click();
  await delay(1200);

  // Scene 6: Theme toggle Light -> Dark via Settings
  await page.locator('#nav-tab-home').click();
  await delay(500);
  await page.locator('button[aria-label="Settings"]').first().click();
  await delay(800);
  const darkBtn = page.locator('button:has-text("Dark")').first();
  if (await darkBtn.isVisible().catch(() => false)) {
    await darkBtn.click();
    await delay(900);
  }
  await page.keyboard.press('Escape');
  await delay(1500);

  await cdp.send('Page.stopScreencast').catch(() => {});
  const totalMs = Math.max(2000, Date.now() - startMs);
  rawFrames.push({ ts: totalMs, buf: await page.screenshot() });
  await context.close();

  // Resample variable screencast frames onto a steady 15 fps timeline
  const FPS = 15;
  const frameIntervalMs = 1000 / FPS;
  const totalSlots = Math.ceil(totalMs / frameIntervalMs);
  let rawIdx = 0;
  for (let slot = 0; slot < totalSlots; slot++) {
    const t = slot * frameIntervalMs;
    while (rawIdx + 1 < rawFrames.length && rawFrames[rawIdx + 1].ts <= t) {
      rawIdx++;
    }
    const framePath = path.join(framesDir, `f_${String(slot).padStart(5, '0')}.png`);
    fs.writeFileSync(framePath, rawFrames[rawIdx].buf);
  }
  console.log(`  [video] Captured ${rawFrames.length} CDP frames -> ${totalSlots} steady ${FPS}fps frames (${(totalMs / 1000).toFixed(1)}s)`);

  const mp4Out = path.join(OUT_DIR, 'spendsense-demo.mp4');
  const gifOut = path.join(OUT_DIR, 'spendsense-demo.gif');

  execFileSync('ffmpeg', [
    '-y', '-framerate', String(FPS), '-i', path.join(framesDir, 'f_%05d.png'),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '22', '-movflags', '+faststart',
    mp4Out,
  ], { stdio: 'inherit' });

  // 2-pass palette GIF strictly < 8 MB
  const palettePath = path.join(TEMP_DIR, 'palette.png');
  execFileSync('ffmpeg', [
    '-y', '-i', mp4Out,
    '-vf', 'fps=10,scale=300:-1:flags=lanczos,palettegen=stats_mode=diff',
    palettePath,
  ], { stdio: 'inherit' });
  execFileSync('ffmpeg', [
    '-y', '-i', mp4Out, '-i', palettePath,
    '-lavfi', 'fps=10,scale=300:-1:flags=lanczos[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=3',
    gifOut,
  ], { stdio: 'inherit' });

  const mp4Size = fs.statSync(mp4Out).size;
  const gifSize = fs.statSync(gifOut).size;
  console.log(`  [video] MP4: ${(mp4Size / 1048576).toFixed(2)} MB | GIF: ${(gifSize / 1048576).toFixed(2)} MB`);
  assert(gifSize < 8 * 1024 * 1024, `GIF exceeds 8 MB limit (${gifSize} bytes)`);
}

async function main() {
  const videoOnly = process.argv.includes('--video-only');
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(TEMP_DIR, { recursive: true });

  let server: PreviewServer | null = null;
  let browser: Browser | null = null;
  try {
    server = await preview({ preview: { port: PORT, host: 'localhost', strictPort: true } });
    const chromePath = resolveChromeExecutablePath();
    browser = await chromium.launch({
      ...(chromePath ? { executablePath: chromePath } : {}),
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });

    console.log('\n=== Stage 5: Regenerating Showcase Screenshots & Mockups ===');
    if (!videoOnly) {
      await captureShowcaseScreens(browser);
    }
    await recordDemoWalkthrough(browser);

    console.log('\n✅ Stage 5 Showcase Assets & Video/GIF Complete!');
  } finally {
    await browser?.close().catch(() => {});
    server?.httpServer?.close();
    fs.rmSync(TEMP_DIR, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('❌ Stage 5 showcase script failed:', err);
  process.exit(1);
});
