import { resolvePackUrl } from './languages';
import type { CompactVocabRow, LanguageId, LanguagePackFile } from './types';

export interface InstalledPackInfo {
  lang: LanguageId;
  version: number;
  entryCount: number;
  rawBytes: number;
  installedAt: number;
}

interface StoredPackRecord extends InstalledPackInfo {
  rows: CompactVocabRow[];
}

const DB_NAME = 'lingua_franca_packs_v1';
const DB_VERSION = 1;
const STORE_PACKS = 'packs';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openPacksDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_PACKS)) {
          db.createObjectStore(STORE_PACKS, { keyPath: 'lang' });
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

export async function listInstalledPacks(): Promise<InstalledPackInfo[]> {
  const db = await openPacksDb();
  if (!db) return [];

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PACKS, 'readonly');
      const req = tx.objectStore(STORE_PACKS).getAll();
      req.onsuccess = () => {
        const rows = (req.result as StoredPackRecord[] | undefined) ?? [];
        resolve(
          rows.map(({ lang, version, entryCount, rawBytes, installedAt }) => ({
            lang,
            version,
            entryCount,
            rawBytes,
            installedAt,
          }))
        );
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function loadPackFromCache(lang: LanguageId): Promise<LanguagePackFile | null> {
  const db = await openPacksDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PACKS, 'readonly');
      const req = tx.objectStore(STORE_PACKS).get(lang);
      req.onsuccess = () => {
        const rec = req.result as StoredPackRecord | undefined;
        if (!rec || !Array.isArray(rec.rows) || rec.rows.length === 0) {
          resolve(null);
          return;
        }
        resolve({ version: rec.version, lang: rec.lang, rows: rec.rows });
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function savePackToCache(record: StoredPackRecord): Promise<void> {
  const db = await openPacksDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_PACKS, 'readwrite');
      tx.objectStore(STORE_PACKS).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function removeInstalledPack(lang: LanguageId): Promise<boolean> {
  const db = await openPacksDb();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PACKS, 'readwrite');
      tx.objectStore(STORE_PACKS).delete(lang);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function parsePackPayload(lang: LanguageId, jsonText: string): LanguagePackFile {
  const parsed = JSON.parse(jsonText) as LanguagePackFile | CompactVocabRow[];
  if (Array.isArray(parsed)) {
    return { version: 1, lang, rows: parsed };
  }
  if (!parsed || !Array.isArray(parsed.rows) || parsed.rows.length === 0) {
    throw new Error(`Invalid language pack format for "${lang}".`);
  }
  return {
    version: typeof parsed.version === 'number' ? parsed.version : 1,
    lang,
    rows: parsed.rows,
  };
}

/**
 * Download an opt-in language pack on demand, report streaming progress, and cache it
 * in IndexedDB so future launches work 100% offline.
 */
export async function downloadAndInstallPack(
  lang: LanguageId,
  onProgress?: (pct: number, loadedBytes: number, totalBytes: number) => void
): Promise<LanguagePackFile> {
  const url = resolvePackUrl(lang);
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) {
    throw new Error(`Could not download ${lang.toUpperCase()} pack (HTTP ${res.status}).`);
  }

  const contentLength = Number(res.headers.get('content-length') || 0);
  let text = '';
  let rawBytes = 0;

  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        rawBytes += value.byteLength;
        const pct =
          contentLength > 0 ? Math.min(99, Math.round((rawBytes / contentLength) * 100)) : 50;
        onProgress?.(pct, rawBytes, contentLength);
      }
    }
    const merged = new Uint8Array(rawBytes);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    text = new TextDecoder('utf-8').decode(merged);
  } else {
    text = await res.text();
    rawBytes = new TextEncoder().encode(text).byteLength;
  }

  const pack = parsePackPayload(lang, text);
  onProgress?.(100, rawBytes, rawBytes);

  await savePackToCache({
    lang,
    version: pack.version,
    entryCount: pack.rows.length,
    rawBytes,
    installedAt: Date.now(),
    rows: pack.rows,
  });

  try {
    void navigator.storage?.persist?.().catch(() => {});
  } catch {
    // Ignore unsupported storage persistence API
  }

  return pack;
}
