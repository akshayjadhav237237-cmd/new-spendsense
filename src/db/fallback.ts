/**
 * SpendSense v2 - In-Memory / Web SQL Fallback Connection
 * Graceful fallback when Capacitor Native SQLite or jeep-sqlite is unavailable.
 */

import initSqlJs, { type SqlJsDatabase } from 'sql.js';
import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { logError, logWarn } from '@/core/logging';

const STORAGE_KEY_PREFIX = 'spendsense_fallback_db_';

/** Removes the saved copy of the temporary database. */
export function clearFallbackStorage(dbName: string): void {
  try {
    if (typeof window !== 'undefined') window.localStorage?.removeItem(`${STORAGE_KEY_PREFIX}${dbName}`);
  } catch {
    void logWarn('APP', '[DB Fallback] Could not clear localStorage:', { where: 'fallback.clearFallbackStorage' });
  }
}

export class FallbackSQLiteDBConnection {
  private dbName: string;
  private db: SqlJsDatabase | null = null;
  private isOpen: boolean = false;
  private inTransaction: boolean = false;

  constructor(dbName: string) {
    this.dbName = dbName;
  }

  getConnectionDBName(): string {
    return this.dbName;
  }

  getConnectionReadOnly(): boolean {
    return false;
  }

  async open(): Promise<void> {
    if (this.isOpen && this.db) {
      return;
    }

    try {
      const isBrowser = typeof window !== 'undefined';
      const SQL = await initSqlJs({
        locateFile: (file: string) => {
          if (!isBrowser) {
            return `./node_modules/sql.js/dist/${file}`;
          }
          return `/assets/${file}`;
        },
      });
      let savedData: Uint8Array | null = null;

      // Attempt to load from localStorage if in browser
      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          const raw = window.localStorage.getItem(`${STORAGE_KEY_PREFIX}${this.dbName}`);
          if (raw) {
            const binary = atob(raw);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) {
              bytes[i] = binary.charCodeAt(i);
            }
            savedData = bytes;
          }
        } catch (e) {
          void logWarn('APP', '[DB Fallback] Failed reading from localStorage:', { where: 'fallback.open' });
        }
      }

      this.db = savedData ? new SQL.Database(savedData) : new SQL.Database();
      this.isOpen = true;
    } catch (err) {
      void logError('APP', err, { where: 'fallback.open' });
      throw err;
    }
  }

  async close(): Promise<void> {
    if (this.db) {
      await this.saveToStorage();
      this.db.close();
      this.db = null;
    }
    this.isOpen = false;
  }

  async isDBOpen(): Promise<{ result?: boolean }> {
    return { result: this.isOpen && this.db !== null };
  }

  async isExists(): Promise<{ result?: boolean }> {
    return { result: true };
  }

  async getTableList(): Promise<{ values?: string[] }> {
    if (!this.db) throw new Error('Database not open');
    const res = this.db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';");
    if (res.length > 0 && res[0].values) {
      return { values: res[0].values.map((row: any) => String(row[0])) };
    }
    return { values: [] };
  }

  async execute(statements: string, _transaction = false): Promise<{ changes?: { changes?: number } }> {
    if (!this.db) throw new Error('Database not open');
    try {
      this.db.exec(statements);
      if (!this.inTransaction) {
        await this.saveToStorage();
      }
      return { changes: { changes: 1 } };
    } catch (err) {
      void logError('APP', err, { where: 'fallback.execute' });
      throw err;
    }
  }

  async query(statement: string, values?: any[]): Promise<{ values?: any[] }> {
    if (!this.db) throw new Error('Database not open');
    try {
      const sanitized = values ? values.map((v) => (v === undefined ? null : v)) : undefined;
      const stmt = this.db.prepare(statement);
      if (sanitized && sanitized.length > 0) {
        stmt.bind(sanitized);
      }
      const rows: any[] = [];
      while (stmt.step()) {
        rows.push(stmt.getAsObject());
      }
      stmt.free();
      return { values: rows };
    } catch (err) {
      void logError('APP', err, { where: 'fallback.query' });
      throw err;
    }
  }

  async run(
    statement: string,
    values?: any[],
    _transaction = false
  ): Promise<{ changes?: { changes?: number; lastId?: number } }> {
    if (!this.db) throw new Error('Database not open');
    try {
      const sanitized = values ? values.map((v) => (v === undefined ? null : v)) : undefined;
      this.db.run(statement, sanitized);
      const changesRes = this.db.exec('SELECT changes() as changes, last_insert_rowid() as lastId;');
      let changes = 1;
      let lastId: number | undefined = undefined;
      if (changesRes.length > 0 && changesRes[0].values.length > 0) {
        changes = Number(changesRes[0].values[0][0]) || 1;
        lastId = Number(changesRes[0].values[0][1]);
      }
      if (!this.inTransaction) {
        await this.saveToStorage();
      }
      return { changes: { changes, lastId } };
    } catch (err) {
      void logError('APP', err, { where: 'fallback.run' });
      throw err;
    }
  }

  async beginTransaction(): Promise<{ changes?: { changes?: number } }> {
    if (!this.db) throw new Error('Database not open');
    this.db.run('BEGIN TRANSACTION;');
    this.inTransaction = true;
    return { changes: { changes: 0 } };
  }

  async commitTransaction(): Promise<{ changes?: { changes?: number } }> {
    if (!this.db) throw new Error('Database not open');
    this.db.run('COMMIT;');
    this.inTransaction = false;
    await this.saveToStorage();
    return { changes: { changes: 0 } };
  }

  async rollbackTransaction(): Promise<{ changes?: { changes?: number } }> {
    if (!this.db) throw new Error('Database not open');
    this.db.run('ROLLBACK;');
    this.inTransaction = false;
    return { changes: { changes: 0 } };
  }

  async isTransactionActive(): Promise<{ result?: boolean }> {
    return { result: this.inTransaction };
  }

  async saveToStorage(): Promise<void> {
    if (!this.db || typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    try {
      const data = this.db.export();
      let binary = '';
      const len = data.byteLength;
      for (let i = 0; i < len; i++) {
        binary += String.fromCharCode(data[i]);
      }
      window.localStorage.setItem(`${STORAGE_KEY_PREFIX}${this.dbName}`, btoa(binary));
    } catch (e) {
      void logWarn('APP', '[DB Fallback] Failed saving to localStorage:', { where: 'fallback.saveToStorage' });
    }
  }
}

export async function createFallbackConnection(dbName: string): Promise<SQLiteDBConnection> {
  const fallback = new FallbackSQLiteDBConnection(dbName);
  await fallback.open();
  return fallback as unknown as SQLiteDBConnection;
}
