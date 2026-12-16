/**
 * Phase 3 Playwright Verification:
 * - Full-screen Settings page (single scroll container, Back button, Escape order, <= 6 sections, no descriptions, no drag-to-dismiss)
 * - 320dp width & 1.5x text scale layout check in Settings
 * - Remaining BottomSheets: drag-to-dismiss ONLY from handle/header, never from content; fling close; top/bottom viewport clamping & keyboard max-height
 */

import {
  startPreviewServer,
  launchStageBrowser,
  createConfiguredContext,
  waitForAppReady,
  seedRealisticDataInPage,
  simulateKeyboardOpen,
  simulateKeyboardClose,
} from '../stage1/browserHarness';
import type { Page } from 'playwright';

interface CheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

function assertOk(checks: CheckResult[], name: string, passed: boolean, detail: string) {
  checks.push({ name, passed, detail });
  console.log(`${passed ? 'PASS' : 'FAIL'} [${name}] ${detail}`);
}

async function pointerDrag(
  page: Page,
  startX: number,
  startY: number,
  endY: number,
  steps = 8
) {
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    const y = startY + ((endY - startY) * i) / steps;
    await page.mouse.move(startX, y);
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
}

async function main() {
  const srv = await startPreviewServer(4191);
  const browser = await launchStageBrowser();
  const checks: CheckResult[] = [];
  const consoleErrors: string[] = [];

  try {
    // 1. Standard mobile viewport (412x915)
    const ctx1 = await createConfiguredContext(browser, { viewport: { width: 412, height: 915 } });
    const page = await ctx1.newPage();
    page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });

    await page.goto(srv.url, { waitUntil: 'load' });
    await waitForAppReady(page);
    await seedRealisticDataInPage(page);

    // Open Settings -> must be full-screen page, NOT BottomSheet
    await page.locator('button[aria-label="Settings"]').first().click();
    await page.waitForSelector('[data-settings-page="true"]', { timeout: 6000 });
    await page.waitForTimeout(150);

    const settingsAudit = await page.evaluate(() => {
      const pageEl = document.querySelector('[data-settings-page="true"]') as HTMLElement | null;
      const scrollEl = document.querySelector('[data-settings-scroll="true"]') as HTMLElement | null;
      const sheetRoots = document.querySelectorAll('[data-sheet-root="true"]').length;
      const headings = Array.from(scrollEl?.querySelectorAll('h2, h3, [role="heading"]') || []).map((el) =>
        (el.textContent || '').trim()
      );
      // Count GroupedList top-level section headers (usually uppercase h3/div labels)
      const sectionCards = Array.from(scrollEl?.children || []).length;
      const sectionTitles = Array.from(scrollEl?.children || []).map((child) => {
        const header = child.querySelector('h2, h3, .uppercase, [data-group-title]');
        return (header?.textContent || '').trim();
      });
      const descParagraphs = Array.from(scrollEl?.querySelectorAll('p') || []).map((p) =>
        (p.textContent || '').trim()
      );
      const scrollStyle = scrollEl ? window.getComputedStyle(scrollEl) : null;
      const pageRect = pageEl?.getBoundingClientRect();
      return {
        hasPage: Boolean(pageEl),
        sheetRoots,
        sectionCards,
        sectionTitles,
        headings,
        descParagraphs,
        overflowY: scrollStyle?.overflowY,
        overscrollY: scrollStyle?.overscrollBehaviorY,
        pageTop: pageRect?.top ?? -1,
        scrollHeight: scrollEl?.scrollHeight ?? 0,
        clientHeight: scrollEl?.clientHeight ?? 0,
      };
    });

    assertOk(
      checks,
      'settings_is_fullscreen_not_sheet',
      settingsAudit.hasPage && settingsAudit.sheetRoots === 0,
      `hasPage=${settingsAudit.hasPage}, sheetRoots=${settingsAudit.sheetRoots}`
    );
    assertOk(
      checks,
      'settings_single_scroll_container',
      settingsAudit.overflowY === 'auto' && settingsAudit.overscrollY === 'contain',
      `overflowY=${settingsAudit.overflowY}, overscrollY=${settingsAudit.overscrollY}, scrollH=${settingsAudit.scrollHeight}/${settingsAudit.clientHeight}`
    );
    assertOk(
      checks,
      'settings_max_6_sections_advanced_last',
      settingsAudit.sectionCards <= 6 &&
        settingsAudit.sectionTitles[settingsAudit.sectionTitles.length - 1]?.toLowerCase() === 'advanced',
      `sections=${settingsAudit.sectionCards}: ${JSON.stringify(settingsAudit.sectionTitles)}`
    );
    assertOk(
      checks,
      'settings_no_description_paragraphs',
      settingsAudit.descParagraphs.length === 0,
      `paragraphs=${JSON.stringify(settingsAudit.descParagraphs)}`
    );

    // Try dragging downward from center of Settings content -> Settings page MUST NOT slide down
    await page.evaluate(() => {
      const sc = document.querySelector('[data-settings-scroll="true"]') as HTMLElement | null;
      if (sc) sc.scrollTop = 0;
    });
    await pointerDrag(page, 206, 300, 560, 8);
    await page.waitForTimeout(100);
    const afterDragTop = await page.evaluate(() => {
      const pageEl = document.querySelector('[data-settings-page="true"]') as HTMLElement | null;
      return {
        exists: Boolean(pageEl),
        top: pageEl ? Math.round(pageEl.getBoundingClientRect().top) : -999,
      };
    });
    assertOk(
      checks,
      'settings_does_not_slide_down_on_pull',
      afterDragTop.exists && afterDragTop.top === 0,
      `exists=${afterDragTop.exists}, top=${afterDragTop.top}`
    );

    // Scroll Settings normally down and back up
    await page.evaluate(() => {
      const sc = document.querySelector('[data-settings-scroll="true"]') as HTMLElement | null;
      if (sc) {
        sc.scrollTop = sc.scrollHeight;
      }
    });
    const scrolledPos = await page.evaluate(
      () => (document.querySelector('[data-settings-scroll="true"]') as HTMLElement | null)?.scrollTop ?? 0
    );
    assertOk(
      checks,
      'settings_scrolls_to_bottom',
      scrolledPos > 50 || settingsAudit.scrollHeight <= settingsAudit.clientHeight,
      `scrollTop=${scrolledPos}, scrollH=${settingsAudit.scrollHeight}, clientH=${settingsAudit.clientHeight}`
    );

    // Open Data & Backups sheet inside Settings -> Back closes child sheet FIRST, 2nd Back closes Settings
    await page.locator('text=Backups, Export & Restore').click();
    await page.waitForSelector('[data-sheet-root="true"]', { timeout: 6000 });
    await page.evaluate(() => (window as any).__ssHandleBackButton?.());
    await page.waitForTimeout(300);
    const afterSubBack = await page.evaluate(() => ({
      sheets: document.querySelectorAll('[data-sheet-root="true"]').length,
      settingsOpen: Boolean(document.querySelector('[data-settings-page="true"]')),
    }));
    await page.locator('button[data-ss-close="true"]').click();
    await page.waitForTimeout(200);
    const afterSettingsBack = await page.evaluate(() =>
      Boolean(document.querySelector('[data-settings-page="true"]'))
    );
    assertOk(
      checks,
      'settings_back_stack_order',
      afterSubBack.sheets === 0 && afterSubBack.settingsOpen && !afterSettingsBack,
      `afterSubSheetBack=${JSON.stringify(afterSubBack)}, settingsAfterBackBtn=${afterSettingsBack}`
    );

    // BottomSheet handle-only drag + viewport clamp tests on Expenses Add Sheet
    await page.locator('#nav-tab-expenses').click();
    await page.waitForSelector('button[aria-label="Add"]', { timeout: 6000 });
    await page.locator('button[aria-label="Add"]').first().click();
    await page.waitForSelector('[data-sheet-root="true"] [role="dialog"][data-state="open"]', { timeout: 6000 });
    await page.waitForTimeout(250);

    // Measure initial sheet bounds and drag DOWN inside scrollable content area -> MUST stay open!
    const sheetBounds = await page.evaluate(() => {
      const dialog = document.querySelector('[data-sheet-root="true"] [role="dialog"]') as HTMLElement;
      const handle = dialog.querySelector('[data-sheet-drag-handle="true"]') as HTMLElement;
      const header = dialog.querySelector('[data-sheet-drag-header="true"]') as HTMLElement;
      const scroller = header.nextElementSibling as HTMLElement;
      const dr = dialog.getBoundingClientRect();
      const hr = handle.getBoundingClientRect();
      const hdr = header.getBoundingClientRect();
      const sr = scroller.getBoundingClientRect();
      return {
        dialog: { top: dr.top, bottom: dr.bottom, height: dr.height },
        handleCenter: { x: hr.left + hr.width / 2, y: hr.top + hr.height / 2 },
        headerCenter: { x: hdr.left + hdr.width / 3, y: hdr.top + hdr.height / 2 },
        contentPoint: { x: sr.left + sr.width / 2, y: sr.top + Math.min(80, sr.height / 2) },
      };
    });

    // Drag DOWN starting inside content -> sheet must NOT dismiss or drop out of place
    await pointerDrag(
      page,
      sheetBounds.contentPoint.x,
      sheetBounds.contentPoint.y,
      sheetBounds.contentPoint.y + 220,
      8
    );
    await page.waitForTimeout(220);
    const afterContentDrag = await page.evaluate(() => {
      const d = document.querySelector('[data-sheet-root="true"] [role="dialog"][data-state="open"]') as HTMLElement | null;
      return { open: Boolean(d), top: d ? Math.round(d.getBoundingClientRect().top) : -1 };
    });
    assertOk(
      checks,
      'sheet_content_drag_does_not_dismiss',
      afterContentDrag.open && Math.abs(afterContentDrag.top - Math.round(sheetBounds.dialog.top)) <= 4,
      `open=${afterContentDrag.open}, topBefore=${Math.round(sheetBounds.dialog.top)}, topAfter=${afterContentDrag.top}`
    );

    // Drag UP on handle -> must NOT pull sheet above its resting top / outside viewport
    await pointerDrag(
      page,
      sheetBounds.handleCenter.x,
      sheetBounds.handleCenter.y,
      10,
      6
    );
    await page.waitForTimeout(200);
    const afterUpDrag = await page.evaluate(() => {
      const d = document.querySelector('[data-sheet-root="true"] [role="dialog"]') as HTMLElement | null;
      return d ? Math.round(d.getBoundingClientRect().top) : -1;
    });
    assertOk(
      checks,
      'sheet_upward_drag_clamped_in_viewport',
      afterUpDrag >= Math.round(sheetBounds.dialog.top) - 2 && afterUpDrag >= 0,
      `restTop=${Math.round(sheetBounds.dialog.top)}, afterUpDragTop=${afterUpDrag}`
    );

    // Drag DOWN / fling from handle -> MUST dismiss cleanly
    await pointerDrag(
      page,
      sheetBounds.handleCenter.x,
      sheetBounds.handleCenter.y,
      sheetBounds.handleCenter.y + 260,
      5
    );
    await page.waitForTimeout(350);
    const afterHandleFling = await page.evaluate(
      () => document.querySelectorAll('[data-sheet-root="true"]').length
    );
    assertOk(
      checks,
      'sheet_handle_fling_dismisses',
      afterHandleFling === 0,
      `remainingSheets=${afterHandleFling}`
    );
    await ctx1.close();

    // 2. Narrow 320dp @ 1.5x text scale + keyboard max-height check
    const ctxNarrow = await createConfiguredContext(browser, { viewport: { width: 320, height: 640 } });
    const pageNarrow = await ctxNarrow.newPage();
    pageNarrow.on('pageerror', (e) => consoleErrors.push(`narrow pageerror: ${e.message}`));
    await pageNarrow.goto(srv.url, { waitUntil: 'load' });
    await waitForAppReady(pageNarrow);
    await seedRealisticDataInPage(pageNarrow);

    // Apply 1.5x text scale (24px base root) + 38px status bar inset
    await pageNarrow.evaluate(() => {
      document.documentElement.style.fontSize = '24px';
      document.documentElement.style.setProperty('--ss-inset-top', '38px');
    });

    // Open Settings and check zero horizontal overflow & zero right-edge button/input clipping
    await pageNarrow.locator('button[aria-label="Settings"]').first().click();
    await pageNarrow.waitForSelector('[data-settings-scroll="true"]', { timeout: 6000 });
    await pageNarrow.waitForTimeout(150);

    const narrowSettingsAudit = await pageNarrow.evaluate(() => {
      const vw = window.innerWidth;
      const hOverflow = document.documentElement.scrollWidth > vw + 1;
      const scroller = document.querySelector('[data-settings-scroll="true"]') as HTMLElement;
      const scrollerRect = scroller.getBoundingClientRect();
      const scrollerHOverflow = scroller.scrollWidth > scroller.clientWidth + 1;
      const clippedControls: string[] = [];
      const clippedTexts: string[] = [];

      scroller.querySelectorAll('button, input').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return;
        if (r.right > scrollerRect.right + 1 || r.left < scrollerRect.left - 1) {
          clippedControls.push(
            `${el.tagName}:${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 24)} (${Math.round(r.left)}..${Math.round(r.right)} vs ${Math.round(scrollerRect.right)})`
          );
        }
      });

      scroller.querySelectorAll('div, span, label').forEach((el) => {
        const cs = window.getComputedStyle(el);
        if (
          cs.overflowY === 'hidden' &&
          cs.textOverflow !== 'ellipsis' &&
          el.scrollHeight > el.clientHeight + 2 &&
          el.clientHeight > 0
        ) {
          clippedTexts.push((el.textContent || '').trim().slice(0, 30));
        }
      });

      return { vw, hOverflow, scrollerHOverflow, clippedControls, clippedTexts };
    });
    assertOk(
      checks,
      'settings_320dp_150pct_no_overflow_or_clipping',
      !narrowSettingsAudit.hOverflow &&
        !narrowSettingsAudit.scrollerHOverflow &&
        narrowSettingsAudit.clippedControls.length === 0 &&
        narrowSettingsAudit.clippedTexts.length === 0,
      JSON.stringify(narrowSettingsAudit)
    );

    // Close Settings, open Add Expense sheet with keyboard open -> check maxHeight <= visibleViewport - topInset
    await pageNarrow.locator('button[data-ss-close="true"]').click();
    await pageNarrow.waitForTimeout(150);
    await pageNarrow.locator('#nav-tab-expenses').click();
    await pageNarrow.waitForSelector('button[aria-label="Add"]', { timeout: 6000 });
    await pageNarrow.locator('button[aria-label="Add"]').first().click();
    await pageNarrow.waitForSelector('[data-sheet-root="true"] [role="dialog"][data-state="open"]', { timeout: 6000 });
    await simulateKeyboardOpen(pageNarrow, 240); // visible height = 400px, inset top = 38px -> max <= 362px
    await pageNarrow.waitForTimeout(150);

    const kbClamp = await pageNarrow.evaluate(() => {
      const dialog = document.querySelector('[data-sheet-root="true"] [role="dialog"]') as HTMLElement;
      const r = dialog.getBoundingClientRect();
      return {
        top: Math.round(r.top),
        bottom: Math.round(r.bottom),
        height: Math.round(r.height),
        visibleHeight: window.visualViewport?.height ?? window.innerHeight,
      };
    });
    await simulateKeyboardClose(pageNarrow);
    assertOk(
      checks,
      'sheet_max_height_clamped_below_top_inset',
      kbClamp.top >= 37 && kbClamp.bottom <= 401 && kbClamp.height <= 400 - 38 + 2,
      JSON.stringify(kbClamp)
    );
    await ctxNarrow.close();

    assertOk(
      checks,
      'zero_console_or_page_errors',
      consoleErrors.length === 0,
      consoleErrors.length === 0 ? '0 errors' : JSON.stringify(consoleErrors)
    );

    const allPassed = checks.every((c) => c.passed);
    console.log(`\nPHASE 3 VERIFICATION ${allPassed ? 'PASSED' : 'FAILED'} (${checks.filter((c) => c.passed).length}/${checks.length})`);
    if (!allPassed) process.exit(1);
  } finally {
    await browser.close();
    srv.server.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
