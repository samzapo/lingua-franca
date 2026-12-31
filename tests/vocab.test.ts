import { describe, expect, it } from 'vitest';
import { loadSampleBook } from '../src/samples/books';
import { RUSSIAN_1000, TOTAL_VOCAB_COUNT } from '../src/vocab/dictionary';
import { transliterateRussian } from '../src/vocab/translit';
import { computeBookStats, weaveText } from '../src/vocab/weaver';
import type { WeaveOptions } from '../src/vocab/types';

function makeOpts(overrides: Partial<WeaveOptions> = {}): WeaveOptions {
  return {
    wordLimit: 1000,
    includeInflections: true,
    skipProperNouns: true,
    excludedRanks: new Set(),
    includedRanks: new Set(),
    ...overrides,
  };
}

describe('Russian top 1,000 dictionary', () => {
  it('contains exactly 1,000 entries with unique sequential ranks 1..1000', () => {
    expect(TOTAL_VOCAB_COUNT).toBe(1000);
    expect(RUSSIAN_1000).toHaveLength(1000);
    const seen = new Set<string>();
    for (let i = 0; i < RUSSIAN_1000.length; i++) {
      const e = RUSSIAN_1000[i];
      expect(e.rank).toBe(i + 1);
      expect(e.ru.length).toBeGreaterThan(0);
      expect(e.gloss.length).toBeGreaterThan(0);
      expect(seen.has(e.ruStress)).toBe(false);
      seen.add(e.ruStress);
    }
  });

  it('has stress marks on every multi-syllable word without ё', () => {
    const vowels = new Set('аеиоуыэюяАЕИОУЫЭЮЯёЁ');
    for (const e of RUSSIAN_1000) {
      const vCount = Array.from(e.ru).filter((ch) => vowels.has(ch)).length;
      if (vCount >= 2 && !e.ru.toLowerCase().includes('ё')) {
        expect(e.ruStress, `Missing stress on #${e.rank} ${e.ru}`).toContain('\u0301');
      }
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

describe('Diglot weaver engine', () => {
  it('respects the word count slider limit', () => {
    const sample = 'And suddenly the wolf ran toward the castle in the forest.';
    const low = weaveText(sample, makeOpts({ wordLimit: 50 }));
    const high = weaveText(sample, makeOpts({ wordLimit: 1000 }));

    const lowRu = low.filter((t) => t.kind === 'ru').map((t) => t.original.toLowerCase());
    const highRu = high.filter((t) => t.kind === 'ru').map((t) => t.original.toLowerCase());

    expect(lowRu).toContain('and');
    expect(lowRu).toContain('in');
    expect(lowRu).not.toContain('castle');
    expect(lowRu).not.toContain('wolf');
    expect(highRu).toContain('castle');
    expect(highRu).toContain('wolf');
    expect(highRu.length).toBeGreaterThan(lowRu.length);
  });

  it('handles English inflections and irregular forms', () => {
    const tokens = weaveText('She went home and saw two children with books.', makeOpts());
    const ruTokens = tokens.filter((t) => t.kind === 'ru');
    const byOrig = new Map(ruTokens.map((t) => [t.original.toLowerCase(), t]));

    expect(byOrig.get('went')?.matchedBase).toBe('go');
    expect(byOrig.get('went')?.inflected).toBe(true);
    expect(byOrig.get('saw')?.matchedBase).toBe('see');
    expect(byOrig.get('books')?.matchedBase).toBe('book');
    expect(byOrig.get('children')?.entry.ru).toBe('дети');
  });

  it('leaves contractions and mid-sentence proper nouns intact', () => {
    const tokens = weaveText("Alice's sister don't know Mr. White or Aunt May.", makeOpts());
    const ruOrigs = tokens.filter((t) => t.kind === 'ru').map((t) => t.original);
    expect(ruOrigs).not.toContain("Alice's");
    expect(ruOrigs).not.toContain("don't");
    expect(ruOrigs).not.toContain('White');
    expect(ruOrigs).not.toContain('May');
    expect(ruOrigs).toContain('sister');
    expect(ruOrigs).toContain('know');
  });

  it('lowercases mid-sentence "I" to "я" and capitalizes sentence-initial "I" to "Я"', () => {
    const tokens = weaveText('I think that I know.', makeOpts());
    const ruTokens = tokens.filter((t) => t.kind === 'ru');
    const iTokens = ruTokens.filter((t) => t.original === 'I');
    expect(iTokens).toHaveLength(2);
    expect(iTokens[0].ruDisplay).toBe('Я');
    expect(iTokens[1].ruDisplay).toBe('я');
  });

  it('respects excluded and force-included ranks', () => {
    const tokens = weaveText('And the forest waited.', makeOpts({
      wordLimit: 50,
      excludedRanks: new Set([1]), // exclude "и" (and)
      includedRanks: new Set([474]), // force-include лес (forest)
    }));
    const ruOrigs = tokens.filter((t) => t.kind === 'ru').map((t) => t.original.toLowerCase());
    expect(ruOrigs).not.toContain('and');
    expect(ruOrigs).toContain('forest');
  });

  it('weaves substantial coverage on the built-in Alice sample book', () => {
    const book = loadSampleBook('sample_alice');
    const stats = computeBookStats(book.chapters, makeOpts({ wordLimit: 1000 }));
    expect(stats.totalWords).toBeGreaterThan(800);
    expect(stats.coveragePct).toBeGreaterThan(40);
    expect(stats.uniqueRanksUsed).toBeGreaterThan(150);
  });
});
