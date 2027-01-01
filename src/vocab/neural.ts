/**
 * Client-side controller for the dedicated Neural Translation Web Worker.
 * Runs Xenova/opus-mt-en-ru off the main thread so the UI never freezes.
 */

export type NeuralStatus = 'idle' | 'loading' | 'compiling' | 'ready' | 'error';

interface WorkerOutMessage {
  type: 'model-progress' | 'model-ready' | 'item-done' | 'job-done' | 'snippet-done' | 'snippet-error' | 'error';
  phase?: 'download' | 'compile';
  progress?: number;
  detail?: string;
  jobId?: number;
  reqId?: number;
  idx?: number;
  source?: string;
  translated?: string;
  done?: number;
  total?: number;
  message?: string;
}

let status: NeuralStatus = 'idle';
let errorText = '';
let loadProgress = 0;
let loadDetail = '';

let worker: Worker | null = null;
let currentJobId = 0;
let jobCallbacks: {
  jobId: number;
  onItem: (idx: number, source: string, translated: string, done: number, total: number) => void;
  onDone: () => void;
  onError: (msg: string) => void;
} | null = null;

let currentSnippetReqId = 0;
const snippetPending = new Map<
  number,
  { resolve: (text: string) => void; reject: (err: Error) => void }
>();

/** Cache of source English block text -> Russian translation */
const translationCache = new Map<string, string>();
const listeners = new Set<() => void>();

function notify(): void {
  for (const fn of listeners) fn();
}

export function onNeuralStateChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getNeuralState(): {
  status: NeuralStatus;
  progress: number;
  detail: string;
  error: string;
} {
  return { status, progress: loadProgress, detail: loadDetail, error: errorText };
}

export function getCachedTranslation(text: string): string | undefined {
  return translationCache.get(text);
}

function ensureWorker(): Worker {
  if (worker) return worker;

  worker = new Worker(new URL('./neural.worker.ts', import.meta.url), {
    type: 'module',
  });

  worker.onmessage = (ev: MessageEvent<WorkerOutMessage>) => {
    const msg = ev.data;
    if (msg.type === 'model-progress') {
      status = msg.phase === 'compile' ? 'compiling' : 'loading';
      loadProgress = msg.progress ?? 0;
      loadDetail = msg.detail ?? '';
      notify();
      return;
    }

    if (msg.type === 'model-ready') {
      status = 'ready';
      loadProgress = 100;
      loadDetail = '';
      notify();
      return;
    }

    if (msg.type === 'item-done') {
      if (typeof msg.source === 'string' && typeof msg.translated === 'string') {
        translationCache.set(msg.source, msg.translated);
      }
      if (jobCallbacks && msg.jobId === jobCallbacks.jobId) {
        jobCallbacks.onItem(
          msg.idx ?? 0,
          msg.source ?? '',
          msg.translated ?? '',
          msg.done ?? 0,
          msg.total ?? 0
        );
      }
      return;
    }

    if (msg.type === 'job-done') {
      if (jobCallbacks && msg.jobId === jobCallbacks.jobId) {
        const cb = jobCallbacks.onDone;
        jobCallbacks = null;
        cb();
      }
      return;
    }

    if (msg.type === 'snippet-done') {
      const reqId = msg.reqId ?? -1;
      const pending = snippetPending.get(reqId);
      if (pending) {
        snippetPending.delete(reqId);
        if (typeof msg.source === 'string' && typeof msg.translated === 'string') {
          translationCache.set(msg.source, msg.translated);
        }
        pending.resolve(msg.translated ?? '');
      }
      return;
    }

    if (msg.type === 'snippet-error') {
      const reqId = msg.reqId ?? -1;
      const pending = snippetPending.get(reqId);
      if (pending) {
        snippetPending.delete(reqId);
        pending.reject(new Error(msg.message || 'Translation failed.'));
      }
      return;
    }

    if (msg.type === 'error') {
      status = 'error';
      errorText = msg.message || 'Neural translation failed.';
      notify();
      if (jobCallbacks && (msg.jobId === undefined || msg.jobId === jobCallbacks.jobId)) {
        const cb = jobCallbacks.onError;
        jobCallbacks = null;
        cb(errorText);
      }
    }
  };

  worker.onerror = (err) => {
    status = 'error';
    errorText = err.message || 'Neural translation worker crashed.';
    worker = null;
    notify();
    if (jobCallbacks) {
      const cb = jobCallbacks.onError;
      jobCallbacks = null;
      cb(errorText);
    }
  };

  return worker;
}

export function cancelNeuralTranslation(): void {
  if (worker && currentJobId > 0) {
    worker.postMessage({ type: 'cancel', jobId: currentJobId });
  }
  jobCallbacks = null;
}

/**
 * Translate a single selected word or short phrase using the dedicated Web Worker.
 * Uses the cached result instantaneously if already translated.
 */
export function translateSnippetNeural(text: string): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed) return Promise.resolve('');
  const cached = translationCache.get(trimmed);
  if (cached) return Promise.resolve(cached);

  if (typeof Worker === 'undefined') {
    return Promise.reject(new Error('Web Workers are not supported in this browser.'));
  }

  if (status === 'idle' || status === 'error') {
    status = 'loading';
    loadProgress = 0;
    loadDetail = 'Starting worker…';
    errorText = '';
    notify();
  }

  const reqId = ++currentSnippetReqId;
  const w = ensureWorker();
  return new Promise<string>((resolve, reject) => {
    snippetPending.set(reqId, { resolve, reject });
    w.postMessage({ type: 'translate-snippet', reqId, text: trimmed });
  });
}

export function startChapterNeuralTranslation(
  items: { idx: number; text: string }[],
  callbacks: {
    onItem: (idx: number, source: string, translated: string, done: number, total: number) => void;
    onDone: () => void;
    onError: (msg: string) => void;
  }
): { queued: number } {
  cancelNeuralTranslation();

  const missing = items.filter((it) => it.text.trim().length > 0 && !translationCache.has(it.text));
  if (missing.length === 0) {
    callbacks.onDone();
    return { queued: 0 };
  }

  if (typeof Worker === 'undefined') {
    status = 'error';
    errorText = 'Web Workers are not supported in this browser.';
    notify();
    callbacks.onError(errorText);
    return { queued: 0 };
  }

  if (status === 'idle' || status === 'error') {
    status = 'loading';
    loadProgress = 0;
    loadDetail = 'Starting worker…';
    errorText = '';
    notify();
  }

  const jobId = ++currentJobId;
  jobCallbacks = { jobId, ...callbacks };

  const w = ensureWorker();
  w.postMessage({ type: 'translate', jobId, items: missing });
  return { queued: missing.length };
}
