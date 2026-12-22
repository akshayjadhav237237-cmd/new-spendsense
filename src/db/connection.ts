/**
 * SpendSense v2 - SQLite Connection Manager
 * Zero-data-loss architecture with native SQLite, WAL mode, transaction runner, and web fallback.
 */

import { Capacitor } from '@capacitor/core';
import { CapacitorSQLite, SQLiteConnection, SQLiteDBConnection } from '@capacitor-community/sqlite';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { createFallbackConnection, clearFallbackStorage } from './fallback';
import { runMigrations } from './migrations';
import { seedDatabase } from './seeds';
import { logError, logWarn } from '@/core/logging';

export const DB_NAME = 'spendsense_v2';

let sqliteConnection: SQLiteConnection | null = null;
let activeDbConnection: SQLiteDBConnection | null = null;
let connectionPromise: Promise<SQLiteDBConnection> | null = null;
let initPromise: Promise<DatabaseInitResult> | null = null;
let isWebStoreInitialized = false;
let isUsingFallback = false;
let isNativeCorrupt = false;
let lastNativeConnectionError: string | null = null;

/**
 * Initializes jeep-sqlite web component if running in browser web context.
 */
async function initializeWebCustomElement(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }

  try {
    const { defineCustomElements: jeepSqlite } = await import('jeep-sqlite/loader');
    jeepSqlite(window);
    await customElements.whenDefined('jeep-sqlite');

    let jeepEl = document.querySelector('jeep-sqlite');
    if (!jeepEl) {
      jeepEl = document.createElement('jeep-sqlite');
      jeepEl.setAttribute('wasmPath', '/assets');
      document.body.appendChild(jeepEl);
    }
    return true;
  } catch (err) {
    void logWarn('APP', '[DB] Unable to register jeep-sqlite custom element:', { where: 'connection.initializeWebCustomElement' });
    return false;
  }
}

/**
 * Saves SQLite database state to web store (IndexedDB) if on web and using jeep-sqlite.
 */
export async function saveStoreIfWeb(): Promise<void> {
  if (!Capacitor.isNativePlatform() && sqliteConnection && !isUsingFallback) {
    try {
      await sqliteConnection.saveToStore(DB_NAME);
    } catch (e) {
      void logWarn('APP', '[DB] saveToStore warning:', { where: 'connection.saveStoreIfWeb' });
    }
  }
}

async function openNativeConnection(): Promise<SQLiteDBConnection> {
  if (!sqliteConnection) {
    sqliteConnection = new SQLiteConnection(CapacitorSQLite);
  }
  await sqliteConnection.checkConnectionsConsistency();
  const isConnected = (await sqliteConnection.isConnection(DB_NAME, false)).result;

  let conn: SQLiteDBConnection;
  if (isConnected) {
    conn = await sqliteConnection.retrieveConnection(DB_NAME, false);
  } else {
    try {
      conn = await sqliteConnection.createConnection(DB_NAME, false, 'no-encryption', 1, false);
    } catch {
      conn = await sqliteConnection.retrieveConnection(DB_NAME, false);
    }
  }
  const openRes = await conn.isDBOpen();
  if (!openRes.result) {
    await conn.open();
  }
  return conn;
}

async function dropNativeConnection(): Promise<void> {
  if (sqliteConnection) {
    try {
      await sqliteConnection.closeConnection(DB_NAME, false);
    } catch {
      // Nothing registered under this name, or it is already closed
    }
  }
  sqliteConnection = null;
}

/**
 * True while the phone's real database could not be opened and the app runs on a temporary one.
 * Nothing may treat that temporary database as the user's data (backups, pruning, clean-up).
 */
export function isUsingNativeFallback(): boolean {
  return isUsingFallback && Capacitor.isNativePlatform();
}

/**
 * Creates or retrieves the SQLite database connection.
 */
export async function getConnection(): Promise<SQLiteDBConnection> {
  if (activeDbConnection) {
    try {
      const isOpen = await activeDbConnection.isDBOpen();
      if (isOpen.result) {
        return activeDbConnection;
      }
    } catch {
      // ignore
    }
  }

  if (connectionPromise) {
    return connectionPromise;
  }

  connectionPromise = (async () => {
    const isNative = Capacitor.isNativePlatform();

    if (isNative) {
      try {
        try {
          activeDbConnection = await openNativeConnection();
        } catch (firstErr) {
          // A first open can fail for passing reasons (a locked file, a stale handle), so try once more
          void logWarn('APP', '[DB] Opening the database failed, trying once more:', { where: 'connection.getConnection' });
          await dropNativeConnection();
          activeDbConnection = await openNativeConnection();
        }
        isUsingFallback = false;
      } catch (err: any) {
        void logError('APP', err, { where: 'connection.getConnection' });
        isNativeCorrupt = true;
        lastNativeConnectionError = err?.message || String(err);
        activeDbConnection = await createFallbackConnection(DB_NAME);
        isUsingFallback = true;
      }
    } else {
      // Web / Desktop platform
      try {
        const jeepReady = await initializeWebCustomElement();
        if (!sqliteConnection) {
          sqliteConnection = new SQLiteConnection(CapacitorSQLite);
        }

        if (jeepReady && !isWebStoreInitialized) {
          await sqliteConnection.initWebStore();
          isWebStoreInitialized = true;
        }

        await sqliteConnection.checkConnectionsConsistency();
        const isConnected = (await sqliteConnection.isConnection(DB_NAME, false)).result;

        if (isConnected) {
          activeDbConnection = await sqliteConnection.retrieveConnection(DB_NAME, false);
        } else {
          try {
            activeDbConnection = await sqliteConnection.createConnection(DB_NAME, false, 'no-encryption', 1, false);
          } catch {
            activeDbConnection = await sqliteConnection.retrieveConnection(DB_NAME, false);
          }
        }
        const openRes = await activeDbConnection.isDBOpen();
        if (!openRes.result) {
          await activeDbConnection.open();
        }
        isUsingFallback = false;
      } catch (err) {
        void logWarn('APP', '[DB Web] jeep-sqlite unavailable, switching to in-memory fallback:', { where: 'connection.getConnection' });
        activeDbConnection = await createFallbackConnection(DB_NAME);
        isUsingFallback = true;
      }
    }

    // Setup PRAGMAs for performance, data integrity, and crash safety
    try {
      await activeDbConnection.execute('PRAGMA foreign_keys = ON;', false);
      await activeDbConnection.execute('PRAGMA journal_mode = WAL;', false);
      await activeDbConnection.execute('PRAGMA synchronous = NORMAL;', false);
    } catch (err: any) {
      void logWarn('APP', '[DB] PRAGMA setup warning:', { where: 'connection.getConnection' });
      const errMsg = String(err?.message || err);
      if (
        errMsg.toLowerCase().includes('corrupt') ||
        errMsg.toLowerCase().includes('malformed') ||
        errMsg.toLowerCase().includes('not a database')
      ) {
        isNativeCorrupt = true;
        lastNativeConnectionError = errMsg;
      }
    }

    return activeDbConnection;
  })();

  try {
    const conn = await connectionPromise;
    return conn;
  } finally {
    connectionPromise = null;
  }
}

const managedDbProxies = new WeakMap<SQLiteDBConnection, SQLiteDBConnection>();

let txMutexChain: Promise<void> = Promise.resolve();

function enqueueDbOperation<T>(fn: () => Promise<T>): Promise<T> {
  const previous = txMutexChain;
  let release: () => void;
  txMutexChain = new Promise<void>((resolve) => {
    release = resolve;
  });

  return previous.then(async () => {
    try {
      return await fn();
    } finally {
      release!();
    }
  });
}

function getManagedDbProxy(rawDb: SQLiteDBConnection): SQLiteDBConnection {
  if ((rawDb as any).__inSpendSenseTx || (rawDb as any).__isManagedDbProxy) {
    return rawDb;
  }
  const existing = managedDbProxies.get(rawDb);
  if (existing) {
    return existing;
  }
  const proxy = new Proxy(rawDb, {
    get(target, prop, receiver) {
      if (prop === '__isManagedDbProxy') {
        return true;
      }
      if (prop === 'run') {
        return (...args: Parameters<SQLiteDBConnection['run']>) =>
          enqueueDbOperation(() => target.run(...args));
      }
      if (prop === 'execute') {
        return (...args: Parameters<SQLiteDBConnection['execute']>) =>
          enqueueDbOperation(() => target.execute(...args));
      }
      if (prop === 'executeSet') {
        return (...args: Parameters<SQLiteDBConnection['executeSet']>) =>
          enqueueDbOperation(() => target.executeSet(...args));
      }
      return Reflect.get(target, prop, receiver);
    },
  });
  managedDbProxies.set(rawDb, proxy);
  return proxy;
}

/**
 * Returns the currently active SQLite database connection, ensuring migrations have completed.
 * Direct write calls (`run`, `execute`, `executeSet`) outside `runInTransaction` are serialized
 * on `txMutexChain` so they never collide with an open SQLite transaction on the shared connection.
 */
export async function getDb(): Promise<SQLiteDBConnection> {
  await initDatabase();
  return getManagedDbProxy(activeDbConnection!);
}

interface TxWriteProbe {
  kind: 'insert' | 'delete';
  table: string;
  pkCol: string;
  pkVal: any;
  matchCol?: string;
  matchVal?: any;
}

function splitTopLevelCsv(input: string): string[] {
  const parts: string[] = [];
  let cur = '';
  let inQuote = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "'" && input[i - 1] !== '\\') {
      inQuote = !inQuote;
      cur += ch;
    } else if (ch === ',' && !inQuote) {
      parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim().length > 0) parts.push(cur.trim());
  return parts;
}

function resolveSqlValueToken(token: string, qIdxRef: { i: number }, values?: any[]): { ok: boolean; val: any } {
  if (token === '?') {
    if (!values || qIdxRef.i >= values.length) return { ok: false, val: undefined };
    return { ok: true, val: values[qIdxRef.i++] };
  }
  const strMatch = token.match(/^'(.*)'$/);
  if (strMatch) return { ok: true, val: strMatch[1] };
  const num = Number(token);
  if (token !== '' && !Number.isNaN(num)) return { ok: true, val: num };
  return { ok: false, val: undefined };
}

function extractTxWriteProbe(statement: string, values?: any[]): TxWriteProbe | null {
  const trimmed = statement.trim();
  const insertMatch = trimmed.match(
    /^INSERT(?:\s+OR\s+(?:REPLACE|IGNORE|ABORT|FAIL|ROLLBACK))?\s+INTO\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)/i
  );
  if (insertMatch) {
    const cols = splitTopLevelCsv(insertMatch[2]);
    const valTokens = splitTopLevelCsv(insertMatch[3]);
    if (cols.length === 0 || valTokens.length === 0) return null;
    const qIdxRef = { i: 0 };
    const resolved0 = resolveSqlValueToken(valTokens[0], qIdxRef, values);
    if (!resolved0.ok) return null;
    if (insertMatch[1].toLowerCase() === 'settings' && cols.length >= 2 && valTokens.length >= 2) {
      const resolved1 = resolveSqlValueToken(valTokens[1], qIdxRef, values);
      if (resolved1.ok) {
        return {
          kind: 'insert',
          table: insertMatch[1],
          pkCol: cols[0],
          pkVal: resolved0.val,
          matchCol: cols[1],
          matchVal: resolved1.val,
        };
      }
    }
    return { kind: 'insert', table: insertMatch[1], pkCol: cols[0], pkVal: resolved0.val };
  }
  const deleteMatch = trimmed.match(
    /^DELETE\s+FROM\s+([a-zA-Z_][a-zA-Z0-9_]*)\s+WHERE\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(\?|'[^']*'|\d+)/i
  );
  if (deleteMatch) {
    const resolved = resolveSqlValueToken(deleteMatch[3], { i: 0 }, values);
    if (resolved.ok) {
      return { kind: 'delete', table: deleteMatch[1], pkCol: deleteMatch[2], pkVal: resolved.val };
    }
  }
  return null;
}

function isNoActiveTransactionError(err: unknown): boolean {
  const msg = String((err as any)?.message ?? err ?? '');
  return /no\s+(transaction\s+)?active|no\s+current\s+transaction|cannot\s+commit\s*-\s*no\s+transaction/i.test(
    msg
  );
}

async function verifyTxCommittedInDb(
  db: SQLiteDBConnection,
  probes: TxWriteProbe[],
  verifyCommitted?: (conn: SQLiteDBConnection) => Promise<boolean>
): Promise<boolean> {
  try {
    const activeRes = await db.isTransactionActive();
    if (activeRes.result) {
      return false;
    }
  } catch {
    return false;
  }

  if (verifyCommitted) {
    try {
      return await verifyCommitted(db);
    } catch {
      return false;
    }
  }

  if (probes.length === 0) {
    return false;
  }

  try {
    for (const probe of probes) {
      const q = probe.matchCol
        ? await db.query(
            `SELECT 1 AS ok FROM ${probe.table} WHERE ${probe.pkCol} = ? AND ${probe.matchCol} = ? LIMIT 1;`,
            [probe.pkVal, probe.matchVal]
          )
        : await db.query(
            `SELECT 1 AS ok FROM ${probe.table} WHERE ${probe.pkCol} = ? LIMIT 1;`,
            [probe.pkVal]
          );
      const exists = (q.values?.length ?? 0) > 0;
      if (probe.kind === 'insert' && !exists) return false;
      if (probe.kind === 'delete' && exists) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Executes a function within an atomic transaction.
 * Automatically rolls back on error and commits on success.
 * Queues concurrent calls through a transaction mutex to prevent SQLite lock collisions.
 */
export async function runInTransaction<T>(
  fn: (db: SQLiteDBConnection) => Promise<T>,
  existingTxDb?: SQLiteDBConnection,
  verifyCommitted?: (db: SQLiteDBConnection) => Promise<boolean>
): Promise<T> {
  // If explicitly called with an active transaction context, run directly to avoid self-deadlock
  if (existingTxDb && (existingTxDb as any).__inSpendSenseTx) {
    return await fn(existingTxDb);
  }

  return enqueueDbOperation(() => executeTransactionInternal(fn, verifyCommitted));
}

async function executeTransactionInternal<T>(
  fn: (db: SQLiteDBConnection) => Promise<T>,
  verifyCommitted?: (db: SQLiteDBConnection) => Promise<boolean>
): Promise<T> {
  await initDatabase();
  const db = activeDbConnection!;

  let isTxActive = false;
  try {
    const res = await db.isTransactionActive();
    isTxActive = !!res.result;
  } catch {
    isTxActive = false;
  }

  const txWriteProbes: TxWriteProbe[] = [];

  // Create a database proxy that ensures individual statements do not auto-commit the active transaction
  const txDb = new Proxy(db, {
    get(target, prop, receiver) {
      if (prop === '__inSpendSenseTx') {
        return true;
      }
      if (prop === 'run') {
        return (statement: string, values?: any[], transaction?: boolean, returnMode?: string, isSQL92?: boolean) => {
          if (txWriteProbes.length < 32) {
            const probe = extractTxWriteProbe(statement, values);
            if (probe) txWriteProbes.push(probe);
          }
          return target.run(statement, values, transaction ?? false, returnMode, isSQL92);
        };
      }
      if (prop === 'execute') {
        return (statements: string, transaction?: boolean, isSQL92?: boolean) => {
          return target.execute(statements, transaction ?? false, isSQL92);
        };
      }
      if (prop === 'executeSet') {
        return (set: any[], transaction?: boolean, returnMode?: string, isSQL92?: boolean) => {
          return target.executeSet(set, transaction ?? false, returnMode, isSQL92);
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });

  // Handle nested transaction gracefully
  if (isTxActive) {
    return await fn(txDb);
  }

  await db.beginTransaction();
  try {
    const result = await fn(txDb);

    let activeBeforeCommit = true;
    try {
      const activeRes = await db.isTransactionActive();
      activeBeforeCommit = !!activeRes.result;
    } catch {
      activeBeforeCommit = true;
    }

    if (!activeBeforeCommit) {
      const verified = await verifyTxCommittedInDb(db, txWriteProbes, verifyCommitted);
      if (verified) {
        await saveStoreIfWeb();
        return result;
      }
      throw new Error('[DB] Transaction was closed prematurely before commitTransaction');
    }

    try {
      await db.commitTransaction();
    } catch (commitErr) {
      if (isNoActiveTransactionError(commitErr)) {
        const verified = await verifyTxCommittedInDb(db, txWriteProbes, verifyCommitted);
        if (verified) {
          await saveStoreIfWeb();
          return result;
        }
      }
      try {
        const activeAfterErr = await db.isTransactionActive();
        if (activeAfterErr.result) {
          await db.rollbackTransaction();
        }
      } catch (rollbackErr) {
        void logWarn('APP', '[DB] Transaction rollback after commit failure warning:', { where: 'connection.executeTransactionInternal' });
      }
      throw commitErr;
    }

    // Persist web store strictly AFTER commitTransaction() has succeeded
    await saveStoreIfWeb();
    return result;
  } catch (error) {
    let shouldRollback = true;
    try {
      const activeRes = await db.isTransactionActive();
      shouldRollback = !!activeRes.result;
    } catch {
      shouldRollback = typeof db.rollbackTransaction === 'function';
    }
    if (shouldRollback) {
      try {
        await db.rollbackTransaction();
      } catch (rollbackErr) {
        void logWarn('APP', '[DB] Transaction rollback warning:', { where: 'connection.executeTransactionInternal' });
      }
    }
    throw error;
  }
}

export interface DatabaseInitResult {
  isReady: boolean;
  dbName: string;
  isFallback: boolean;
  /** True when this launch created the database from nothing. */
  isNew: boolean;
}

/**
 * Initializes database connection, applies schema migrations, and seeds default data.
 */
export async function initDatabase(): Promise<DatabaseInitResult> {
  if (initPromise) {
    return initPromise;
  }

  const attempt = (async () => {
    const db = await getConnection();
    const tables = await db.query(
      "SELECT name FROM sqlite_master WHERE type='table' AND name = 'settings';"
    );
    const isNew = (tables.values || []).length === 0;
    await runMigrations(db, { skipBackup: isUsingNativeFallback() });
    await seedInTransaction(db);
    await saveStoreIfWeb();

    return {
      isReady: true,
      dbName: DB_NAME,
      isFallback: isUsingFallback,
      isNew,
    };
  })();
  initPromise = attempt;
  // A failed start must not be remembered, or "Try again" would replay the same failure
  attempt.catch(() => {
    if (initPromise === attempt) initPromise = null;
  });

  return attempt;
}

/** Seeds all starter rows or none, so a crash halfway cannot leave a partial category list. */
async function seedInTransaction(db: SQLiteDBConnection): Promise<void> {
  await db.beginTransaction();
  try {
    await seedDatabase(db, { withinTransaction: true });
    await db.commitTransaction();
  } catch (err) {
    try {
      await db.rollbackTransaction();
    } catch {
      void logWarn('APP', '[DB] Seed rollback warning:', { where: 'connection.seedInTransaction' });
    }
    throw err;
  }
}

/**
 * Closes the active database connection.
 */
export async function closeDatabase(): Promise<void> {
  if (activeDbConnection) {
    try {
      await saveStoreIfWeb();
      await activeDbConnection.close();
      if (sqliteConnection && !isUsingFallback) {
        await sqliteConnection.closeConnection(DB_NAME, false);
      }
    } catch (err) {
      void logWarn('APP', '[DB] Close error:', { where: 'connection.closeDatabase' });
    } finally {
      activeDbConnection = null;
      initPromise = null;
      connectionPromise = null;
    }
  }
}

export interface IntegrityCheckResult {
  ok: boolean;
  result?: string;
  durationMs: number;
  error?: string;
  isNative: boolean;
  isFallback: boolean;
}

/**
 * Runs a fast, non-blocking asynchronous integrity check (PRAGMA quick_check(1)).
 * Keeps cold start under budget by verifying B-tree structures in < 5ms.
 */
export async function checkDatabaseIntegrity(
  dbConnection?: SQLiteDBConnection
): Promise<IntegrityCheckResult> {
  const startTime = performance.now();
  const isNative = Capacitor.isNativePlatform();

  if (isNative && (isNativeCorrupt || (isUsingFallback && lastNativeConnectionError))) {
    const durationMs = performance.now() - startTime;
    return {
      ok: false,
      result: 'corruption_detected',
      durationMs,
      error: lastNativeConnectionError || 'Native SQLite database corrupted on open',
      isNative: true,
      isFallback: true,
    };
  }

  try {
    const db = dbConnection || activeDbConnection || (await getConnection());
    const res = await db.query('PRAGMA quick_check(1);');
    const durationMs = performance.now() - startTime;

    if (!res || !res.values || res.values.length === 0) {
      if (!isNative) {
        // In web fallback (jeep-sqlite / sql.js), PRAGMA quick_check may not return rows
        // Verify database responsiveness with a ping query
        const ping = await db.query('SELECT 1 as ping;');
        if (ping && ping.values && ping.values.length > 0) {
          return {
            ok: true,
            result: 'ok',
            durationMs,
            isNative: false,
            isFallback: isUsingFallback,
          };
        }
      }
      return {
        ok: false,
        result: 'empty',
        durationMs,
        error: 'No result returned from PRAGMA quick_check',
        isNative,
        isFallback: isUsingFallback,
      };
    }

    const firstRow = res.values[0];
    const val = String(Object.values(firstRow)[0] || '').trim();

    if (val.toLowerCase() === 'ok') {
      return {
        ok: true,
        result: 'ok',
        durationMs,
        isNative,
        isFallback: isUsingFallback,
      };
    } else {
      return {
        ok: false,
        result: val,
        durationMs,
        error: `Database integrity check failed: ${val}`,
        isNative,
        isFallback: isUsingFallback,
      };
    }
  } catch (err: any) {
    const durationMs = performance.now() - startTime;
    return {
      ok: false,
      result: 'exception',
      durationMs,
      error: err?.message || String(err),
      isNative,
      isFallback: isUsingFallback,
    };
  }
}

const NATIVE_DB_FILE = `${DB_NAME}SQLite.db`;

/** file:// URI of the native database, derived from the app's files directory. */
async function getNativeDatabaseUri(): Promise<string | null> {
  try {
    const { uri } = await Filesystem.getUri({ path: '', directory: Directory.Data });
    const appDir = uri.replace(/\/+$/, '').replace(/\/[^/]*$/, '');
    return appDir ? `${appDir}/databases/${NATIVE_DB_FILE}` : null;
  } catch {
    return null;
  }
}

async function fileExists(uri: string): Promise<boolean> {
  try {
    await Filesystem.stat({ path: uri });
    return true;
  } catch {
    return false;
  }
}

/**
 * Deletes the native database file. The plugin can only delete a database it has a connection for,
 * and it opens the file first, which a damaged file refuses. So: delete through the plugin while
 * registered, then remove whatever is left on disk by path.
 */
async function deleteNativeDatabaseFiles(keepDamagedCopy: boolean): Promise<void> {
  const dbUri = await getNativeDatabaseUri();

  if (keepDamagedCopy && dbUri && (await fileExists(dbUri))) {
    try {
      const { uri: copyUri } = await Filesystem.getUri({ path: 'damaged_database.bin', directory: Directory.Data });
      await Filesystem.deleteFile({ path: copyUri }).catch(() => undefined);
      await Filesystem.copy({ from: dbUri, to: copyUri });
    } catch {
      void logWarn('APP', '[DB] Could not set the damaged file aside:', { where: 'connection.deleteNativeDatabaseFiles' });
    }
  }

  if (!sqliteConnection) {
    sqliteConnection = new SQLiteConnection(CapacitorSQLite);
  }
  try {
    const registered = (await sqliteConnection.isConnection(DB_NAME, false)).result;
    if (!registered) {
      await sqliteConnection.createConnection(DB_NAME, false, 'no-encryption', 1, false);
    }
    await CapacitorSQLite.deleteDatabase({ database: DB_NAME, readonly: false });
  } catch {
    void logWarn('APP', '[DB] Plugin could not delete the database, removing the files directly:', { where: 'connection.deleteNativeDatabaseFiles' });
  }
  await dropNativeConnection();

  for (const suffix of dbUri ? ['', '-wal', '-shm', '-journal'] : []) {
    if (!(await fileExists(`${dbUri}${suffix}`))) continue;
    try {
      await Filesystem.deleteFile({ path: `${dbUri}${suffix}` });
    } catch {
      void logWarn('APP', '[DB] Could not remove a database file:', { where: 'connection.deleteNativeDatabaseFiles' });
    }
  }
  let remains = dbUri ? await fileExists(dbUri) : false;
  try {
    remains = remains || (await CapacitorSQLite.isDatabase({ database: DB_NAME })).result === true;
  } catch {
    // The file check above stands on its own
  }
  if (remains) {
    throw new Error("The damaged data file couldn't be removed. Close Sovane, open it again and retry.");
  }
}

/**
 * Closes the connection and, on a phone, deletes the database files so the next start is clean.
 * Throws when the old file is still there, because restoring into it would lose the restored data.
 */
export async function resetDatabaseConnection(options?: { keepDamagedCopy?: boolean }): Promise<void> {
  await closeDatabase();
  activeDbConnection = null;
  connectionPromise = null;
  initPromise = null;
  if (Capacitor.isNativePlatform()) {
    clearFallbackStorage(DB_NAME);
    await deleteNativeDatabaseFiles(options?.keepDamagedCopy === true);
  }
  isNativeCorrupt = false;
  lastNativeConnectionError = null;
  isUsingFallback = false;
}

/**
 * Diagnostic helper: Simulates database corruption for testing and verification.
 */
export function simulateCorruption(
  errorMessage: string = 'Simulated database corruption: file header corrupted'
): void {
  isNativeCorrupt = true;
  lastNativeConnectionError = errorMessage;
}

/**
 * Diagnostic helper: Clears simulated corruption state.
 */
export function clearSimulatedCorruption(): void {
  isNativeCorrupt = false;
  lastNativeConnectionError = null;
}
