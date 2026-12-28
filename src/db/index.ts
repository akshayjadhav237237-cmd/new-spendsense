/**
 * SpendSense v2 - Database Layer
 * Native SQLite with WAL mode, atomic transactions, schema migrations, seeds, and typed repositories.
 */

// Connection & Transaction Runner
export {
  DB_NAME,
  getConnection,
  getDb,
  runInTransaction,
  initDatabase,
  closeDatabase,
  saveStoreIfWeb,
  checkDatabaseIntegrity,
  resetDatabaseConnection,
  isUsingNativeFallback,
  simulateCorruption,
  clearSimulatedCorruption,
} from './connection';
export type { DatabaseInitResult, IntegrityCheckResult } from './connection';
export { openDatabase, SLOW_START_MS } from './startup';

// Types
export * from './types';

// Schema & Migrations
export { SCHEMA_V1, PRAGMAS, MIGRATIONS_TABLE, EXTRA_USER_DATA_TABLES } from './schema';
export { runMigrations, migrations } from './migrations';
export type { Migration } from './migrations';

// Seeds
export { seedDatabase, DEFAULT_CATEGORIES, DEFAULT_SETTINGS } from './seeds';

// Repositories
export * from './repositories';

// Utilities
export { generateId, toSqliteBool } from './utils';
