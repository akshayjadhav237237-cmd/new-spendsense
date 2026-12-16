/**
 * SpendSense v2 - Borrowers Repository
 */

import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { getDb, saveStoreIfWeb } from '../connection';
import type { Borrower, CreateBorrowerInput, UpdateBorrowerInput } from '../types';
import { generateId } from '../utils';

export const borrowersRepo = {
  async getAll(db?: SQLiteDBConnection): Promise<Borrower[]> {
    const conn = db || (await getDb());
    const res = await conn.query('SELECT * FROM borrowers ORDER BY name ASC;');
    return (res.values || []) as Borrower[];
  },

  async getById(id: string, db?: SQLiteDBConnection): Promise<Borrower | null> {
    const conn = db || (await getDb());
    const res = await conn.query('SELECT * FROM borrowers WHERE id = ?;', [id]);
    if (res.values && res.values.length > 0) {
      return res.values[0] as Borrower;
    }
    return null;
  },

  async create(input: CreateBorrowerInput, db?: SQLiteDBConnection): Promise<Borrower> {
    const conn = db || (await getDb());
    const now = Date.now();
    const id = input.id || generateId('bor');

    const borrower: Borrower = {
      id,
      name: input.name,
      phone: input.phone ?? null,
      email: input.email ?? null,
      notes: input.notes ?? null,
      created_at: input.created_at || now,
      updated_at: input.updated_at || now,
    };

    await conn.run(
      `INSERT INTO borrowers (id, name, phone, email, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?);`,
      [
        borrower.id,
        borrower.name,
        borrower.phone,
        borrower.email,
        borrower.notes,
        borrower.created_at,
        borrower.updated_at,
      ]
    );

    if (!db) await saveStoreIfWeb();
    return borrower;
  },

  async update(input: UpdateBorrowerInput, db?: SQLiteDBConnection): Promise<Borrower> {
    const conn = db || (await getDb());
    const existing = await this.getById(input.id, conn);
    if (!existing) {
      throw new Error(`Borrower with id ${input.id} not found`);
    }

    const now = Date.now();
    const updated: Borrower = {
      ...existing,
      name: input.name ?? existing.name,
      phone: input.phone !== undefined ? input.phone : existing.phone,
      email: input.email !== undefined ? input.email : existing.email,
      notes: input.notes !== undefined ? input.notes : existing.notes,
      updated_at: input.updated_at || now,
    };

    await conn.run(
      `UPDATE borrowers
       SET name = ?, phone = ?, email = ?, notes = ?, updated_at = ?
       WHERE id = ?;`,
      [
        updated.name,
        updated.phone,
        updated.email,
        updated.notes,
        updated.updated_at,
        updated.id,
      ]
    );

    if (!db) await saveStoreIfWeb();
    return updated;
  },

  async delete(id: string, db?: SQLiteDBConnection): Promise<void> {
    const conn = db || (await getDb());
    await conn.run('DELETE FROM borrowers WHERE id = ?;', [id]);
    if (!db) await saveStoreIfWeb();
  },
};
