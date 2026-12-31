export type PartOfSpeech =
  | 'pron'
  | 'prep'
  | 'conj'
  | 'part'
  | 'adv'
  | 'verb'
  | 'noun'
  | 'adj'
  | 'num'
  | 'det'
  | 'intj';

export interface VocabEntry {
  rank: number;
  ru: string;
  ruStress: string;
  pos: PartOfSpeech;
  gloss: string;
  en: string[];
  translit: string;
  translitPlain: string;
}

export interface WeaveOptions {
  /** Include words with rank <= wordLimit (e.g. 50..1000) */
  wordLimit: number;
  /** Match English plurals, past tense, -ing, and irregular forms */
  includeInflections: boolean;
  /** Skip mid-sentence capitalized words (likely proper nouns like Mr. White or May) */
  skipProperNouns: boolean;
  /** Specific ranks the user has hidden / marked mastered (excluded from weaving) */
  excludedRanks: ReadonlySet<number>;
  /** Specific ranks the user explicitly force-enabled even above wordLimit */
  includedRanks: ReadonlySet<number>;
}

export type WeaveToken =
  | {
      kind: 'text';
      value: string;
    }
  | {
      kind: 'ru';
      /** Original English token as it appeared in the text */
      original: string;
      /** Matched lowercase base English trigger */
      matchedBase: string;
      /** Whether matched through inflection rather than exact trigger */
      inflected: boolean;
      /** Matched Russian vocabulary entry */
      entry: VocabEntry;
      /** Display text preserving source capitalization (without stress) */
      ruDisplay: string;
      /** Display text preserving source capitalization (with stress) */
      ruStressDisplay: string;
      /** Transliteration preserving source capitalization (with stress) */
      translitDisplay: string;
      /** Transliteration preserving source capitalization (without stress) */
      translitPlainDisplay: string;
    };

export interface BookVocabStats {
  totalWords: number;
  wovenWords: number;
  coveragePct: number;
  uniqueRanksUsed: number;
  /** Frequency map of rank -> total occurrence count inside the woven text */
  countsByRank: Map<number, number>;
}
