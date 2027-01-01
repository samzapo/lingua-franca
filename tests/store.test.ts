import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, normalizePersistedState } from '../src/state/store';

describe('Persisted state normalization', () => {
  it('fills defaults when restoring from empty or partial state', () => {
    const empty = normalizePersistedState(null);
    expect(empty.settings).toEqual(DEFAULT_SETTINGS);
    expect(empty.customEntries).toEqual([]);
    expect(empty.excludedRanks).toEqual([]);
    expect(empty.includedRanks).toEqual([]);
    expect(empty.progressByBook).toEqual({});
    expect(empty.lastOpenedBookId).toBeNull();
  });

  it('preserves user settings, personal dictionary, progress, and last opened book', () => {
    const state = normalizePersistedState({
      settings: {
        ...DEFAULT_SETTINGS,
        bookPercent: 85,
        theme: 'dark',
        layout: 'page',
      },
      excludedRanks: [12, 40],
      includedRanks: [550],
      customEntries: [
        { id: 'c1', en: 'marmalade', ruStress: 'мармела́д', createdAt: 1700000000 },
      ],
      progressByBook: {
        ep_abc: { chapterIndex: 4, scrollRatio: 0.42, pageIndex: 3, updatedAt: 1700000001 },
      },
      lastOpenedBookId: 'ep_abc',
    });

    expect(state.settings.bookPercent).toBe(85);
    expect(state.settings.theme).toBe('dark');
    expect(state.settings.layout).toBe('page');
    expect(state.excludedRanks).toEqual([12, 40]);
    expect(state.includedRanks).toEqual([550]);
    expect(state.customEntries).toHaveLength(1);
    expect(state.customEntries[0].ruStress).toBe('ползу́н');
    expect(state.progressByBook.ep_abc.chapterIndex).toBe(4);
    expect(state.lastOpenedBookId).toBe('ep_abc');
  });
});
