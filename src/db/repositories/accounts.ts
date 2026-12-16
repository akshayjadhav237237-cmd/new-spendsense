/**
 * SpendSense v2 - Accounts Repository
 */

import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { getDb, saveStoreIfWeb } from '../connection';
import type { Account, CreateAccountInput, UpdateAccountInput } from '../types';
import { generateId, toSqliteBool } from '../utils';

export const accountsRepo = {
  async getAll(db?: SQLiteDBConnection): Promise<Account[]> {
    const conn = db || (await getDb());
    const res = await conn.query('SELECT * FROM accounts ORDER BY is_default DESC, name ASC;');
    return (res.values || []) as Account[];
  },

  async getById(id: string, db?: SQLiteDBConnection): Promise<Account | null> {
    const conn = db || (await getDb());
    const res = await conn.query('SELECT * FROM accounts WHERE id = ?;', [id]);
    if (res.values && res.values.length > 0) {
      return res.values[0] as Account;
    }
    return null;
  },

  async getDefault(db?: SQLiteDBConnection): Promise<Account | null> {
    const conn = db || (await getDb());
    const res = await conn.query('SELECT * FROM accounts WHERE is_default = 1 LIMIT 1;');
    if (res.values && res.values.length > 0) {
      return res.values[0] as Account;
    }
    const all = await this.getAll(conn);
    return all.length > 0 ? all[0] : null;
  },

  async create(input: CreateAccountInput, db?: SQLiteDBConnection): Promise<Account> {
    const conn = db || (await getDb());
    const now = Date.now();
    const id = input.id || generateId('acc');
    const isDefault = toSqliteBool(input.is_default);

    if (isDefault) {
      await conn.run('UPDATE accounts SET is_default = 0 WHERE is_default = 1;');
    }

    const account: Account = {
      id,
      name: input.name,
      type: input.type || 'cash',
      balance: input.balance ?? 0,
      currency: input.currency || '₹',
      is_default: isDefault,
      created_at: input.created_at || now,
      updated_at: input.updated_at || now,
    };

    await conn.run(
      `INSERT INTO accounts (id, name, type, balance, currency, is_default, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        account.id,
        account.name,
        account.type,
        account.balance,
        account.currency,
        account.is_default,
        account.created_at,
        account.updated_at,
      ]
    );

    if (!db) await saveStoreIfWeb();
    return account;
  },

  async update(input: UpdateAccountInput, db?: SQLiteDBConnection): Promise<Account> {
    const conn = db || (await getDb());
    const existing = await this.getById(input.id, conn);
    if (!existing) {
      throw new Error(`Account with id ${input.id} not found`);
    }

    const now = Date.now();
    const isDefault =
      input.is_default !== undefined ? toSqliteBool(input.is_default) : existing.is_default;

    if (isDefault && !existing.is_default) {
      await conn.run('UPDATE accounts SET is_default = 0 WHERE is_default = 1;');
    }

    const updated: Account = {
      ...existing,
      name: input.name ?? existing.name,
      type: input.type ?? existing.type,
      balance: input.balance !== undefined ? input.balance : existing.balance,
      currency: input.currency ?? existing.currency,
      is_default: isDefault,
      updated_at: input.updated_at || now,
    };

    await conn.run(
      `UPDATE accounts
       SET name = ?, type = ?, balance = ?, currency = ?, is_default = ?, updated_at = ?
       WHERE id = ?;`,
      [
        updated.name,
        updated.type,
        updated.balance,
        updated.currency,
        updated.is_default,
        updated.updated_at,
        updated.id,
      ]
    );

    if (!db) await saveStoreIfWeb();
    return updated;
  },

  async delete(id: string, db?: SQLiteDBConnection): Promise<void> {
    const conn = db || (await getDb());
    await conn.run('DELETE FROM accounts WHERE id = ?;', [id]);
    if (!db) await saveStoreIfWeb();
  },
};
