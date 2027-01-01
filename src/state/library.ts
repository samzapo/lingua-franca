import type { ParsedBook } from '../mobi/types';

export interface LibraryBookSummary {
  id: string;
  title: string;
  author: string;
  format: ParsedBook['metadata']['format'];
  chapterCount: number;
  totalWords: number;
  savedAt: number;
  lastOpenedAt: number;
}

interface StoredBookRecord {
  id: string;
  book: ParsedBook;
  savedAt: number;
  lastOpenedAt: number;
}

const DB_NAME = 'lingua_franca_library_v1';
const DB_VERSION = 1;
const STORE_BOOKS = 'books';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openLibraryDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_BOOKS)) {
          db.createObjectStore(STORE_BOOKS, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

/** Ask browser to treat stored books & personal dictionary as persistent when supported. */
export function requestPersistentStorage(): void {
  try {
    void navigator.storage?.persist?.().catch(() => {});
  } catch {
    // Ignore on unsupported browsers
  }
}

export async function saveBookToLibrary(book: ParsedBook): Promise<boolean> {
  const db = await openLibraryDb();
  if (!db) return false;
  requestPersistentStorage();

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_BOOKS, 'readwrite');
      const store = tx.objectStore(STORE_BOOKS);
      const getReq = store.get(book.id);
      getReq.onsuccess = () => {
        const existing = getReq.result as StoredBookRecord | undefined;
        const now = Date.now();
        const rec: StoredBookRecord = {
          id: book.id,
          book,
          savedAt: existing?.savedAt ?? now,
          lastOpenedAt: now,
        };
        store.put(rec);
      };
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function touchBookInLibrary(id: string): Promise<void> {
  const db = await openLibraryDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_BOOKS, 'readwrite');
      const store = tx.objectStore(STORE_BOOKS);
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        const existing = getReq.result as StoredBookRecord | undefined;
        if (existing) {
          existing.lastOpenedAt = Date.now();
          store.put(existing);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadBookFromLibrary(id: string): Promise<ParsedBook | null> {
  const db = await openLibraryDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_BOOKS, 'readonly');
      const req = tx.objectStore(STORE_BOOKS).get(id);
      req.onsuccess = () => {
        const rec = req.result as StoredBookRecord | undefined;
        resolve(rec?.book ?? null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function listLibraryBooks(): Promise<LibraryBookSummary[]> {
  const db = await openLibraryDb();
  if (!db) return [];

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_BOOKS, 'readonly');
      const req = tx.objectStore(STORE_BOOKS).getAll();
      req.onsuccess = () => {
        const rows = (req.result as StoredBookRecord[] | undefined) ?? [];
        const summaries: LibraryBookSummary[] = rows.map((r) => ({
          id: r.id,
          title: r.book.metadata.title,
          author: r.book.metadata.author,
          format: r.book.metadata.format,
          chapterCount: r.book.chapters.length,
          totalWords: r.book.totalWords,
          savedAt: r.savedAt,
          lastOpenedAt: r.lastOpenedAt,
        }));
        summaries.sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
        resolve(summaries);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function deleteBookFromLibrary(id: string): Promise<boolean> {
  const db = await openLibraryDb();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_BOOKS, 'readwrite');
      tx.objectStore(STORE_BOOKS).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}
