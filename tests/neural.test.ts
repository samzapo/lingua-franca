import { describe, expect, it, vi } from 'vitest';
import {
  getActiveNeuralModel,
  getCachedTranslation,
  getNeuralState,
  setActiveNeuralModel,
  startChapterNeuralTranslation,
  translateSnippetNeural,
} from '../src/vocab/neural';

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
