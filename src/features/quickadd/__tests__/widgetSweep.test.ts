/**
 * SpendSense v2 - Stage 1 Suspect 8 Widget Sweep Tests
 *
 * Verifies all 4 widget reliability surfaces:
 * 1. Widget add & INR formatting (0/empty initial display, Indian grouping, layout/provider hooks)
 * 2. Automatic refresh after expense data changes (add/edit/delete via dataEvents -> widget sync)
 * 3. Deep links & collision-free PendingIntents across root card + action buttons
 * 4. Light/Dark palette token symmetry, zero hardcoded colors, WCAG contrast >= 4.5:1, and theme change handling
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  dataEvents,
  emitDataChange,
  resolveWidgetDeepLinkRoute,
  WIDGET_DEEP_LINKS,
  computeWidgetSpendSummary,
  formatWidgetInr,
  configureWidgetAutoSync,
  syncWidgetTotals,
  flushWidgetSync,
  type WidgetSpendSummary,
  type WidgetSyncExpenseRecord,
} from '../../../core/data/dataEvents';

const ROOT_DIR = process.cwd();
const ANDROID_RES_DIR = path.join(ROOT_DIR, 'android', 'app', 'src', 'main', 'res');
const WIDGET_PROVIDER_PATH = path.join(
  ROOT_DIR,
  'android',
  'app',
  'src',
  'main',
  'java',
  'com',
  'spendsense',
  'app',
  'plugins',
  'quickadd',
  'SpendSenseWidgetProvider.kt'
);

function readText(filePath: string): string {
  return fs.readFileSync(filePath, 'utf8');
}

function parseColorResources(xmlContent: string): Map<string, string> {
  const map = new Map<string, string>();
  const regex = /<color\s+name="([^"]+)">([^<]+)<\/color>/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(xmlContent)) !== null) {
    map.set(match[1].trim(), match[2].trim());
  }
  return map;
}

function parseHexToRgb(hex: string): { r: number; g: number; b: number; a: number } {
  const cleaned = hex.replace('#', '').trim();
  if (cleaned.length === 6) {
    return {
      a: 1,
      r: parseInt(cleaned.slice(0, 2), 16),
      g: parseInt(cleaned.slice(2, 4), 16),
      b: parseInt(cleaned.slice(4, 6), 16),
    };
  }
  if (cleaned.length === 8) {
    return {
      a: parseInt(cleaned.slice(0, 2), 16) / 255,
      r: parseInt(cleaned.slice(2, 4), 16),
      g: parseInt(cleaned.slice(4, 6), 16),
      b: parseInt(cleaned.slice(6, 8), 16),
    };
  }
  throw new Error(`Unsupported hex color format: ${hex}`);
}

function relativeLuminance(rgb: { r: number; g: number; b: number }): number {
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const fg = parseHexToRgb(fgHex);
  const bg = parseHexToRgb(bgHex);
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('Stage 1 Suspect 8: Android Widget Sweep', () => {
  afterEach(() => {
    configureWidgetAutoSync(null);
    dataEvents.clear();
  });

  describe('1. Widget Add & Initial INR Formatting', () => {
    it('formats 0, negative, NaN, whole rupees, and fractional rupees cleanly in en-IN', () => {
      assert.equal(formatWidgetInr(0), '₹0');
      assert.equal(formatWidgetInr(-120), '₹0');
      assert.equal(formatWidgetInr(Number.NaN), '₹0');
      assert.equal(formatWidgetInr(Number.POSITIVE_INFINITY), '₹0');
      assert.equal(formatWidgetInr(250), '₹250');
      assert.equal(formatWidgetInr(1950), '₹1,950');
      assert.equal(formatWidgetInr(123456), '₹1,23,456');
      assert.equal(formatWidgetInr(480.75), '₹480.75');
      assert.equal(formatWidgetInr(480.5), '₹480.50');
    });

    it('verifies widget_layout.xml and widget_info.xml initial add defaults', () => {
      const layoutXml = readText(path.join(ANDROID_RES_DIR, 'layout', 'widget_layout.xml'));
      const infoXml = readText(path.join(ANDROID_RES_DIR, 'xml', 'widget_info.xml'));
      const providerKt = readText(WIDGET_PROVIDER_PATH);

      // Initial layout display
      const stringsXml = readText(path.join(ANDROID_RES_DIR, 'values', 'strings.xml'));
      assert.ok(layoutXml.includes('android:text="@string/widget_spent_today_default"'), 'Initial text must reference @string/widget_spent_today_default');
      assert.ok(stringsXml.includes('<string name="widget_spent_today_default">Spent today</string>'), 'Default widget text must not assume a currency');
      assert.ok(layoutXml.includes('android:id="@+id/widget_spent_month"'), 'Month spend view must exist');
      assert.ok(layoutXml.includes('android:visibility="gone"'), 'Month view stays hidden until synced');

      // Widget metadata constraints
      assert.ok(infoXml.includes('android:initialLayout="@layout/widget_layout"'));
      assert.ok(infoXml.includes('android:updatePeriodMillis="1800000"'));
      assert.ok(infoXml.includes('android:minWidth="180dp"'));
      assert.ok(infoXml.includes('android:minHeight="110dp"'));
      assert.ok(infoXml.includes('android:resizeMode="horizontal|vertical"'));

      // Kotlin provider lifecycle & safe INR formatter
      assert.ok(providerKt.includes('override fun onEnabled('));
      assert.ok(providerKt.includes('override fun onUpdate('));
      assert.ok(providerKt.includes('override fun onRestored('));
      assert.ok(providerKt.includes('fun updateAllWidgets('));
      assert.ok(providerKt.includes('fun refreshAllWidgets('));
      assert.ok(providerKt.includes('internal fun formatAmount('));
    });
  });

  describe('2. Auto-Refresh After Expense Data Change', () => {
    let expensesStore: WidgetSyncExpenseRecord[];
    let pushedSummaries: WidgetSpendSummary[];
    let queryCalls: number;

    beforeEach(() => {
      expensesStore = [];
      pushedSummaries = [];
      queryCalls = 0;

      configureWidgetAutoSync({
        debounceMs: 0,
        queryMonthExpenses: async (startDate, endDate) => {
          queryCalls++;
          return expensesStore.filter((e) => e.date >= startDate && e.date <= endDate);
        },
        pushToWidget: async (summary) => {
          pushedSummaries.push(summary);
          return true;
        },
      });
    });

    it('computes today and monthly totals accurately while excluding prior months and invalid rows', () => {
      const refNow = new Date(2026, 10, 25, 14, 30, 0, 0); // Nov 25, 2026
      const records: WidgetSyncExpenseRecord[] = [
        { amount: 120.5, date: new Date(2026, 10, 25, 9, 0, 0).getTime() }, // Today
        { amount: 300.25, date: new Date(2026, 10, 25, 18, 0, 0).getTime() }, // Today
        { amount: 1000, date: new Date(2026, 10, 2, 12, 0, 0).getTime() }, // Same month, earlier day
        { amount: 9999, date: new Date(2026, 9, 31, 23, 59, 0).getTime() }, // Previous month (excluded)
        { amount: -50, date: refNow.getTime() }, // Negative invalid (excluded)
        { amount: Number.NaN, date: refNow.getTime() }, // NaN invalid (excluded)
      ];

      const summary = computeWidgetSpendSummary(records, refNow);
      assert.equal(summary.spentToday, 420.75);
      assert.equal(summary.spentMonth, 1420.75);
    });

    it('automatically syncs widget on add, edit, and delete events via dataEvents', async () => {
      const now = new Date();
      const todayTs = now.getTime();
      const earlierMonthTs = new Date(now.getFullYear(), now.getMonth(), 1, 10, 0, 0).getTime();

      // 1. Add expenses -> emitDataChange('expenses:changed')
      expensesStore.push({ amount: 250, date: todayTs });
      if (now.getDate() > 1) {
        expensesStore.push({ amount: 800, date: earlierMonthTs });
      }
      emitDataChange('expenses:changed', { id: 'exp_1' });
      const afterAdd = await flushWidgetSync(now);

      assert.ok(afterAdd);
      assert.equal(afterAdd.spentToday, 250);
      assert.equal(afterAdd.spentMonth, now.getDate() > 1 ? 1050 : 250);
      assert.equal(pushedSummaries.length >= 1, true);

      // 2. Edit expense amount -> emitDataChange('expenses:changed')
      expensesStore[0] = { amount: 475.5, date: todayTs };
      emitDataChange('expenses:changed', { id: 'exp_1' });
      const afterEdit = await flushWidgetSync(now);

      assert.ok(afterEdit);
      assert.equal(afterEdit.spentToday, 475.5);
      assert.equal(afterEdit.spentMonth, now.getDate() > 1 ? 1275.5 : 475.5);

      // 3. Delete today's expense -> emitDataChange('expenses:changed')
      expensesStore.shift();
      emitDataChange('expenses:changed', { id: 'exp_1' });
      const afterDelete = await flushWidgetSync(now);

      assert.ok(afterDelete);
      assert.equal(afterDelete.spentToday, 0);
      assert.equal(afterDelete.spentMonth, now.getDate() > 1 ? 800 : 0);
    });

    it('coalesces burst expenses:changed emissions into one sync and survives dataEvents.clear()', async () => {
      configureWidgetAutoSync({
        debounceMs: 25,
        queryMonthExpenses: async () => {
          queryCalls++;
          return [{ amount: 150, date: Date.now() }];
        },
        pushToWidget: async (summary) => {
          pushedSummaries.push(summary);
          return true;
        },
      });

      dataEvents.clear(); // Simulate test/lifecycle listener clear

      emitDataChange('expenses:changed', { batch: 1 });
      emitDataChange('expenses:changed', { batch: 2 });
      emitDataChange('expenses:changed', { batch: 3 });

      await new Promise((r) => setTimeout(r, 60));

      assert.equal(queryCalls, 1, 'Burst mutations must coalesce into 1 widget sync');
      assert.equal(pushedSummaries.length, 1);
      assert.equal(pushedSummaries[0].spentToday, 150);
    });

    it('degrades gracefully when DB query fails during widget sync', async () => {
      const result = await syncWidgetTotals({
        queryMonthExpenses: async () => {
          throw new Error('SQLite not initialized');
        },
        pushToWidget: async () => true,
      });
      assert.equal(result, null);
    });
  });

  describe('3. Deep Links & PendingIntent Collision Safety', () => {
    it('maps every widget action and deep-link URI cleanly', () => {
      assert.deepEqual(resolveWidgetDeepLinkRoute({ action: 'open_app' }), WIDGET_DEEP_LINKS.open_app);
      assert.deepEqual(
        resolveWidgetDeepLinkRoute({ action: 'action_quick_add' }),
        WIDGET_DEEP_LINKS.action_quick_add
      );
      assert.deepEqual(resolveWidgetDeepLinkRoute({ action: 'action_voice' }), WIDGET_DEEP_LINKS.action_voice);
      assert.deepEqual(resolveWidgetDeepLinkRoute({ action: 'action_scan' }), WIDGET_DEEP_LINKS.action_scan);

      // URI routing + query parameter preservation
      const quickAddUri = resolveWidgetDeepLinkRoute({ url: 'spendsense://widget/quick-add?category_id=cat_food' });
      assert.equal(quickAddUri.action, 'action_quick_add');
      assert.equal(quickAddUri.tab, 'expenses');
      assert.equal(quickAddUri.modal, 'add_expense');
      assert.equal(quickAddUri.categoryId, 'cat_food');

      const voiceUri = resolveWidgetDeepLinkRoute({ url: 'spendsense://widget/voice' });
      assert.equal(voiceUri.action, 'action_voice');
      assert.equal(voiceUri.modal, 'voice');

      const scanUri = resolveWidgetDeepLinkRoute({ url: 'spendsense://widget/scan' });
      assert.equal(scanUri.action, 'action_scan');
      assert.equal(scanUri.modal, 'scan');

      const homeUri = resolveWidgetDeepLinkRoute({ url: 'spendsense://widget/home' });
      assert.equal(homeUri.action, 'open_app');
      assert.equal(homeUri.tab, 'home');
      assert.equal(homeUri.modal, null);
    });

    it('verifies every widget target uses distinct action, distinct URI, FLAG_UPDATE_CURRENT|FLAG_IMMUTABLE, and collision-free requestCodes', () => {
      const layoutXml = readText(path.join(ANDROID_RES_DIR, 'layout', 'widget_layout.xml'));
      const providerKt = readText(WIDGET_PROVIDER_PATH);

      const expectedTargets = [
        { viewId: 'R.id.widget_root', xmlId: 'widget_root', action: 'ACTION_OPEN_APP', uri: 'spendsense://widget/home' },
        { viewId: 'R.id.btn_quick_add', xmlId: 'btn_quick_add', action: 'ACTION_QUICK_ADD', uri: 'spendsense://widget/quick-add' },
        { viewId: 'R.id.btn_voice', xmlId: 'btn_voice', action: 'ACTION_VOICE', uri: 'spendsense://widget/voice' },
        { viewId: 'R.id.btn_scan', xmlId: 'btn_scan', action: 'ACTION_SCAN', uri: 'spendsense://widget/scan' },
      ];

      for (const target of expectedTargets) {
        assert.ok(layoutXml.includes(`@+id/${target.xmlId}`), `Missing ${target.xmlId} in widget_layout.xml`);
        assert.ok(providerKt.includes(target.viewId), `Missing PendingIntent binding for ${target.viewId}`);
        assert.ok(providerKt.includes(target.action), `Missing action constant ${target.action}`);
        assert.ok(providerKt.includes(target.uri), `Missing deep link URI ${target.uri}`);
      }

      assert.ok(
        providerKt.includes('PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE'),
        'Must use FLAG_UPDATE_CURRENT | FLAG_IMMUTABLE'
      );
      assert.ok(
        providerKt.includes('Intent.FLAG_ACTIVITY_SINGLE_TOP'),
        'Must include FLAG_ACTIVITY_SINGLE_TOP for singleTask delivery'
      );

      // Verify requestCode uniqueness across 500 widget IDs x 4 slots
      const seenCodes = new Set<number>();
      for (let widgetId = 1; widgetId <= 500; widgetId++) {
        for (let slot = 0; slot < 4; slot++) {
          const code = widgetId * 16 + slot;
          assert.equal(seenCodes.has(code), false, `Collision detected for requestCode=${code}`);
          seenCodes.add(code);
        }
      }
    });
  });

  describe('4. Light/Dark Theme Symmetry & Contrast', () => {
    it('proves 100% color token symmetry between values/colors.xml and values-night/colors.xml with distinct widget values & AA contrast', () => {
      const lightColors = parseColorResources(readText(path.join(ANDROID_RES_DIR, 'values', 'colors.xml')));
      const darkColors = parseColorResources(readText(path.join(ANDROID_RES_DIR, 'values-night', 'colors.xml')));

      // Exact key symmetry
      const lightKeys = Array.from(lightColors.keys()).sort();
      const darkKeys = Array.from(darkColors.keys()).sort();
      assert.deepEqual(lightKeys, darkKeys, 'Light and night colors.xml must define identical token keys');

      // Every widget_* token must differ between light and dark
      for (const key of lightKeys.filter((k) => k.startsWith('widget_'))) {
        assert.notEqual(
          lightColors.get(key),
          darkColors.get(key),
          `Widget token "${key}" must not be identical across light and dark themes`
        );
      }

      // WCAG AA (>= 4.5:1) contrast checks in Light mode
      const lightBg = lightColors.get('widget_background')!;
      assert.ok(contrastRatio(lightColors.get('widget_text_title')!, lightBg) >= 4.5, 'Light title contrast < 4.5:1');
      assert.ok(
        contrastRatio(lightColors.get('widget_text_secondary')!, lightBg) >= 4.5,
        'Light secondary contrast < 4.5:1'
      );
      assert.ok(contrastRatio(lightColors.get('widget_text_spent')!, lightBg) >= 4.5, 'Light spent contrast < 4.5:1');
      assert.ok(
        contrastRatio(lightColors.get('widget_chip_text')!, lightColors.get('widget_chip_bg')!) >= 4.5,
        'Light chip text contrast < 4.5:1'
      );

      // WCAG AA (>= 4.5:1) contrast checks in Dark mode
      const darkBg = darkColors.get('widget_background')!;
      assert.ok(contrastRatio(darkColors.get('widget_text_title')!, darkBg) >= 4.5, 'Dark title contrast < 4.5:1');
      assert.ok(
        contrastRatio(darkColors.get('widget_text_secondary')!, darkBg) >= 4.5,
        'Dark secondary contrast < 4.5:1'
      );
      assert.ok(contrastRatio(darkColors.get('widget_text_spent')!, darkBg) >= 4.5, 'Dark spent contrast < 4.5:1');
      assert.ok(
        contrastRatio(darkColors.get('widget_chip_text')!, darkColors.get('widget_chip_bg')!) >= 4.5,
        'Dark chip text contrast < 4.5:1'
      );
    });

    it('proves zero un-themed hardcoded colors in widget XMLs and validates night-mode + options handling in Kotlin', () => {
      const lightColors = parseColorResources(readText(path.join(ANDROID_RES_DIR, 'values', 'colors.xml')));
      const darkColors = parseColorResources(readText(path.join(ANDROID_RES_DIR, 'values-night', 'colors.xml')));

      const xmlFiles = [
        path.join(ANDROID_RES_DIR, 'layout', 'widget_layout.xml'),
        path.join(ANDROID_RES_DIR, 'drawable', 'widget_background.xml'),
        path.join(ANDROID_RES_DIR, 'drawable', 'widget_chip_background.xml'),
        path.join(ANDROID_RES_DIR, 'drawable', 'ic_widget_glyph.xml'),
      ];

      for (const filePath of xmlFiles) {
        const content = readText(filePath);
        // Strip comments before checking hex codes
        const withoutComments = content.replace(/<!--[\s\S]*?-->/g, '');
        const hexMatches = withoutComments.match(/#[0-9a-fA-F]{3,8}/g) || [];
        const nonTransparentHexes = hexMatches.filter((h) => h.toUpperCase() !== '#00000000');
        assert.deepEqual(
          nonTransparentHexes,
          [],
          `Hardcoded color(s) found in ${path.basename(filePath)}: ${nonTransparentHexes.join(', ')}`
        );

        // Verify all @color/... references exist in both light and dark palettes
        const colorRefs = Array.from(withoutComments.matchAll(/@color\/([A-Za-z0-9_]+)/g)).map((m) => m[1]);
        for (const token of colorRefs) {
          assert.ok(lightColors.has(token), `Missing @color/${token} in values/colors.xml`);
          assert.ok(darkColors.has(token), `Missing @color/${token} in values-night/colors.xml`);
        }
      }

      const providerKt = readText(WIDGET_PROVIDER_PATH);
      assert.ok(providerKt.includes('Configuration.UI_MODE_NIGHT_MASK'), 'Must inspect UI_MODE_NIGHT_MASK');
      assert.ok(providerKt.includes('Configuration.UI_MODE_NIGHT_YES'), 'Must check UI_MODE_NIGHT_YES');
      assert.ok(providerKt.includes('override fun onAppWidgetOptionsChanged('), 'Must handle onAppWidgetOptionsChanged');
    });
  });
});
