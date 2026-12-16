/**
 * SpendSense v2 - Web Storage Fallback for Receipts & Files
 * IndexedDB backed storage for web/desktop browser environments,
 * with in-memory fallback for headless/Node/test environments.
 */

const DB_NAME = 'spendsense_files_db';
const DB_VERSION = 1;
const STORE_NAME = 'receipts';

let dbPromise: Promise<IDBDatabase> | null = null;
const inMemoryStore = new Map<string, StoredReceiptFile>();

function isIndexedDBAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function getIDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    if (!isIndexedDBAvailable()) {
      return reject(new Error('IndexedDB is not supported in this environment.'));
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onerror = () => {
      reject(request.error || new Error('Failed to open IndexedDB for files'));
    };
  });

  return dbPromise;
}

export interface StoredReceiptFile {
  id: string; // key e.g. "rcpt_exp123_17000000.png"
  name: string;
  blob: Blob;
  mimeType: string;
  size: number;
  createdAt: number;
}

export async function saveFileToWebStore(file: StoredReceiptFile): Promise<void> {
  if (!isIndexedDBAvailable()) {
    inMemoryStore.set(file.id, file);
    return;
  }
  const db = await getIDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(file);

    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function getFileFromWebStore(id: string): Promise<StoredReceiptFile | null> {
  if (!isIndexedDBAvailable()) {
    return inMemoryStore.get(id) || null;
  }
  const db = await getIDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(id);

    req.onsuccess = () => {
      resolve(req.result || null);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function deleteFileFromWebStore(id: string): Promise<boolean> {
  if (!isIndexedDBAvailable()) {
    return inMemoryStore.delete(id);
  }
  const db = await getIDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(id);

    req.onsuccess = () => resolve(true);
    req.onerror = () => reject(req.error);
  });
}

export async function getAllFileIdsFromWebStore(): Promise<string[]> {
  if (!isIndexedDBAvailable()) {
    return Array.from(inMemoryStore.keys());
  }
  const db = await getIDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAllKeys();

    req.onsuccess = () => {
      resolve((req.result as string[]) || []);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function getAllFilesFromWebStore(): Promise<StoredReceiptFile[]> {
  if (!isIndexedDBAvailable()) {
    return Array.from(inMemoryStore.values());
  }
  const db = await getIDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();

    req.onsuccess = () => {
      resolve((req.result as StoredReceiptFile[]) || []);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function clearWebStore(): Promise<void> {
  if (!isIndexedDBAvailable()) {
    inMemoryStore.clear();
    return;
  }
  const db = await getIDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.clear();

    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}
