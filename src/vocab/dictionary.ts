import { transliterateRussian } from './translit';
import {
  POS_CODE_TO_POS,
  type AdjForms,
  type CompactVocabRow,
  type EsVerbForms,
  type LanguageId,
  type NounForms,
  type PartOfSpeech,
  type PosCode,
  type RuVerbForms,
  type VocabEntry,
} from './types';

export const POS_LABELS: Record<PartOfSpeech, string> = {
  pron: 'Pronoun',
  prep: 'Preposition',
  conj: 'Conjunction',
  part: 'Particle',
  adv: 'Adverb',
  verb: 'Verb',
  noun: 'Noun',
  adj: 'Adjective',
  num: 'Number',
  det: 'Determiner',
  intj: 'Interjection',
};

function decodeRuVerbForms(arr: string[]): RuVerbForms {
  return {
    kind: 'ru',
    pastM: arr[0] || '',
    pastF: arr[1] || '',
    pastN: arr[2] || '',
    pastPl: arr[3] || '',
    sg1: arr[4] || '',
    sg2: arr[5] || '',
    sg3: arr[6] || '',
    pl1: arr[7] || '',
    pl2: arr[8] || '',
    pl3: arr[9] || '',
    impSg: arr[10] || '',
  };
}

function decodeEsVerbForms(arr: string[]): EsVerbForms {
  return {
    kind: 'es',
    pretSg1: arr[0] || '',
    pretSg2: arr[1] || '',
    pretSg3: arr[2] || '',
    pretPl1: arr[3] || '',
    pretPl2: arr[4] || '',
    pretPl3: arr[5] || '',
    presSg1: arr[6] || '',
    presSg2: arr[7] || '',
    presSg3: arr[8] || '',
    presPl1: arr[9] || '',
    presPl2: arr[10] || '',
    presPl3: arr[11] || '',
    impSg: arr[12] || '',
    gerund: arr[13] || '',
    pp: arr[14] || '',
    impfSg3: arr[15] || '',
  };
}

function decodeNounForms(lang: LanguageId, arr: string[]): NounForms {
  const g = arr[0];
  const gender: NounForms['gender'] =
    g === 'm' || g === 'f' || g === 'n' || g === 'pl' ? g : '';
  if (lang === 'es') {
    return {
      gender,
      plNom: arr[1] || '',
    };
  }
  return {
    gender,
    plNom: arr[1] || '',
    sgGen: arr[2] || '',
    sgDat: arr[3] || '',
    sgAcc: arr[4] || '',
    sgInst: arr[5] || '',
    sgPrep: arr[6] || '',
    plGen: arr[7] || '',
    plDat: arr[8] || '',
    plInst: arr[9] || '',
    plPrep: arr[10] || '',
  };
}

function decodeAdjForms(lang: LanguageId, arr: string[]): AdjForms {
  if (lang === 'es') {
    return {
      fNom: arr[0] || '',
      plNom: arr[1] || '',
      fPl: arr[2] || '',
    };
  }
  return {
    fNom: arr[0] || '',
    nNom: arr[1] || '',
    plNom: arr[2] || '',
    shortM: arr[3] || '',
    shortF: arr[4] || '',
    shortN: arr[5] || '',
    shortPl: arr[6] || '',
    comp: arr[7] || '',
  };
}

function decodeRow(lang: LanguageId, row: CompactVocabRow, rank: number): VocabEntry {
  const [target, targetStress, posCode, gloss, en, forms] = row;
  const pos = POS_CODE_TO_POS[posCode as PosCode] ?? 'adv';
  const isRu = lang === 'ru';
  const entry: VocabEntry = {
    rank,
    target,
    targetStress: targetStress || target,
    pos,
    gloss: gloss || en[0] || target,
    en,
    translit: isRu ? transliterateRussian(targetStress || target, true) : '',
    translitPlain: isRu ? transliterateRussian(targetStress || target, false) : '',
  };
  if (forms && forms.length > 0) {
    if (posCode === 'v') entry.verb = lang === 'es' ? decodeEsVerbForms(forms) : decodeRuVerbForms(forms);
    else if (posCode === 'n') entry.noun = decodeNounForms(lang, forms);
    else if (posCode === 'a') entry.adj = decodeAdjForms(lang, forms);
  }
  return entry;
}

/** Active dictionary arrays/maps — starts EMPTY until the user installs/selects an opt-in language pack. */
export let ACTIVE_LANG: LanguageId | null = null;
export let ACTIVE_DICT: VocabEntry[] = [];
export let VOCAB_BY_RANK = new Map<number, VocabEntry>();
export let ENGLISH_TO_ENTRY = new Map<string, VocabEntry>();
export let TOTAL_VOCAB_COUNT = 0;
export let isPackLoaded = false;

const dictListeners = new Set<() => void>();

export function onDictionaryLoaded(listener: () => void): () => void {
  dictListeners.add(listener);
  return () => dictListeners.delete(listener);
}

/**
 * Activate a downloaded (or test-injected) language pack in memory.
 */
export function installLanguagePackRows(lang: LanguageId, rows: CompactVocabRow[]): void {
  const entries = rows.map((r, idx) => decodeRow(lang, r, idx + 1));
  const byRank = new Map<number, VocabEntry>();
  const byEn = new Map<string, VocabEntry>();

  for (const e of entries) {
    byRank.set(e.rank, e);
    for (const enWord of e.en) {
      const key = enWord.toLowerCase();
      if (!byEn.has(key)) {
        byEn.set(key, e);
      }
    }
  }

  ACTIVE_LANG = lang;
  ACTIVE_DICT = entries;
  VOCAB_BY_RANK = byRank;
  ENGLISH_TO_ENTRY = byEn;
  TOTAL_VOCAB_COUNT = entries.length;
  isPackLoaded = true;
  for (const fn of dictListeners) fn();
}

export function clearActiveDictionary(): void {
  ACTIVE_LANG = null;
  ACTIVE_DICT = [];
  VOCAB_BY_RANK = new Map();
  ENGLISH_TO_ENTRY = new Map();
  TOTAL_VOCAB_COUNT = 0;
  isPackLoaded = false;
  for (const fn of dictListeners) fn();
}
