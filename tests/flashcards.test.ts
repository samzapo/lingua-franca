import { describe, expect, it } from 'vitest';
import { applyFlashcardLevelUp, buildFlashcardDeck } from '../src/ui/flashcards';
import type { VocabEntry } from '../src/vocab/types';

function makeEntry(rank: number, target: string, gloss: string): VocabEntry {
  return {
    rank,
    target,
    targetStress: target,
    pos: 'noun',
    gloss,
    en: [gloss],
    translit: target,
    translitPlain: target,
  };
}

describe('buildFlashcardDeck', () => {
  it('combines blacklisted custom + dict entries with the next +5% difficulty band in the book', () => {
    const dict: VocabEntry[] = [
      makeEntry(1, 'w1', 'word 1'),
      makeEntry(2, 'w2', 'word 2'),
      makeEntry(3, 'w3', 'word 3'),
      makeEntry(4, 'w4', 'word 4'),
      makeEntry(5, 'w5', 'word 5'),
      makeEntry(6, 'w6', 'word 6'),
    ];
    // Total occurrences = 100 across ranks 1..6
    const counts = new Map<number, number>([
      [1, 50], // cumulative 50%
      [2, 20], // cumulative 70%
      [3, 3],  // cumulative 73%  <- next 5% band (70 -> 75)
      [4, 2],  // cumulative 75%  <- next 5% band (70 -> 75)
      [5, 10], // cumulative 85%  <- above next 5%
      [6, 15], // cumulative 100%
    ]);
    const cum = new Uint32Array(7);
    let running = 0;
    for (let r = 1; r <= 6; r++) {
      running += counts.get(r) ?? 0;
      cum[r] = running;
    }

    const deck = buildFlashcardDeck({
      dict,
      excludedRanks: new Set([1]), // blacklisted dict word
      includedRanks: new Set([4]), // already pinned — excluded from next 5%
      customEntries: [
        { id: 'c1', en: 'active custom', targetStress: 'акти́в', createdAt: 1, blacklisted: false },
        { id: 'c2', en: 'hard phrase', targetStress: 'сло́жно', createdAt: 2, blacklisted: true },
      ],
      potentialCountsByRank: counts,
      cumulativeCoverage: cum,
      bookPercent: 70,
      hasBook: true,
    });

    expect(deck.blacklistCount).toBe(2);
    expect(deck.next5Count).toBe(1);
    expect(deck.lowPct).toBe(70);
    expect(deck.highPct).toBe(75);
    expect(deck.cards.map((c) => c.id)).toEqual(['c:c2', 'd:1', 'd:3']);
    expect(deck.cards[0].source).toBe('blacklist');
    expect(deck.cards[1].source).toBe('blacklist');
    expect(deck.cards[2].source).toBe('next5');
  });

  it('caps the next 5% band cleanly and reports next5Total when very large', () => {
    const dict: VocabEntry[] = [];
    const counts = new Map<number, number>();
    const cum = new Uint32Array(23);
    for (let r = 1; r <= 22; r++) {
      dict.push(makeEntry(r, `w${r}`, `word ${r}`));
      counts.set(r, r <= 2 ? 40 : 1); // ranks 1..2 = 80%, ranks 3..22 = 20% (1% each)
      cum[r] = cum[r - 1] + (counts.get(r) ?? 0);
    }

    const deck = buildFlashcardDeck({
      dict,
      excludedRanks: new Set(),
      includedRanks: new Set(),
      customEntries: [],
      potentialCountsByRank: counts,
      cumulativeCoverage: cum,
      bookPercent: 80,
      hasBook: true,
      maxNext5Cards: 3,
    });

    expect(deck.next5Total).toBe(5);
    expect(deck.next5Count).toBe(3);
  });

  it('returns only blacklisted words when slider is already at 100%', () => {
    const dict = [makeEntry(1, 'hola', 'hello'), makeEntry(2, 'ciudad', 'city')];
    const counts = new Map<number, number>([[1, 10], [2, 5]]);
    const cum = new Uint32Array([0, 10, 15]);

    const deck = buildFlashcardDeck({
      dict,
      excludedRanks: new Set([2]),
      includedRanks: new Set(),
      customEntries: [],
      potentialCountsByRank: counts,
      cumulativeCoverage: cum,
      bookPercent: 100,
      hasBook: true,
    });

    expect(deck.blacklistCount).toBe(1);
    expect(deck.next5Count).toBe(0);
    expect(deck.cards[0].target).toBe('ciudad');
  });
});

describe('applyFlashcardLevelUp', () => {
  it('steps bookPercent up by +5%, clears temporary flashcard adds and redundant pins, and preserves deliberate pins above the new cutoff', () => {
    const cum = new Uint32Array([0, 50, 70, 73, 75, 85, 100]);
    const includedRanks = new Set<number>([3, 4, 2, 6]); // 3 & 4 temp adds; 2 now <= cutoff; 6 deliberate high pin
    const tempFlashcardRanks = new Set<number>([3, 4]);

    const res = applyFlashcardLevelUp({
      bookPercent: 70,
      includedRanks,
      tempFlashcardRanks,
      cumulativeCoverage: cum,
      dictLength: 6,
      hasBook: true,
    });

    expect(res.prevPct).toBe(70);
    expect(res.nextPct).toBe(75);
    expect(res.newCutoff).toBe(4);
    expect(res.clearedTempCount).toBe(2);
    expect(tempFlashcardRanks.size).toBe(0);
    expect(Array.from(includedRanks)).toEqual([6]);
  });

  it('caps at 100% and still clears temporary adds', () => {
    const cum = new Uint32Array([0, 50, 98, 100]);
    const includedRanks = new Set<number>([3]);
    const tempFlashcardRanks = new Set<number>([3]);

    const res = applyFlashcardLevelUp({
      bookPercent: 98,
      includedRanks,
      tempFlashcardRanks,
      cumulativeCoverage: cum,
      dictLength: 3,
      hasBook: true,
    });

    expect(res.prevPct).toBe(98);
    expect(res.nextPct).toBe(100);
    expect(res.clearedTempCount).toBe(1);
    expect(tempFlashcardRanks.size).toBe(0);
    expect(includedRanks.size).toBe(0);
  });
});
