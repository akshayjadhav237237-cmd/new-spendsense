/**
 * Unit tests for SpendSense Theme Parity Sweep (Stage 1 Suspect 14):
 * - Legacy theme storage/value deterministic mapping ('light' | 'dark' | 'system')
 * - Light vs Dark CSS variable key parity & token validity
 * - Runtime DOM sync (<html data-theme data-mode class>, CSS color-scheme property, meta tags)
 * - Custom events ('theme:change' and 'spendsense:theme-changed') & loop guard
 */

import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  APPEARANCE_STORAGE_KEY,
  LEGACY_THEME_KEYS,
  applyThemeTokens,
  computeThemeTokens,
  loadStoredAppearance,
  mapLegacyAppearance,
  resolveMode,
} from '../index';
import {
  THEME_CHANGED_EVENT,
  THEME_CHANGE_EVENT,
  ThemeProvider,
  extractThemeEventMode,
} from '../ThemeProvider';
import { useTheme } from '../useTheme';
import type { ThemeState } from '../types';

function createMockStyle() {
  const props = new Map<string, string>();
  const styleObj: Record<string, any> = {
    colorScheme: '',
    setProperty(name: string, value: string) {
      props.set(name, value);
      if (name === 'color-scheme') {
        styleObj.colorScheme = value;
      }
    },
    getPropertyValue(name: string) {
      return props.get(name) ?? '';
    },
    _props: props,
  };
  return styleObj;
}

function createMockElement() {
  const attrs = new Map<string, string>();
  const classes = new Set<string>();
  const style = createMockStyle();

  return {
    style,
    attrs,
    classes,
    setAttribute(name: string, value: string) {
      attrs.set(name, value);
    },
    getAttribute(name: string) {
      return attrs.get(name) ?? null;
    },
    classList: {
      add(...names: string[]) {
        for (const n of names) classes.add(n);
      },
      remove(...names: string[]) {
        for (const n of names) classes.delete(n);
      },
      contains(name: string) {
        return classes.has(name);
      },
    },
  };
}

function createMockDom(systemDark = false) {
  const storage = new Map<string, string>();
  const eventTarget = new EventTarget();
  const rootEl = createMockElement();
  const headElements: ReturnType<typeof createMockElement>[] = [];

  const mockWindow: any = {
    localStorage: {
      getItem(k: string) {
        return storage.has(k) ? storage.get(k)! : null;
      },
      setItem(k: string, v: string) {
        storage.set(k, String(v));
      },
      removeItem(k: string) {
        storage.delete(k);
      },
      clear() {
        storage.clear();
      },
    },
    matchMedia(query: string) {
      const isDarkQuery = query.includes('prefers-color-scheme: dark');
      return {
        matches: isDarkQuery ? systemDark : false,
        media: query,
        addEventListener() {},
        removeEventListener() {},
      };
    },
    addEventListener: eventTarget.addEventListener.bind(eventTarget),
    removeEventListener: eventTarget.removeEventListener.bind(eventTarget),
    dispatchEvent: eventTarget.dispatchEvent.bind(eventTarget),
  };

  const mockDocument: any = {
    documentElement: rootEl,
    head: {
      appendChild(el: ReturnType<typeof createMockElement>) {
        headElements.push(el);
        return el;
      },
    },
    createElement() {
      return createMockElement();
    },
    querySelector(selector: string) {
      const match = selector.match(/^meta\[name="(.+)"\]$/);
      if (!match) return null;
      const targetName = match[1];
      return headElements.find((el) => el.getAttribute('name') === targetName) ?? null;
    },
  };

  return { storage, rootEl, headElements, mockWindow, mockDocument };
}

function runTests() {
  console.log('--- Running Theme Parity Sweep Tests ---');
  let passed = 0;

  function test(name: string, fn: () => void) {
    fn();
    console.log(`✓ ${name}`);
    passed++;
  }

  // 1. Legacy string & object mapping determinism
  test('mapLegacyAppearance maps legacy dark/amoled/light/system variants deterministically', () => {
    assert.equal(mapLegacyAppearance('light'), 'light');
    assert.equal(mapLegacyAppearance('dark'), 'dark');
    assert.equal(mapLegacyAppearance('system'), 'system');
    assert.equal(mapLegacyAppearance('amoled'), 'dark');
    assert.equal(mapLegacyAppearance('obsidian'), 'dark');
    assert.equal(mapLegacyAppearance('midnight'), 'dark');
    assert.equal(mapLegacyAppearance('frost'), 'light');

    assert.equal(
      mapLegacyAppearance('{"surface":"glass","palette":"indigo","mode":"amoled"}'),
      'dark'
    );
    assert.equal(
      mapLegacyAppearance('{"surface":"minimal","palette":"ocean","mode":"light"}'),
      'light'
    );
    assert.equal(
      mapLegacyAppearance('{"surface":"glass","palette":"graphite","mode":"system"}'),
      'system'
    );
    assert.equal(
      mapLegacyAppearance({ surface: 'hybrid', palette: 'sunset', activePreset: 'obsidian-glass' }),
      'dark'
    );
    assert.equal(
      mapLegacyAppearance({ surface: 'glass', palette: 'indigo', activePreset: null }),
      'light'
    );
    assert.equal(mapLegacyAppearance('corrupt-non-json'), null);
  });

  // 2. Storage migration across legacy keys
  test('loadStoredAppearance migrates legacy storage keys into spendsense_appearance', () => {
    const prevWindow = (globalThis as any).window;
    const prevLocalStorage = (globalThis as any).localStorage;
    const { mockWindow } = createMockDom();
    (globalThis as any).window = mockWindow;
    (globalThis as any).localStorage = mockWindow.localStorage;

    try {
      assert.ok(LEGACY_THEME_KEYS.includes('spendsense_theme_v2'));
      assert.ok(LEGACY_THEME_KEYS.includes('spendsense_theme_state'));
      assert.ok(LEGACY_THEME_KEYS.includes('spendsense_theme'));

      // Legacy v2 AMOLED object migrates -> 'dark'
      mockWindow.localStorage.clear();
      mockWindow.localStorage.setItem(
        'spendsense_theme_v2',
        JSON.stringify({ surface: 'glass', blend: 70, palette: 'indigo', mode: 'amoled' })
      );
      assert.equal(loadStoredAppearance(), 'dark');
      assert.equal(mockWindow.localStorage.getItem(APPEARANCE_STORAGE_KEY), 'dark');

      // Legacy spendsense_theme string migrates -> 'light'
      mockWindow.localStorage.clear();
      mockWindow.localStorage.setItem('spendsense_theme', 'light');
      assert.equal(loadStoredAppearance(), 'light');
      assert.equal(mockWindow.localStorage.getItem(APPEARANCE_STORAGE_KEY), 'light');

      // Direct legacy 'amoled' in canonical key migrates -> 'dark'
      mockWindow.localStorage.clear();
      mockWindow.localStorage.setItem(APPEARANCE_STORAGE_KEY, 'amoled');
      assert.equal(loadStoredAppearance(), 'dark');
      assert.equal(mockWindow.localStorage.getItem(APPEARANCE_STORAGE_KEY), 'dark');

      // Corrupt canonical key falls back to null (system default)
      mockWindow.localStorage.clear();
      mockWindow.localStorage.setItem(APPEARANCE_STORAGE_KEY, 'not-json');
      assert.equal(loadStoredAppearance(), null);
    } finally {
      (globalThis as any).window = prevWindow;
      (globalThis as any).localStorage = prevLocalStorage;
    }
  });

  // 3. Light vs Dark CSS variable key parity & value distinction
  test('computeThemeTokens maintains 100% key parity between Light and Dark modes', () => {
    const lightTokens = computeThemeTokens({
      mode: 'light',
      resolvedMode: 'light',
      reducedMotion: false,
      reducedTransparency: false,
    });
    const darkTokens = computeThemeTokens({
      mode: 'dark',
      resolvedMode: 'dark',
      reducedMotion: false,
      reducedTransparency: false,
    });
    const lightReducedTokens = computeThemeTokens({
      mode: 'light',
      resolvedMode: 'light',
      reducedMotion: true,
      reducedTransparency: true,
    });
    const darkReducedTokens = computeThemeTokens({
      mode: 'dark',
      resolvedMode: 'dark',
      reducedMotion: true,
      reducedTransparency: true,
    });

    const lightKeys = Object.keys(lightTokens).sort();
    const darkKeys = Object.keys(darkTokens).sort();
    assert.deepEqual(lightKeys, darkKeys);
    assert.deepEqual(Object.keys(lightReducedTokens).sort(), lightKeys);
    assert.deepEqual(Object.keys(darkReducedTokens).sort(), darkKeys);

    // Essential tokens used by ErrorBoundary & DatabaseIntegrityModal exist in both modes
    const requiredTokens = [
      '--bg-base',
      '--bg-surface',
      '--bg-surface-elevated',
      '--text-primary',
      '--text-secondary',
      '--text-muted',
      '--border-subtle',
      '--border-highlight',
      '--background',
      '--foreground',
      '--card',
      '--muted-foreground',
      '--border',
    ];
    for (const token of requiredTokens) {
      assert.ok(lightTokens[token], `Missing ${token} in light tokens`);
      assert.ok(darkTokens[token], `Missing ${token} in dark tokens`);
    }

    assert.notEqual(lightTokens['--bg-base'], darkTokens['--bg-base']);
    assert.notEqual(lightTokens['--text-primary'], darkTokens['--text-primary']);
    assert.notEqual(lightTokens['--bg-surface-elevated'], darkTokens['--bg-surface-elevated']);
  });

  // 4. resolveMode handles system + legacy amoled
  test('resolveMode resolves light, dark, system, and legacy amoled deterministically', () => {
    assert.equal(resolveMode('light', 'dark'), 'light');
    assert.equal(resolveMode('dark', 'light'), 'dark');
    assert.equal(resolveMode('system', 'dark'), 'dark');
    assert.equal(resolveMode('system', 'light'), 'light');
    assert.equal(resolveMode('amoled' as any, 'light'), 'dark');
  });

  // 5. applyThemeTokens updates <html data-theme data-mode class>, CSS color-scheme, and meta tags
  test('applyThemeTokens syncs attributes, Tailwind classes, CSS color-scheme, and meta tags on toggle', () => {
    const prevDocument = (globalThis as any).document;
    const { rootEl, headElements, mockDocument } = createMockDom();
    (globalThis as any).document = mockDocument;

    try {
      // Simulate stale legacy class before switch
      rootEl.classList.add('amoled');

      const darkState: ThemeState = {
        mode: 'dark',
        resolvedMode: 'dark',
        reducedMotion: false,
        reducedTransparency: false,
      };
      applyThemeTokens(darkState, rootEl as any);

      assert.equal(rootEl.getAttribute('data-theme'), 'dark');
      assert.equal(rootEl.getAttribute('data-mode'), 'dark');
      assert.equal(rootEl.getAttribute('data-surface'), 'glass');
      assert.equal(rootEl.classList.contains('dark'), true);
      assert.equal(rootEl.classList.contains('light'), false);
      assert.equal(rootEl.classList.contains('amoled'), false);
      assert.equal(rootEl.style.colorScheme, 'dark');
      assert.equal(rootEl.style.getPropertyValue('color-scheme'), 'dark');
      assert.equal(rootEl.style.getPropertyValue('--bg-base'), '#0B0B0D');

      const colorSchemeMetaDark = headElements.find((e) => e.getAttribute('name') === 'color-scheme');
      const themeColorMetaDark = headElements.find((e) => e.getAttribute('name') === 'theme-color');
      assert.equal(colorSchemeMetaDark?.getAttribute('content'), 'dark');
      assert.equal(themeColorMetaDark?.getAttribute('content'), '#0B0B0D');

      // Switch to Light and confirm full cleanup + parity
      const lightState: ThemeState = {
        mode: 'light',
        resolvedMode: 'light',
        reducedMotion: true,
        reducedTransparency: false,
      };
      applyThemeTokens(lightState, rootEl as any);

      assert.equal(rootEl.getAttribute('data-theme'), 'light');
      assert.equal(rootEl.getAttribute('data-mode'), 'light');
      assert.equal(rootEl.getAttribute('data-reduced-motion'), 'true');
      assert.equal(rootEl.classList.contains('light'), true);
      assert.equal(rootEl.classList.contains('dark'), false);
      assert.equal(rootEl.style.colorScheme, 'light');
      assert.equal(rootEl.style.getPropertyValue('color-scheme'), 'light');
      assert.equal(rootEl.style.getPropertyValue('--bg-base'), '#F5F5F7');

      assert.equal(colorSchemeMetaDark?.getAttribute('content'), 'light');
      assert.equal(themeColorMetaDark?.getAttribute('content'), '#F5F5F7');
    } finally {
      (globalThis as any).document = prevDocument;
    }
  });

  // 6. ThemeProvider initial hydration + custom events helper
  test('ThemeProvider hydrates root DOM synchronously and parses both custom events without looping', () => {
    const prevWindow = (globalThis as any).window;
    const prevDocument = (globalThis as any).document;
    const prevLocalStorage = (globalThis as any).localStorage;
    const { rootEl, mockWindow, mockDocument } = createMockDom(false);
    (globalThis as any).window = mockWindow;
    (globalThis as any).document = mockDocument;
    (globalThis as any).localStorage = mockWindow.localStorage;

    try {
      mockWindow.localStorage.setItem('spendsense_theme_v2', JSON.stringify({ mode: 'amoled' }));

      let observedMode = '';
      const Consumer: React.FC = () => {
        const { resolvedTheme } = useTheme();
        observedMode = resolvedTheme;
        return React.createElement('span', null, resolvedTheme);
      };

      const html = renderToStaticMarkup(
        React.createElement(ThemeProvider, null, React.createElement(Consumer))
      );

      assert.equal(html, '<span>dark</span>');
      assert.equal(observedMode, 'dark');
      assert.equal(rootEl.getAttribute('data-theme'), 'dark');
      assert.equal(rootEl.getAttribute('data-mode'), 'dark');
      assert.equal(rootEl.style.colorScheme, 'dark');

      // Custom event parsing for both 'theme:change' and 'spendsense:theme-changed'
      assert.equal(THEME_CHANGE_EVENT, 'theme:change');
      assert.equal(THEME_CHANGED_EVENT, 'spendsense:theme-changed');
      assert.equal(
        extractThemeEventMode(new CustomEvent(THEME_CHANGE_EVENT, { detail: { mode: 'light' } })),
        'light'
      );
      assert.equal(
        extractThemeEventMode(
          new CustomEvent(THEME_CHANGED_EVENT, { detail: { mode: 'amoled' } })
        ),
        'dark'
      );
      // Provider-originated event must be ignored to prevent self-looping
      assert.equal(
        extractThemeEventMode(
          new CustomEvent(THEME_CHANGED_EVENT, {
            detail: { mode: 'light', source: 'spendsense-theme-provider' },
          })
        ),
        null
      );
    } finally {
      (globalThis as any).window = prevWindow;
      (globalThis as any).document = prevDocument;
      (globalThis as any).localStorage = prevLocalStorage;
    }
  });

  console.log(`\nTheme Parity Sweep Results: ${passed} passed, 0 failed.`);
}

runTests();
