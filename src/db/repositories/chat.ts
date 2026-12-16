/**
 * SpendSense v2 - Chat History Repository
 */

import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { getDb, saveStoreIfWeb } from '../connection';
import type { ChatMessage, ChatRole } from '../types';
import { generateId } from '../utils';

export const chatRepo = {
  async getRecent(limit: number = 50, db?: SQLiteDBConnection): Promise<ChatMessage[]> {
    const conn = db || (await getDb());
    // Fetch last `limit` messages ordered chronologically
    const res = await conn.query(
      `SELECT * FROM (
         SELECT * FROM chat ORDER BY created_at DESC LIMIT ?
       ) ORDER BY created_at ASC;`,
      [limit]
    );
    return (res.values || []) as ChatMessage[];
  },

  async getHistory(limit: number = 50, db?: SQLiteDBConnection): Promise<ChatMessage[]> {
    return this.getRecent(limit, db);
  },

  async addMessage(
    role: ChatRole,
    content: string,
    metadata?: string | null,
    db?: SQLiteDBConnection
  ): Promise<ChatMessage> {
    const conn = db || (await getDb());
    const now = Date.now();
    const id = generateId('chat');

    const message: ChatMessage = {
      id,
      role,
      content,
      metadata: metadata ?? null,
      created_at: now,
    };

    await conn.run(
      `INSERT INTO chat (id, role, content, metadata, created_at)
       VALUES (?, ?, ?, ?, ?);`,
      [message.id, message.role, message.content, message.metadata, message.created_at]
    );

    if (!db) await saveStoreIfWeb();
    return message;
  },

  async clear(db?: SQLiteDBConnection): Promise<void> {
    const conn = db || (await getDb());
    await conn.run('DELETE FROM chat;');
    if (!db) await saveStoreIfWeb();
  },
};
