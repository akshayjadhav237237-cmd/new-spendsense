/**
 * Phase 6: Comprehensive Layout Lint across all viewports, orientations,
 * themes (Light/Dark), text scales (1.0/1.3/1.5), and data states
 * (long/Devanagari/max-INR, empty, 2000-row, keyboard open, safe-area cutouts).
 *
 * Checks per view:
 * 1. Zero horizontal page overflow (`scrollWidth <= clientWidth + 1`)
 * 2. Nothing visible outside viewport or safe-area insets (status bar / cutout / bottom nav)
 * 3. No unintended clipping outside overflow-hidden parents
 * 4. No clipped text (`scrollWidth > clientWidth` or `scrollHeight > clientHeight`, unless intentional single-line ellipsis)
 * 5. No two visible text or interactive boxes intersect unexpectedly
 * 6. Every visible interactive target >= 44x44 CSS px (and sibling button gaps >= 8px)
 */

import fs from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright';
import {
  startPreviewServer,
  launchStageBrowser,
  createConfiguredContext,
  waitForAppReady,
  seedRealisticDataInPage,
  setTheme,
} from '../stage1/browserHarness';

export interface LayoutViolation {
  context: string;
  rule: string;
  detail: string;
}

export interface AuditOptions {
  insetTop?: number;
  insetRight?: number;
  insetBottom?: number;
  insetLeft?: number;
  keyboardOpen?: boolean;
}

export async function auditPageLayout(
  page: Page,
  contextLabel: string,
  opts: AuditOptions = {}
): Promise<LayoutViolation[]> {
  const {
    insetTop = 0,
    insetRight = 0,
    insetBottom = 0,
    insetLeft = 0,
    keyboardOpen = false,
  } = opts;

  return page.evaluate(
    ({ ctxLabel, insTop, insRight, insBottom, insLeft, kbOpen }) => {
      const violations: Array<{ context: string; rule: string; detail: string }> = [];
      const vw = window.innerWidth;
      const vh = kbOpen && window.visualViewport ? window.visualViewport.height : window.innerHeight;

      const describeEl = (el: Element): string => {
        const tag = el.tagName.toLowerCase();
        const aria = el.getAttribute('aria-label');
        const id = el.id ? `#${el.id}` : '';
        const text = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 28);
        return `${tag}${id}${aria ? `[${aria}]` : ''}${text ? `"${text}"` : ''}`;
      };

      const isHiddenOrSrOnly = (el: Element, cs: CSSStyleDeclaration): boolean => {
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return true;
        if (el.classList.contains('sr-only') || el.closest('.sr-only')) return true;
        if (cs.position === 'fixed' || cs.position === 'absolute') {
          if (el.getAttribute('aria-hidden') === 'true' && cs.pointerEvents === 'none') return true;
        }
        return false;
      };

      // Scope root: if a ConfirmDialog / BottomSheet / Onboarding dialog is open, audit the topmost dialog/sheet
      const dialogs = Array.from(
        document.querySelectorAll('[role="alertdialog"], [role="dialog"], [data-sheet-root="true"]')
      ).filter((el) => {
        const cs = window.getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0;
      });
      const rootEl: Element = dialogs.length > 0 ? dialogs[dialogs.length - 1] : document.body;
      const isModalScope = dialogs.length > 0;

      // 1. Page horizontal scroll
      const pageOverflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      if (pageOverflow > 1) {
        violations.push({
          context: ctxLabel,
          rule: 'horizontal-overflow',
          detail: `scrollWidth=${document.documentElement.scrollWidth} > clientWidth=${document.documentElement.clientWidth}`,
        });
      }

      // 2. Collect visible leaf text elements & interactive elements inside rootEl
      const interactiveSel = 'button, a[href], input:not([type="hidden"]), select, textarea, [role="tab"], [role="switch"], [role="menuitem"]';
      const interactiveEls: Array<{ el: HTMLElement; rect: DOMRect }> = [];
      const textBoxes: Array<{ el: HTMLElement; rect: DOMRect }> = [];

      const insideHorizScroller = (el: Element): HTMLElement | null => {
        let cur = el.parentElement;
        while (cur && cur !== document.body) {
          const cs = window.getComputedStyle(cur);
          if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && cur.scrollWidth > cur.clientWidth + 2) {
            return cur;
          }
          cur = cur.parentElement;
        }
        return null;
      };

      const insideVertScroller = (el: Element): HTMLElement | null => {
        let cur = el.parentElement;
        while (cur && cur !== document.body) {
          const cs = window.getComputedStyle(cur);
          if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && cur.scrollHeight > cur.clientHeight + 2) {
            return cur;
          }
          cur = cur.parentElement;
        }
        return null;
      };

      const getVisibleRect = (el: HTMLElement, raw: DOMRect): DOMRect | null => {
        if (raw.width <= 0.5 || raw.height <= 0.5) return null;
        let left = raw.left;
        let top = raw.top;
        let right = raw.right;
        let bottom = raw.bottom;

        // Clip against ancestor vertical / horizontal scroll containers so scrolled rows straddling a scroller edge aren't counted past their visible pixels
        let cur: Element | null = el.parentElement;
        while (cur && cur !== document.body) {
          const pcs = window.getComputedStyle(cur);
          const clipY = pcs.overflowY === 'auto' || pcs.overflowY === 'scroll';
          const clipX = pcs.overflowX === 'auto' || pcs.overflowX === 'scroll';
          if (clipY || clipX) {
            const cr = cur.getBoundingClientRect();
            if (clipY) {
              top = Math.max(top, cr.top);
              bottom = Math.min(bottom, cr.bottom);
            }
            if (clipX) {
              left = Math.max(left, cr.left);
              right = Math.min(right, cr.right);
            }
          }
          cur = cur.parentElement;
        }
        const w = right - left;
        const h = bottom - top;
        if (w <= 1 || h <= 1) return null;
        return new DOMRect(left, top, w, h);
      };

      const isVisibleRect = (el: HTMLElement, r: DOMRect): boolean => {
        const vis = getVisibleRect(el, r);
        if (!vis) return false;
        const vScroller = insideVertScroller(el);
        if (!vScroller && (vis.bottom < 0 || vis.top > vh + 100)) {
          if (vis.top < 0 && vis.bottom <= 0) return false;
        }
        const hScroller = insideHorizScroller(el);
        if (hScroller) {
          const hr = hScroller.getBoundingClientRect();
          if (vis.right < hr.left - 1 || vis.left > hr.right + 1) return false;
        }
        return true;
      };

      const allElements = Array.from(rootEl.querySelectorAll('*')) as HTMLElement[];
      const bottomNav = !isModalScope ? document.querySelector('nav[aria-label="App Navigation"]') : null;
      const bottomNavRect = bottomNav ? bottomNav.getBoundingClientRect() : null;

      for (const el of allElements) {
        const cs = window.getComputedStyle(el);
        if (isHiddenOrSrOnly(el, cs)) continue;
        if (el.closest('[aria-hidden="true"]')) continue;
        const rawRect = el.getBoundingClientRect();
        if (rawRect.width <= 0.5 || rawRect.height <= 0.5) continue;
        const rect = getVisibleRect(el, rawRect);
        if (!rect) continue;

        const hScroller = insideHorizScroller(el);
        const visibleInViewportX = !hScroller;
        const isRootFullBleedWrapper =
          el === document.documentElement ||
          el === document.body ||
          el.id === 'root' ||
          el.hasAttribute('data-sheet-backdrop');

        // Check viewport left/right & safe-area cutouts
        if (!isRootFullBleedWrapper && visibleInViewportX && (rect.left < insLeft - 1.5 || rect.right > vw - insRight + 1.5)) {
          violations.push({
            context: ctxLabel,
            rule: 'outside-viewport-x',
            detail: `${describeEl(el)} x=[${rect.left.toFixed(1)}, ${rect.right.toFixed(1)}] outside [${insLeft}, ${vw - insRight}]`,
          });
        }

        // Check safe area top for fixed/sticky headers or modal roots
        if ((cs.position === 'fixed' || cs.position === 'sticky' || isModalScope) && el === rootEl) {
          if (insTop > 0 && rect.top < insTop - 1.5 && rect.height < vh * 0.98) {
            violations.push({
              context: ctxLabel,
              rule: 'under-status-bar',
              detail: `${describeEl(el)} top=${rect.top.toFixed(1)} < insetTop=${insTop}`,
            });
          }
        }
        // Check header interactive/text children don't collide with status bar or cutout
        if (!isModalScope && el.closest('header') && (el.matches(interactiveSel) || /^H[1-6]$/.test(el.tagName))) {
          if (rect.top < insTop - 1.5 && rect.top >= -1) {
            violations.push({
              context: ctxLabel,
              rule: 'header-under-status-bar',
              detail: `${describeEl(el)} top=${rect.top.toFixed(1)} < insetTop=${insTop}`,
            });
          }
        }

        // Check fixed BottomNav stays above bottom inset
        if (bottomNav && el === bottomNav && insBottom > 0 && rect.bottom > window.innerHeight + 1.5) {
          violations.push({
            context: ctxLabel,
            rule: 'nav-outside-viewport',
            detail: `BottomNav bottom=${rect.bottom.toFixed(1)} > ${window.innerHeight}`,
          });
        }

        // Check clipped text: overflow-hidden box where scrollWidth > clientWidth or scrollHeight > clientHeight
        const hasDirectText = Array.from(el.childNodes).some(
          (n) => n.nodeType === Node.TEXT_NODE && (n.textContent || '').trim().length > 0
        );
        if (hasDirectText && !hScroller && !el.closest('svg')) {
          const isEllipsis = cs.textOverflow === 'ellipsis' && cs.whiteSpace === 'nowrap';
          if (!isEllipsis && (cs.overflowX === 'hidden' || cs.overflowX === 'clip') && el.scrollWidth > el.clientWidth + 2) {
            violations.push({
              context: ctxLabel,
              rule: 'clipped-text-x',
              detail: `${describeEl(el)} scrollW=${el.scrollWidth} > clientW=${el.clientWidth}`,
            });
          }
          if ((cs.overflowY === 'hidden' || cs.overflowY === 'clip') && el.scrollHeight > el.clientHeight + 2) {
            violations.push({
              context: ctxLabel,
              rule: 'clipped-text-y',
              detail: `${describeEl(el)} scrollH=${el.scrollHeight} > clientH=${el.clientHeight}`,
            });
          }
          if (isVisibleRect(el, rect) && rect.top < vh && rect.bottom > 0) {
            textBoxes.push({ el, rect });
          }
        }

        // Check parent clipping unintentionally on leaf UI/interactive blocks
        if (el.parentElement && el.parentElement !== document.body && !hScroller) {
          const pcs = window.getComputedStyle(el.parentElement);
          if (pcs.overflowX === 'hidden' || pcs.overflowX === 'clip') {
            const pr = el.parentElement.getBoundingClientRect();
            if (rect.right > pr.right + 2.5 || rect.left < pr.left - 2.5) {
              violations.push({
                context: ctxLabel,
                rule: 'outside-clipping-parent',
                detail: `${describeEl(el)} x=[${rect.left.toFixed(1)},${rect.right.toFixed(1)}] clipped by ${describeEl(el.parentElement)} [${pr.left.toFixed(1)},${pr.right.toFixed(1)}]`,
              });
            }
          }
        }

        // Collect interactive elements & check 44x44 tap target (use unclipped rawRect for intrinsic hit target dimensions)
        if (el.matches(interactiveSel)) {
          // For checkbox/radio inputs wrapped inside a >=44px label, evaluate the label hit box instead
          let hitRect = rawRect;
          if (el.tagName === 'INPUT' && ['checkbox', 'radio'].includes((el as HTMLInputElement).type)) {
            const lbl = el.closest('label');
            if (lbl) hitRect = lbl.getBoundingClientRect();
          }
          if (hitRect.width < 43.5 || hitRect.height < 43.5) {
            violations.push({
              context: ctxLabel,
              rule: 'tap-target-small',
              detail: `${describeEl(el)} size=${hitRect.width.toFixed(1)}x${hitRect.height.toFixed(1)} (< 44x44)`,
            });
          }
          if (isVisibleRect(el, rawRect) && rect.top < vh && rect.bottom > 0) {
            interactiveEls.push({ el, rect });
          }

          // Check primary submit button when keyboard is open
          if (kbOpen && el.getAttribute('type') === 'submit') {
            if (rect.bottom > vh + 1 || rect.top < insTop - 1) {
              violations.push({
                context: ctxLabel,
                rule: 'submit-hidden-by-keyboard',
                detail: `${describeEl(el)} y=[${rect.top.toFixed(1)},${rect.bottom.toFixed(1)}] outside keyboard viewport [0,${vh}]`,
              });
            }
          }
        }
      }

      // 3. Check gaps between interactive controls + unintended overlap between interactive/text boxes
      for (let i = 0; i < interactiveEls.length; i++) {
        for (let j = i + 1; j < interactiveEls.length; j++) {
          const a = interactiveEls[i];
          const b = interactiveEls[j];
          if (a.el.contains(b.el) || b.el.contains(a.el)) continue;

          // A circular floating FAB overlays scrollable list rows ([data-expense-id]/[data-lending-id]); static controls like select[Sort] still fail if overlapped
          const isFabPair =
            a.el.getAttribute('aria-label') === 'Add' ||
            a.el.getAttribute('aria-label') === 'Add New Loan' ||
            b.el.getAttribute('aria-label') === 'Add' ||
            b.el.getAttribute('aria-label') === 'Add New Loan';
          if (isFabPair) {
            const other =
              a.el.getAttribute('aria-label') === 'Add' || a.el.getAttribute('aria-label') === 'Add New Loan'
                ? b.el
                : a.el;
            if (other.closest('[data-expense-id], [data-lending-id]')) continue;
          }

          // Transient top/bottom Toast overlays & floating popup menus intentionally layer above page controls while visible
          const aInToast = Boolean(a.el.closest('[data-toast-region]'));
          const bInToast = Boolean(b.el.closest('[data-toast-region]'));
          if (aInToast !== bInToast) continue;
          const aInMenu = Boolean(a.el.closest('[role="menu"]'));
          const bInMenu = Boolean(b.el.closest('[role="menu"]'));
          if (aInMenu !== bInMenu) continue;

          const ar = a.rect;
          const br = b.rect;

          const xOverlap = Math.min(ar.right, br.right) - Math.max(ar.left, br.left);
          const yOverlap = Math.min(ar.bottom, br.bottom) - Math.max(ar.top, br.top);

          // Actual geometric intersection
          if (xOverlap > 2 && yOverlap > 2) {
            violations.push({
              context: ctxLabel,
              rule: 'interactive-overlap',
              detail: `${describeEl(a.el)} overlaps ${describeEl(b.el)} by ${xOverlap.toFixed(1)}x${yOverlap.toFixed(1)}px`,
            });
            continue;
          }

          // Gap check between sibling controls sharing the same immediate parent container (not stacked full-width GroupedRows)
          if (a.el.parentElement === b.el.parentElement && a.el.parentElement) {
            const parentRect = a.el.parentElement.getBoundingClientRect();
            const isFullWidthStack = ar.width > parentRect.width * 0.85 && br.width > parentRect.width * 0.85;
            const inSegmentedGroup = Boolean(a.el.closest('[role="tablist"]'));
            if (!isFullWidthStack && !inSegmentedGroup) {
              const dx = Math.max(0, Math.max(br.left - ar.right, ar.left - br.right));
              const dy = Math.max(0, Math.max(br.top - ar.bottom, ar.top - br.bottom));
              const gap = dx > 0 && dy > 0 ? Math.hypot(dx, dy) : Math.max(dx, dy);
              if (gap < 7.5 && (yOverlap > 4 || xOverlap > 4)) {
                violations.push({
                  context: ctxLabel,
                  rule: 'tap-target-gap',
                  detail: `${describeEl(a.el)} & ${describeEl(b.el)} gap=${gap.toFixed(1)}px (< 8px)`,
                });
              }
            }
          }
        }
      }

      // 4. Text-to-text collisions (different ancestors, same visible layer)
      for (let i = 0; i < textBoxes.length; i++) {
        for (let j = i + 1; j < textBoxes.length; j++) {
          const a = textBoxes[i];
          const b = textBoxes[j];
          if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
          const aInToast = Boolean(a.el.closest('[data-toast-region]'));
          const bInToast = Boolean(b.el.closest('[data-toast-region]'));
          if (aInToast !== bInToast) continue;
          const aInMenu = Boolean(a.el.closest('[role="menu"]'));
          const bInMenu = Boolean(b.el.closest('[role="menu"]'));
          if (aInMenu !== bInMenu) continue;
          const ar = a.rect;
          const br = b.rect;
          const xOverlap = Math.min(ar.right, br.right) - Math.max(ar.left, br.left);
          const yOverlap = Math.min(ar.bottom, br.bottom) - Math.max(ar.top, br.top);
          if (xOverlap > 3 && yOverlap > 3) {
            violations.push({
              context: ctxLabel,
              rule: 'text-collision',
              detail: `${describeEl(a.el)} collides with ${describeEl(b.el)} (${xOverlap.toFixed(1)}x${yOverlap.toFixed(1)}px)`,
            });
          }
        }
      }

      // 5. Ensure non-modal main interactive footer actions don't hide behind BottomNav
      if (!isModalScope && bottomNavRect && bottomNavRect.height > 0 && !kbOpen) {
        const fab = document.querySelector('button[aria-label="Add"], [data-testid="fab-add"]') as HTMLElement | null;
        if (fab) {
          const fr = fab.getBoundingClientRect();
          if (fr.bottom > bottomNavRect.top + 1) {
            violations.push({
              context: ctxLabel,
              rule: 'fab-under-bottom-nav',
              detail: `FAB bottom=${fr.bottom.toFixed(1)} overlaps BottomNav top=${bottomNavRect.top.toFixed(1)}`,
            });
          }
        }
      }

      return violations;
    },
    {
      ctxLabel: contextLabel,
      insTop: insetTop,
      insRight: insetRight,
      insBottom: insetBottom,
      insLeft: insetLeft,
      kbOpen: keyboardOpen,
    }
  );
}

async function setAppTheme(page: Page, mode: 'light' | 'dark'): Promise<void> {
  await page.locator('button[aria-label="Settings"]').first().click();
  await page.waitForTimeout(200);
  await page.locator('[role="tab"]', { hasText: mode === 'dark' ? 'Dark' : 'Light' }).first().click();
  await page.waitForTimeout(150);
  await page.locator('button[aria-label="Back"]').first().click();
  await page.waitForTimeout(150);
}

async function setTextScale(page: Page, scale: number): Promise<void> {
  await page.evaluate((s) => {
    document.documentElement.style.setProperty('--ss-text-scale', String(s));
  }, scale);
  await page.waitForTimeout(100);
}

async function applyInsets(
  page: Page,
  insets: { top: number; right: number; bottom: number; left: number }
): Promise<AuditOptions> {
  await page.evaluate(
    ({ t, r, b, l }) => {
      const root = document.documentElement.style;
      root.setProperty('--ss-inset-top', `${t}px`);
      root.setProperty('--ss-inset-right', `${r}px`);
      root.setProperty('--ss-inset-bottom', `${b}px`);
      root.setProperty('--ss-inset-left', `${l}px`);
    },
    { t: insets.top, r: insets.right, b: insets.bottom, l: insets.left }
  );
  return {
    insetTop: insets.top,
    insetRight: insets.right,
    insetBottom: insets.bottom,
    insetLeft: insets.left,
  };
}

async function closeTopModalIfAny(page: Page): Promise<void> {
  const modalLocator = page.locator(
    '[role="alertdialog"], [data-sheet-root="true"][data-state="open"], [role="dialog"]:not([data-settings-page="true"])'
  );
  for (let i = 0; i < 4; i++) {
    const count = await modalLocator.count();
    if (count === 0) break;
    const top = modalLocator.last();
    if (!(await top.isVisible().catch(() => false))) break;
    const closeBtn = top.locator('button[aria-label="Close modal"], button[data-ss-close="true"]').first();
    if (await closeBtn.isVisible().catch(() => false)) {
      await closeBtn.click();
    } else {
      await page.keyboard.press('Escape');
    }
    await page.waitForTimeout(420);
  }
}

async function seedExtremeAnd2000Rows(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const api = (window as any).__SpendSense__;
    if (!api) throw new Error('__SpendSense__ unavailable');
    const db = await api.getDb();
    const now = Date.now();
    await db.beginTransaction();
    try {
      await db.run(
        `INSERT OR REPLACE INTO borrowers (id, name, phone, email, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          'bor_extreme_marathi',
          'श्रीपाद व्यंकटेश कुलकर्णी देशपांडे पाटील',
          '+91 98765 01234',
          'shripad.k@example.com',
          'लांब नोट चाचणी ४० अक्षरांपेक्षा जास्त लांबी',
          now - 86400000,
          now,
        ],
        false
      );
      await db.run(
        `INSERT OR REPLACE INTO lendings (id, borrower_id, amount, type, due_date, status, note, created_at, updated_at)
         VALUES (?, ?, ?, 'lent', ?, 'pending', ?, ?, ?)`,
        [
          'len_extreme_inr',
          'bor_extreme_marathi',
          999999999.99,
          now + 7 * 86400000,
          'सौरभ आणि कंपनी मोठे व्यवहार देवघेव नोंद चाचणी',
          now - 86400000,
          now,
        ],
        false
      );
      // Bulk 2000 expense rows across recent months
      for (let i = 0; i < 2000; i++) {
        const ts = now - i * 3600000;
        const cat =
          i % 5 === 0
            ? 'cat_food'
            : i % 5 === 1
            ? 'cat_transport'
            : i % 5 === 2
            ? 'cat_utilities'
            : i % 5 === 3
            ? 'cat_shopping'
            : 'cat_other';
        const amt = i === 0 ? 999999999.99 : 45 + (i % 950) * 1.25;
        const note =
          i === 0
            ? 'राजेश वसंतराव देशमुख आणि कंपनी किराणा स्टोर (४०+ अक्षरे)'
            : i % 10 === 0
            ? 'दैनिक किराणा आणि भाजीपाला खरेदी नोंद'
            : `Stress expense item #${i}`;
        await db.run(
          `INSERT OR REPLACE INTO expenses (id, account_id, category_id, amount, note, date, payment_mode, is_recurring, created_at, updated_at)
           VALUES (?, 'acc_hdfc_bank', ?, ?, ?, ?, 'upi', 0, ?, ?)`,
          [`exp_bulk_${i}`, cat, amt, note, ts, ts, ts],
          false
        );
      }
      await db.commitTransaction();
    } catch (e) {
      await db.rollbackTransaction().catch(() => {});
      throw e;
    }
    api.dataEvents.emit('borrowers:changed');
    api.dataEvents.emit('lendings:changed');
    api.dataEvents.emit('expenses:changed');
  });
  await page.waitForTimeout(350);
}

async function runSuite(): Promise<void> {
  const srv = await startPreviewServer(4196);
  const browser = await launchStageBrowser();
  const allViolations: LayoutViolation[] = [];

  try {
    // Part A & B: All 10 Viewports (portrait + landscape) in Light & Dark, plus text scales 1.3 & 1.5
    const viewports = [
      { label: '320x568', width: 320, height: 568, top: 28, bottom: 20, left: 0, right: 0 },
      { label: '360x640', width: 360, height: 640, top: 28, bottom: 20, left: 0, right: 0 },
      { label: '360x800', width: 360, height: 800, top: 28, bottom: 20, left: 0, right: 0 },
      { label: '412x915', width: 412, height: 915, top: 32, bottom: 24, left: 0, right: 0 },
      { label: '393x873', width: 393, height: 873, top: 32, bottom: 24, left: 0, right: 0 },
      { label: '430x932', width: 430, height: 932, top: 32, bottom: 24, left: 0, right: 0 },
      { label: '600x960', width: 600, height: 960, top: 24, bottom: 16, left: 0, right: 0 },
      { label: '800x1280', width: 800, height: 1280, top: 24, bottom: 16, left: 0, right: 0 },
      { label: '800x360-land', width: 800, height: 360, top: 0, bottom: 16, left: 28, right: 0 },
      { label: '873x393-land', width: 873, height: 393, top: 0, bottom: 16, left: 28, right: 0 },
    ];

    {
      const ctx = await createConfiguredContext(browser, {
        viewport: { width: 412, height: 915 },
      });
      try {
        const page = await ctx.newPage();
        await page.goto(srv.url, { waitUntil: 'load' });
        await waitForAppReady(page);
        await seedRealisticDataInPage(page);

        for (const themeMode of ['light', 'dark'] as const) {
          await setTheme(page, themeMode);
          for (const vp of viewports) {
            console.log(`[layout_lint] Part A: ${vp.label} / ${themeMode}`);
            await page.setViewportSize({ width: vp.width, height: vp.height });
            await closeTopModalIfAny(page);
            const insetOpts = await applyInsets(page, vp);
            await page.waitForTimeout(120);

            for (const tab of ['Home', 'Expenses', 'Lend', 'Summary', 'Chat'] as const) {
              await page.locator('nav[aria-label="App Navigation"] [role="tab"]', { hasText: tab }).first().click();
              await page.waitForTimeout(140);
              allViolations.push(...(await auditPageLayout(page, `${vp.label}/${themeMode}/${tab}`, insetOpts)));
            }

            // Settings + sub-sheets (DataManager, Budgets, Recurring, ConfirmDialog)
            await page.locator('nav[aria-label="App Navigation"] [role="tab"]', { hasText: 'Home' }).first().click();
            await page.waitForTimeout(120);
            await page.locator('button[aria-label="Settings"]').first().click();
            await page.waitForTimeout(160);
            allViolations.push(...(await auditPageLayout(page, `${vp.label}/${themeMode}/Settings`, insetOpts)));

            const dmBtn = page.locator('button', { hasText: 'Backups, Export & Restore' }).first();
            if (await dmBtn.isVisible().catch(() => false)) {
              await dmBtn.click();
              await page.waitForTimeout(180);
              allViolations.push(...(await auditPageLayout(page, `${vp.label}/${themeMode}/DataManager`, insetOpts)));
              await closeTopModalIfAny(page);
            }

            if (vp.label === '320x568' || vp.label === '412x915' || vp.label === '800x360-land') {
              for (const subTitle of ['Category Budgets', 'Recurring Expenses', 'Lending Reminders', 'Categorizer Rules']) {
                const subBtn = page.locator('button', { hasText: subTitle }).first();
                if (await subBtn.isVisible().catch(() => false)) {
                  await subBtn.click();
                  await page.waitForTimeout(160);
                  allViolations.push(
                    ...(await auditPageLayout(page, `${vp.label}/${themeMode}/${subTitle.replace(/\s+/g, '')}`, insetOpts))
                  );
                  await closeTopModalIfAny(page);
                }
              }
              const resetBtn = page.locator('button', { hasText: 'Reset All Data' }).first();
              if (await resetBtn.isVisible().catch(() => false)) {
                await resetBtn.click();
                await page.waitForTimeout(150);
                allViolations.push(...(await auditPageLayout(page, `${vp.label}/${themeMode}/ConfirmDialog`, insetOpts)));
                await closeTopModalIfAny(page);
              }
            }

            await page.locator('button[aria-label="Back"]').first().click();
            await page.waitForTimeout(120);

            // Key sheets across critical viewports
            if (['320x568', '360x640', '412x915', '800x360-land'].includes(vp.label)) {
              await page.locator('nav[aria-label="App Navigation"] [role="tab"]', { hasText: 'Expenses' }).first().click();
              await page.waitForTimeout(130);
              await page.locator('button[aria-label="Add"]').first().click();
              await page.waitForTimeout(160);
              allViolations.push(...(await auditPageLayout(page, `${vp.label}/${themeMode}/ExpenseFormSheet`, insetOpts)));
              await closeTopModalIfAny(page);

              const menuBtn = page.locator('button[aria-label^="Actions for "]').first();
              if (await menuBtn.isVisible().catch(() => false)) {
                await menuBtn.click();
                await page.waitForTimeout(120);
                const splitOpt = page.locator('[role="menuitem"]', { hasText: /Split/i }).first();
                if (await splitOpt.isVisible().catch(() => false)) {
                  await splitOpt.click();
                  await page.waitForTimeout(160);
                  allViolations.push(...(await auditPageLayout(page, `${vp.label}/${themeMode}/SplitBillSheet`, insetOpts)));
                  await closeTopModalIfAny(page);
                } else {
                  await page.keyboard.press('Escape');
                }
              }

              await page.locator('nav[aria-label="App Navigation"] [role="tab"]', { hasText: 'Lend' }).first().click();
              await page.waitForTimeout(130);
              await page.locator('button[aria-label="Add New Loan"]').first().click();
              await page.waitForTimeout(160);
              allViolations.push(...(await auditPageLayout(page, `${vp.label}/${themeMode}/LendingFormSheet`, insetOpts)));
              await closeTopModalIfAny(page);

              const payBtn = page.locator('button', { hasText: /^\+\s*Payment$/i }).first();
              if (await payBtn.isVisible().catch(() => false)) {
                await payBtn.click();
                await page.waitForTimeout(160);
                allViolations.push(...(await auditPageLayout(page, `${vp.label}/${themeMode}/PaymentSheet`, insetOpts)));
                await closeTopModalIfAny(page);
              }

              await page.locator('nav[aria-label="App Navigation"] [role="tab"]', { hasText: 'Summary' }).first().click();
              await page.waitForTimeout(160);
              const addGoalBtn = page.locator('button[aria-label="Add Goal"]').first();
              if (await addGoalBtn.isVisible().catch(() => false)) {
                await addGoalBtn.click();
                await page.waitForTimeout(160);
                allViolations.push(...(await auditPageLayout(page, `${vp.label}/${themeMode}/GoalFormSheet`, insetOpts)));
                await closeTopModalIfAny(page);
              }
            }
          }
        }

        // Part B: Text Scales 1.3 and 1.5 at 320x568, 360x640, 412x915, 800x360-land
        await setTheme(page, 'light');
        for (const scale of [1.3, 1.5]) {
          await setTextScale(page, scale);
          for (const vp of [
            { label: '320x568', width: 320, height: 568, top: 28, bottom: 20, left: 0, right: 0 },
            { label: '360x640', width: 360, height: 640, top: 28, bottom: 20, left: 0, right: 0 },
            { label: '412x915', width: 412, height: 915, top: 32, bottom: 24, left: 0, right: 0 },
            { label: '800x360-land', width: 800, height: 360, top: 0, bottom: 16, left: 28, right: 0 },
          ]) {
            console.log(`[layout_lint] Part B: ${vp.label} / scale-${scale}`);
            await page.setViewportSize({ width: vp.width, height: vp.height });
            await closeTopModalIfAny(page);
            const insetOpts = await applyInsets(page, vp);
            await page.waitForTimeout(100);

            for (const tab of ['Home', 'Expenses', 'Lend', 'Summary', 'Chat'] as const) {
              await page.locator('nav[aria-label="App Navigation"] [role="tab"]', { hasText: tab }).first().click();
              await page.waitForTimeout(140);
              allViolations.push(...(await auditPageLayout(page, `${vp.label}/scale-${scale}/${tab}`, insetOpts)));
            }

            await page.locator('nav[aria-label="App Navigation"] [role="tab"]', { hasText: 'Home' }).first().click();
            await page.waitForTimeout(120);
            await page.locator('button[aria-label="Settings"]').first().click();
            await page.waitForTimeout(160);
            allViolations.push(...(await auditPageLayout(page, `${vp.label}/scale-${scale}/Settings`, insetOpts)));
            await page.locator('button[aria-label="Back"]').first().click();
            await page.waitForTimeout(120);

            if (scale === 1.5) {
              await page.locator('nav[aria-label="App Navigation"] [role="tab"]', { hasText: 'Expenses' }).first().click();
              await page.waitForTimeout(120);
              await page.locator('button[aria-label="Add"]').first().click();
              await page.waitForTimeout(160);
              allViolations.push(...(await auditPageLayout(page, `${vp.label}/scale-1.5/ExpenseFormSheet`, insetOpts)));
              await closeTopModalIfAny(page);
            }
          }
        }
      } finally {
        await ctx.close();
      }
    }

    // Part C: Empty State + Extreme Long Devanagari / 99,99,99,999.99 / 2000-row State + Keyboard Open
    {
      console.log('[layout_lint] Part C: empty + extreme + 2000 rows + keyboard');
      const ctx = await createConfiguredContext(browser, { viewport: { width: 320, height: 568 } });
      try {
        const page = await ctx.newPage();
        await page.goto(srv.url, { waitUntil: 'load' });
        await waitForAppReady(page);

        // Empty state first!
        for (const tab of ['Home', 'Expenses', 'Lend', 'Summary', 'Chat'] as const) {
          await page.locator('nav[aria-label="App Navigation"] [role="tab"]', { hasText: tab }).first().click();
          await page.waitForTimeout(140);
          allViolations.push(...(await auditPageLayout(page, `320x568/empty/${tab}`)));
        }

        // Seed realistic + 2000 expenses + extreme Marathi 40+ char / 99,99,99,999.99 INR records
        await seedRealisticDataInPage(page);
        await seedExtremeAnd2000Rows(page);

        for (const tab of ['Home', 'Expenses', 'Lend', 'Summary'] as const) {
          await page.locator('nav[aria-label="App Navigation"] [role="tab"]', { hasText: tab }).first().click();
          await page.waitForTimeout(200);
          allViolations.push(...(await auditPageLayout(page, `320x568/2000-extreme/${tab}`)));
        }

        // Check keyboard-open layout on 320x568 while sheet open
        await page.locator('nav[aria-label="App Navigation"] [role="tab"]', { hasText: 'Expenses' }).first().click();
        await page.waitForTimeout(140);
        await page.locator('button[aria-label="Add"]').first().click();
        await page.waitForTimeout(160);
        await page.evaluate(() => {
          const vh = 320;
          Object.defineProperty(window, 'visualViewport', {
            configurable: true,
            value: { height: vh, width: window.innerWidth, offsetTop: 0, pageTop: 0, scale: 1, addEventListener() {}, removeEventListener() {} },
          });
          window.dispatchEvent(new Event('resize'));
        });
        await page.waitForTimeout(150);
        allViolations.push(...(await auditPageLayout(page, '320x568/keyboard/ExpenseFormSheet', { keyboardOpen: true })));
        await closeTopModalIfAny(page);

        await setTextScale(page, 1.5);
        for (const tab of ['Home', 'Expenses', 'Lend', 'Summary'] as const) {
          await page.locator('nav[aria-label="App Navigation"] [role="tab"]', { hasText: tab }).first().click();
          await page.waitForTimeout(160);
          allViolations.push(...(await auditPageLayout(page, `320x568/2000-extreme-scale1.5/${tab}`)));
        }
      } finally {
        await ctx.close();
      }
    }

    // Group & print violation report (all unique patterns per rule)
    const byRule = new Map<string, LayoutViolation[]>();
    for (const v of allViolations) {
      if (!byRule.has(v.rule)) byRule.set(v.rule, []);
      byRule.get(v.rule)!.push(v);
    }

    const uniqueByKey = new Map<string, { rule: string; count: number; contexts: string[]; sample: string }>();
    for (const v of allViolations) {
      const normalized = v.detail.replace(/\d+(\.\d+)?/g, '#').replace(/#[a-z0-9]+:/gi, '#id:');
      const key = `${v.rule}::${normalized}`;
      const cur = uniqueByKey.get(key);
      if (cur) {
        cur.count++;
        if (cur.contexts.length < 4 && !cur.contexts.includes(v.context)) cur.contexts.push(v.context);
      } else {
        uniqueByKey.set(key, { rule: v.rule, count: 1, contexts: [v.context], sample: v.detail });
      }
    }

    console.log(`\n=== LAYOUT LINT REPORT: ${allViolations.length} total violation(s), ${uniqueByKey.size} unique pattern(s) ===`);
    for (const [rule, list] of Array.from(byRule.entries()).sort((a, b) => b[1].length - a[1].length)) {
      console.log(`  ${rule}: ${list.length}`);
      const rulePatterns = Array.from(uniqueByKey.values())
        .filter((u) => u.rule === rule)
        .sort((a, b) => b.count - a.count);
      for (const pat of rulePatterns.slice(0, 20)) {
        console.log(`    - (${pat.count}x) [${pat.contexts.join(', ')}] ${pat.sample}`);
      }
    }

    fs.mkdirSync(path.resolve('docs/screens/v230'), { recursive: true });
    fs.writeFileSync(
      path.resolve('docs/screens/v230/layout_lint_latest.json'),
      JSON.stringify(
        {
          total: allViolations.length,
          uniqueCount: uniqueByKey.size,
          byRuleCounts: Object.fromEntries(Array.from(byRule.entries()).map(([k, v]) => [k, v.length])),
          uniquePatterns: Array.from(uniqueByKey.values()).sort((a, b) => b.count - a.count),
        },
        null,
        2
      )
    );

    if (allViolations.length > 0) {
      process.exit(1);
    }
  } finally {
    await browser.close();
    srv.server.close();
  }
}

const isMainModule =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.replace(/\\/g, '/').endsWith('stage7/layout_lint.ts');

if (isMainModule) {
  runSuite().catch((err) => {
    console.error('layout_lint crashed:', err);
    process.exit(1);
  });
}
