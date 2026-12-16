/**
 * SpendSense v2 - Database Utilities
 */

/**
 * Generates a clean collision-resistant ID with an optional prefix.
 */
export function generateId(prefix?: string): string {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).substring(2, 9);
  return prefix ? `${prefix}_${timestamp}_${random}` : `${timestamp}_${random}`;
}

/**
 * Normalizes boolean or numeric flags to 0 or 1 for SQLite.
 */
export function toSqliteBool(val?: boolean | number): number {
  if (val === undefined || val === null) return 0;
  return val ? 1 : 0;
}
