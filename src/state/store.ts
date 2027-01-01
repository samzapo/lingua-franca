export type ReaderTheme = 'ivory' | 'white' | 'sepia' | 'dark';
export type FontFamily = 'serif' | 'book' | 'sans';
export type HighlightStyle = 'tint' | 'underline' | 'plain';
export type TranslitMode = 'off' | 'hover' | 'inline';
export type InlineGlossMode = 'off' | 'first' | 'always';
export type ReadingLayout = 'scroll' | 'page';

export interface AppSettings {
  /** Target percentage of book words to translate (0..100%) */
  bookPercent: number;
  /** Translate multi-word phrases, contractions, and dynamic grammatical agreements */
  usePhrases: boolean;
  /** Optional in-browser neural full-sentence translation mode (loads Xenova/opus-mt-en-ru on demand) */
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
  ruStress: string;
  gloss?: string;
  createdAt: number;
}

export interface PersistedState {
  settings: AppSettings;
  excludedRanks: number[];
  includedRanks: number[];
  customEntries: CustomDictEntry[];
  progressByBook: Record<string, BookProgress>;
  /** Most recently open book ID so refreshing resumes right where you left off */
  lastOpenedBookId: string | null;
}

const STORAGE_KEY = 'lingua_franca_state_v2';
const LEGACY_STORAGE_KEY_V1 = 'lingua_franca_state_v1';
const IDB_BACKUP_DB = 'lingua_franca_state_backup_v1';
const IDB_BACKUP_STORE = 'kv';
const IDB_BACKUP_KEY = 'state';

export const DEFAULT_SETTINGS: AppSettings = {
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

export function normalizePersistedState(raw: Partial<PersistedState> | null | undefined): PersistedState {
  const safe = raw ?? {};
  return {
    settings: {
      ...DEFAULT_SETTINGS,
      ...(safe.settings ?? {}),
    },
    excludedRanks: Array.isArray(safe.excludedRanks) ? safe.excludedRanks : [],
    includedRanks: Array.isArray(safe.includedRanks) ? safe.includedRanks : [],
    customEntries: Array.isArray(safe.customEntries) ? safe.customEntries : [],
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
      return normalizePersistedState(JSON.parse(raw) as Partial<PersistedState>);
    }
    // Migrate older v1 state seamlessly if present
    const legacy = localStorage.getItem(LEGACY_STORAGE_KEY_V1);
    if (legacy) {
      const parsed = JSON.parse(legacy) as Partial<PersistedState> & {
        settings?: Partial<AppSettings> & { wordLimit?: number };
      };
      const migrated = normalizePersistedState(parsed);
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

/** Restore settings/dictionary backup from IndexedDB if localStorage was cleared independently. */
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
            const val = getReq.result as Partial<PersistedState> | undefined;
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
