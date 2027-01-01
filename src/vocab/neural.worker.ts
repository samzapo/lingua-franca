/**
 * Dedicated ES Module Web Worker for on-device English -> target-language translation
 * using @huggingface/transformers (Helsinki-NLP OPUS-MT quantized q8 ONNX models).
 *
 * Keeping ONNX Runtime WASM compilation and decoding off the main thread prevents
 * UI freezes, and setting num_beams: 1 (greedy decoding) cuts mobile inference
 * latency by ~4x-6x vs beam search.
 */

type WorkerInMessage =
  | { type: 'preload'; model: string }
  | { type: 'translate'; model: string; jobId: number; items: { idx: number; text: string }[] }
  | { type: 'translate-snippet'; model: string; reqId: number; text: string }
  | { type: 'cancel'; jobId: number };

interface TransformersProgress {
  status?: string;
  file?: string;
  progress?: number;
  loaded?: number;
  total?: number;
}

type TranslatorFn = (
  text: string,
  opts?: Record<string, unknown>
) => Promise<{ translation_text: string }[]>;

const workerScope = globalThis as unknown as {
  onmessage: ((ev: MessageEvent<WorkerInMessage>) => void) | null;
  postMessage: (msg: unknown) => void;
};

let activeModel = '';
let translator: TranslatorFn | null = null;
let loadPromise: Promise<TranslatorFn> | null = null;
let canceledJobId = -1;

const FILE_PROGRESS = new Map<string, { loaded: number; total: number }>();

function emitProgress(phase: 'download' | 'compile', pct: number, detail: string, model: string): void {
  workerScope.postMessage({ type: 'model-progress', phase, progress: pct, detail, model });
}

async function getTranslator(model: string): Promise<TranslatorFn> {
  if (translator && activeModel === model) return translator;
  if (loadPromise && activeModel === model) return loadPromise;

  activeModel = model;
  translator = null;
  loadPromise = (async () => {
    const mod = (await import('@huggingface/transformers')) as unknown as {
      env: {
        allowLocalModels: boolean;
        useBrowserCache: boolean;
        backends?: {
          onnx?: {
            wasm?: {
              numThreads?: number;
              proxy?: boolean;
              wasmPaths?: string;
            };
          };
        };
      };
      pipeline: (
        task: string,
        modelId: string,
        options?: Record<string, unknown>
      ) => Promise<TranslatorFn>;
    };

    mod.env.allowLocalModels = false;
    mod.env.useBrowserCache = true;
    if (mod.env.backends?.onnx?.wasm) {
      mod.env.backends.onnx.wasm.numThreads = 1;
      mod.env.backends.onnx.wasm.proxy = false;
      const workerUrl = import.meta.url;
      mod.env.backends.onnx.wasm.wasmPaths = workerUrl.includes('/assets/')
        ? new URL('../onnx/', workerUrl).href
        : new URL('/onnx/', workerUrl).href;
    }

    FILE_PROGRESS.clear();
    let reportedCompile = false;

    const pipe = await mod.pipeline('translation', model, {
      dtype: 'q8',
      progress_callback: (info: TransformersProgress) => {
        if (info.status === 'progress' && info.file && typeof info.total === 'number' && info.total > 0) {
          FILE_PROGRESS.set(info.file, { loaded: info.loaded ?? 0, total: info.total });
          let sumLoaded = 0;
          let sumTotal = 0;
          for (const v of FILE_PROGRESS.values()) {
            sumLoaded += v.loaded;
            sumTotal += v.total;
          }
          const pct = sumTotal > 0 ? Math.min(99, Math.round((sumLoaded / sumTotal) * 100)) : 0;
          const shortFile = info.file.split('/').pop() || info.file;
          emitProgress('download', pct, shortFile, model);
        } else if (info.status === 'done' && !reportedCompile) {
          let allDone = true;
          for (const v of FILE_PROGRESS.values()) {
            if (v.loaded < v.total * 0.99) {
              allDone = false;
              break;
            }
          }
          if (allDone && FILE_PROGRESS.size >= 2) {
            reportedCompile = true;
            emitProgress('compile', 100, 'Compiling WASM model…', model);
          }
        }
      },
    });

    if (activeModel === model) {
      translator = pipe;
      workerScope.postMessage({ type: 'model-ready', model });
    }
    return pipe;
  })().catch((err) => {
    if (activeModel === model) {
      loadPromise = null;
      activeModel = '';
    }
    throw err;
  });

  return loadPromise;
}

const ABBREV_END_RE =
  /(?:^|[\s(“"'])(?:Mr|Mrs|Ms|Dr|St|Prof|Jr|Sr|vs|etc|vol|no|ch|fig|eq|a\.m|p\.m|u\.s|[A-Za-z])\.$/i;

/**
 * Split a paragraph into individual sentences for sentence-level Opus-MT models.
 * Batching multiple sentences into one MarianMT call causes the model to drop
 * middle sentences or fall into greedy repetition loops.
 */
export function splitIntoSentences(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  // Split only at whitespace following sentence-ending punctuation so internal dots (a.m., U.S., 3.14) stay intact
  const raw = trimmed.split(/(?<=[.!?]["”’)\]]*)\s+/);
  const sentences: string[] = [];
  for (const seg of raw) {
    const clean = seg.trim();
    if (!clean) continue;
    const prev = sentences.length > 0 ? sentences[sentences.length - 1] : '';
    const startsLowerDialogueTag = sentences.length > 0 && /^[a-z]/.test(clean) && /[?!]["”’)\]]+$/.test(prev);
    if (sentences.length > 0 && (ABBREV_END_RE.test(prev) || startsLowerDialogueTag)) {
      sentences[sentences.length - 1] += ' ' + clean;
    } else if (sentences.length > 0 && clean.length <= 2 && /^[.!?'"”’)\]]+$/.test(clean)) {
      sentences[sentences.length - 1] += clean;
    } else {
      sentences.push(clean);
    }
  }
  // Sub-split unusually long run-on sentences (> 260 chars) on semicolons / em-dashes
  const out: string[] = [];
  for (const s of sentences) {
    if (s.length <= 260) {
      out.push(s);
      continue;
    }
    const sub = s.match(/[^;—–]+(?:[;—–]+|$)/g) || [s];
    let buf = '';
    for (const piece of sub) {
      if (buf && buf.length + piece.length > 240) {
        out.push(buf.trim());
        buf = piece;
      } else {
        buf += piece;
      }
    }
    if (buf.trim()) out.push(buf.trim());
  }
  return out;
}

workerScope.onmessage = (ev: MessageEvent<WorkerInMessage>) => {
  const msg = ev.data;
  if (msg.type === 'cancel') {
    canceledJobId = msg.jobId;
    return;
  }

  if (msg.type === 'preload') {
    void (async () => {
      try {
        await getTranslator(msg.model);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Model download failed.';
        workerScope.postMessage({ type: 'error', model: msg.model, message });
      }
    })();
    return;
  }

  if (msg.type === 'translate-snippet') {
    void (async () => {
      try {
        const pipe = await getTranslator(msg.model);
        const trimmed = msg.text.trim();
        const tokenCap = Math.min(200, Math.max(24, Math.ceil(trimmed.length * 0.9) + 20));
        const res = await pipe(trimmed, {
          num_beams: 1,
          do_sample: false,
          repetition_penalty: 1.15,
          no_repeat_ngram_size: 3,
          max_new_tokens: tokenCap,
        });
        workerScope.postMessage({
          type: 'snippet-done',
          model: msg.model,
          reqId: msg.reqId,
          source: msg.text,
          translated: res[0]?.translation_text?.trim() || trimmed,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Snippet translation failed.';
        workerScope.postMessage({ type: 'snippet-error', reqId: msg.reqId, message });
      }
    })();
    return;
  }

  if (msg.type === 'translate') {
    void (async () => {
      try {
        const pipe = await getTranslator(msg.model);
        let done = 0;
        const total = msg.items.length;

        for (const item of msg.items) {
          if (canceledJobId === msg.jobId) return;

          const trimmed = item.text.trim();
          if (!/[A-Za-z]/.test(trimmed)) {
            done++;
            workerScope.postMessage({
              type: 'item-done',
              model: msg.model,
              jobId: msg.jobId,
              idx: item.idx,
              source: item.text,
              translated: item.text,
              done,
              total,
            });
            continue;
          }

          const parts = splitIntoSentences(trimmed);
          const outParts: string[] = [];
          for (const part of parts) {
            if (canceledJobId === msg.jobId) return;
            const tokenCap = Math.min(200, Math.max(24, Math.ceil(part.length * 0.9) + 20));
            const res = await pipe(part, {
              num_beams: 1,
              do_sample: false,
              repetition_penalty: 1.15,
              no_repeat_ngram_size: 3,
              max_new_tokens: tokenCap,
            });
            outParts.push(res[0]?.translation_text?.trim() || part);
          }

          done++;
          workerScope.postMessage({
            type: 'item-done',
            model: msg.model,
            jobId: msg.jobId,
            idx: item.idx,
            source: item.text,
            translated: outParts.join(' '),
            done,
            total,
          });
        }

        if (canceledJobId !== msg.jobId) {
          workerScope.postMessage({ type: 'job-done', jobId: msg.jobId });
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Neural translation failed.';
        workerScope.postMessage({ type: 'error', jobId: msg.jobId, message });
      }
    })();
  }
};
