/**
 * Optional client-side neural translation using @huggingface/transformers + Xenova/opus-mt-en-ru
 * loaded dynamically from CDN only when the user enables Neural AI 100% mode.
 * Zero bytes added to the initial static app bundle; model (~110 MB q8 ONNX) caches in IndexedDB.
 */

export type NeuralStatus = 'idle' | 'loading' | 'ready' | 'error';

type TranslatorFn = (text: string, opts?: Record<string, unknown>) => Promise<{ translation_text: string }[]>;

let status: NeuralStatus = 'idle';
let errorText = '';
let loadProgress = 0;
let translator: TranslatorFn | null = null;
let loadPromise: Promise<boolean> | null = null;

/** Cache of source English sentence/block text -> Russian translation */
const translationCache = new Map<string, string>();
const listeners = new Set<() => void>();

function notify(): void {
  for (const fn of listeners) fn();
}

export function onNeuralStateChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getNeuralState(): { status: NeuralStatus; progress: number; error: string } {
  return { status, progress: loadProgress, error: errorText };
}

export function getCachedTranslation(text: string): string | undefined {
  return translationCache.get(text);
}

export async function ensureNeuralModel(): Promise<boolean> {
  if (status === 'ready' && translator) return true;
  if (loadPromise) return loadPromise;

  status = 'loading';
  errorText = '';
  loadProgress = 0;
  notify();

  loadPromise = (async () => {
    try {
      const cdnUrl = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1';
      // Dynamic import with vite-ignore keeps the static bundle tiny (0 KB added)
      const mod = await (import(/* @vite-ignore */ cdnUrl) as Promise<{
        pipeline: (
          task: string,
          model: string,
          options?: Record<string, unknown>
        ) => Promise<TranslatorFn>;
      }>);

      translator = await mod.pipeline('translation', 'Xenova/opus-mt-en-ru', {
        dtype: 'q8',
        progress_callback: (info: { progress?: number; status?: string }) => {
          if (typeof info.progress === 'number') {
            loadProgress = Math.round(info.progress);
            notify();
          }
        },
      });
      status = 'ready';
      loadProgress = 100;
      notify();
      return true;
    } catch (err) {
      status = 'error';
      errorText = err instanceof Error ? err.message : 'Failed to load browser translation model.';
      loadPromise = null;
      notify();
      return false;
    }
  })();

  return loadPromise;
}

export async function translateParagraphsNeural(
  texts: string[],
  onProgress?: (done: number, total: number) => void,
  shouldAbort?: () => boolean
): Promise<boolean> {
  const ok = await ensureNeuralModel();
  if (!ok || !translator) return false;

  const missing = texts.filter((t) => t.trim().length > 0 && !translationCache.has(t));
  let done = 0;
  for (const t of missing) {
    if (shouldAbort?.()) return false;
    try {
      // Split very long paragraphs cleanly on sentence boundaries to stay inside model token window
      if (t.length > 360) {
        const parts = t.match(/[^.!?]+[.!?]*\s*/g) || [t];
        const outParts: string[] = [];
        for (const p of parts) {
          const trimmed = p.trim();
          if (!trimmed) continue;
          const res = await translator(trimmed, { max_new_tokens: 256 });
          outParts.push(res[0]?.translation_text?.trim() || trimmed);
        }
        translationCache.set(t, outParts.join(' '));
      } else {
        const res = await translator(t, { max_new_tokens: 256 });
        translationCache.set(t, res[0]?.translation_text?.trim() || t);
      }
    } catch {
      translationCache.set(t, t);
    }
    done++;
    onProgress?.(done, missing.length);
  }
  return true;
}
