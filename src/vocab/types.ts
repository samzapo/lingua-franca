export type PosCode = 'n' | 'v' | 'a' | 'd' | 'p' | 'c' | 'r' | 'm' | 't' | 'i';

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

export const POS_CODE_TO_POS: Record<PosCode, PartOfSpeech> = {
  n: 'noun',
  v: 'verb',
  a: 'adj',
  d: 'adv',
  p: 'prep',
  c: 'conj',
  r: 'pron',
  m: 'num',
  t: 'part',
  i: 'intj',
};

/** Compact OpenRussian verb conjugation table */
export interface VerbForms {
  pastM: string;
  pastF: string;
  pastN: string;
  pastPl: string;
  sg1: string;
  sg2: string;
  sg3: string;
  pl1: string;
  pl2: string;
  pl3: string;
  impSg: string;
}

/** Compact OpenRussian noun declension table */
export interface NounForms {
  gender: 'm' | 'f' | 'n' | 'pl' | '';
  plNom: string;
  sgGen: string;
  sgDat: string;
  sgAcc: string;
  sgInst: string;
  sgPrep: string;
  plGen: string;
  plDat: string;
  plInst: string;
  plPrep: string;
}

/** Compact OpenRussian adjective agreement & comparative table */
export interface AdjForms {
  fNom: string;
  nNom: string;
  plNom: string;
  shortM: string;
  shortF: string;
  shortN: string;
  shortPl: string;
  comp: string;
}

export interface VocabEntry {
  rank: number;
  ru: string;
  ruStress: string;
  pos: PartOfSpeech;
  gloss: string;
  en: string[];
  translit: string;
  translitPlain: string;
  verb?: VerbForms;
  noun?: NounForms;
  adj?: AdjForms;
}

/** Wire format stored in russian-core.json and public/data/russian-dict.json */
export type CompactVocabRow = [
  ru: string,
  ruStress: string,
  posCode: PosCode,
  gloss: string,
  en: string[],
  forms?: string[],
];

export interface PhraseEntry {
  en: string;
  tokens: string[];
  ru: string;
  ruStress: string;
  gloss: string;
  rank: number;
  grammarNote?: string;
}

export interface CustomWeaveEntry {
  id: string;
  en: string;
  ruStress: string;
  gloss?: string;
}

export interface WeaveOptions {
  /** Include words/phrases with rank <= wordLimit */
  wordLimit: number;
  /** Match English plurals, past tense, -ing, and irregular forms + Russian conjugations/cases */
  includeInflections: boolean;
  /** Translate multi-word idioms, contractions, and phrase-level agreements */
  usePhrases: boolean;
  /** Skip mid-sentence capitalized words (likely proper nouns like Mr. White or Alice) */
  skipProperNouns: boolean;
  /** Specific ranks the user has hidden / skipped */
  excludedRanks: ReadonlySet<number>;
  /** Specific ranks the user explicitly force-enabled even above wordLimit */
  includedRanks: ReadonlySet<number>;
  /** User-added custom word/phrase translations (highest priority) */
  customEntries?: readonly CustomWeaveEntry[];
}

export type WeaveToken =
  | {
      kind: 'text';
      value: string;
    }
  | {
      kind: 'ru';
      /** Original English token or phrase as it appeared in the text */
      original: string;
      /** Matched lowercase base English trigger */
      matchedBase: string;
      /** Whether inflected or conjugated */
      inflected: boolean;
      /** Whether matched as a multi-word phrase or contraction */
      isPhrase?: boolean;
      /** Whether matched from the user's custom dictionary */
      isCustom?: boolean;
      /** Grammatical inflection label shown in gloss card (e.g. "Past masculine", "Prepositional case") */
      grammarNote?: string;
      /** Matched Russian vocabulary entry (synthetic for fixed multi-word phrases) */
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
