/**
 * SpendSense v2 - Goals Repository
 */

import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { getDb, saveStoreIfWeb } from '../connection';
import type { Goal, CreateGoalInput, UpdateGoalInput } from '../types';
import { generateId } from '../utils';

export const goalsRepo = {
  async getAll(db?: SQLiteDBConnection): Promise<Goal[]> {
    const conn = db || (await getDb());
    const res = await conn.query('SELECT * FROM goals ORDER BY created_at DESC;');
    return (res.values || []) as Goal[];
  },

  async getById(id: string, db?: SQLiteDBConnection): Promise<Goal | null> {
    const conn = db || (await getDb());
    const res = await conn.query('SELECT * FROM goals WHERE id = ?;', [id]);
    if (res.values && res.values.length > 0) {
      return res.values[0] as Goal;
    }
    return null;
  },

  async create(input: CreateGoalInput, db?: SQLiteDBConnection): Promise<Goal> {
    const conn = db || (await getDb());
    const now = Date.now();
    const id = input.id || generateId('goal');

    const goal: Goal = {
      id,
      name: input.name,
      target_amount: input.target_amount,
      current_amount: input.current_amount ?? 0,
      deadline: input.deadline ?? null,
      color: input.color ?? null,
      icon: input.icon ?? null,
      status: input.status || 'active',
      created_at: input.created_at || now,
    };

    await conn.run(
      `INSERT INTO goals (id, name, target_amount, current_amount, deadline, color, icon, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        goal.id,
        goal.name,
        goal.target_amount,
        goal.current_amount,
        goal.deadline,
        goal.color,
        goal.icon,
        goal.status,
        goal.created_at,
      ]
    );

    if (!db) await saveStoreIfWeb();
    return goal;
  },

  async update(input: UpdateGoalInput, db?: SQLiteDBConnection): Promise<Goal> {
    const conn = db || (await getDb());
    const existing = await this.getById(input.id, conn);
    if (!existing) {
      throw new Error(`Goal with id ${input.id} not found`);
    }

    const updated: Goal = {
      ...existing,
      name: input.name ?? existing.name,
      target_amount:
        input.target_amount !== undefined ? input.target_amount : existing.target_amount,
      current_amount:
        input.current_amount !== undefined ? input.current_amount : existing.current_amount,
      deadline: input.deadline !== undefined ? input.deadline : existing.deadline,
      color: input.color !== undefined ? input.color : existing.color,
      icon: input.icon !== undefined ? input.icon : existing.icon,
      status: input.status ?? existing.status,
    };

    // Auto-mark achieved if target is met
    if (updated.current_amount >= updated.target_amount && updated.status === 'active') {
      updated.status = 'achieved';
    }

    await conn.run(
      `UPDATE goals
       SET name = ?, target_amount = ?, current_amount = ?, deadline = ?, color = ?, icon = ?, status = ?
       WHERE id = ?;`,
      [
        updated.name,
        updated.target_amount,
        updated.current_amount,
        updated.deadline,
        updated.color,
        updated.icon,
        updated.status,
        updated.id,
      ]
    );

    if (!db) await saveStoreIfWeb();
    return updated;
  },

  async delete(id: string, db?: SQLiteDBConnection): Promise<void> {
    const conn = db || (await getDb());
    await conn.run('DELETE FROM goals WHERE id = ?;', [id]);
    if (!db) await saveStoreIfWeb();
  },
};
