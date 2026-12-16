/**
 * Pure back-button navigation policy for SpendSense (Android Gesture & 3-button nav).
 *
 * Precedence rule:
 * 1. Close ONLY the topmost visible sheet / dialog / modal / popover first.
 *    Stacked dialogs peel off one by one (top-down DOM order + z-index stacking)
 *    without broadcasting a global Escape that could close underlying sheets.
 * 2. If no visible dialog is open and the user is not on the Home tab, switch to Home.
 * 3. Only when on Home with 0 visible dialogs, signal 'exit'.
 */

export type BackButtonOutcome = 'closed_sheet' | 'switched_to_home' | 'exit';

export const DIALOG_SELECTOR =
  '[role="dialog"], [role="alertdialog"], [aria-modal="true"], [data-ss-modal], [data-ss-popover]';

export const EXPLICIT_CLOSE_SELECTOR =
  'button[aria-label="Close sheet"], button[aria-label="Close"], button[aria-label="Dismiss"], button[aria-label="Close modal"], button[aria-label="Close dialog"], [data-ss-close]';

export const HOME_TAB_ID = 'nav-tab-home';

const CLOSE_LABEL_RE = /^(close(\s+(sheet|modal|dialog))?|dismiss|cancel)$/i;
const CLOSE_TEXT_RE = /^(cancel|close|dismiss)$/i;
const MIN_VISIBLE_OPACITY = 0.05;

export interface ComputedStyleLike {
  display: string;
  visibility: string;
  opacity: string;
  position?: string;
  zIndex?: string;
}

export interface ElementLike {
  nodeType?: number;
  id?: string;
  disabled?: boolean;
  textContent?: string | null;
  parentElement: ElementLike | null;
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
  querySelectorAll(selector: string): ArrayLike<ElementLike>;
  contains?(other: ElementLike): boolean;
  click(): void;
  dispatchEvent?(event: unknown): boolean;
}

export interface DocumentLike {
  documentElement?: ElementLike | null;
  activeElement?: ElementLike | null;
  querySelectorAll(selector: string): ArrayLike<ElementLike>;
  getElementById(id: string): ElementLike | null;
}

export interface BackButtonEnv {
  doc: DocumentLike;
  getComputedStyle: (el: ElementLike) => ComputedStyleLike | null;
  createEscapeEvent?: () => unknown;
}

/**
 * Checks whether an element (and its non-root ancestors) is visibly rendered.
 * Does NOT rely on `offsetParent !== null`, which breaks for `position: fixed` sheets.
 */
export function isDialogElementVisible(
  el: ElementLike | null | undefined,
  env: BackButtonEnv
): boolean {
  if (!el || (el.nodeType !== undefined && el.nodeType !== 1)) {
    return false;
  }

  let cur: ElementLike | null = el;
  const docEl = env.doc.documentElement ?? null;

  while (cur && (cur.nodeType === undefined || cur.nodeType === 1) && cur !== docEl) {
    if (cur.hasAttribute('hidden')) return false;
    if (cur.getAttribute('data-state') === 'closed') return false;

    const ariaHidden = cur.getAttribute('aria-hidden');
    if (ariaHidden === 'true' && (cur === el || (cur.id !== 'root' && cur.id !== 'app'))) {
      return false;
    }

    const style = env.getComputedStyle(cur);
    if (!style) return false;
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.visibility === 'collapse'
    ) {
      return false;
    }

    const opacity = parseFloat(style.opacity || '1');
    if (!Number.isNaN(opacity) && opacity <= MIN_VISIBLE_OPACITY) {
      return false;
    }

    cur = cur.parentElement;
  }

  return true;
}

/**
 * Computes the effective root stacking-context z-index of a dialog element.
 */
export function getStackZIndex(el: ElementLike, env: BackButtonEnv): number {
  let maxZ = 0;
  let cur: ElementLike | null = el;
  const docEl = env.doc.documentElement ?? null;

  while (cur && (cur.nodeType === undefined || cur.nodeType === 1) && cur !== docEl) {
    const style = env.getComputedStyle(cur);
    if (style && style.position !== 'static') {
      const parsed = parseInt(style.zIndex ?? '', 10);
      if (!Number.isNaN(parsed)) {
        maxZ = parsed;
      }
    }
    cur = cur.parentElement;
  }

  return maxZ;
}

/**
 * Finds the topmost visible dialog/sheet/modal by iterating top-down in DOM order
 * while respecting explicit higher z-index stacking contexts.
 */
export function findTopmostVisibleDialog(env: BackButtonEnv): ElementLike | null {
  const dialogs = env.doc.querySelectorAll(DIALOG_SELECTOR);
  let topDialog: ElementLike | null = null;
  let topZ = -Infinity;

  for (let i = dialogs.length - 1; i >= 0; i--) {
    const candidate = dialogs[i];
    if (!isDialogElementVisible(candidate, env)) continue;

    const z = getStackZIndex(candidate, env);
    const containsTop = topDialog !== null && Boolean(candidate.contains?.(topDialog));
    if (topDialog === null || (z > topZ && !containsTop)) {
      topDialog = candidate;
      topZ = z;
    }
  }

  return topDialog;
}

function isInteractiveButton(btn: ElementLike | null | undefined, env: BackButtonEnv): boolean {
  if (!btn) return false;
  if (btn.disabled) return false;
  if (btn.getAttribute('aria-disabled') === 'true') return false;
  return isDialogElementVisible(btn, env);
}

/**
 * Finds the safest close/dismiss/cancel control inside the topmost dialog.
 */
export function findDialogCloseButton(
  dialog: ElementLike,
  env: BackButtonEnv
): ElementLike | null {
  const explicitBtns = dialog.querySelectorAll(EXPLICIT_CLOSE_SELECTOR);
  for (let i = 0; i < explicitBtns.length; i++) {
    if (isInteractiveButton(explicitBtns[i], env)) {
      return explicitBtns[i];
    }
  }

  const allBtns = dialog.querySelectorAll('button, [role="button"]');
  for (let i = 0; i < allBtns.length; i++) {
    const btn = allBtns[i];
    if (!isInteractiveButton(btn, env)) continue;
    const label = (btn.getAttribute('aria-label') || btn.getAttribute('title') || '').trim();
    if (CLOSE_LABEL_RE.test(label)) {
      return btn;
    }
  }

  for (let i = 0; i < allBtns.length; i++) {
    const btn = allBtns[i];
    if (!isInteractiveButton(btn, env)) continue;
    const txt = (btn.textContent || '').trim();
    if (CLOSE_TEXT_RE.test(txt)) {
      return btn;
    }
  }

  return null;
}

function getDefaultBrowserEnv(): BackButtonEnv | null {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return null;
  }
  return {
    doc: document as unknown as DocumentLike,
    getComputedStyle: (el) => window.getComputedStyle(el as unknown as Element) as ComputedStyleLike,
    createEscapeEvent: () =>
      new KeyboardEvent('keydown', {
        key: 'Escape',
        code: 'Escape',
        keyCode: 27,
        which: 27,
        bubbles: true,
        cancelable: true,
      }),
  };
}

/**
 * Executes the SpendSense hardware/gesture back button policy against a DOM environment.
 */
export function executeBackButtonPolicy(customEnv?: BackButtonEnv): BackButtonOutcome {
  const env = customEnv ?? getDefaultBrowserEnv();
  if (!env) return 'exit';

  const topDialog = findTopmostVisibleDialog(env);
  if (topDialog) {
    const closeBtn = findDialogCloseButton(topDialog, env);
    if (closeBtn) {
      closeBtn.click();
    } else if (topDialog.dispatchEvent) {
      const active = env.doc.activeElement;
      const target =
        active && topDialog.contains?.(active) ? active : topDialog;
      const ev = env.createEscapeEvent
        ? env.createEscapeEvent()
        : { type: 'keydown', key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true };
      target.dispatchEvent?.(ev);
    }
    return 'closed_sheet';
  }

  const homeTab = env.doc.getElementById(HOME_TAB_ID);
  if (homeTab && homeTab.getAttribute('aria-selected') !== 'true') {
    homeTab.click();
    return 'switched_to_home';
  }

  return 'exit';
}
