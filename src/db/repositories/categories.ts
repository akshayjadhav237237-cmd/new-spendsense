/**
 * SpendSense v2 - Categories Repository
 */

import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { getDb, saveStoreIfWeb } from '../connection';
import type { Category, CreateCategoryInput, UpdateCategoryInput } from '../types';
import { generateId, toSqliteBool } from '../utils';

export const categoriesRepo = {
  async getAll(db?: SQLiteDBConnection): Promise<Category[]> {
    const conn = db || (await getDb());
    const res = await conn.query('SELECT * FROM categories ORDER BY sort_order ASC, name ASC;');
    return (res.values || []) as Category[];
  },

  async getById(id: string, db?: SQLiteDBConnection): Promise<Category | null> {
    const conn = db || (await getDb());
    const res = await conn.query('SELECT * FROM categories WHERE id = ?;', [id]);
    if (res.values && res.values.length > 0) {
      return res.values[0] as Category;
    }
    return null;
  },

  async create(input: CreateCategoryInput, db?: SQLiteDBConnection): Promise<Category> {
    const conn = db || (await getDb());
    const id = input.id || generateId('cat');
    const category: Category = {
      id,
      name: input.name,
      icon: input.icon,
      color: input.color,
      type: input.type || 'expense',
      is_default: toSqliteBool(input.is_default),
      sort_order: input.sort_order ?? 0,
    };

    await conn.run(
      `INSERT INTO categories (id, name, icon, color, type, is_default, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?);`,
      [
        category.id,
        category.name,
        category.icon,
        category.color,
        category.type,
        category.is_default,
        category.sort_order,
      ]
    );

    if (!db) await saveStoreIfWeb();
    return category;
  },

  async update(input: UpdateCategoryInput, db?: SQLiteDBConnection): Promise<Category> {
    const conn = db || (await getDb());
    const existing = await this.getById(input.id, conn);
    if (!existing) {
      throw new Error(`Category with id ${input.id} not found`);
    }

    const updated: Category = {
      ...existing,
      name: input.name ?? existing.name,
      icon: input.icon ?? existing.icon,
      color: input.color ?? existing.color,
      type: input.type ?? existing.type,
      is_default:
        input.is_default !== undefined ? toSqliteBool(input.is_default) : existing.is_default,
      sort_order: input.sort_order !== undefined ? input.sort_order : existing.sort_order,
    };

    await conn.run(
      `UPDATE categories
       SET name = ?, icon = ?, color = ?, type = ?, is_default = ?, sort_order = ?
       WHERE id = ?;`,
      [
        updated.name,
        updated.icon,
        updated.color,
        updated.type,
        updated.is_default,
        updated.sort_order,
        updated.id,
      ]
    );

    if (!db) await saveStoreIfWeb();
    return updated;
  },

  async delete(id: string, db?: SQLiteDBConnection): Promise<void> {
    const conn = db || (await getDb());
    await conn.run('DELETE FROM categories WHERE id = ?;', [id]);
    if (!db) await saveStoreIfWeb();
  },
};
