import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  executeBackButtonPolicy,
  findTopmostVisibleDialog,
  isDialogElementVisible,
  BackButtonEnv,
  ComputedStyleLike,
  DocumentLike,
  ElementLike,
} from '../backButtonPolicy';

class MockElement implements ElementLike {
  nodeType = 1;
  id = '';
  disabled = false;
  textContent: string | null = null;
  parentElement: MockElement | null = null;
  children: MockElement[] = [];
  attrs: Record<string, string> = {};
  style: ComputedStyleLike = {
    display: 'flex',
    visibility: 'visible',
    opacity: '1',
    position: 'static',
    zIndex: 'auto',
  };
  clickCount = 0;
  dispatchedEvents: unknown[] = [];

  constructor(opts?: {
    id?: string;
    attrs?: Record<string, string>;
    style?: Partial<ComputedStyleLike>;
    textContent?: string | null;
    disabled?: boolean;
  }) {
    if (opts?.id) this.id = opts.id;
    if (opts?.attrs) this.attrs = { ...opts.attrs };
    if (opts?.style) this.style = { ...this.style, ...opts.style };
    if (opts?.textContent !== undefined) this.textContent = opts.textContent;
    if (opts?.disabled !== undefined) this.disabled = opts.disabled;
  }

  appendChild(child: MockElement): MockElement {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  removeChild(child: MockElement): void {
    const idx = this.children.indexOf(child);
    if (idx !== -1) {
      this.children.splice(idx, 1);
      child.parentElement = null;
    }
  }

  getAttribute(name: string): string | null {
    return Object.prototype.hasOwnProperty.call(this.attrs, name)
      ? this.attrs[name]
      : null;
  }

  setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
  }

  hasAttribute(name: string): boolean {
    return Object.prototype.hasOwnProperty.call(this.attrs, name);
  }

  contains(other: ElementLike): boolean {
    let cur: ElementLike | null = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  click(): void {
    this.clickCount += 1;
  }

  dispatchEvent(event: unknown): boolean {
    this.dispatchedEvents.push(event);
    return true;
  }

  querySelectorAll(selector: string): ElementLike[] {
    const matchers = selector.split(',').map((s) => s.trim()).filter(Boolean);
    const results: MockElement[] = [];

    const visit = (node: MockElement) => {
      for (const child of node.children) {
        if (matchesAnySelector(child, matchers)) {
          results.push(child);
        }
        visit(child);
      }
    };

    visit(this);
    return results;
  }
}

function matchesSingleSelector(el: MockElement, sel: string): boolean {
  if (sel === 'button, [role="button"]') {
    return el.attrs.tag === 'button' || el.attrs.role === 'button';
  }
  if (sel === 'button') {
    return el.attrs.tag === 'button';
  }

  // Handle patterns like button[aria-label="Close sheet"] or [role="dialog"]
  let rest = sel;
  if (rest.startsWith('button[')) {
    if (el.attrs.tag !== 'button') return false;
    rest = rest.slice('button'.length);
  }

  const attrMatch = rest.match(/^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/);
  if (attrMatch) {
    const [, attrName, expected] = attrMatch;
    if (!el.hasAttribute(attrName)) return false;
    return expected === undefined ? true : el.getAttribute(attrName) === expected;
  }

  return false;
}

function matchesAnySelector(el: MockElement, selectors: string[]): boolean {
  return selectors.some((s) => matchesSingleSelector(el, s));
}

function createMockEnv(): {
  root: MockElement;
  docEl: MockElement;
  body: MockElement;
  doc: DocumentLike;
  env: BackButtonEnv;
  setActiveTab: (tab: 'home' | 'expenses' | 'lend' | 'summary' | 'chat') => void;
  homeTab: MockElement;
} {
  const docEl = new MockElement({ attrs: { tag: 'html' } });
  const body = docEl.appendChild(new MockElement({ attrs: { tag: 'body' } }));
  const root = body.appendChild(new MockElement({ id: 'root', attrs: { tag: 'div' } }));

  const homeTab = root.appendChild(
    new MockElement({
      id: 'nav-tab-home',
      attrs: { tag: 'button', role: 'tab', 'aria-selected': 'true' },
    })
  );

  const doc: DocumentLike = {
    documentElement: docEl,
    activeElement: null,
    querySelectorAll: (selector: string) => docEl.querySelectorAll(selector),
    getElementById: (id: string) => {
      const queue: MockElement[] = [docEl];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        if (cur.id === id) return cur;
        queue.push(...cur.children);
      }
      return null;
    },
  };

  const env: BackButtonEnv = {
    doc,
    getComputedStyle: (el) => (el as MockElement).style,
    createEscapeEvent: () => ({ type: 'keydown', key: 'Escape', code: 'Escape' }),
  };

  return {
    root,
    docEl,
    body,
    doc,
    env,
    homeTab,
    setActiveTab: (tab) => {
      homeTab.setAttribute('aria-selected', tab === 'home' ? 'true' : 'false');
    },
  };
}

function makeSheet(opts: {
  id: string;
  role?: string;
  closeAriaLabel?: string | null;
  buttonText?: string;
  zIndex?: string;
  opacity?: string;
  display?: string;
  visibility?: string;
  ariaHidden?: string;
  extraAttrs?: Record<string, string>;
}): { sheet: MockElement; closeBtn: MockElement | null } {
  const attrs: Record<string, string> = {
    tag: 'div',
    ...(opts.role ? { role: opts.role } : {}),
    ...(opts.ariaHidden ? { 'aria-hidden': opts.ariaHidden } : {}),
    ...opts.extraAttrs,
  };
  const sheet = new MockElement({
    id: opts.id,
    attrs,
    style: {
      position: 'fixed',
      display: opts.display ?? 'flex',
      visibility: opts.visibility ?? 'visible',
      opacity: opts.opacity ?? '1',
      zIndex: opts.zIndex ?? '50',
    },
  });

  let closeBtn: MockElement | null = null;
  if (opts.closeAriaLabel !== null) {
    closeBtn = sheet.appendChild(
      new MockElement({
        attrs: {
          tag: 'button',
          ...(opts.closeAriaLabel ? { 'aria-label': opts.closeAriaLabel } : {}),
        },
        textContent: opts.buttonText ?? '',
      })
    );
  }

  return { sheet, closeBtn };
}

function runTest(name: string, fn: () => void): void {
  fn();
  console.log(`PASS: ${name}`);
}

runTest('stacked sheets peel off topmost first (ExpenseFormSheet -> VoiceEntryModal)', () => {
  const { body, env, homeTab, setActiveTab } = createMockEnv();
  setActiveTab('expenses');

  const expense = makeSheet({
    id: 'expense-form-sheet',
    role: 'dialog',
    closeAriaLabel: 'Close sheet',
    zIndex: '50',
  });
  const voice = makeSheet({
    id: 'voice-entry-modal',
    role: 'dialog',
    closeAriaLabel: 'Close',
    zIndex: '50',
  });

  body.appendChild(expense.sheet);
  body.appendChild(voice.sheet);

  // 1st Back: closes ONLY topmost (VoiceEntryModal), NOT ExpenseFormSheet
  const res1 = executeBackButtonPolicy(env);
  assert.equal(res1, 'closed_sheet');
  assert.equal(voice.closeBtn!.clickCount, 1);
  assert.equal(expense.closeBtn!.clickCount, 0);
  assert.equal(voice.sheet.dispatchedEvents.length, 0);
  assert.equal(expense.sheet.dispatchedEvents.length, 0);
  assert.equal(homeTab.clickCount, 0);

  // Simulate VoiceEntryModal exiting (AnimatePresence opacity: 0 still in DOM)
  voice.sheet.style.opacity = '0';

  // 2nd Back: skips exiting opacity: 0 VoiceEntryModal and closes ExpenseFormSheet
  const res2 = executeBackButtonPolicy(env);
  assert.equal(res2, 'closed_sheet');
  assert.equal(expense.closeBtn!.clickCount, 1);
  assert.equal(voice.closeBtn!.clickCount, 1);

  // Simulate ExpenseFormSheet unmounted
  body.removeChild(expense.sheet);
  body.removeChild(voice.sheet);

  // 3rd Back: on Expenses tab with 0 visible sheets -> switches to Home
  const res3 = executeBackButtonPolicy(env);
  assert.equal(res3, 'switched_to_home');
  assert.equal(homeTab.clickCount, 1);

  setActiveTab('home');

  // 4th Back: on Home tab with 0 visible sheets -> exits
  const res4 = executeBackButtonPolicy(env);
  assert.equal(res4, 'exit');
  assert.equal(homeTab.clickCount, 1);
});

runTest('stacked Settings -> SmsInboxSheet using data-ss-modal fallback', () => {
  const { body, env, setActiveTab } = createMockEnv();
  setActiveTab('home');

  const settings = makeSheet({
    id: 'settings-sheet',
    role: 'dialog',
    closeAriaLabel: 'Close sheet',
  });
  const smsInbox = makeSheet({
    id: 'sms-inbox-sheet',
    extraAttrs: { 'data-ss-modal': 'true' },
    closeAriaLabel: 'Dismiss',
  });

  body.appendChild(settings.sheet);
  body.appendChild(smsInbox.sheet);

  assert.equal(executeBackButtonPolicy(env), 'closed_sheet');
  assert.equal(smsInbox.closeBtn!.clickCount, 1);
  assert.equal(settings.closeBtn!.clickCount, 0);

  body.removeChild(smsInbox.sheet);

  assert.equal(executeBackButtonPolicy(env), 'closed_sheet');
  assert.equal(settings.closeBtn!.clickCount, 1);

  body.removeChild(settings.sheet);
  assert.equal(executeBackButtonPolicy(env), 'exit');
});

runTest('ignores invisible exiting dialogs (opacity 0, ancestor opacity 0, visibility hidden, display none, aria-hidden)', () => {
  const { body, env, homeTab, setActiveTab } = createMockEnv();
  setActiveTab('lend');

  // 1. Direct opacity: 0 (Framer Motion AnimatePresence exit)
  const exitingOpacityZero = makeSheet({
    id: 'exiting-op0',
    role: 'dialog',
    closeAriaLabel: 'Close sheet',
    opacity: '0',
  });
  // 2. Direct opacity <= 0.05
  const exitingNearZero = makeSheet({
    id: 'exiting-op003',
    role: 'dialog',
    closeAriaLabel: 'Close sheet',
    opacity: '0.03',
  });
  // 3. Ancestor motion.div with opacity: 0 wrapping an opacity: 1 dialog
  const ancestorWrapper = new MockElement({
    id: 'motion-wrapper',
    style: { display: 'flex', opacity: '0', position: 'fixed', zIndex: '50' },
  });
  const wrappedChild = makeSheet({
    id: 'wrapped-dialog',
    role: 'dialog',
    closeAriaLabel: 'Close sheet',
    opacity: '1',
  });
  ancestorWrapper.appendChild(wrappedChild.sheet);

  // 4. AlertDialog backdrop with display: flex and visibility: hidden
  const hiddenVis = makeSheet({
    id: 'hidden-vis',
    role: 'alertdialog',
    closeAriaLabel: 'Close',
    display: 'flex',
    visibility: 'hidden',
  });

  // 5. display: none dialog
  const hiddenDisplay = makeSheet({
    id: 'hidden-disp',
    role: 'dialog',
    closeAriaLabel: 'Close',
    display: 'none',
  });

  // 6. aria-hidden="true" dialog
  const ariaHiddenDialog = makeSheet({
    id: 'aria-hidden-dialog',
    role: 'dialog',
    closeAriaLabel: 'Close',
    ariaHidden: 'true',
  });

  body.appendChild(exitingOpacityZero.sheet);
  body.appendChild(exitingNearZero.sheet);
  body.appendChild(ancestorWrapper);
  body.appendChild(hiddenVis.sheet);
  body.appendChild(hiddenDisplay.sheet);
  body.appendChild(ariaHiddenDialog.sheet);

  assert.equal(isDialogElementVisible(wrappedChild.sheet, env), false);
  assert.equal(findTopmostVisibleDialog(env), null);

  // Non-Home tab with only invisible dialogs -> switches to Home
  assert.equal(executeBackButtonPolicy(env), 'switched_to_home');
  assert.equal(homeTab.clickCount, 1);

  // Home tab with only invisible dialogs -> exits
  setActiveTab('home');
  assert.equal(executeBackButtonPolicy(env), 'exit');
});

runTest('respects higher z-index stacking order even if mounted earlier in DOM', () => {
  const { body, env } = createMockEnv();

  const highAlert = makeSheet({
    id: 'high-z-alert',
    role: 'alertdialog',
    closeAriaLabel: 'Close',
    zIndex: '70',
  });
  const lowerSheet = makeSheet({
    id: 'lower-z-sheet',
    role: 'dialog',
    closeAriaLabel: 'Close sheet',
    zIndex: '50',
  });

  body.appendChild(highAlert.sheet);
  body.appendChild(lowerSheet.sheet);

  assert.equal(executeBackButtonPolicy(env), 'closed_sheet');
  assert.equal(highAlert.closeBtn!.clickCount, 1);
  assert.equal(lowerSheet.closeBtn!.clickCount, 0);
});

runTest('nested dialog inside parent dialog closes inner child first', () => {
  const { body, env } = createMockEnv();

  const outer = makeSheet({
    id: 'outer-modal',
    role: 'dialog',
    closeAriaLabel: 'Close sheet',
    zIndex: '60',
  });
  const inner = makeSheet({
    id: 'inner-confirm',
    role: 'alertdialog',
    closeAriaLabel: 'Dismiss',
    zIndex: '50',
  });

  outer.sheet.appendChild(inner.sheet);
  body.appendChild(outer.sheet);

  assert.equal(executeBackButtonPolicy(env), 'closed_sheet');
  assert.equal(inner.closeBtn!.clickCount, 1);
  assert.equal(outer.closeBtn!.clickCount, 0);
});

runTest('ConfirmDialog picks Cancel button over Delete, and skips hidden/disabled buttons', () => {
  const { body, env } = createMockEnv();

  const confirmDialog = new MockElement({
    id: 'confirm-dialog',
    attrs: { tag: 'div', role: 'alertdialog' },
    style: { position: 'fixed', display: 'flex', opacity: '1', zIndex: '60' },
  });
  const disabledClose = confirmDialog.appendChild(
    new MockElement({
      attrs: { tag: 'button', 'aria-label': 'Close' },
      disabled: true,
    })
  );
  const deleteBtn = confirmDialog.appendChild(
    new MockElement({
      attrs: { tag: 'button' },
      textContent: 'Delete',
    })
  );
  const cancelBtn = confirmDialog.appendChild(
    new MockElement({
      attrs: { tag: 'button' },
      textContent: 'Cancel',
    })
  );

  body.appendChild(confirmDialog);

  assert.equal(executeBackButtonPolicy(env), 'closed_sheet');
  assert.equal(disabledClose.clickCount, 0);
  assert.equal(deleteBtn.clickCount, 0);
  assert.equal(cancelBtn.clickCount, 1);
});

runTest('modal without close button falls back to Escape on topmost dialog only', () => {
  const { body, env, doc } = createMockEnv();

  const bottom = makeSheet({
    id: 'bottom-sheet',
    role: 'dialog',
    closeAriaLabel: 'Close sheet',
  });
  const topNoBtn = makeSheet({
    id: 'top-no-btn',
    role: 'dialog',
    closeAriaLabel: null,
  });
  const focusedInput = topNoBtn.sheet.appendChild(
    new MockElement({ attrs: { tag: 'input' } })
  );

  body.appendChild(bottom.sheet);
  body.appendChild(topNoBtn.sheet);
  doc.activeElement = focusedInput;

  assert.equal(executeBackButtonPolicy(env), 'closed_sheet');
  assert.equal(bottom.closeBtn!.clickCount, 0);
  assert.equal(bottom.sheet.dispatchedEvents.length, 0);
  assert.equal(focusedInput.dispatchedEvents.length, 1);
});

runTest('non-Home tab switches to Home; Home tab returns exit', () => {
  const { env, homeTab, setActiveTab } = createMockEnv();

  setActiveTab('summary');
  assert.equal(executeBackButtonPolicy(env), 'switched_to_home');
  assert.equal(homeTab.clickCount, 1);

  setActiveTab('chat');
  assert.equal(executeBackButtonPolicy(env), 'switched_to_home');
  assert.equal(homeTab.clickCount, 2);

  setActiveTab('home');
  assert.equal(executeBackButtonPolicy(env), 'exit');
  assert.equal(homeTab.clickCount, 2);
});

runTest('MainActivity.java setupHardwareBackButton maintains top-down, visibility, and exit invariants', () => {
  const mainActivityPath = path.resolve(
    process.cwd(),
    'android/app/src/main/java/com/spendsense/app/MainActivity.java'
  );
  const src = fs.readFileSync(mainActivityPath, 'utf8');
  const start = src.indexOf('private void setupHardwareBackButton()');
  const end = src.indexOf('private void setupNativeCrashHandler()');
  assert.ok(start !== -1 && end !== -1 && end > start, 'Expected setupHardwareBackButton method');

  const block = src.slice(start, end);
  assert.ok(block.includes('new OnBackPressedCallback(true)'), 'Uses OnBackPressedCallback(true)');
  assert.ok(block.includes('for (var i = dialogs.length - 1; i >= 0; i--)'), 'Iterates dialogs top-down');
  assert.ok(!block.includes('offsetParent !== null'), 'Must not rely on offsetParent for fixed sheets');
  assert.ok(block.includes("st.display === 'none'"), 'Checks display none');
  assert.ok(block.includes("st.visibility === 'hidden'"), 'Checks visibility hidden');
  assert.ok(block.includes("parseFloat(st.opacity || '1')"), 'Checks opacity threshold');
  assert.ok(block.includes("aria-hidden"), 'Checks aria-hidden');
  assert.ok(!block.includes('window.dispatchEvent(new KeyboardEvent'), 'Must not broadcast global window Escape');
  assert.ok(block.includes('finish();'), 'Exits cleanly with finish() from Home');
});

runTest('Portaled ConfirmDialog (z=80) closes BEFORE portaled BottomSheet (z=70) even if DOM order varies', () => {
  const { body, env } = createMockEnv();

  const confirmDialog = makeSheet({
    id: 'confirm-portal',
    role: 'alertdialog',
    closeAriaLabel: null,
    zIndex: '80',
  });
  const confirmCancel = confirmDialog.sheet.appendChild(
    new MockElement({ attrs: { tag: 'button' }, textContent: 'Cancel' })
  );
  const bottomSheet = makeSheet({
    id: 'bottom-sheet-portal',
    role: 'dialog',
    closeAriaLabel: 'Close sheet',
    zIndex: '70',
  });

  // Append ConfirmDialog before BottomSheet in DOM; zIndex=80 must still win first
  body.appendChild(confirmDialog.sheet);
  body.appendChild(bottomSheet.sheet);

  assert.equal(executeBackButtonPolicy(env), 'closed_sheet');
  assert.equal(confirmCancel.clickCount, 1);
  assert.equal(bottomSheet.closeBtn!.clickCount, 0);

  // Removing closed ConfirmDialog lets second back press close the BottomSheet
  confirmDialog.sheet.style.display = 'none';
  assert.equal(executeBackButtonPolicy(env), 'closed_sheet');
  assert.equal(bottomSheet.closeBtn!.clickCount, 1);
});

console.log('All backButtonPolicy tests passed!');
