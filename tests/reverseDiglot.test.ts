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

  it('aligns transliterated proper nouns back to English while marking unalignable foreign tokens as unmatched', () => {
    installLanguagePackRows('ru', RU_TEST_ROWS);
    invalidateReverseIndex();

    const alignedTokens = reverseWeaveNeuralText(
      'Сказал Шерлок в городе Оксфорд.',
      'Said Sherlock in the city of Oxford.',
      makeOpts({ lang: 'ru', wordLimit: 100 })
    );
    const fallbacks = alignedTokens
      .filter((t): t is Extract<ReverseToken, { kind: 'fallback-en' }> => t.kind === 'fallback-en')
      .map((t) => t.englishDisplay);
    expect(fallbacks).toContain('Sherlock');
    expect(fallbacks).toContain('Oxford');
    expect(hasUnmatchedTarget(alignedTokens)).toBe(false);

    const unknownTokens = reverseWeaveNeuralText(
      'Сказал крякозябра в городе.',
      'He spoke in the city.',
      makeOpts({ lang: 'ru', wordLimit: 100 })
    );
    const unmatchedValues = unknownTokens.filter((t) => t.kind === 'unmatched').map((t) => t.value);
    expect(unmatchedValues).toContain('крякозябра');
    expect(hasUnmatchedTarget(unknownTokens)).toBe(true);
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
  it('prefers the synonym or irregular inflection present in the original English sentence', () => {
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
    const pickedIrreg = pickContextualEnglishGloss(entry, [
      { lower: 'she', orig: 'She' },
      { lower: 'told', orig: 'told' },
      { lower: 'me', orig: 'me' },
    ]);
    expect(pickedIrreg).toBe('told');

    const pickedDefault = pickContextualEnglishGloss(entry, [
      { lower: 'the', orig: 'The' },
      { lower: 'door', orig: 'door' },
      { lower: 'opened', orig: 'opened' },
    ]);
    expect(pickedDefault).toBe('say');

    const pickedExact = pickContextualEnglishGloss(entry, [
      { lower: 'please', orig: 'Please' },
      { lower: 'tell', orig: 'tell' },
      { lower: 'us', orig: 'us' },
    ]);
    expect(pickedExact).toBe('tell');
  });

  it('prefers primary gloss over deduplicated secondary en[0] and avoids spurious prefix matches', () => {
    const vezEntry: VocabEntry = {
      rank: 268,
      target: 'vez',
      targetStress: 'vez',
      pos: 'noun',
      gloss: 'time, instance',
      en: ['instance', 'stead'],
      translit: '',
      translitPlain: '',
    };
    expect(pickContextualEnglishGloss(vezEntry, [{ lower: 'once', orig: 'once' }])).toBe('time');

    const nightEntry: VocabEntry = {
      rank: 180,
      target: 'ночь',
      targetStress: 'ночь',
      pos: 'noun',
      gloss: 'night',
      en: ['night'],
      translit: 'nochʹ',
      translitPlain: 'nochʹ',
    };
    // Must not falsely match unrelated compound "nightmares"
    expect(pickContextualEnglishGloss(nightEntry, [{ lower: 'nightmares', orig: 'nightmares' }])).toBe('night');

    const hourEntry: VocabEntry = {
      rank: 120,
      target: 'час',
      targetStress: 'час',
      pos: 'noun',
      gloss: 'hour, time',
      en: ['hour'],
      translit: 'chas',
      translitPlain: 'chas',
    };
    // Position-aware scoring prefers nearby "hours" over distant "time"
    const sourceWords = [
      { lower: 'every', orig: 'Every' },
      { lower: 'time', orig: 'time' },
      { lower: 'we', orig: 'we' },
      { lower: 'walked', orig: 'walked' },
      { lower: 'for', orig: 'for' },
      { lower: 'three', orig: 'three' },
      { lower: 'hours', orig: 'hours' },
    ];
    expect(pickContextualEnglishGloss(hourEntry, sourceWords, 0.9)).toBe('hours');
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

  it('disambiguates Russian homographs, avoids false verb stems, and restores prefix & ё stress', () => {
    installLanguagePackRows('ru', loadPackRows('ru'));
    invalidateReverseIndex();

    // душ ("shower") vs душа ("soul") and замки ("locks") vs замок ("castle")
    const showerTokens = reverseWeaveNeuralText(
      'Он принял тёплый душ, а замки были слишком большими.',
      'He took a warm shower, and the locks were too large.',
      makeOpts({ lang: 'ru', wordLimit: 200 })
    );
    const showerEn = showerTokens.find(
      (t): t is Extract<ReverseToken, { kind: 'fallback-en' }> =>
        t.kind === 'fallback-en' && t.surface === 'душ'
    );
    expect(showerEn?.englishDisplay).toBe('shower');
    const locksEn = showerTokens.find(
      (t): t is Extract<ReverseToken, { kind: 'fallback-en' }> =>
        t.kind === 'fallback-en' && t.surface === 'замки'
    );
    expect(locksEn?.englishDisplay).toBe('locks');

    // пыталась -> tried (never "torture"), стоящего -> стоять (never стоить "cost")
    const verbTokens = reverseWeaveNeuralText(
      'Она пыталась увидеть человека, стоящего у двери в зеленую комнату.',
      'She tried to see the person standing by the door into the green room.',
      makeOpts({ lang: 'ru', wordLimit: 120 })
    );
    expect(hasUnmatchedTarget(verbTokens)).toBe(false);
    const triedTok = verbTokens.find(
      (t): t is Extract<ReverseToken, { kind: 'fallback-en' }> =>
        t.kind === 'fallback-en' && t.surface === 'пыталась'
    );
    expect(triedTok?.englishDisplay).toBe('tried');
    const standingTok = verbTokens.find(
      (t): t is Extract<ReverseToken, { kind: 'kept' }> =>
        t.kind === 'kept' && t.surface === 'стоящего'
    );
    expect(standingTok?.entry.target).toBe('стоять');

    // Prefix stress + ё restoration on inflected adjectives
    const stressTokens = reverseWeaveNeuralText(
      'Она посмотрела на зеленую траву и съела яблоко.',
      'She looked at the green grass and ate an apple.',
      makeOpts({ lang: 'ru', wordLimit: 5000 })
    );
    const byLower = new Map(
      stressTokens
        .filter((t): t is Extract<ReverseToken, { kind: 'kept' }> => t.kind === 'kept')
        .map((t) => [t.surface.toLowerCase(), t])
    );
    expect(byLower.get('посмотрела')?.targetStressDisplay).toBe('посмотре́ла');
    expect(byLower.get('зеленую')?.targetStressDisplay).toBe('зелёную');
    expect(byLower.get('съела')?.entry.target).toBe('есть');
  });

  it('handles Russian hyphenated indefinites, participles, gerunds, soft ordinals, compounds, and ASCII dialogue dashes', () => {
    installLanguagePackRows('ru', loadPackRows('ru'));
    invalidateReverseIndex();

    const tokens = reverseWeaveNeuralText(
      '- Какая-то девушка, проливая воду, подошла к третьей двери; Но кто-то поставил трехногый стол.',
      '"Some girl, spilling water, walked up to the third door; But someone placed a three-legged table."',
      makeOpts({ lang: 'ru', wordLimit: 2500 })
    );
    expect(hasUnmatchedTarget(tokens)).toBe(false);
    const surfaces = new Set(
      tokens
        .filter((t): t is Extract<ReverseToken, { kind: 'kept' | 'fallback-en' }> =>
          t.kind === 'kept' || t.kind === 'fallback-en'
        )
        .map((t) => t.surface.toLowerCase())
    );
    expect(surfaces.has('какая-то')).toBe(true);
    expect(surfaces.has('проливая')).toBe(true);
    expect(surfaces.has('третьей')).toBe(true);
    expect(surfaces.has('но')).toBe(true);
    expect(surfaces.has('кто-то')).toBe(true);
    expect(surfaces.has('трехногый')).toBe(true);
  });

  it('handles Spanish closed-class traps, enclitics, -mente adverbs, inverted punctuation, and Alice alignment', () => {
    installLanguagePackRows('es', loadPackRows('es'));
    invalidateReverseIndex();

    const tokens = reverseWeaveNeuralText(
      'De repente, Alicia trató de sentarse lentamente; ¿qué podría hacer usted a la puerta? ¡Adiós!',
      'Suddenly, Alice tried to sit down slowly; what could you do at the door? Goodbye!',
      makeOpts({ lang: 'es', wordLimit: 110 })
    );
    expect(hasUnmatchedTarget(tokens)).toBe(false);

    const aTok = tokens.find(
      (t): t is Extract<ReverseToken, { kind: 'kept' }> =>
        t.kind === 'kept' && t.surface.toLowerCase() === 'a'
    );
    expect(aTok).toBeDefined();
    expect(aTok?.entry.gloss).not.toMatch(/bishop/i);

    const repenteTok = tokens.find(
      (t) => (t.kind === 'kept' || t.kind === 'fallback-en') && t.surface === 'repente'
    );
    expect(repenteTok).toBeDefined();
    if (repenteTok?.kind === 'fallback-en') {
      expect(repenteTok.englishDisplay.toLowerCase()).not.toBe('fit');
    }

    const aliciaTok = tokens.find(
      (t): t is Extract<ReverseToken, { kind: 'fallback-en' }> =>
        t.kind === 'fallback-en' && t.surface === 'Alicia'
    );
    expect(aliciaTok?.englishDisplay).toBe('Alice');

    const tratoTok = tokens.find(
      (t): t is Extract<ReverseToken, { kind: 'fallback-en' }> =>
        t.kind === 'fallback-en' && t.surface === 'trató'
    );
    expect(tratoTok?.englishDisplay).toBe('tried');

    const ustedTok = tokens.find(
      (t): t is Extract<ReverseToken, { kind: 'kept' }> =>
        t.kind === 'kept' && t.surface === 'usted'
    );
    expect(ustedTok).toBeDefined();
  });
});
