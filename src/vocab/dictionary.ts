import coreRaw from './russian-core.json';
import { transliterateRussian } from './translit';
import {
  POS_CODE_TO_POS,
  type AdjForms,
  type CompactVocabRow,
  type NounForms,
  type PartOfSpeech,
  type PosCode,
  type VerbForms,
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

function decodeVerbForms(arr: string[]): VerbForms {
  return {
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

function decodeNounForms(arr: string[]): NounForms {
  const g = arr[0];
  const gender: NounForms['gender'] =
    g === 'm' || g === 'f' || g === 'n' || g === 'pl' ? g : '';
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

function decodeAdjForms(arr: string[]): AdjForms {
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

function decodeRow(row: CompactVocabRow, rank: number): VocabEntry {
  const [ru, ruStress, posCode, gloss, en, forms] = row;
  const pos = POS_CODE_TO_POS[posCode as PosCode] ?? 'adv';
  const entry: VocabEntry = {
    rank,
    ru,
    ruStress,
    pos,
    gloss: gloss || en[0] || ru,
    en,
    translit: transliterateRussian(ruStress, true),
    translitPlain: transliterateRussian(ruStress, false),
  };
  if (forms && forms.length > 0) {
    if (posCode === 'v') entry.verb = decodeVerbForms(forms);
    else if (posCode === 'n') entry.noun = decodeNounForms(forms);
    else if (posCode === 'a') entry.adj = decodeAdjForms(forms);
  }
  return entry;
}

/** Active dictionary arrays/maps — starts instantly with Core 1,000, upgrades to 22,000+ when fetched. */
export let RUSSIAN_DICT: VocabEntry[] = [];
export let VOCAB_BY_RANK = new Map<number, VocabEntry>();
export let ENGLISH_TO_ENTRY = new Map<string, VocabEntry>();
export let TOTAL_VOCAB_COUNT = 0;
export let isFullDictLoaded = false;

let fullLoadPromise: Promise<boolean> | null = null;
const dictListeners = new Set<() => void>();

function installRows(rows: CompactVocabRow[]): void {
  const entries = rows.map((r, idx) => decodeRow(r, idx + 1));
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

  RUSSIAN_DICT = entries;
  VOCAB_BY_RANK = byRank;
  ENGLISH_TO_ENTRY = byEn;
  TOTAL_VOCAB_COUNT = entries.length;
}

// Install instant top-1,000 core immediately on module evaluation
installRows(coreRaw as CompactVocabRow[]);

export function onDictionaryLoaded(listener: () => void): () => void {
  dictListeners.add(listener);
  return () => dictListeners.delete(listener);
}

/**
 * Lazily load the full ~22,200-entry OpenRussian dictionary (with verb conjugations,
 * noun case declensions, and adjective gender/number tables) from ./data/russian-dict.json.
 */
export function loadFullDictionary(): Promise<boolean> {
  if (isFullDictLoaded) return Promise.resolve(true);
  if (fullLoadPromise) return fullLoadPromise;

  fullLoadPromise = (async () => {
    try {
      const res = await fetch('./data/russian-dict.json', { cache: 'force-cache' });
      if (!res.ok) return false;
      const rows = (await res.json()) as CompactVocabRow[];
      if (!Array.isArray(rows) || rows.length < RUSSIAN_DICT.length) return false;
      installRows(rows);
      isFullDictLoaded = true;
      for (const fn of dictListeners) fn();
      return true;
    } catch {
      fullLoadPromise = null;
      return false;
    }
  })();

  return fullLoadPromise;
}

/** For unit tests that inject rows directly or inspect the bundled core. */
export function getCoreCount(): number {
  return (coreRaw as CompactVocabRow[]).length;
}
