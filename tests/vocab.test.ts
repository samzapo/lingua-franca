import { describe, expect, it } from 'vitest';
import { loadSampleBook } from '../src/samples/books';
import { RUSSIAN_DICT, TOTAL_VOCAB_COUNT, getCoreCount } from '../src/vocab/dictionary';
import { cleanSelectionPhrase } from '../src/ui/selection';
import { transliterateRussian } from '../src/vocab/translit';
import type { WeaveOptions } from '../src/vocab/types';
import {
  buildCumulativeCoverage,
  computeBookStats,
  rankCutoffForPercent,
  weaveText,
} from '../src/vocab/weaver';

function makeOpts(overrides: Partial<WeaveOptions> = {}): WeaveOptions {
  return {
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
    .map((t) => (t.kind === 'ru' ? t.ruDisplay : t.value))
    .join('');
}

describe('Russian OpenRussian core dictionary', () => {
  it('bundles 1,000 instant-boot entries with valid Cyrillic and inflection tables', () => {
    expect(getCoreCount()).toBe(1000);
    expect(RUSSIAN_DICT.length).toBe(1000);
    const withForms = RUSSIAN_DICT.filter((e) => e.verb || e.noun || e.adj).length;
    expect(withForms).toBeGreaterThan(700);
    for (let i = 0; i < RUSSIAN_DICT.length; i++) {
      expect(RUSSIAN_DICT[i].rank).toBe(i + 1);
      expect(RUSSIAN_DICT[i].ru.length).toBeGreaterThan(0);
    }
  });

  it('computes accurate learner-friendly transliterations', () => {
    expect(transliterateRussian('говори́ть', false)).toBe("govorit'");
    expect(transliterateRussian('ещё', false)).toBe('yeshchyo');
    expect(transliterateRussian('челове́к', false)).toBe('chelovek');
    expect(transliterateRussian('я', false)).toBe('ya');
    expect(transliterateRussian('хорошо́', true)).toBe('khoroshó');
  });
});

describe('Phrase, contraction & Russian inflection engine', () => {
  it('translates contractions + "just" phrases cleanly', () => {
    expect(renderPlain("“I've just started,” she said.")).toContain('Я только что');
    expect(renderPlain("What does that mean?")).toBe('Что это значит?');
    expect(renderPlain('a little different')).toBe('немного другой');
    expect(renderPlain('next to them')).toBe('рядом с ними');
    expect(renderPlain('Last season was bright.')).toContain('Прошлый сезон');
  });

  it('conjugates past-tense and 3sg verbs instead of bare infinitives', () => {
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
    const out = renderPlain('He was trying to read.');
    expect(out).not.toContain('быть');
    expect(out).toContain('читать');
  });

  it('declines nouns in prepositional phrases and agrees adjectives/possessives', () => {
    expect(renderPlain('in the city')).toBe('в городе');
    expect(renderPlain('on the table')).toBe('на столе');
    expect(renderPlain('without water')).toBe('без воды');
    expect(renderPlain('with friends')).toBe('с друзьями');
    expect(renderPlain('your hand')).toBe('ваша рука');
    expect(renderPlain('new window')).toBe('новое окно');
    expect(renderPlain('big eyes')).toBe('большие глаза');
  });

  it('translates contractions while keeping proper possessives and mid-sentence names', () => {
    const out = renderPlain("Alice's sister doesn't know Mr. White.");
    expect(out).toContain("Alice's");
    expect(out).toContain('White');
    expect(out).not.toContain("doesn't");
  });

  it('lowercases mid-sentence "I" to "я" and capitalizes sentence-initial "I" to "Я"', () => {
    const tokens = weaveText('I think that I know.', makeOpts());
    const ruTokens = tokens.filter((t) => t.kind === 'ru');
    expect(ruTokens[0].ruDisplay.startsWith('Я')).toBe(true);
    const secondI = ruTokens.find((t) => t.original.toLowerCase() === 'i know');
    expect(secondI?.ruDisplay).toBe('я знаю');
  });

  it('handles AM/PM clock times and all-caps abbreviations without false verb/pronoun matches', () => {
    expect(renderPlain('at approximately 3:15 AM, Eastern')).toContain('3:15 ночи');
    expect(renderPlain('at 8:30 AM')).toBe('в 8:30 утра');
    expect(renderPlain('at 2:15 PM')).toBe('в 2:15 дня');
    expect(renderPlain('at 9:00 PM')).toBe('в 9:00 вечера');
    expect(renderPlain('AM radio')).toBe('AM радио');
    expect(renderPlain('in the US today')).toContain('US');
    expect(renderPlain('3:15 AM', makeOpts({ usePhrases: false }))).toBe('3:15 AM');
  });

  it('collapses "be + [adverb] + V-ing" cleanly and handles colloquial phrases', () => {
    expect(renderPlain('You were just walking.')).toBe('Вы просто шли.');
    expect(renderPlain('As far as I can')).toBe('Насколько я могу');
    expect(renderPlain('Not gonna lie')).toBe('Честно говоря');
  });

  it('applies user custom entries at highest priority over slider limit, phrases, and proper nouns', () => {
    const out = renderPlain(
      'Alice opened a brass pocketwatch.',
      makeOpts({
        wordLimit: 0,
        customEntries: [
          { id: 'c1', en: 'brass pocketwatch', ruStress: 'ме́дные часы́' },
          { id: 'c2', en: 'alice', ruStress: 'Али́са' },
        ],
      })
    );
    expect(out).toBe('Алиса opened a медные часы.');
    expect(cleanSelectionPhrase('“I’ve just arrived,”')).toBe('I’ve just arrived');
  });

  it('maps 0% -> 100% slider smoothly via cumulative rank histogram', () => {
    const book = loadSampleBook('sample_alice');
    const stats = computeBookStats(book.chapters, makeOpts());
    const cum = buildCumulativeCoverage(stats.countsByRank, TOTAL_VOCAB_COUNT);

    expect(rankCutoffForPercent(0, cum, TOTAL_VOCAB_COUNT)).toBe(0);
    expect(rankCutoffForPercent(100, cum, TOTAL_VOCAB_COUNT)).toBe(TOTAL_VOCAB_COUNT);
    const r25 = rankCutoffForPercent(25, cum, TOTAL_VOCAB_COUNT);
    const r75 = rankCutoffForPercent(75, cum, TOTAL_VOCAB_COUNT);
    expect(r25).toBeGreaterThan(0);
    expect(r75).toBeGreaterThan(r25);
    expect(stats.coveragePct).toBeGreaterThan(55);
  });
});
