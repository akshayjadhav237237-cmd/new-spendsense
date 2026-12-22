/**
 * SpendSense v2.2.0 - Database Seeds
 * Initial category set with Phosphor icon names and muted OKLCH category tones.
 */

import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { CATEGORY_DOTS } from '../theme/engine';

export const DEFAULT_CATEGORIES = [
  { id: 'cat_food', name: 'Food', icon: 'ForkKnife', color: CATEGORY_DOTS.Food, type: 'expense', is_default: 1, sort_order: 1 },
  { id: 'cat_transport', name: 'Transport', icon: 'Bus', color: CATEGORY_DOTS.Transport, type: 'expense', is_default: 1, sort_order: 2 },
  { id: 'cat_study', name: 'Study', icon: 'BookOpen', color: CATEGORY_DOTS.Study, type: 'expense', is_default: 1, sort_order: 3 },
  { id: 'cat_health', name: 'Health', icon: 'Pill', color: CATEGORY_DOTS.Health, type: 'expense', is_default: 1, sort_order: 4 },
  { id: 'cat_shopping', name: 'Shopping', icon: 'ShoppingBag', color: CATEGORY_DOTS.Shopping, type: 'expense', is_default: 1, sort_order: 5 },
  { id: 'cat_entertainment', name: 'Entertainment', icon: 'GameController', color: CATEGORY_DOTS.Entertainment, type: 'expense', is_default: 1, sort_order: 6 },
  { id: 'cat_utilities', name: 'Utilities', icon: 'Lightning', color: CATEGORY_DOTS.Utilities, type: 'expense', is_default: 1, sort_order: 7 },
  { id: 'cat_rent', name: 'Rent', icon: 'House', color: CATEGORY_DOTS.Rent, type: 'expense', is_default: 1, sort_order: 8 },
  { id: 'cat_gym', name: 'Gym', icon: 'Barbell', color: CATEGORY_DOTS.Gym, type: 'expense', is_default: 1, sort_order: 9 },
  { id: 'cat_coffee', name: 'Coffee', icon: 'Coffee', color: CATEGORY_DOTS.Coffee, type: 'expense', is_default: 1, sort_order: 10 },
  { id: 'cat_recharge', name: 'Recharge', icon: 'DeviceMobile', color: CATEGORY_DOTS.Recharge, type: 'expense', is_default: 1, sort_order: 11 },
  { id: 'cat_other', name: 'Other', icon: 'DotsThree', color: CATEGORY_DOTS.Other, type: 'expense', is_default: 1, sort_order: 12 },
];

export const DEFAULT_SETTINGS: Record<string, string> = {
  currency_symbol: '₹',
  appearance: 'light',
  sms_auto_add: '0',
  sms_review_mode: '1',
  hide_amounts: '0',
  haptics_on: '1',
  ocr_enabled: '1',
  voice_lang: 'en-IN',
  receipt_preserve_original: '0',
};

/**
 * Seeds initial categories, accounts, and settings if not already present.
 */
export async function seedDatabase(
  db: SQLiteDBConnection,
  options?: { withinTransaction?: boolean }
): Promise<void> {
  const now = Date.now();
  // The native plugin commits after every run() unless told that a transaction is already open
  const runArgs: [] | [boolean] = options?.withinTransaction ? [false] : [];

  // 1. Seed Categories if empty
  const catCountRes = await db.query('SELECT COUNT(*) as count FROM categories');
  const catCount = catCountRes.values?.[0]?.count ?? 0;

  if (catCount === 0) {
    for (const cat of DEFAULT_CATEGORIES) {
      await db.run(
        `INSERT INTO categories (id, name, icon, color, type, is_default, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [cat.id, cat.name, cat.icon, cat.color, cat.type, cat.is_default, cat.sort_order],
        ...runArgs
      );
    }
  }

  // 2. Seed Default Cash Account if empty
  const accCountRes = await db.query('SELECT COUNT(*) as count FROM accounts');
  const accCount = accCountRes.values?.[0]?.count ?? 0;

  if (accCount === 0) {
    await db.run(
      `INSERT INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ['acc_default_cash', 'Cash', 'cash', 0, '₹', 1, now, now],
      ...runArgs
    );
  } else {
    // Quick add and SMS file entries under this id, so the row has to exist, but it must not
    // take over as a second default when the user has their own wallets.
    const defaultAcc = await db.query('SELECT id FROM accounts WHERE id = "acc_default_cash"');
    if (!defaultAcc.values || defaultAcc.values.length === 0) {
      const defaultRes = await db.query('SELECT id FROM accounts WHERE is_default = 1 LIMIT 1');
      const hasDefault = (defaultRes.values || []).length > 0;
      await db.run(
        `INSERT OR IGNORE INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ['acc_default_cash', 'Cash', 'cash', 0, '₹', hasDefault ? 0 : 1, now, now],
        ...runArgs
      );
    }
  }

  // 3. Seed Default Key-Value Settings if not set
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    const existing = await db.query('SELECT value FROM settings WHERE key = ?', [key]);
    if (!existing.values || existing.values.length === 0) {
      await db.run('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)', [key, value, now], ...runArgs);
    }
  }
}
