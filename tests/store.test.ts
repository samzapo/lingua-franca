import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, normalizePersistedState } from '../src/state/store';

describe('Persisted state normalization', () => {
  it('defaults to no active language pack on fresh install', () => {
    const empty = normalizePersistedState(null);
    expect(empty.settings).toEqual(DEFAULT_SETTINGS);
    expect(empty.settings.activeLanguage).toBeNull();
    expect(empty.excludedRanksByLang).toEqual({});
    expect(empty.includedRanksByLang).toEqual({});
    expect(empty.customEntriesByLang).toEqual({});
    expect(empty.progressByBook).toEqual({});
    expect(empty.lastOpenedBookId).toBeNull();
  });

  it('migrates legacy v2 Russian state seamlessly without forcing auto-download or Neural AI', () => {
    const migrated = normalizePersistedState({
      settings: {
        ...DEFAULT_SETTINGS,
        bookPercent: 85,
        neuralMode: true,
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

    expect(migrated.settings.activeLanguage).toBeNull();
    expect(migrated.settings.neuralMode).toBe(false);
    expect(migrated.settings.bookPercent).toBe(85);
    expect(migrated.settings.theme).toBe('dark');
    expect(migrated.settings.layout).toBe('page');
    expect(migrated.excludedRanksByLang.ru).toEqual([12, 40]);
    expect(migrated.includedRanksByLang.ru).toEqual([550]);
    expect(migrated.customEntriesByLang.ru).toHaveLength(1);
    expect(migrated.customEntriesByLang.ru?.[0].targetStress).toBe('мармела́д');
    expect(migrated.progressByBook.ep_abc.chapterIndex).toBe(4);
    expect(migrated.lastOpenedBookId).toBe('ep_abc');
  });

  it('disarms neuralMode whenever activeLanguage is null', () => {
    const noLang = normalizePersistedState({
      settings: {
        ...DEFAULT_SETTINGS,
        activeLanguage: null,
        neuralMode: true,
      },
    });
    expect(noLang.settings.activeLanguage).toBeNull();
    expect(noLang.settings.neuralMode).toBe(false);

    const withLang = normalizePersistedState({
      settings: {
        ...DEFAULT_SETTINGS,
        activeLanguage: 'es',
        neuralMode: true,
      },
    });
    expect(withLang.settings.activeLanguage).toBe('es');
    expect(withLang.settings.neuralMode).toBe(true);
  });

  it('preserves multi-language state for Spanish and Russian independently', () => {
    const state = normalizePersistedState({
      settings: {
        ...DEFAULT_SETTINGS,
        activeLanguage: 'es',
      },
      excludedRanksByLang: { es: [5], ru: [12] },
      customEntriesByLang: {
        es: [{ id: 's1', en: 'wonderland', targetStress: 'maravillas', createdAt: 1 }],
        ru: [{ id: 'r1', en: 'wonderland', targetStress: 'зазерка́лье', createdAt: 2 }],
      },
    });

    expect(state.settings.activeLanguage).toBe('es');
    expect(state.excludedRanksByLang.es).toEqual([5]);
    expect(state.excludedRanksByLang.ru).toEqual([12]);
    expect(state.customEntriesByLang.es?.[0].targetStress).toBe('maravillas');
    expect(state.customEntriesByLang.ru?.[0].targetStress).toBe('зазерка́лье');
  });

  it('defaults neuralMode to true (Reverse Diglot) when activeLanguage is set and field omitted, while preserving explicit false', () => {
    const defaultReverse = normalizePersistedState({
      settings: { activeLanguage: 'ru' },
    });
    expect(defaultReverse.settings.neuralMode).toBe(true);

    const explicitDiglot = normalizePersistedState({
      settings: { activeLanguage: 'ru', neuralMode: false },
    });
    expect(explicitDiglot.settings.neuralMode).toBe(false);
  });

  it('preserves blacklisted flag on custom dictionary entries', () => {
    const state = normalizePersistedState({
      settings: { activeLanguage: 'ru' },
      customEntriesByLang: {
        ru: [
          { id: 'c1', en: 'teacup', targetStress: 'ча́шка', blacklisted: true, createdAt: 10 },
          { id: 'c2', en: 'pocketwatch', targetStress: 'часы́', createdAt: 11 },
        ],
      },
    });
    expect(state.customEntriesByLang.ru?.[0].blacklisted).toBe(true);
    expect(state.customEntriesByLang.ru?.[1].blacklisted).toBe(false);
  });

  it('preserves tempFlashcardRanksByLang independently per language', () => {
    const state = normalizePersistedState({
      settings: { activeLanguage: 'ru' },
      tempFlashcardRanksByLang: { ru: [510, 525], es: [320] },
    });
    expect(state.tempFlashcardRanksByLang.ru).toEqual([510, 525]);
    expect(state.tempFlashcardRanksByLang.es).toEqual([320]);
  });
});
