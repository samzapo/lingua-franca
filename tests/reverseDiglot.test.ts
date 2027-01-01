import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { clearActiveDictionary, installLanguagePackRows } from '../src/vocab/dictionary';
import {
  hasMissingActiveCustom,
  hasUnmatchedTarget,
  invalidateReverseIndex,
  pickContextualEnglishGloss,
  reverseWeaveNeuralText,
  type ReverseToken,
} from '../src/vocab/reverseDiglot';
import type { CompactVocabRow, LanguagePackFile, VocabEntry, WeaveOptions } from '../src/vocab/types';

function loadPackRows(lang: 'ru' | 'es'): CompactVocabRow[] {
  const p = path.resolve(__dirname, `../public/packs/${lang}.json`);
  const parsed = JSON.parse(fs.readFileSync(p, 'utf8')) as LanguagePackFile;
  return parsed.rows;
}

function makeOpts(overrides: Partial<WeaveOptions> = {}): WeaveOptions {
  return {
    wordLimit: 100,
    includeInflections: true,
    usePhrases: true,
    skipProperNouns: true,
    excludedRanks: new Set(),
    includedRanks: new Set(),
    ...overrides,
  };
}

const RU_TEST_ROWS: CompactVocabRow[] = [
  ['я', 'я', 'r', 'I', ['i']],
  ['он', 'он', 'r', 'he', ['he']],
  ['в', 'в', 'p', 'in, into', ['in']],
  ['сказать', 'сказа́ть', 'v', 'to say, tell', ['say', 'tell'], [
    'сказа́л', 'сказа́ла', 'сказа́ло', 'сказа́ли',
    'скажу́', 'ска́жешь', 'ска́жет', 'ска́жем', 'ска́жете', 'ска́жут', 'скажи́',
  ]],
  ['город', 'го́род', 'n', 'city, town', ['city', 'town'], [
    'm', 'города́', 'го́рода', 'го́роду', 'го́род', 'го́родом', 'го́роде',
    'городо́в', 'города́м', 'города́ми', 'города́х',
  ]],
  ['друг', 'друг', 'n', 'friend', ['friend'], [
    'm', 'друзья́', 'дру́га', 'дру́гу', 'дру́га', 'дру́гом', 'дру́ге',
    'друзе́й', 'друзья́м', 'друзья́ми', 'друзья́х',
  ]],
  ['все', 'все', 'r', 'everyone, all', ['everyone', 'all']],
  ['всё', 'всё', 'r', 'everything, all', ['everything']],
  ['ещё', 'ещё', 'd', 'still, yet, more', ['still', 'yet']],
  ['маленький', 'ма́ленький', 'a', 'small, little', ['small', 'little'], [
    'ма́ленькая', 'ма́ленькое', 'ма́ленькие',
  ]],
  ['исследовать', 'иссле́довать', 'v', 'to explore, inspect', ['explore', 'inspect'], [
    'иссле́довал', 'иссле́довала', 'иссле́довало', 'иссле́довали',
    'иссле́дую', 'иссле́дуешь', 'иссле́дует', 'иссле́дуем', 'иссле́дуете', 'иссле́дуют', 'иссле́дуй',
  ]],
];

const ES_TEST_ROWS: CompactVocabRow[] = [
  ['el', 'el', 'r', 'the', ['the']],
  ['él', 'él', 'r', 'he', ['he']],
  ['estar', 'estar', 'v', 'to be (state)', ['be'], [
    'estuve', 'estuviste', 'estuvo', 'estuvimos', 'estuvisteis', 'estuvieron',
    'estoy', 'estás', 'está', 'estamos', 'estáis', 'están', 'está', 'estando', 'estado', 'estaba',
  ]],
  ['esta', 'esta', 'r', 'this (fem.)', ['this']],
  ['hacer', 'hacer', 'v', 'to do, make', ['do', 'make'], [
    'hice', 'hiciste', 'hizo', 'hicimos', 'hicisteis', 'hicieron',
    'hago', 'haces', 'hace', 'hacemos', 'hacéis', 'hacen', 'haz', 'haciendo', 'hecho', 'hacía',
  ]],
  ['ciudad', 'ciudad', 'n', 'city', ['city'], ['f', 'ciudades']],
  ['antiguo', 'antiguo', 'a', 'ancient, old', ['ancient', 'old'], ['antigua', 'antiguos', 'antiguas']],
];

afterEach(() => {
  clearActiveDictionary();
  invalidateReverseIndex();
});

describe('reverseWeaveNeuralText (Russian)', () => {
  it('matches exact lemmas and inflected forms and restores OpenRussian stress marks', () => {
    installLanguagePackRows('ru', RU_TEST_ROWS);
    invalidateReverseIndex();

    const tokens = reverseWeaveNeuralText(
      'Она сказала в городе с друзьями.',
      'She said in the city with friends.',
      makeOpts({ lang: 'ru', wordLimit: 100 })
    );

    const kept = tokens.filter((t) => t.kind === 'kept');
    const bySurface = new Map(kept.map((t) => [t.surface.toLowerCase(), t]));

    expect(bySurface.get('сказала')?.targetStressDisplay).toBe('сказа́ла');
    expect(bySurface.get('сказала')?.entry.target).toBe('сказать');
    expect(bySurface.get('сказала')?.inflected).toBe(true);
    expect(bySurface.get('сказала')?.translitDisplay).toBe('skaza\u0301la');
    expect(bySurface.get('сказала')?.translitPlainDisplay).toBe('skazala');

    expect(bySurface.get('городе')?.targetStressDisplay).toBe('го́роде');
    expect(bySurface.get('городе')?.entry.target).toBe('город');

    expect(bySurface.get('друзьями')?.targetStressDisplay).toBe('друзья́ми');
    expect(bySurface.get('друзьями')?.entry.target).toBe('друг');

    // Original punctuation and whitespace are preserved verbatim
    const rebuilt = tokens.map((t) => (t.kind === 'text' || t.kind === 'unmatched' ? t.value : t.surface)).join('');
    expect(rebuilt).toBe('Она сказала в городе с друзьями.');
  });

  it('distinguishes exact все/всё while folding ё -> е when omitted by Neural MT', () => {
    installLanguagePackRows('ru', RU_TEST_ROWS);
    invalidateReverseIndex();

    const tokens = reverseWeaveNeuralText(
      'Все еще все ждут.',
      'Everyone is still waiting.',
      makeOpts({ lang: 'ru', wordLimit: 100 })
    );
    const kept = tokens.filter((t) => t.kind === 'kept');

    expect(kept[0].surface).toBe('Все');
    expect(kept[0].entry.target).toBe('все');
    expect(kept[1].surface).toBe('еще');
    expect(kept[1].targetStressDisplay).toBe('ещё');
    expect(kept[2].surface).toBe('все');
    expect(kept[2].entry.target).toBe('все');
  });

  it('matches closed-class oblique pronouns and irregular past forms', () => {
    installLanguagePackRows('ru', RU_TEST_ROWS);
    invalidateReverseIndex();

    const tokens = reverseWeaveNeuralText(
      'Он пошёл со мной к нему в этом доме.',
      'He went with me to him in this house.',
      makeOpts({ lang: 'ru', wordLimit: 500 })
    );
    const bySurface = new Map(
      tokens.filter((t) => t.kind === 'kept').map((t) => [t.surface.toLowerCase(), t])
    );

    expect(bySurface.get('пошёл')?.entry.rank).toBeLessThanOrEqual(500);
    expect(bySurface.get('мной')).toBeDefined();
    expect(bySurface.get('нему')).toBeDefined();
    expect(bySurface.get('этом')).toBeDefined();
  });

  it('matches Russian oblique adjective forms via stem fallback', () => {
    installLanguagePackRows('ru', RU_TEST_ROWS);
    invalidateReverseIndex();

    const tokens = reverseWeaveNeuralText(
      'Из маленького города.',
      'From a small city.',
      makeOpts({ lang: 'ru', wordLimit: 100 })
    );
    const adj = tokens.find(
      (t): t is Extract<ReverseToken, { kind: 'kept' }> =>
        t.kind === 'kept' && t.surface === 'маленького'
    );
    expect(adj).toBeDefined();
    expect(adj?.entry.target).toBe('маленький');
    expect(adj?.inflected).toBe(true);
  });

  it('swaps rare words above wordLimit back to English while preserving target stress for cards', () => {
    installLanguagePackRows('ru', RU_TEST_ROWS);
    invalidateReverseIndex();

    const tokens = reverseWeaveNeuralText(
      'Я исследовал город.',
      'I explored the city.',
      makeOpts({ lang: 'ru', wordLimit: 6 })
    );

    const explored = tokens.find((t) => t.kind === 'fallback-en');
    expect(explored).toBeDefined();
    expect(explored?.surface).toBe('исследовал');
    expect(explored?.targetStressDisplay).toBe('иссле́довал');
    expect(explored?.englishDisplay).toBe('explored');
    expect(explored?.reason).toBe('above-level');

    const city = tokens.find((t) => t.kind === 'kept' && t.surface === 'город');
    expect(city).toBeDefined();
  });

  it('respects excludedRanks, includedRanks, and customEntries priority', () => {
    installLanguagePackRows('ru', RU_TEST_ROWS);
    invalidateReverseIndex();

    const tokens = reverseWeaveNeuralText(
      'Я исследовал город и телескоп.',
      'I explored the city and telescope.',
      makeOpts({
        lang: 'ru',
        wordLimit: 6,
        excludedRanks: new Set([5]), // город
        includedRanks: new Set([11]), // исследовать
        customEntries: [{ id: 'c1', en: 'telescope', targetStress: 'телеско́п', gloss: 'telescope' }],
      })
    );

    const city = tokens.find(
      (t) => (t.kind === 'kept' || t.kind === 'fallback-en') && t.surface === 'город'
    );
    expect(city?.kind).toBe('fallback-en');
    if (city?.kind === 'fallback-en') expect(city.reason).toBe('skipped');

    const explored = tokens.find(
      (t) => (t.kind === 'kept' || t.kind === 'fallback-en') && t.surface === 'исследовал'
    );
    expect(explored?.kind).toBe('kept');

    const inv = tokens.find(
      (t): t is Extract<ReverseToken, { kind: 'kept' }> =>
        t.kind === 'kept' && t.surface === 'телескоп'
    );
    expect(inv).toBeDefined();
    expect(inv?.isCustom).toBe(true);
    expect(inv?.customEn).toBe('telescope');
    expect(inv?.targetStressDisplay).toBe('телеско́п');
  });

  it('returns blacklisted custom entries back to English in Reverse Diglot', () => {
    installLanguagePackRows('ru', RU_TEST_ROWS);
    invalidateReverseIndex();

    const tokens = reverseWeaveNeuralText(
      'Я вижу телескоп.',
      'I see the telescope.',
      makeOpts({
        lang: 'ru',
        wordLimit: 100,
        customEntries: [
          {
            id: 'c_bl',
            en: 'telescope',
            targetStress: 'телеско́п',
            gloss: 'telescope',
            blacklisted: true,
          },
        ],
      })
    );
    const inv = tokens.find(
      (t): t is Extract<ReverseToken, { kind: 'fallback-en' }> =>
        t.kind === 'fallback-en' && t.surface === 'телескоп'
    );
    expect(inv).toBeDefined();
    expect(inv?.isCustom).toBe(true);
    expect(inv?.reason).toBe('skipped');
    expect(inv?.englishDisplay).toBe('telescope');
  });

  it('marks unmatched capitalized proper nouns as unmatched so English-base fallback prevents unhighlighted foreign words', () => {
    installLanguagePackRows('ru', RU_TEST_ROWS);
    invalidateReverseIndex();

    const tokens = reverseWeaveNeuralText(
      'Сказал Шерлок в городе Оксфорд.',
      'Said Sherlock in the city of Oxford.',
      makeOpts({ lang: 'ru', wordLimit: 100 })
    );

    const unmatchedValues = tokens.filter((t) => t.kind === 'unmatched').map((t) => t.value);
    expect(unmatchedValues).toContain('Шерлок');
    expect(unmatchedValues).toContain('Оксфорд');
    expect(hasUnmatchedTarget(tokens)).toBe(true);
  });

  it('matches inflected custom entries via stem fallback and strips punctuation from multi-word custom phrases', () => {
    installLanguagePackRows('ru', RU_TEST_ROWS);
    invalidateReverseIndex();

    const tokens = reverseWeaveNeuralText(
      'Скрыт от фонаря и компаса.',
      'Hidden from the lantern and compass.',
      makeOpts({
        lang: 'ru',
        wordLimit: 100,
        customEntries: [
          { id: 'c1', en: 'lantern', targetStress: 'фона́рь', gloss: 'lantern' },
          { id: 'c2', en: 'brass compass, folding', targetStress: 'медный компас, складной', gloss: 'brass compass' },
        ],
      })
    );
    const ceiling = tokens.find(
      (t): t is Extract<ReverseToken, { kind: 'kept' }> =>
        t.kind === 'kept' && t.surface === 'фонаря'
    );
    expect(ceiling?.isCustom).toBe(true);
    expect(ceiling?.customEn).toBe('lantern');
    const tech = tokens.find(
      (t): t is Extract<ReverseToken, { kind: 'kept' }> =>
        t.kind === 'kept' && t.surface === 'компаса'
    );
    expect(tech?.isCustom).toBe(true);
  });

  it('detects missing active custom entries when paraphrased away by Neural MT', () => {
    installLanguagePackRows('ru', RU_TEST_ROWS);
    invalidateReverseIndex();

    const tokens = reverseWeaveNeuralText(
      'Я сказал в городе.',
      'I said in the wonderland.',
      makeOpts({
        lang: 'ru',
        wordLimit: 100,
        customEntries: [{ id: 'c_d', en: 'wonderland', targetStress: 'зазерка́лье', gloss: 'wonderland' }],
      })
    );
    expect(hasMissingActiveCustom(tokens, 'I said in the wonderland.', [
      { id: 'c_d', en: 'wonderland', targetStress: 'зазерка́лье', gloss: 'wonderland' },
    ])).toBe(true);
  });
});

describe('reverseWeaveNeuralText (Spanish)', () => {
  it('distinguishes accented vs unaccented forms and matches irregular preterite + plurals', () => {
    installLanguagePackRows('es', ES_TEST_ROWS);
    invalidateReverseIndex();

    const tokens = reverseWeaveNeuralText(
      'Él está en esta ciudad y hizo mucho.',
      'He is in this city and did a lot.',
      makeOpts({ lang: 'es', wordLimit: 100 })
    );
    const bySurface = new Map(
      tokens.filter((t) => t.kind === 'kept').map((t) => [t.surface.toLowerCase(), t])
    );

    expect(bySurface.get('él')?.entry.target).toBe('él');
    expect(bySurface.get('está')?.entry.target).toBe('estar');
    expect(bySurface.get('esta')?.entry.target).toBe('esta');
    expect(bySurface.get('hizo')?.entry.target).toBe('hacer');
    expect(bySurface.get('hizo')?.inflected).toBe(true);
    expect(bySurface.get('ciudad')?.entry.target).toBe('ciudad');
  });

  it('handles Spanish adjective/noun plural & feminine fallback and slider cutoff', () => {
    installLanguagePackRows('es', ES_TEST_ROWS);
    invalidateReverseIndex();

    const tokens = reverseWeaveNeuralText(
      'En ciudades antiguas.',
      'In ancient cities.',
      makeOpts({ lang: 'es', wordLimit: 6 })
    );

    const city = tokens.find((t) => t.kind === 'kept' && t.surface === 'ciudades');
    expect(city).toBeDefined();

    const adj = tokens.find(
      (t): t is Extract<ReverseToken, { kind: 'fallback-en' }> =>
        t.kind === 'fallback-en' && t.surface === 'antiguas'
    );
    expect(adj).toBeDefined();
    expect(adj?.englishDisplay).toBe('ancient');
    expect(adj?.entry.target).toBe('antiguo');
  });
});

describe('pickContextualEnglishGloss', () => {
  it('prefers the synonym present in the original English sentence', () => {
    const entry: VocabEntry = {
      rank: 10,
      target: 'сказать',
      targetStress: 'сказа́ть',
      pos: 'verb',
      gloss: 'to say, tell, speak',
      en: ['say', 'tell'],
      translit: 'skazátʹ',
      translitPlain: 'skazatʹ',
    };
    const picked = pickContextualEnglishGloss(entry, [
      { lower: 'she', orig: 'She' },
      { lower: 'told', orig: 'told' },
      { lower: 'me', orig: 'me' },
    ]);
    expect(picked).toBe('say');

    const pickedExact = pickContextualEnglishGloss(entry, [
      { lower: 'please', orig: 'Please' },
      { lower: 'tell', orig: 'tell' },
      { lower: 'us', orig: 'us' },
    ]);
    expect(pickedExact).toBe('tell');
  });
});

describe('reverseWeaveNeuralText with real language packs', () => {
  it('annotates fluent Russian output and swaps rare words back to English', () => {
    installLanguagePackRows('ru', loadPackRows('ru'));
    invalidateReverseIndex();

    const neuralRu = 'Я только что нашёл твой телескоп, сказала она, и мы пошли в город.';
    const sourceEn = '“I’ve just found your telescope,” she said, and we went into the city.';

    const full = reverseWeaveNeuralText(neuralRu, sourceEn, makeOpts({ lang: 'ru', wordLimit: 25000 }));
    const keptFull = full.filter((t): t is Extract<ReverseToken, { kind: 'kept' }> => t.kind === 'kept');
    const keptSurfaces = new Set(keptFull.map((t) => t.surface.toLowerCase()));
    expect(keptSurfaces.has('только')).toBe(true);
    expect(keptSurfaces.has('сказала')).toBe(true);
    expect(keptSurfaces.has('город')).toBe(true);
    expect(keptFull.some((t) => t.targetStressDisplay.includes('\u0301'))).toBe(true);

    const partial = reverseWeaveNeuralText(neuralRu, sourceEn, makeOpts({ lang: 'ru', wordLimit: 500 }));
    const fallbackCount = partial.filter((t) => t.kind === 'fallback-en').length;
    const keptCount = partial.filter((t) => t.kind === 'kept').length;
    expect(keptCount).toBeGreaterThanOrEqual(5);
    expect(fallbackCount).toBeGreaterThanOrEqual(1);
    const rebuilt = partial.map((t) => (t.kind === 'text' || t.kind === 'unmatched' ? t.value : t.surface)).join('');
    expect(rebuilt).toBe(neuralRu);
  });

  it('resolves Russian reflexive verbs, short passive participles, and oblique numerals in real pack', () => {
    installLanguagePackRows('ru', loadPackRows('ru'));
    invalidateReverseIndex();

    const tokens = reverseWeaveNeuralText(
      'Он скрыт, случалось, прекратились по обоим.',
      'He is hidden, it happened, they stopped on both.',
      makeOpts({ lang: 'ru', wordLimit: 10000 })
    );
    const bySurface = new Map(
      tokens
        .filter((t): t is Extract<ReverseToken, { kind: 'kept' }> => t.kind === 'kept')
        .map((t) => [t.surface.toLowerCase(), t])
    );
    expect(bySurface.get('скрыт')?.entry.target).toBe('скрыть');
    expect(bySurface.get('случалось')?.entry.target).toBe('случиться');
    expect(bySurface.get('прекратились')?.entry.target).toBe('прекратить');
    expect(bySurface.get('обоим')?.entry.rank).toBeLessThanOrEqual(225);
  });

  it('annotates fluent Spanish output and swaps rare words back to English', () => {
    installLanguagePackRows('es', loadPackRows('es'));
    invalidateReverseIndex();

    const neuralEs = 'Acabo de encontrar tu telescopio en la ciudad antigua.';
    const sourceEn = 'I just found your telescope in the ancient city.';

    const partial = reverseWeaveNeuralText(neuralEs, sourceEn, makeOpts({ lang: 'es', wordLimit: 400 }));
    const keptCount = partial.filter((t) => t.kind === 'kept').length;
    const fallbackCount = partial.filter((t) => t.kind === 'fallback-en').length;
    expect(keptCount).toBeGreaterThanOrEqual(4);
    expect(fallbackCount).toBeGreaterThanOrEqual(1);
    const rebuilt = partial.map((t) => (t.kind === 'text' || t.kind === 'unmatched' ? t.value : t.surface)).join('');
    expect(rebuilt).toBe(neuralEs);
  });
});
