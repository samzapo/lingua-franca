export type LanguageId = 'ru' | 'es';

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

/** Compact Russian verb conjugation table (OpenRussian) */
export interface RuVerbForms {
  kind: 'ru';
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

/** Compact Spanish verb conjugation table (Kaikki / Wiktionary) */
export interface EsVerbForms {
  kind: 'es';
  pretSg1: string;
  pretSg2: string;
  pretSg3: string;
  pretPl1: string;
  pretPl2: string;
  pretPl3: string;
  presSg1: string;
  presSg2: string;
  presSg3: string;
  presPl1: string;
  presPl2: string;
  presPl3: string;
  impSg: string;
  gerund: string;
  pp: string;
  impfSg3: string;
}

export type VerbForms = RuVerbForms | EsVerbForms;

/** Compact noun declension/plural table */
export interface NounForms {
  gender: 'm' | 'f' | 'n' | 'pl' | '';
  plNom: string;
  sgGen?: string;
  sgDat?: string;
  sgAcc?: string;
  sgInst?: string;
  sgPrep?: string;
  plGen?: string;
  plDat?: string;
  plInst?: string;
  plPrep?: string;
}

/** Compact adjective agreement & comparative table */
export interface AdjForms {
  fNom: string;
  nNom?: string;
  plNom: string;
  fPl?: string;
  shortM?: string;
  shortF?: string;
  shortN?: string;
  shortPl?: string;
  comp?: string;
}

export interface VocabEntry {
  rank: number;
  /** Target-language lemma without combining stress marks */
  target: string;
  /** Target-language lemma with stress marks (identical to `target` for Latin-script languages) */
  targetStress: string;
  pos: PartOfSpeech;
  gloss: string;
  en: string[];
  translit: string;
  translitPlain: string;
  verb?: VerbForms;
  noun?: NounForms;
  adj?: AdjForms;
}

/** Wire format stored inside public/packs/<lang>.json */
export type CompactVocabRow = [
  target: string,
  targetStress: string,
  posCode: PosCode,
  gloss: string,
  en: string[],
  forms?: string[],
];

export interface LanguagePackFile {
  version: number;
  lang: LanguageId;
  rows: CompactVocabRow[];
}

export interface PhraseEntry {
  en: string;
  tokens: string[];
  target: string;
  targetStress: string;
  gloss: string;
  rank: number;
  grammarNote?: string;
}

export interface CustomWeaveEntry {
  id: string;
  en: string;
  targetStress: string;
  gloss?: string;
  /** When true, keep this word/phrase in the native language (English) and include in Blacklist/Flashcards */
  blacklisted?: boolean;
}

export interface WeaveOptions {
  /** Active target language pack */
  lang?: LanguageId;
  /** Include words/phrases with rank <= wordLimit */
  wordLimit: number;
  /** Match English plurals, past tense, -ing, and irregular forms + target-language conjugations/agreements */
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
      kind: 'target';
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
      /** Grammatical inflection label shown in gloss card */
      grammarNote?: string;
      /** Matched vocabulary entry (synthetic for fixed multi-word phrases) */
      entry: VocabEntry;
      /** Display text preserving source capitalization (without combining stress) */
      targetDisplay: string;
      /** Display text preserving source capitalization (with combining stress if supported) */
      targetStressDisplay: string;
      /** Transliteration preserving source capitalization (empty for Latin-script languages) */
      translitDisplay: string;
      /** Plain transliteration without stress (empty for Latin-script languages) */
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
