import { describe, expect, it, vi } from 'vitest';
import {
  getActiveNeuralModel,
  getCachedTranslation,
  getNeuralState,
  setActiveNeuralModel,
  startChapterNeuralTranslation,
  translateSnippetNeural,
} from '../src/vocab/neural';
import { splitIntoSentences } from '../src/vocab/neural.worker';

describe('Neural translation model guardrails', () => {
  it('starts with no active model so it never silently translates into Russian', () => {
    expect(getActiveNeuralModel()).toBe('');
    expect(getNeuralState().status).toBe('idle');
    expect(getCachedTranslation('Hello world')).toBeUndefined();
  });

  it('refuses snippet translation when no language model is selected', async () => {
    setActiveNeuralModel('');
    await expect(translateSnippetNeural('Hello world')).rejects.toThrow(
      /language pack/i
    );
  });

  it('refuses chapter translation when no language model is selected', () => {
    setActiveNeuralModel('');
    const onItem = vi.fn();
    const onDone = vi.fn();
    const onError = vi.fn();

    const res = startChapterNeuralTranslation(
      [{ idx: 0, text: 'Hello world' }],
      { onItem, onDone, onError }
    );

    expect(res.queued).toBe(0);
    expect(onItem).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0]).toMatch(/language pack/i);
  });

  it('resets neural state cleanly when clearing active model', () => {
    setActiveNeuralModel('Xenova/opus-mt-en-es');
    expect(getActiveNeuralModel()).toBe('Xenova/opus-mt-en-es');
    setActiveNeuralModel('');
    expect(getActiveNeuralModel()).toBe('');
    expect(getNeuralState()).toMatchObject({
      status: 'idle',
      progress: 0,
      detail: '',
      error: '',
      model: '',
    });
  });
});

describe('splitIntoSentences', () => {
  it('splits multi-sentence paragraphs while preserving abbreviations and time markers', () => {
    const parts = splitIntoSentences(
      'Dr. Smith met Mrs. Reed at 2:30 a.m. in the hall. “Is it late?” she asked! Yes.'
    );
    expect(parts).toEqual([
      'Dr. Smith met Mrs. Reed at 2:30 a.m. in the hall.',
      '“Is it late?” she asked!',
      'Yes.',
    ]);
  });

  it('sub-splits very long run-on sentences (> 260 chars) along semicolons and em-dashes', () => {
    const longClause =
      'Alice walked down the long hallway lined with glass doors and brass lamps; ' +
      'she tried every single lock along the northern wall with the little golden key; ' +
      'she looked under the wooden table and behind the red velvet curtain—' +
      'yet not a single door would open into the bright garden outside.';
    expect(longClause.length).toBeGreaterThan(260);
    const parts = splitIntoSentences(longClause);
    expect(parts.length).toBeGreaterThanOrEqual(2);
    expect(parts.every((p) => p.length <= 260)).toBe(true);
    expect(parts.join(' ').replace(/—\s+/g, '—').replace(/\s+/g, ' ')).toBe(longClause);
  });
});
