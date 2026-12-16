/**
 * SpendSense v2.3.0 - Lightweight SWR Query Cache & Request Coalescer
 *
 * Ensures switching tabs renders cached records synchronously on the first frame,
 * deduplicates simultaneous identical hook queries, and avoids redundant SQLite
 * re-queries while a cache entry remains fresh (invalidated immediately on writes).
 */

interface CacheEntry<T> {
  value: T;
  fetchedAt: number;
}

const DEFAULT_STALE_TIME_MS = 30_000;

const cacheStore = new Map<string, CacheEntry<unknown>>();
const inFlightStore = new Map<string, Promise<unknown>>();

export function getCachedData<T>(key: string): T | undefined {
  return cacheStore.get(key)?.value as T | undefined;
}

export function isCacheFresh(key: string, maxAgeMs = DEFAULT_STALE_TIME_MS): boolean {
  const entry = cacheStore.get(key);
  if (!entry) return false;
  return Date.now() - entry.fetchedAt < maxAgeMs;
}

export function setCachedData<T>(key: string, value: T): void {
  cacheStore.set(key, { value, fetchedAt: Date.now() });
}

export function invalidateCachePrefix(prefix: string): void {
  for (const key of cacheStore.keys()) {
    if (key.startsWith(prefix)) {
      cacheStore.delete(key);
    }
  }
}

export function invalidateAllCaches(): void {
  cacheStore.clear();
  inFlightStore.clear();
}

export async function coalesceQuery<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const existing = inFlightStore.get(key) as Promise<T> | undefined;
  if (existing) {
    return existing;
  }

  const promise = fetcher()
    .then((result) => {
      cacheStore.set(key, { value: result, fetchedAt: Date.now() });
      return result;
    })
    .finally(() => {
      if (inFlightStore.get(key) === promise) {
        inFlightStore.delete(key);
      }
    });

  inFlightStore.set(key, promise);
  return promise;
}
