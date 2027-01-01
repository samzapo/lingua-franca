import { isLanguageId } from '../vocab/languages';
import type { LanguageId } from '../vocab/types';

export type ReaderTheme = 'ivory' | 'white' | 'sepia' | 'dark';
export type FontFamily = 'serif' | 'book' | 'sans';
export type HighlightStyle = 'tint' | 'underline' | 'plain';
export type TranslitMode = 'off' | 'hover' | 'inline';
export type InlineGlossMode = 'off' | 'first' | 'always';
export type ReadingLayout = 'scroll' | 'page';

export interface AppSettings {
  /** Active installed language pack, or null when no language pack is active yet */
  activeLanguage: LanguageId | null;
  /** Target percentage of book words to translate (0..100%) */
  bookPercent: number;
  /** Translate multi-word phrases, contractions, and dynamic grammatical agreements */
  usePhrases: boolean;
  /** Optional in-browser neural full-sentence translation mode */
  neuralMode: boolean;
  showStress: boolean;
  translitMode: TranslitMode;
  inlineGlossMode: InlineGlossMode;
  highlightStyle: HighlightStyle;
  includeInflections: boolean;
  skipProperNouns: boolean;
  theme: ReaderTheme;
  fontFamily: FontFamily;
  fontSize: number;
  lineHeight: number;
  measureWidth: number;
  layout: ReadingLayout;
}

export interface BookProgress {
  chapterIndex: number;
  scrollRatio: number;
  pageIndex: number;
  updatedAt: number;
}

export interface CustomDictEntry {
  id: string;
  en: string;
  targetStress: string;
  gloss?: string;
  blacklisted?: boolean;
  createdAt: number;
}

export interface PersistedState {
  settings: AppSettings;
  excludedRanksByLang: Partial<Record<LanguageId, number[]>>;
  includedRanksByLang: Partial<Record<LanguageId, number[]>>;
  /** Temporary dictionary rank adds granted by hitting "Got it" on next-5% flashcards; cleared on +5% step-up */
  tempFlashcardRanksByLang: Partial<Record<LanguageId, number[]>>;
  customEntriesByLang: Partial<Record<LanguageId, CustomDictEntry[]>>;
  progressByBook: Record<string, BookProgress>;
  /** Most recently open book ID so refreshing resumes right where you left off */
  lastOpenedBookId: string | null;
}

const STORAGE_KEY = 'lingua_franca_state_v3';
const LEGACY_STORAGE_KEY_V2 = 'lingua_franca_state_v2';
const LEGACY_STORAGE_KEY_V1 = 'lingua_franca_state_v1';
const IDB_BACKUP_DB = 'lingua_franca_state_backup_v1';
const IDB_BACKUP_STORE = 'kv';
const IDB_BACKUP_KEY = 'state_v3';

export const DEFAULT_SETTINGS: AppSettings = {
  activeLanguage: null,
  bookPercent: 70,
  usePhrases: true,
  neuralMode: false,
  showStress: true,
  translitMode: 'hover',
  inlineGlossMode: 'off',
  highlightStyle: 'tint',
  includeInflections: true,
  skipProperNouns: true,
  theme: 'ivory',
  fontFamily: 'serif',
  fontSize: 19,
  lineHeight: 1.72,
  measureWidth: 680,
  layout: 'scroll',
};

interface LegacyCustomEntry {
  id: string;
  en: string;
  ruStress?: string;
  targetStress?: string;
  gloss?: string;
  blacklisted?: boolean;
  createdAt: number;
}

interface LegacyState {
  settings?: Partial<AppSettings>;
  excludedRanks?: number[];
  includedRanks?: number[];
  customEntries?: LegacyCustomEntry[];
  excludedRanksByLang?: Partial<Record<LanguageId, number[]>>;
  includedRanksByLang?: Partial<Record<LanguageId, number[]>>;
  tempFlashcardRanksByLang?: Partial<Record<LanguageId, number[]>>;
  customEntriesByLang?: Partial<Record<LanguageId, LegacyCustomEntry[]>>;
  progressByBook?: Record<string, BookProgress>;
  lastOpenedBookId?: string | null;
}

function normalizeCustomEntry(e: LegacyCustomEntry): CustomDictEntry | null {
  const ts = typeof e.targetStress === 'string' ? e.targetStress : e.ruStress;
  if (!e || typeof e.en !== 'string' || typeof ts !== 'string' || !e.en.trim() || !ts.trim()) {
    return null;
  }
  return {
    id: typeof e.id === 'string' ? e.id : `c_${Date.now()}`,
    en: e.en,
    targetStress: ts,
    gloss: typeof e.gloss === 'string' ? e.gloss : undefined,
    blacklisted: Boolean(e.blacklisted),
    createdAt: typeof e.createdAt === 'number' ? e.createdAt : Date.now(),
  };
}

export function normalizePersistedState(
  raw: Partial<PersistedState> | LegacyState | null | undefined
): PersistedState {
  const safe = (raw ?? {}) as LegacyState;
  const rawSettings = safe.settings ?? {};
  const activeLanguage: LanguageId | null = isLanguageId(rawSettings.activeLanguage)
    ? rawSettings.activeLanguage
    : null;

  const excludedRanksByLang: Partial<Record<LanguageId, number[]>> = {};
  if (safe.excludedRanksByLang && typeof safe.excludedRanksByLang === 'object') {
    for (const [k, v] of Object.entries(safe.excludedRanksByLang)) {
      if (isLanguageId(k) && Array.isArray(v)) excludedRanksByLang[k] = v;
    }
  } else if (Array.isArray(safe.excludedRanks) && safe.excludedRanks.length > 0) {
    excludedRanksByLang.ru = safe.excludedRanks;
  }

  const includedRanksByLang: Partial<Record<LanguageId, number[]>> = {};
  if (safe.includedRanksByLang && typeof safe.includedRanksByLang === 'object') {
    for (const [k, v] of Object.entries(safe.includedRanksByLang)) {
      if (isLanguageId(k) && Array.isArray(v)) includedRanksByLang[k] = v;
    }
  } else if (Array.isArray(safe.includedRanks) && safe.includedRanks.length > 0) {
    includedRanksByLang.ru = safe.includedRanks;
  }

  const tempFlashcardRanksByLang: Partial<Record<LanguageId, number[]>> = {};
  if (safe.tempFlashcardRanksByLang && typeof safe.tempFlashcardRanksByLang === 'object') {
    for (const [k, v] of Object.entries(safe.tempFlashcardRanksByLang)) {
      if (isLanguageId(k) && Array.isArray(v)) tempFlashcardRanksByLang[k] = v;
    }
  }

  const customEntriesByLang: Partial<Record<LanguageId, CustomDictEntry[]>> = {};
  if (safe.customEntriesByLang && typeof safe.customEntriesByLang === 'object') {
    for (const [k, v] of Object.entries(safe.customEntriesByLang)) {
      if (isLanguageId(k) && Array.isArray(v)) {
        customEntriesByLang[k] = v.map(normalizeCustomEntry).filter((x): x is CustomDictEntry => x !== null);
      }
    }
  } else if (Array.isArray(safe.customEntries) && safe.customEntries.length > 0) {
    customEntriesByLang.ru = safe.customEntries
      .map(normalizeCustomEntry)
      .filter((x): x is CustomDictEntry => x !== null);
  }

  return {
    settings: {
      ...DEFAULT_SETTINGS,
      ...rawSettings,
      activeLanguage,
      // Default to Reverse Diglot when a language pack is active; never arm without a pack
      neuralMode: activeLanguage !== null ? (rawSettings.neuralMode ?? true) : false,
    },
    excludedRanksByLang,
    includedRanksByLang,
    tempFlashcardRanksByLang,
    customEntriesByLang,
    progressByBook:
      safe.progressByBook && typeof safe.progressByBook === 'object'
        ? safe.progressByBook
        : {},
    lastOpenedBookId:
      typeof safe.lastOpenedBookId === 'string' && safe.lastOpenedBookId
        ? safe.lastOpenedBookId
        : null,
  };
}

export function loadPersistedState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return normalizePersistedState(JSON.parse(raw) as LegacyState);
    }
    const v2 = localStorage.getItem(LEGACY_STORAGE_KEY_V2);
    if (v2) {
      const migrated = normalizePersistedState(JSON.parse(v2) as LegacyState);
      savePersistedState(migrated);
      return migrated;
    }
    const v1 = localStorage.getItem(LEGACY_STORAGE_KEY_V1);
    if (v1) {
      const migrated = normalizePersistedState(JSON.parse(v1) as LegacyState);
      savePersistedState(migrated);
      return migrated;
    }
    return normalizePersistedState(null);
  } catch {
    return normalizePersistedState(null);
  }
}

function writeIdbStateBackup(state: PersistedState): void {
  if (typeof indexedDB === 'undefined') return;
  try {
    const req = indexedDB.open(IDB_BACKUP_DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_BACKUP_STORE)) {
        db.createObjectStore(IDB_BACKUP_STORE);
      }
    };
    req.onsuccess = () => {
      try {
        const db = req.result;
        const tx = db.transaction(IDB_BACKUP_STORE, 'readwrite');
        tx.objectStore(IDB_BACKUP_STORE).put(state, IDB_BACKUP_KEY);
      } catch {
        // Ignore backup write failures
      }
    };
  } catch {
    // Ignore backup errors
  }
}

export function loadIdbStateBackup(): Promise<PersistedState | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_BACKUP_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_BACKUP_STORE)) {
          db.createObjectStore(IDB_BACKUP_STORE);
        }
      };
      req.onsuccess = () => {
        try {
          const db = req.result;
          const tx = db.transaction(IDB_BACKUP_STORE, 'readonly');
          const getReq = tx.objectStore(IDB_BACKUP_STORE).get(IDB_BACKUP_KEY);
          getReq.onsuccess = () => {
            const val = getReq.result as LegacyState | undefined;
            resolve(val ? normalizePersistedState(val) : null);
          };
          getReq.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function savePersistedState(state: PersistedState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in private browsing
  }
  writeIdbStateBackup(state);
}
