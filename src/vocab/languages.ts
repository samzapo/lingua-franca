import { Capacitor } from '@capacitor/core';
import type { LanguageId } from './types';

export interface LanguagePackMeta {
  id: LanguageId;
  name: string;
  nativeName: string;
  shortCode: string;
  script: 'cyrillic' | 'latin';
  hasStress: boolean;
  hasTranslit: boolean;
  ttsLang: string;
  neuralModel: string;
  approxPackSize: string;
  approxNeuralSize: string;
  approxTotalSize: string;
  entrySummary: string;
  licenseLabel: string;
  sourceLabel: string;
  packPath: string;
  previewText: string;
}

/**
 * Remote host used by native Android/iOS builds to download opt-in language packs
 * on demand without bloating the Play Store bundle. Web builds load `./packs/<id>.json`
 * from the same origin.
 */
export const REMOTE_PACK_BASE_URL = 'https://samzapo.github.io/lingua-franca/';

export const LANGUAGE_PACKS: readonly LanguagePackMeta[] = [
  {
    id: 'es',
    name: 'Spanish',
    nativeName: 'Español',
    shortCode: 'ES',
    script: 'latin',
    hasStress: false,
    hasTranslit: false,
    ttsLang: 'es-ES',
    neuralModel: 'Xenova/opus-mt-en-es',
    approxPackSize: '~0.3 MB',
    approxNeuralSize: '~110 MB',
    approxTotalSize: '~110 MB',
    entrySummary: '11,580 entries with conjugations, gender, plurals & offline translation model',
    licenseLabel: 'CC BY-SA 4.0',
    sourceLabel: 'Wiktionary / Kaikki & FrequencyWords',
    packPath: 'packs/es.json',
    previewText:
      'Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do: once or twice she had peeped into the book her sister was reading.',
  },
  {
    id: 'ru',
    name: 'Russian',
    nativeName: 'Русский',
    shortCode: 'RU',
    script: 'cyrillic',
    hasStress: true,
    hasTranslit: true,
    ttsLang: 'ru-RU',
    neuralModel: 'Xenova/opus-mt-en-ru',
    approxPackSize: '~1.1 MB',
    approxNeuralSize: '~110 MB',
    approxTotalSize: '~111 MB',
    entrySummary: '21,028 entries with stress marks, cases, conjugations & offline translation model',
    licenseLabel: 'CC BY-SA 4.0',
    sourceLabel: 'OpenRussian & FrequencyWords',
    packPath: 'packs/ru.json',
    previewText:
      'Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do: once or twice she had peeped into the book her sister was reading.',
  },
];

const PACK_MAP = new Map<LanguageId, LanguagePackMeta>(LANGUAGE_PACKS.map((p) => [p.id, p]));

export function getLanguageMeta(lang: LanguageId): LanguagePackMeta {
  return PACK_MAP.get(lang) ?? LANGUAGE_PACKS[0];
}

export function isLanguageId(val: unknown): val is LanguageId {
  return val === 'ru' || val === 'es';
}

export function resolvePackUrl(lang: LanguageId): string {
  const meta = getLanguageMeta(lang);
  try {
    if (typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform()) {
      return `${REMOTE_PACK_BASE_URL}${meta.packPath}`;
    }
  } catch {
    // Fall back to relative URL on web
  }
  return `./${meta.packPath}`;
}
