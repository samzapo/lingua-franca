import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadSampleBook } from '../src/samples/books';
import {
  ACTIVE_DICT,
  ACTIVE_LANG,
  TOTAL_VOCAB_COUNT,
  clearActiveDictionary,
  installLanguagePackRows,
} from '../src/vocab/dictionary';
import { cleanSelectionPhrase } from '../src/ui/selection';
import { transliterateRussian } from '../src/vocab/translit';
import type { CompactVocabRow, LanguagePackFile, WeaveOptions } from '../src/vocab/types';
import {
  buildCumulativeCoverage,
  computeBookStats,
  rankCutoffForPercent,
  weaveText,
} from '../src/vocab/weaver';

function loadPackRows(lang: 'ru' | 'es'): CompactVocabRow[] {
  const p = path.resolve(__dirname, `../public/packs/${lang}.json`);
  const parsed = JSON.parse(fs.readFileSync(p, 'utf8')) as LanguagePackFile;
  return parsed.rows;
}

function makeOpts(overrides: Partial<WeaveOptions> = {}): WeaveOptions {
  return {
    lang: ACTIVE_LANG ?? 'ru',
    wordLimit: TOTAL_VOCAB_COUNT,
    includeInflections: true,
    usePhrases: true,
    skipProperNouns: true,
    excludedRanks: new Set(),
    includedRanks: new Set(),
    ...overrides,
  };
}

function renderPlain(text: string, opts: WeaveOptions = makeOpts()): string {
  return weaveText(text, opts, true)
    .map((t) => (t.kind === 'target' ? t.targetDisplay : t.value))
    .join('');
}

describe('Opt-in language pack architecture', () => {
  it('starts with no dictionary loaded until a pack is installed', () => {
    clearActiveDictionary();
    expect(ACTIVE_LANG).toBeNull();
    expect(TOTAL_VOCAB_COUNT).toBe(0);
    expect(renderPlain('Hello world')).toBe('Hello world');
  });
});

describe('Russian pack & inflection engine', () => {
  it('loads cleaned Russian pack with valid Cyrillic, stress marks, and no gapirish leak', () => {
    const rows = loadPackRows('ru');
    installLanguagePackRows('ru', rows);
    expect(ACTIVE_LANG).toBe('ru');
    expect(ACTIVE_DICT.length).toBe(21028);
    const speak = ACTIVE_DICT.find((e) => e.target === 'говорить');
    expect(speak?.gloss).not.toContain('gapirish');
    const withForms = ACTIVE_DICT.filter((e) => e.verb || e.noun || e.adj).length;
    expect(withForms).toBeGreaterThan(15000);
  });

  it('computes accurate learner-friendly Russian transliterations', () => {
    expect(transliterateRussian('говори́ть', false)).toBe("govorit'");
    expect(transliterateRussian('ещё', false)).toBe('yeshchyo');
    expect(transliterateRussian('челове́к', false)).toBe('chelovek');
    expect(transliterateRussian('я', false)).toBe('ya');
    expect(transliterateRussian('хорошо́', true)).toBe('khoroshó');
  });

  it('translates contractions + "just" phrases cleanly', () => {
    installLanguagePackRows('ru', loadPackRows('ru'));
    expect(renderPlain("“I've just started,” she said.")).toContain('Я только что');
    expect(renderPlain('What does that mean?')).toBe('Что это значит?');
    expect(renderPlain('a little different')).toBe('немного другой');
    expect(renderPlain('next to them')).toBe('рядом с ними');
    expect(renderPlain('Last season was bright.')).toContain('Прошлый сезон');
  });

  it('conjugates past-tense and 3sg verbs instead of bare infinitives', () => {
    installLanguagePackRows('ru', loadPackRows('ru'));
    expect(renderPlain('Arthur said, “Hello.”')).toContain('сказал');
    expect(renderPlain('She said, “Hello.”')).toContain('Она сказала');
    expect(renderPlain('They said, “Hello.”')).toContain('Они сказали');
    expect(renderPlain('He asked why.')).toContain('Он спросил');
    expect(renderPlain('She asked why.')).toContain('Она спросила');
    expect(renderPlain('I know this.')).toContain('Я знаю');
    expect(renderPlain('It helps one to carry it.')).toContain('нести');
    expect(renderPlain('to open')).toBe('открыть');
  });

  it('collapses "be + V-ing" into conjugated finite Russian verbs', () => {
    installLanguagePackRows('ru', loadPackRows('ru'));
    const out = renderPlain('He was trying to read.');
    expect(out).not.toContain('быть');
    expect(out).toContain('читать');
  });

  it('declines nouns in prepositional phrases and agrees adjectives/possessives', () => {
    installLanguagePackRows('ru', loadPackRows('ru'));
    expect(renderPlain('in the city')).toBe('в городе');
    expect(renderPlain('on the table')).toBe('на столе');
    expect(renderPlain('without water')).toBe('без воды');
    expect(renderPlain('with friends')).toBe('с друзьями');
    expect(renderPlain('your hand')).toBe('ваша рука');
    expect(renderPlain('new window')).toBe('новое окно');
    expect(renderPlain('big eyes')).toBe('большие глаза');
  });

  it('translates contractions while keeping proper possessives and mid-sentence names', () => {
    installLanguagePackRows('ru', loadPackRows('ru'));
    const out = renderPlain("Alice's sister doesn't know Mr. White.");
    expect(out).toContain("Alice's");
    expect(out).toContain('White');
    expect(out).not.toContain("doesn't");
  });

  it('lowercases mid-sentence "I" to "я" and capitalizes sentence-initial "I" to "Я"', () => {
    installLanguagePackRows('ru', loadPackRows('ru'));
    const tokens = weaveText('I think that I know.', makeOpts());
    const targetTokens = tokens.filter((t) => t.kind === 'target');
    expect(targetTokens[0].targetDisplay.startsWith('Я')).toBe(true);
    const secondI = targetTokens.find((t) => t.original.toLowerCase() === 'i know');
    expect(secondI?.targetDisplay).toBe('я знаю');
  });

  it('handles AM/PM clock times and all-caps abbreviations', () => {
    installLanguagePackRows('ru', loadPackRows('ru'));
    expect(renderPlain('at approximately 3:15 AM, Eastern')).toContain('3:15 ночи');
    expect(renderPlain('at 8:30 AM')).toBe('в 8:30 утра');
    expect(renderPlain('at 2:15 PM')).toBe('в 2:15 дня');
    expect(renderPlain('at 9:00 PM')).toBe('в 9:00 вечера');
    expect(renderPlain('AM radio')).toBe('AM радио');
    expect(renderPlain('in the US today')).toContain('US');
    expect(renderPlain('3:15 AM', makeOpts({ usePhrases: false }))).toBe('3:15 AM');
  });

  it('keeps Roman numerals intact in chapter headings and outlines without breaking pronoun "I"', () => {
    installLanguagePackRows('es', loadPackRows('es'));
    expect(renderPlain('Chapter I — Down the Rabbit-Hole')).toContain(' I —');
    expect(renderPlain('Chapter I — Down the Rabbit-Hole')).not.toContain('yo');
    expect(renderPlain('Part II')).toContain(' II');
    expect(renderPlain('World War I')).toContain(' I');
    expect(renderPlain('I')).toBe('I');
    expect(renderPlain('I think that I know.')).toBe('Creo que sé.');

    installLanguagePackRows('ru', loadPackRows('ru'));
    expect(renderPlain('Chapter I — Down the Rabbit-Hole')).toContain(' I —');
    expect(renderPlain('Chapter I — Down the Rabbit-Hole')).not.toContain('я');
    expect(renderPlain('I think that I know.')).toContain('Я');
  });

  it('collapses "be + [adverb] + V-ing" cleanly and handles colloquial phrases', () => {
    installLanguagePackRows('ru', loadPackRows('ru'));
    expect(renderPlain('You were just walking.')).toBe('Вы просто шли.');
    expect(renderPlain('As far as I can')).toBe('Насколько я могу');
    expect(renderPlain('Not gonna lie')).toBe('Честно говоря');
  });

  it('applies user custom entries at highest priority over slider limit', () => {
    installLanguagePackRows('ru', loadPackRows('ru'));
    const out = renderPlain(
      'Alice opened a brass pocketwatch.',
      makeOpts({
        wordLimit: 0,
        customEntries: [
          { id: 'c1', en: 'brass pocketwatch', targetStress: 'ме́дные часы́' },
          { id: 'c2', en: 'alice', targetStress: 'Али́са' },
        ],
      })
    );
    expect(out).toBe('Алиса opened медные часы.');
    expect(cleanSelectionPhrase('“I’ve just arrived,”')).toBe('I’ve just arrived');
  });
});

describe('Spanish pack & inflection engine', () => {
  it('loads Kaikki-derived Spanish pack with conjugations, gender & plurals', () => {
    const rows = loadPackRows('es');
    installLanguagePackRows('es', rows);
    expect(ACTIVE_LANG).toBe('es');
    expect(ACTIVE_DICT.length).toBeGreaterThan(10000);
    const withForms = ACTIVE_DICT.filter((e) => e.verb || e.noun || e.adj).length;
    expect(withForms).toBeGreaterThan(9000);
    const say = ACTIVE_DICT.find((e) => e.target === 'decir');
    expect(say?.verb?.kind).toBe('es');
    if (say?.verb?.kind === 'es') {
      expect(say.verb.pretSg3).toBe('dijo');
    }
    expect(say?.translit).toBe('');
  });

  it('translates Spanish phrases, contractions, agreements, and conjugations', () => {
    installLanguagePackRows('es', loadPackRows('es'));
    expect(renderPlain("“I've just seen your house,” she said.")).toContain('Acabo de');
    expect(renderPlain('What does that mean?')).toBe('Qué significa eso?');
    expect(renderPlain('in the city')).toBe('en la ciudad');
    expect(renderPlain('to the world')).toBe('al mundo');
    expect(renderPlain('of the year')).toBe('del año');
    expect(renderPlain('with friends')).toBe('con amigos');
    expect(renderPlain('new window')).toBe('ventana nueva');
    expect(renderPlain('big eyes')).toBe('ojos grandes');
    expect(renderPlain('She said, “Hello.”')).toContain('Ella dijo');
    expect(renderPlain('at 8:30 AM')).toBe('a las 8:30 de la mañana');
  });

  it('maps 0% -> 100% slider smoothly for Spanish books', () => {
    installLanguagePackRows('es', loadPackRows('es'));
    const book = loadSampleBook('sample_alice');
    const stats = computeBookStats(book.chapters, makeOpts({ lang: 'es' }));
    const cum = buildCumulativeCoverage(stats.countsByRank, TOTAL_VOCAB_COUNT);

    expect(rankCutoffForPercent(0, cum, TOTAL_VOCAB_COUNT)).toBe(0);
    expect(rankCutoffForPercent(100, cum, TOTAL_VOCAB_COUNT)).toBe(TOTAL_VOCAB_COUNT);
    expect(stats.coveragePct).toBeGreaterThan(60);
  });

  it('handles Russian had been / plural possessives / modal negation / comparative like / omitted present to be', () => {
    installLanguagePackRows('ru', loadPackRows('ru'));
    expect(renderPlain('My shoelaces had been frayed out.', makeOpts({ wordLimit: 1000 }))).toBe(
      'Мои shoelaces были frayed out.'
    );
    expect(renderPlain('shoelaces had been frayed', makeOpts({ wordLimit: 1000 }))).toBe(
      'shoelaces были frayed'
    );
    expect(renderPlain('I am sleepy.', makeOpts({ wordLimit: 1000 }))).toBe('Я sleepy.');
    expect(renderPlain('I am sleepy.')).toBe('Я сонный.');
    expect(renderPlain('He was tired.')).toContain('был');
    expect(renderPlain('glowing, like fireflies')).toContain('как светляки');
    expect(renderPlain("I couldn't hear my friends.")).toContain('слышать');
  });

  it('absorbs English articles before translated Russian nouns (and adj + noun), preserving untranslated nouns', () => {
    installLanguagePackRows('ru', loadPackRows('ru'));
    expect(renderPlain('the city')).toBe('город');
    expect(renderPlain('The city.')).toBe('Город.');
    expect(renderPlain('a new window')).toBe('новое окно');
    expect(renderPlain('the big eyes')).toBe('большие глаза');
    expect(renderPlain('The night was dazzling', makeOpts({ wordLimit: 1000 }))).toBe(
      'Ночь была dazzling'
    );
    // Untranslated noun keeps its article intact
    expect(renderPlain('the spaceship', makeOpts({ wordLimit: 500 }))).toBe('the spaceship');
    expect(renderPlain('the big spaceship', makeOpts({ wordLimit: 500 }))).toBe('the большой spaceship');
    // Peek EN / original span retains the absorbed article
    const toks = weaveText('the city', makeOpts());
    expect(toks.length).toBe(1);
    expect(toks[0].kind).toBe('target');
    if (toks[0].kind === 'target') {
      expect(toks[0].original).toBe('the city');
    }
    // Spanish keeps articles
    installLanguagePackRows('es', loadPackRows('es'));
    expect(renderPlain('the city', makeOpts({ lang: 'es' }))).not.toBe('ciudad');
    // Custom Russian entry absorbs the preceding article when active (not blacklisted)
    installLanguagePackRows('ru', loadPackRows('ru'));
    expect(
      renderPlain(
        'the wonderland',
        makeOpts({
          wordLimit: 500,
          customEntries: [{ id: 'c1', en: 'wonderland', targetStress: 'зазерка́лье' }],
        })
      )
    ).toBe('зазеркалье');
    expect(
      renderPlain(
        'the wonderland',
        makeOpts({
          wordLimit: 500,
          customEntries: [{ id: 'c1', en: 'wonderland', targetStress: 'зазерка́лье', blacklisted: true }],
        })
      )
    ).toBe('the wonderland');
  });

  it('prevents dictionary trigger hijacks, POS-mismatched stemming, and stray copulas/auxiliaries', () => {
    installLanguagePackRows('ru', loadPackRows('ru'));
    const mid = makeOpts({ wordLimit: 550 }); // ~70% mix level

    // POS-checked stemming & cleaned triggers
    expect(renderPlain('A loud hissing sound followed.', mid)).toContain('hissing');
    expect(renderPlain('A loud hissing sound followed.', mid)).not.toContain('его');
    expect(renderPlain('We found the boss.', mid)).toBe('Мы нашли начальник.');
    expect(renderPlain('in the next several minutes.', mid)).toContain('минуты');
    expect(renderPlain('in the next several minutes.', mid)).not.toContain('протокол');
    expect(renderPlain("You're welcome.", mid)).toBe('Пожалуйста.');
    expect(renderPlain('What the fuck was that?', mid)).not.toContain('бляд');
    expect(renderPlain('I was supposed to be safe.', mid)).toContain('safe');
    expect(renderPlain('I was supposed to be safe.', mid)).not.toContain('сейф');
    expect(renderPlain('in at least five years.', mid)).toContain('годы');
    expect(renderPlain('in at least five years.', mid)).not.toContain('лета');

    // Bare "be", hyphenated compounds, having been, pluperfect & "'d" = had vs would
    expect(renderPlain("There'll be a test later.", mid)).toBe('Будет a test позже.');
    expect(renderPlain('this-is-non-negotiable rules', mid)).not.toContain('есть');
    expect(renderPlain('having been assigned', mid)).toBe('был assigned');
    expect(renderPlain('the lowest it had ever been.', mid)).toBe('the lowest это когда-либо было.');
    expect(renderPlain("We'd both been swept aside.", mid)).toBe('Мы оба были swept aside.');
    expect(renderPlain("It'd been tall, taller than I'd imagined.", mid)).toBe(
      'Это было высокий, выше чем я представил.'
    );
    expect(renderPlain('But we had, indeed, found the boss.', mid)).toBe('Но мы, indeed, нашли начальник.');
    expect(renderPlain("she'd look like any other person.", mid)).toBe('она бы смотрела как любой другой человек.');

    // Dialogue, imperatives, predicate "open", "getting closer", do-support, "should" agreement, possessive "her"
    expect(
      renderPlain(
        'YOU HAVE TO STAND UP. THE HOUSE IS ON FIRE. THE DOOR IS OPEN, BUT THE FIRE IS GETTING CLOSER. HURRY.',
        mid
      )
    ).toBe('ВЫ ДОЛЖНЫ ВСТАТЬ. ДОМ В ОГНЕ. ДВЕРЬ ОТКРЫТА, НО ОГОНЬ ПРИБЛИЖАЕТСЯ. СПЕШИ.');
    expect(renderPlain('If you’re saying something to us, I can’t hear you.', mid)).toBe(
      'Если вы скажете что-то к нам, я не могу слышать вас.'
    );
    expect(renderPlain('Did you see your lantern?', mid)).toBe('Вы видели ваш lantern?');
    expect(renderPlain('You should see them.', mid)).toBe('Вы должны видеть их.');
    expect(renderPlain('for her face', mid)).toBe('для её лицо');
    expect(renderPlain('My whole face felt chilled.', mid)).toBe('Моё целое лицо чувствовало chilled.');
    expect(renderPlain('Like I said, that was pretty strange.', mid)).toBe(
      'Как я сказал, это было довольно strange.'
    );
    expect(renderPlain('They were just gone.', mid)).toBe('Они просто исчезли.');
    expect(renderPlain("I didn't dream.", mid)).toBe('Я не dream.');
    expect(renderPlain("a full night's rest.", mid)).toBe("a full night's rest.");
    expect(renderPlain('The travelers could light their lanterns.', mid)).toContain('могли light');
    expect(renderPlain('to finally give me a moment.', mid)).toBe('to наконец дать мне момент.');
    expect(renderPlain('The night was too dark, too.', mid)).toBe('Ночь была слишком dark, тоже.');
    expect(renderPlain('a mile away', mid)).toBe('a mile away');
  });
});
