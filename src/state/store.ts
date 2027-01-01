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
}

const STORAGE_KEY = 'lingua_franca_state_v2';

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

export function loadPersistedState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        settings: { ...DEFAULT_SETTINGS },
        excludedRanks: [],
        includedRanks: [],
        customEntries: [],
        progressByBook: {},
      };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    return {
      settings: {
        ...DEFAULT_SETTINGS,
        ...(parsed.settings ?? {}),
      },
      excludedRanks: Array.isArray(parsed.excludedRanks) ? parsed.excludedRanks : [],
      includedRanks: Array.isArray(parsed.includedRanks) ? parsed.includedRanks : [],
      customEntries: Array.isArray(parsed.customEntries) ? parsed.customEntries : [],
      progressByBook:
        parsed.progressByBook && typeof parsed.progressByBook === 'object'
          ? parsed.progressByBook
          : {},
    };
  } catch {
    return {
      settings: { ...DEFAULT_SETTINGS },
      excludedRanks: [],
      includedRanks: [],
      customEntries: [],
      progressByBook: {},
    };
  }
}

export function savePersistedState(state: PersistedState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in private browsing
  }
}
