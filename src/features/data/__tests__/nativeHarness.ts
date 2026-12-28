/**
 * An in-memory Android phone for the data tests.
 *
 * Installs the real @capacitor/core native bridge (window.androidBridge + PluginHeaders +
 * nativePromise) with a fake disk behind it, so app code runs its native branches unchanged.
 * Follows @capacitor-community/sqlite v7: a database can only be deleted while a connection is
 * registered, and deleting opens the file first, which a damaged file refuses.
 *
 * Call installPhone() before importing any app module.
 */

import fs from 'node:fs';
import path from 'node:path';
import initSqlJs from 'sql.js';

const ROOTS: Record<string, string> = {
  DATA: '/data/app/files',
  LIBRARY: '/data/app/files',
  CACHE: '/data/app/cache',
  EXTERNAL: '/sdcard/Android/data/app/files',
  DOCUMENTS: '/sdcard/Documents',
};
export const DB_FILE = '/data/app/databases/spendsense_v2SQLite.db';

interface DiskFile {
  data: Uint8Array;
  mtime: number;
}
type PluginMethods = Record<string, (options: any) => any>;

export interface Phone {
  disk: Map<string, DiskFile>;
  calls: Array<{ plugin: string; method: string; options: any }>;
  /** How many of the next database opens fail even though the file is fine. */
  failOpens: number;
  /** When true, removing the database file by path or plugin silently leaves it there. */
  lockDatabaseFile: boolean;
  /** Paths (or parts of them) whose reads fail. */
  failReads: string[];
  /** Paths (or parts of them) whose writes fail. */
  failWrites: string[];
  put: (dir: keyof typeof ROOTS, rel: string, data: string | Uint8Array) => void;
  text: (dir: keyof typeof ROOTS, rel: string) => string | null;
  list: (dir: keyof typeof ROOTS, rel?: string) => string[];
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const SQLITE_MAGIC = 'SQLite format 3';

export async function installPhone(extraPlugins: Record<string, PluginMethods> = {}): Promise<Phone> {
  const SQL: any = await initSqlJs({
    wasmBinary: fs.readFileSync(path.resolve(process.cwd(), 'node_modules/sql.js/dist/sql-wasm.wasm')) as any,
  } as any);

  const disk = new Map<string, DiskFile>();
  const connections = new Map<string, { db: any; open: boolean; inTx: boolean }>();

  const abs = (options: any): string => {
    const raw = String(options.path ?? '');
    if (raw.startsWith('file://')) return raw.slice('file://'.length);
    if (!options.directory) throw new Error(`Invalid path: ${raw}`);
    const joined = `${ROOTS[options.directory]}/${raw}`.replace(/\/+/g, '/').replace(/\/$/, '');
    return joined;
  };
  const matches = (list: string[], p: string) => list.some((part) => p.includes(part));
  const isDir = (p: string) => [...disk.keys()].some((k) => k.startsWith(`${p}/`));

  const phone: Phone = {
    disk,
    calls: [],
    failOpens: 0,
    lockDatabaseFile: false,
    failReads: [],
    failWrites: [],
    put: (dir, rel, data) => {
      disk.set(`${ROOTS[dir]}/${rel}`, {
        data: typeof data === 'string' ? encoder.encode(data) : data,
        mtime: Date.now(),
      });
    },
    text: (dir, rel) => {
      const f = disk.get(`${ROOTS[dir]}/${rel}`);
      return f ? decoder.decode(f.data) : null;
    },
    list: (dir, rel = '') => {
      const base = `${ROOTS[dir]}/${rel ? `${rel}/` : ''}`;
      return [...disk.keys()].filter((k) => k.startsWith(base)).map((k) => k.slice(base.length)).sort();
    },
  };

  const filesystem: PluginMethods = {
    writeFile: (o) => {
      const p = abs(o);
      if (matches(phone.failWrites, p)) throw new Error('EACCES: permission denied');
      const data = o.encoding
        ? encoder.encode(o.data)
        : new Uint8Array(Buffer.from(String(o.data).replace(/^data:[^,]*,/, ''), 'base64'));
      disk.set(p, { data, mtime: Date.now() });
      return { uri: `file://${p}` };
    },
    appendFile: (o) => {
      const p = abs(o);
      const prev = disk.get(p)?.data ?? new Uint8Array();
      const next = encoder.encode(o.data);
      const merged = new Uint8Array(prev.length + next.length);
      merged.set(prev);
      merged.set(next, prev.length);
      disk.set(p, { data: merged, mtime: Date.now() });
    },
    readFile: (o) => {
      const p = abs(o);
      if (matches(phone.failReads, p)) throw new Error('EIO: read failed');
      const f = disk.get(p);
      if (!f) throw new Error(`File does not exist: ${p}`);
      return { data: o.encoding ? decoder.decode(f.data) : Buffer.from(f.data).toString('base64') };
    },
    readdir: (o) => {
      const p = abs(o);
      if (matches(phone.failReads, `${p}/`)) throw new Error('EIO: read failed');
      if (!isDir(p)) throw new Error('Directory does not exist');
      const seen = new Map<string, any>();
      for (const [key, f] of disk) {
        if (!key.startsWith(`${p}/`)) continue;
        const [name, ...rest] = key.slice(p.length + 1).split('/');
        seen.set(name, {
          name,
          type: rest.length > 0 ? 'directory' : 'file',
          size: f.data.length,
          mtime: f.mtime,
          uri: `file://${p}/${name}`,
        });
      }
      return { files: [...seen.values()] };
    },
    stat: (o) => {
      const p = abs(o);
      const f = disk.get(p);
      if (f) return { type: 'file', size: f.data.length, mtime: f.mtime, uri: `file://${p}` };
      if (isDir(p)) return { type: 'directory', size: 0, mtime: 0, uri: `file://${p}` };
      throw new Error(`File does not exist: ${p}`);
    },
    deleteFile: (o) => {
      const p = abs(o);
      if (!disk.has(p)) throw new Error(`File does not exist: ${p}`);
      if (phone.lockDatabaseFile && p === DB_FILE) throw new Error('Unable to delete file');
      disk.delete(p);
    },
    getUri: (o) => ({ uri: `file://${abs(o)}` }),
    mkdir: () => undefined,
    rmdir: (o) => {
      const p = abs(o);
      if (!isDir(p)) throw new Error('Directory does not exist');
      for (const key of [...disk.keys()]) if (key.startsWith(`${p}/`)) disk.delete(key);
    },
    copy: (o) => {
      const from = abs({ path: o.from, directory: o.directory });
      const to = abs({ path: o.to, directory: o.toDirectory ?? o.directory });
      const f = disk.get(from);
      if (!f) throw new Error('File does not exist');
      disk.set(to, { data: f.data.slice(), mtime: Date.now() });
      return { uri: `file://${to}` };
    },
  };

  const conn = (o: any) => connections.get(o.database);
  const openConn = (o: any) => {
    const c = conn(o);
    if (!c || !c.open) throw new Error(`database ${o.database} not opened`);
    return c;
  };
  const persist = (c: { db: any }) => disk.set(DB_FILE, { data: c.db.export(), mtime: Date.now() });
  const openFile = (c: { db: any; open: boolean; inTx: boolean }) => {
    if (phone.failOpens > 0) {
      phone.failOpens -= 1;
      throw new Error('database is locked');
    }
    const existing = disk.get(DB_FILE);
    if (existing && !decoder.decode(existing.data.slice(0, 15)).startsWith(SQLITE_MAGIC)) {
      throw new Error('file is not a database (code 26)');
    }
    c.db = existing ? new SQL.Database(existing.data) : new SQL.Database();
    c.open = true;
    c.inTx = false;
    if (!existing) disk.set(DB_FILE, { data: encoder.encode(SQLITE_MAGIC), mtime: Date.now() });
  };
  const withTx = (c: any, tx: boolean, fn: () => any) => {
    if (tx) {
      if (c.inTx) throw new Error('BeginTransaction: Already in transaction');
      c.db.exec('BEGIN;');
      c.inTx = true;
    }
    try {
      const result = fn();
      if (tx) c.db.exec('COMMIT;');
      return result;
    } catch (err) {
      if (tx) c.db.exec('ROLLBACK;');
      throw err;
    } finally {
      if (tx) c.inTx = false;
    }
  };
  const clean = (values: any) => (Array.isArray(values) ? values.map((v) => (v === undefined ? null : v)) : []);

  const sqlite: PluginMethods = {
    checkConnectionsConsistency: () => ({ result: false }),
    isConnection: (o) => ({ result: connections.has(o.database) }),
    isDatabase: () => ({ result: disk.has(DB_FILE) }),
    createConnection: (o) => {
      if (connections.has(o.database)) throw new Error('Connection already exists');
      connections.set(o.database, { db: null, open: false, inTx: false });
    },
    closeConnection: (o) => {
      const c = conn(o);
      if (!c) throw new Error('No available connection for database');
      if (c.open) persist(c);
      connections.delete(o.database);
    },
    isDBOpen: (o) => {
      if (!conn(o)) throw new Error('No available connection for database');
      return { result: conn(o)!.open };
    },
    open: (o) => {
      const c = conn(o);
      if (!c) throw new Error('No available connection for database');
      openFile(c);
    },
    close: (o) => {
      const c = conn(o);
      if (!c) throw new Error('No available connection for database');
      if (c.open) {
        persist(c);
        c.open = false;
      }
    },
    deleteDatabase: (o) => {
      const c = conn(o);
      if (!c) throw new Error(`No available connection for database ${o.database}`);
      if (disk.has(DB_FILE) && !c.open) openFile(c);
      c.open = false;
      if (phone.lockDatabaseFile) throw new Error('Failed in deleteDB');
      disk.delete(DB_FILE);
    },
    beginTransaction: (o) => {
      const c = openConn(o);
      if (c.inTx) throw new Error('BeginTransaction: Already in transaction');
      c.db.exec('BEGIN;');
      c.inTx = true;
      return { changes: { changes: 0 } };
    },
    commitTransaction: (o) => {
      const c = openConn(o);
      if (!c.inTx) throw new Error('CommitTransaction: No transaction active');
      c.db.exec('COMMIT;');
      c.inTx = false;
      return { changes: { changes: 0 } };
    },
    rollbackTransaction: (o) => {
      const c = openConn(o);
      if (c.inTx) c.db.exec('ROLLBACK;');
      c.inTx = false;
      return { changes: { changes: 0 } };
    },
    isTransactionActive: (o) => ({ result: openConn(o).inTx }),
    execute: (o) => {
      const c = openConn(o);
      // sql.js would accept these, but they cannot run inside the wrapping transaction
      if (/journal_mode|synchronous/i.test(o.statements)) return { changes: { changes: 0 } };
      withTx(c, o.transaction !== false, () => c.db.exec(o.statements));
      return { changes: { changes: 0 } };
    },
    run: (o) => {
      const c = openConn(o);
      return withTx(c, o.transaction !== false, () => {
        c.db.run(o.statement, clean(o.values));
        return { changes: { changes: c.db.getRowsModified(), lastId: 0, values: [] } };
      });
    },
    query: (o) => {
      const c = openConn(o);
      const stmt = c.db.prepare(o.statement);
      if (Array.isArray(o.values) && o.values.length > 0) stmt.bind(clean(o.values));
      const rows: any[] = [];
      while (stmt.step()) rows.push(stmt.getAsObject());
      stmt.free();
      return { values: rows };
    },
  };

  const plugins: Record<string, PluginMethods> = {
    Filesystem: filesystem,
    CapacitorSQLite: sqlite,
    Share: { canShare: () => ({ value: true }), share: () => ({}) },
    ...extraPlugins,
  };

  const store = new Map<string, string>();
  const storage = {
    get length() {
      return store.size;
    },
    key: (i: number) => [...store.keys()][i] ?? null,
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  };
  const g = globalThis as any;
  Object.defineProperty(g, 'localStorage', { value: storage, configurable: true });
  Object.defineProperty(g, 'sessionStorage', { value: { ...storage, clear: () => undefined }, configurable: true });
  g.window = g;
  g.androidBridge = {};
  g.Capacitor = {
    PluginHeaders: Object.entries(plugins).map(([name, methods]) => ({
      name,
      methods: Object.keys(methods).map((m) => ({ name: m, rtype: 'promise' })),
    })),
    nativePromise: async (plugin: string, method: string, options: any = {}) => {
      phone.calls.push({ plugin, method, options });
      // A disk or plugin call always comes back later, never in the same tick
      await Promise.resolve();
      return plugins[plugin][method](options);
    },
    nativeCallback: () => undefined,
  };

  return phone;
}

let failures = 0;
let count = 0;

/** Runs one named check and reports it. A failure is counted, not thrown, so every check runs. */
export async function check(name: string, fn: () => Promise<void> | void): Promise<void> {
  count += 1;
  try {
    await fn();
    console.log(`  [PASS] ${name}`);
  } catch (err: any) {
    failures += 1;
    console.error(`  [FAIL] ${name}\n         ${String(err?.message || err).split('\n').slice(0, 6).join('\n         ')}`);
  }
}

export function finish(suite: string): void {
  console.log(`${suite}: ${count - failures} passed, ${failures} failed`);
  process.exit(failures > 0 ? 1 : 0);
}
