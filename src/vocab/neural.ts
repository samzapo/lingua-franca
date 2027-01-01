/**
 * Client-side controller for the dedicated Neural Translation Web Worker.
 * Supports switching models per active language pack (e.g., en->es, en->ru).
 */

export type NeuralStatus = 'idle' | 'loading' | 'compiling' | 'ready' | 'error';

interface WorkerOutMessage {
  type: 'model-progress' | 'model-ready' | 'item-done' | 'job-done' | 'snippet-done' | 'snippet-error' | 'error';
  model?: string;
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

let currentModel = '';
let loadedModel = '';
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
const preloadWaiters = new Map<
  string,
  { resolve: () => void; reject: (err: Error) => void }[]
>();

/** Cache keyed by `${model}::${sourceText}` -> translated text */
const translationCache = new Map<string, string>();
const listeners = new Set<() => void>();

function cacheKey(model: string, text: string): string {
  return `${model}::${text}`;
}

function notify(): void {
  for (const fn of listeners) fn();
}

export function onNeuralStateChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setActiveNeuralModel(model: string): void {
  if (model === currentModel) return;
  cancelNeuralTranslation();
  currentModel = model;
  if (!model || loadedModel !== model) {
    status = 'idle';
    loadProgress = 0;
    loadDetail = '';
    errorText = '';
  } else {
    status = 'ready';
    loadProgress = 100;
    loadDetail = '';
    errorText = '';
  }
  notify();
}

export function getActiveNeuralModel(): string {
  return currentModel;
}

export function getNeuralState(): {
  status: NeuralStatus;
  progress: number;
  detail: string;
  error: string;
  model: string;
} {
  return { status, progress: loadProgress, detail: loadDetail, error: errorText, model: currentModel };
}

export function getCachedTranslation(text: string, model = currentModel): string | undefined {
  if (!model) return undefined;
  return translationCache.get(cacheKey(model, text));
}

function ensureWorker(): Worker {
  if (worker) return worker;

  worker = new Worker(new URL('./neural.worker.ts', import.meta.url), {
    type: 'module',
  });

  worker.onmessage = (ev: MessageEvent<WorkerOutMessage>) => {
    const msg = ev.data;
    if (msg.type === 'model-progress') {
      if (msg.model && msg.model !== currentModel) return;
      status = msg.phase === 'compile' ? 'compiling' : 'loading';
      loadProgress = msg.progress ?? 0;
      loadDetail = msg.detail ?? '';
      notify();
      return;
    }

    if (msg.type === 'model-ready') {
      const readyModel = msg.model ?? currentModel;
      if (msg.model) loadedModel = msg.model;
      if (!msg.model || msg.model === currentModel) {
        status = 'ready';
        loadProgress = 100;
        loadDetail = '';
        notify();
      }
      const waiters = preloadWaiters.get(readyModel);
      if (waiters) {
        preloadWaiters.delete(readyModel);
        for (const w of waiters) w.resolve();
      }
      return;
    }

    if (msg.type === 'item-done') {
      const m = msg.model ?? currentModel;
      if (typeof msg.source === 'string' && typeof msg.translated === 'string') {
        translationCache.set(cacheKey(m, msg.source), msg.translated);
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
        const m = msg.model ?? currentModel;
        if (typeof msg.source === 'string' && typeof msg.translated === 'string') {
          translationCache.set(cacheKey(m, msg.source), msg.translated);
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
      const errModel = msg.model ?? currentModel;
      if (!msg.model || msg.model === currentModel) {
        status = 'error';
        errorText = msg.message || 'Neural translation failed.';
        notify();
      }
      const waiters = preloadWaiters.get(errModel);
      if (waiters) {
        preloadWaiters.delete(errModel);
        const err = new Error(msg.message || 'Model download failed.');
        for (const w of waiters) w.reject(err);
      }
      if (jobCallbacks && (msg.jobId === undefined || msg.jobId === jobCallbacks.jobId)) {
        const cb = jobCallbacks.onError;
        jobCallbacks = null;
        cb(msg.message || 'Neural translation failed.');
      }
    }
  };

  worker.onerror = (err) => {
    status = 'error';
    errorText = err.message || 'Neural translation worker crashed.';
    worker = null;
    loadedModel = '';
    notify();
    const crashedErr = new Error(errorText);
    for (const waiters of preloadWaiters.values()) {
      for (const w of waiters) w.reject(crashedErr);
    }
    preloadWaiters.clear();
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

export function preloadNeuralModel(model = currentModel): Promise<void> {
  if (!model) {
    return Promise.reject(new Error('No language pack selected.'));
  }
  if (loadedModel === model && status === 'ready') {
    return Promise.resolve();
  }
  if (typeof Worker === 'undefined') {
    return Promise.reject(new Error('Web Workers are not supported in this browser.'));
  }
  if (loadedModel !== model || status === 'idle' || status === 'error') {
    if (model === currentModel) {
      status = 'loading';
      loadProgress = 0;
      loadDetail = 'Starting download…';
      errorText = '';
      notify();
    }
  }
  const w = ensureWorker();
  return new Promise<void>((resolve, reject) => {
    const existing = preloadWaiters.get(model);
    if (existing) {
      existing.push({ resolve, reject });
    } else {
      preloadWaiters.set(model, [{ resolve, reject }]);
      w.postMessage({ type: 'preload', model });
    }
  });
}

export function translateSnippetNeural(text: string, model = currentModel): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed) return Promise.resolve('');
  if (!model) {
    return Promise.reject(new Error('Download a language pack first to use Neural AI.'));
  }
  const cached = translationCache.get(cacheKey(model, trimmed));
  if (cached) return Promise.resolve(cached);

  if (typeof Worker === 'undefined') {
    return Promise.reject(new Error('Web Workers are not supported in this browser.'));
  }

  if (loadedModel !== model || status === 'idle' || status === 'error') {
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
    w.postMessage({ type: 'translate-snippet', model, reqId, text: trimmed });
  });
}

export function startChapterNeuralTranslation(
  items: { idx: number; text: string }[],
  callbacks: {
    onItem: (idx: number, source: string, translated: string, done: number, total: number) => void;
    onDone: () => void;
    onError: (msg: string) => void;
  },
  model = currentModel
): { queued: number } {
  cancelNeuralTranslation();

  if (!model) {
    status = 'idle';
    errorText = '';
    notify();
    callbacks.onError('Download a language pack first to use Neural AI.');
    return { queued: 0 };
  }

  const missing = items.filter(
    (it) => it.text.trim().length > 0 && !translationCache.has(cacheKey(model, it.text))
  );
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

  if (loadedModel !== model || status === 'idle' || status === 'error') {
    status = 'loading';
    loadProgress = 0;
    loadDetail = 'Starting worker…';
    errorText = '';
    notify();
  }

  const jobId = ++currentJobId;
  jobCallbacks = { jobId, ...callbacks };

  const w = ensureWorker();
  w.postMessage({ type: 'translate', model, jobId, items: missing });
  return { queued: missing.length };
}
