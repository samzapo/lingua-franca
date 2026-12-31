import rawData from './russian-1000.json';
import { transliterateRussian } from './translit';
import type { PartOfSpeech, VocabEntry } from './types';

interface RawVocabRow {
  rank: number;
  ru: string;
  ruStress: string;
  pos: string;
  gloss: string;
  en: string[];
}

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

export const RUSSIAN_1000: VocabEntry[] = (rawData as RawVocabRow[]).map((row) => ({
  rank: row.rank,
  ru: row.ru,
  ruStress: row.ruStress,
  pos: row.pos as PartOfSpeech,
  gloss: row.gloss,
  en: row.en,
  translit: transliterateRussian(row.ruStress, true),
  translitPlain: transliterateRussian(row.ruStress, false),
}));

export const VOCAB_BY_RANK = new Map<number, VocabEntry>(
  RUSSIAN_1000.map((entry) => [entry.rank, entry])
);

export const ENGLISH_TO_ENTRY = new Map<string, VocabEntry>();
for (const entry of RUSSIAN_1000) {
  for (const enWord of entry.en) {
    const key = enWord.toLowerCase();
    if (!ENGLISH_TO_ENTRY.has(key)) {
      ENGLISH_TO_ENTRY.set(key, entry);
    }
  }
}

export const TOTAL_VOCAB_COUNT = RUSSIAN_1000.length;
export const MAPPED_VOCAB_COUNT = RUSSIAN_1000.filter((e) => e.en.length > 0).length;
