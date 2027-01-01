import './styles.css';
import { parseBookFile } from './mobi/parser';
import type { BookBlock, ParsedBook } from './mobi/types';
import {
  ADS_ENABLED,
  getAdsState,
  hideBottomBanner,
  initAdsAndConsent,
  onAdsStateChange,
  showBottomBanner,
  showPrivacyOptions,
  type AdsState,
} from './monetization/ads';
import { isAndroidNative, registerBackButtonHandler } from './native/backButton';
import { SAMPLE_BOOKS, loadSampleBook } from './samples/books';
import {
  deleteBookFromLibrary,
  listLibraryBooks,
  loadBookFromLibrary,
  saveBookToLibrary,
  touchBookInLibrary,
  type LibraryBookSummary,
} from './state/library';
import {
  DEFAULT_SETTINGS,
  loadIdbStateBackup,
  loadPersistedState,
  savePersistedState,
  type AppSettings,
  type CustomDictEntry,
  type FontFamily,
  type HighlightStyle,
  type InlineGlossMode,
  type PersistedState,
  type ReaderTheme,
  type ReadingLayout,
  type TranslitMode,
} from './state/store';
import { closeCreditsModal, isCreditsModalOpen, openCreditsModal } from './ui/credits';
import { ICONS } from './ui/icons';
import { extractOriginalFromSelection, type ExtractedSelection } from './ui/selection';
import { canSpeakRussian, speakRussian } from './ui/speech';
import {
  POS_LABELS,
  RUSSIAN_DICT,
  TOTAL_VOCAB_COUNT,
  isFullDictLoaded,
  loadFullDictionary,
  onDictionaryLoaded,
} from './vocab/dictionary';
import {
  cancelNeuralTranslation,
  getCachedTranslation,
  getNeuralState,
  onNeuralStateChange,
  startChapterNeuralTranslation,
  translateSnippetNeural,
} from './vocab/neural';
import type { BookVocabStats, PartOfSpeech, WeaveOptions, WeaveToken } from './vocab/types';
import {
  buildCumulativeCoverage,
  computeBookStats,
  endsSentence,
  rankCutoffForPercent,
  weaveText,
} from './vocab/weaver';

type DrawerKind = 'none' | 'chapters' | 'vocab';
type VocabTab = 'book' | 'all' | 'hidden' | 'custom';
type VocabSort = 'count' | 'rank';

interface ActiveGloss {
  el: HTMLElement;
  rank: number;
  original: string;
  matchedBase: string;
  inflected: boolean;
  isPhrase: boolean;
  isCustom: boolean;
  grammarNote?: string;
  glossText: string;
  ruDisplay: string;
  translitDisplay: string;
  posLabel: string;
  pinned: boolean;
}

const WELCOME_PREVIEW_TEXT =
  "Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do: once or twice she had peeped into the book her sister was reading.";

const FONT_CSS_MAP: Record<FontFamily, string> = {
  serif: 'var(--font-serif)',
  book: 'var(--font-book)',
  sans: 'var(--font-sans)',
};

const persisted: PersistedState = loadPersistedState();
let settings: AppSettings = { ...persisted.settings };
const excludedRanks = new Set<number>(persisted.excludedRanks);
const includedRanks = new Set<number>(persisted.includedRanks);
let customEntries: CustomDictEntry[] = [...persisted.customEntries];

let currentBook: ParsedBook | null = null;
let currentChapterIndex = 0;
let currentPageIndex = 0;
let totalPagesInChapter = 1;
let savedLibrary: LibraryBookSummary[] = [];

let activeDrawer: DrawerKind = 'none';
let settingsOpen = false;
let samplesMenuOpen = false;
let vocabTab: VocabTab = 'book';
let vocabSort: VocabSort = 'count';
let vocabSearch = '';
let vocabPosFilter: 'all' | PartOfSpeech = 'all';

let errorMessage = '';
let toastText = '';
let toastTimer: number | null = null;

let bookStats: BookVocabStats | null = null;
let potentialCountsByRank = new Map<number, number>();
let chapterCoverageCache = new Map<string, number>();
let chapterPotentialCache: { id: string; totalWords: number; counts: Map<number, number> }[] = [];
let cumulativeCoverage: Uint32Array = new Uint32Array(TOTAL_VOCAB_COUNT + 1);
let activeRankCutoff = 1000;

let neuralTranslating = false;
let neuralChapterDone = 0;
let neuralChapterTotal = 0;
let neuralScrollTimer: number | null = null;
let neuralPageMeasureTimer: number | null = null;

let activeGloss: ActiveGloss | null = null;
let hoverHideTimer: number | null = null;
let selectionDebounceTimer: number | null = null;
let activeSelection: ExtractedSelection | null = null;
let activeSelectionReqId = 0;

const app = document.getElementById('app')!;

const NEURAL_CONFIRM_STORAGE_KEY = 'lingua_franca_neural_confirmed_v1';
const NEURAL_CONFIRM_MODAL_ID = 'neural-confirm-modal-backdrop';
let adsState: AdsState = getAdsState();
let neuralDownloadConfirmed = false;
try {
  neuralDownloadConfirmed = localStorage.getItem(NEURAL_CONFIRM_STORAGE_KEY) === '1';
} catch {
  neuralDownloadConfirmed = false;
}

function readBottomSafeAreaInsetPx(): number {
  const probe = document.createElement('div');
  probe.style.position = 'fixed';
  probe.style.visibility = 'hidden';
  probe.style.pointerEvents = 'none';
  probe.style.paddingBottom = 'env(safe-area-inset-bottom, 0px)';
  document.body.appendChild(probe);
  const px = parseFloat(getComputedStyle(probe).paddingBottom) || 0;
  probe.remove();
  return Math.round(px);
}

function getEffectiveBannerHeightPx(): number {
  return adsState.bannerVisible && adsState.bannerHeightPx > 0
    ? Math.round(adsState.bannerHeightPx)
    : 0;
}

function getBottomChromeInsetPx(): number {
  return getEffectiveBannerHeightPx() + readBottomSafeAreaInsetPx();
}

function applyAdsLayout(next: AdsState): void {
  const prevHeight = getEffectiveBannerHeightPx();
  const prevPrivacy = adsState.privacyOptionsRequired;
  adsState = next;
  const h = getEffectiveBannerHeightPx();
  document.documentElement.style.setProperty('--ad-banner-height', `${h}px`);
  document.documentElement.classList.toggle('has-ad-banner', h > 0);
  if (h !== prevHeight && settings.layout === 'page' && currentBook) {
    requestAnimationFrame(() => measurePagination(true));
  }
  if (prevPrivacy !== next.privacyOptionsRequired) {
    if (settingsOpen) renderApp();
    if (isCreditsModalOpen()) showCreditsModal();
  }
}

function syncAdBannerVisibility(): void {
  if (!ADS_ENABLED || !adsState.enabled || !adsState.canRequestAds) {
    if (adsState.bannerVisible) {
      void hideBottomBanner().catch(() => {});
    }
    return;
  }
  if (adsState.mode === 'always') {
    void showBottomBanner().catch(() => {});
  } else if (adsState.mode === 'library-only') {
    if (currentBook) {
      void hideBottomBanner().catch(() => {});
    } else {
      void showBottomBanner().catch(() => {});
    }
  } else if (adsState.bannerVisible) {
    void hideBottomBanner().catch(() => {});
  }
}

function showCreditsModal(): void {
  const shouldCloseMenus = settingsOpen || samplesMenuOpen;
  settingsOpen = false;
  samplesMenuOpen = false;
  if (shouldCloseMenus) renderApp();
  openCreditsModal({
    showPrivacyOptions: adsState.privacyOptionsRequired,
    onOpenPrivacyOptions: () => {
      void showPrivacyOptions().catch(() => {});
    },
  });
}

function markNeuralDownloadConfirmed(): void {
  neuralDownloadConfirmed = true;
  try {
    localStorage.setItem(NEURAL_CONFIRM_STORAGE_KEY, '1');
  } catch {
    // Ignore storage quota errors
  }
}

function getConnectionInfo(): { saveData: boolean; cellular: boolean } {
  const nav = navigator as Navigator & {
    connection?: { saveData?: boolean; type?: string };
  };
  const conn = nav.connection;
  return {
    saveData: Boolean(conn?.saveData),
    cellular: conn?.type === 'cellular',
  };
}

function isNeuralConfirmModalOpen(): boolean {
  return Boolean(document.getElementById(NEURAL_CONFIRM_MODAL_ID));
}

function closeNeuralConfirmModal(): void {
  const el = document.getElementById(NEURAL_CONFIRM_MODAL_ID);
  if (el) el.remove();
}

function openNeuralConfirmModal(onConfirm: () => void): void {
  closeNeuralConfirmModal();
  const backdrop = document.createElement('div');
  backdrop.id = NEURAL_CONFIRM_MODAL_ID;
  backdrop.className = 'modal-backdrop';
  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) closeNeuralConfirmModal();
  });

  const dialog = document.createElement('div');
  dialog.className = 'modal-card';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'neural-confirm-title');
  dialog.addEventListener('click', (ev) => ev.stopPropagation());

  const header = document.createElement('div');
  header.className = 'modal-header';
  const titleWrap = document.createElement('div');
  const title = document.createElement('h2');
  title.id = 'neural-confirm-title';
  title.className = 'modal-title';
  title.textContent = 'Download Neural AI Model?';
  const subtitle = document.createElement('div');
  subtitle.className = 'modal-subtitle';
  subtitle.textContent = 'On-device translation · Xenova/opus-mt-en-ru';
  titleWrap.append(title, subtitle);

  const closeBtn = makeButton(ICONS.x, 'btn btn-ghost btn-icon modal-close-btn', () => {
    closeNeuralConfirmModal();
  });
  closeBtn.setAttribute('aria-label', 'Close');
  header.append(titleWrap, closeBtn);

  const body = document.createElement('div');
  body.className = 'modal-body';

  const desc = document.createElement('p');
  desc.className = 'credits-copy';
  desc.textContent =
    'Full-sentence Neural AI translation requires a one-time download of about 110 MB (Helsinki-NLP / OPUS-MT, CC-BY 4.0). The model is cached on your device for offline reuse so future sessions do not download it again. Wi-Fi is recommended.';
  body.appendChild(desc);

  const conn = getConnectionInfo();
  if (conn.saveData || conn.cellular) {
    const warn = document.createElement('div');
    warn.className = 'modal-callout modal-callout-warn';
    warn.textContent = conn.saveData
      ? 'Data Saver is active on this device. Downloading ~110 MB may use metered mobile data. Switch to Wi-Fi if you prefer to avoid data charges.'
      : 'You appear to be on a cellular connection. Downloading ~110 MB may use mobile data. Switch to Wi-Fi if you prefer to avoid data charges.';
    body.appendChild(warn);
  } else {
    const note = document.createElement('div');
    note.className = 'modal-callout';
    note.textContent =
      'All translation runs locally on your device after download. Your book text is never uploaded anywhere.';
    body.appendChild(note);
  }

  const footer = document.createElement('div');
  footer.className = 'modal-footer';
  const cancelBtn = makeButton('Cancel', 'btn modal-secondary-btn', () => {
    closeNeuralConfirmModal();
  });
  const confirmBtn = makeButton('Download & Enable', 'btn btn-primary', () => {
    markNeuralDownloadConfirmed();
    closeNeuralConfirmModal();
    onConfirm();
  });
  footer.append(cancelBtn, confirmBtn);

  dialog.append(header, body, footer);
  backdrop.appendChild(dialog);
  document.body.appendChild(backdrop);
}

function requestNeuralModelAccess(onProceed: () => void): void {
  if (getNeuralState().status !== 'idle' || neuralDownloadConfirmed) {
    onProceed();
    return;
  }
  openNeuralConfirmModal(onProceed);
}

function configureBookFileInput(input: HTMLInputElement): void {
  input.type = 'file';
  input.className = 'hidden';
  const isAndroid = isAndroidNative() || /android/i.test(navigator.userAgent);
  // Android ACTION_GET_CONTENT grays out .epub/.mobi/.prc/.azw when given extension-only accept filters
  if (!isAndroid) {
    input.accept = '.epub,.mobi,.prc,.azw,.html,.htm,.txt,.md';
  }
  input.addEventListener('change', () => {
    const f = input.files?.[0];
    if (f) void handleFileSelected(f);
    input.value = '';
  });
}

function returnToLibrary(): void {
  saveBookProgress();
  hideGloss();
  hideSelectionCard();
  cancelNeuralTranslation();
  neuralTranslating = false;
  currentBook = null;
  persisted.lastOpenedBookId = null;
  persistNow();
  activeDrawer = 'none';
  settingsOpen = false;
  samplesMenuOpen = false;
  recomputePotential();
  recomputeStats();
  renderApp();
  syncAdBannerVisibility();
  void listLibraryBooks().then((list) => {
    savedLibrary = list;
    if (!currentBook) renderApp();
  });
}

function persistNow(): void {
  persisted.settings = { ...settings };
  persisted.excludedRanks = Array.from(excludedRanks);
  persisted.includedRanks = Array.from(includedRanks);
  persisted.customEntries = [...customEntries];
  savePersistedState(persisted);
}

function updateActiveRankCutoff(): void {
  if (!currentBook) {
    // On welcome preview, scale 0..100% smoothly across full dictionary size
    if (settings.bookPercent <= 0) activeRankCutoff = 0;
    else if (settings.bookPercent >= 100) activeRankCutoff = TOTAL_VOCAB_COUNT;
    else {
      // Exponential curve feels natural (50% ~ 1,200 words, 80% ~ 7,500 words, 100% = full dict)
      const norm = settings.bookPercent / 100;
      activeRankCutoff = Math.max(
        25,
        Math.round(Math.pow(norm, 3.0) * TOTAL_VOCAB_COUNT)
      );
    }
    return;
  }
  activeRankCutoff = rankCutoffForPercent(
    settings.bookPercent,
    cumulativeCoverage,
    TOTAL_VOCAB_COUNT
  );
}

function formatCutoffLabel(): string {
  if (settings.neuralMode && settings.bookPercent >= 100) {
    return '100% · Neural AI';
  }
  if (settings.bookPercent >= 100) {
    return `100% · all ${(TOTAL_VOCAB_COUNT / 1000).toFixed(1)}K`;
  }
  if (settings.bookPercent <= 0) {
    return '0% · English';
  }
  const rankLabel =
    activeRankCutoff >= 1000
      ? `${(activeRankCutoff / 1000).toFixed(activeRankCutoff >= 10000 ? 0 : 1)}K`
      : String(activeRankCutoff);
  return `${settings.bookPercent}% · top ${rankLabel}`;
}

function getWeaveOptions(): WeaveOptions {
  return {
    wordLimit: activeRankCutoff,
    includeInflections: settings.includeInflections,
    usePhrases: settings.usePhrases,
    skipProperNouns: settings.skipProperNouns,
    excludedRanks,
    includedRanks,
    customEntries,
  };
}

function isRankActive(rank: number): boolean {
  if (rank === 0) return true; // User custom entries are always active
  if (excludedRanks.has(rank)) return false;
  if (includedRanks.has(rank)) return true;
  return rank <= activeRankCutoff;
}

function applyThemeAndTypography(): void {
  const root = document.documentElement;
  root.setAttribute('data-theme', settings.theme);
  root.setAttribute('data-highlight', settings.highlightStyle);
  root.style.setProperty('--reader-font', FONT_CSS_MAP[settings.fontFamily]);
  root.style.setProperty('--reader-size', `${settings.fontSize}px`);
  root.style.setProperty('--reader-leading', String(settings.lineHeight));
  root.style.setProperty('--reader-measure', `${settings.measureWidth}px`);
}

function showToast(msg: string): void {
  toastText = msg;
  renderToast();
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastText = '';
    renderToast();
  }, 2400);
}

function saveBookProgress(scrollRatio?: number): void {
  if (!currentBook) return;
  const existing = persisted.progressByBook[currentBook.id];
  persisted.progressByBook[currentBook.id] = {
    chapterIndex: currentChapterIndex,
    scrollRatio: scrollRatio ?? existing?.scrollRatio ?? 0,
    pageIndex: currentPageIndex,
    updatedAt: Date.now(),
  };
  savePersistedState(persisted);
}

function recomputeStats(): void {
  updateActiveRankCutoff();
  chapterCoverageCache.clear();
  if (!currentBook) {
    bookStats = null;
    return;
  }

  let totalWords = 0;
  let wovenWords = 0;
  const countsByRank = new Map<number, number>();

  for (const ch of chapterPotentialCache) {
    let chWoven = 0;
    for (const [rank, count] of ch.counts) {
      if (isRankActive(rank)) {
        chWoven += count;
        countsByRank.set(rank, (countsByRank.get(rank) ?? 0) + count);
      }
    }
    totalWords += ch.totalWords;
    wovenWords += chWoven;
    const chPct = ch.totalWords > 0 ? Math.round((chWoven / ch.totalWords) * 1000) / 10 : 0;
    chapterCoverageCache.set(ch.id, chPct);
  }

  bookStats = {
    totalWords,
    wovenWords,
    coveragePct: totalWords > 0 ? Math.round((wovenWords / totalWords) * 1000) / 10 : 0,
    uniqueRanksUsed: countsByRank.size,
    countsByRank,
  };
}

function recomputePotential(): void {
  chapterPotentialCache = [];
  potentialCountsByRank = new Map();
  if (!currentBook) {
    cumulativeCoverage = new Uint32Array(TOTAL_VOCAB_COUNT + 1);
    updateActiveRankCutoff();
    return;
  }

  const fullOpts: WeaveOptions = {
    wordLimit: TOTAL_VOCAB_COUNT,
    includeInflections: settings.includeInflections,
    usePhrases: settings.usePhrases,
    skipProperNouns: settings.skipProperNouns,
    excludedRanks: new Set(),
    includedRanks: new Set(),
    customEntries,
  };

  for (const ch of currentBook.chapters) {
    const chStats = computeBookStats([ch], fullOpts);
    chapterPotentialCache.push({
      id: ch.id,
      totalWords: chStats.totalWords,
      counts: chStats.countsByRank,
    });
    for (const [rank, count] of chStats.countsByRank) {
      potentialCountsByRank.set(rank, (potentialCountsByRank.get(rank) ?? 0) + count);
    }
  }

  cumulativeCoverage = buildCumulativeCoverage(potentialCountsByRank, TOTAL_VOCAB_COUNT);
  updateActiveRankCutoff();
}

function getNeuralBannerText(): string {
  const nState = getNeuralState();
  if (nState.status === 'loading') {
    const detail = nState.detail ? ` (${nState.detail})` : '';
    return `Downloading Russian AI model… ${nState.progress}%${detail}`;
  }
  if (nState.status === 'compiling') {
    return `Compiling WASM model… (UI stays responsive; first run takes ~5–20s)`;
  }
  if (nState.status === 'error') {
    return `Neural AI unavailable: ${nState.error}`;
  }
  if (neuralTranslating) {
    return `Translating this page… ${neuralChapterDone}/${neuralChapterTotal}`;
  }
  return `Page translated — tap any paragraph to peek at the original English.`;
}

function updateNeuralBannerOnly(): void {
  const msgEl = document.getElementById('neural-banner-msg');
  if (msgEl) {
    msgEl.textContent = getNeuralBannerText();
  }
}

function patchNeuralBlockInPlace(idx: number, source: string, translated: string): void {
  const el = document.querySelector<HTMLElement>(`[data-neural-idx="${idx}"]`);
  if (!el) return;
  el.classList.add('neural-block');
  el.classList.remove('showing-orig');
  el.textContent = translated;
  el.title = 'Click to toggle original English';
  // Replace click handler cleanly via dataset clone flag
  if (el.dataset.neuralBound !== '1') {
    el.dataset.neuralBound = '1';
    el.addEventListener('click', () => {
      const showingOrig = el.classList.toggle('showing-orig');
      el.textContent = showingOrig ? (el.dataset.neuralSrc || source) : (el.dataset.neuralRu || translated);
    });
  }
  el.dataset.neuralSrc = source;
  el.dataset.neuralRu = translated;

  if (settings.layout === 'page') {
    if (neuralPageMeasureTimer !== null) window.clearTimeout(neuralPageMeasureTimer);
    neuralPageMeasureTimer = window.setTimeout(() => {
      neuralPageMeasureTimer = null;
      measurePagination(true);
    }, 450);
  }
}

/** Collect ONLY the chapter blocks currently intersecting the visible viewport/page frame. */
function collectVisibleNeuralItems(): { idx: number; text: string }[] {
  if (!currentBook) return [];
  const ch = currentBook.chapters[currentChapterIndex];
  if (!ch) return [];

  const boundsEl =
    settings.layout === 'page'
      ? document.getElementById('paginated-frame')
      : document.getElementById('reader-viewport');
  if (!boundsEl) return [];

  const bounds = boundsEl.getBoundingClientRect();
  const nodes = boundsEl.querySelectorAll<HTMLElement>('[data-neural-idx]');
  const items: { idx: number; text: string }[] = [];

  for (const el of nodes) {
    const idx = Number(el.dataset.neuralIdx);
    const blk = ch.blocks[idx];
    if (!blk || blk.kind === 'divider' || !blk.text.trim()) continue;
    if (getCachedTranslation(blk.text)) continue;

    const r = el.getBoundingClientRect();
    const visibleHoriz = r.right > bounds.left + 4 && r.left < bounds.right - 4;
    const visibleVert = r.bottom > bounds.top + 4 && r.top < bounds.bottom - 4;
    if (visibleHoriz && visibleVert) {
      items.push({ idx, text: blk.text });
    }
  }

  return items;
}

function triggerNeuralVisiblePage(): void {
  if (!currentBook || !settings.neuralMode) return;
  const items = collectVisibleNeuralItems();

  if (items.length === 0) {
    neuralTranslating = false;
    neuralChapterDone = 0;
    neuralChapterTotal = 0;
    updateNeuralBannerOnly();
    return;
  }

  neuralTranslating = true;
  neuralChapterDone = 0;
  neuralChapterTotal = items.length;
  updateNeuralBannerOnly();

  startChapterNeuralTranslation(items, {
    onItem: (idx, source, translated, done, total) => {
      neuralChapterDone = done;
      neuralChapterTotal = total;
      patchNeuralBlockInPlace(idx, source, translated);
      updateNeuralBannerOnly();
    },
    onDone: () => {
      neuralTranslating = false;
      updateNeuralBannerOnly();
      if (settings.layout === 'page') {
        requestAnimationFrame(() => measurePagination(true));
      }
    },
    onError: () => {
      neuralTranslating = false;
      updateNeuralBannerOnly();
    },
  });
}

function scheduleNeuralVisiblePage(delayMs = 220): void {
  if (!settings.neuralMode || !currentBook) return;
  if (neuralScrollTimer !== null) window.clearTimeout(neuralScrollTimer);
  neuralScrollTimer = window.setTimeout(() => {
    neuralScrollTimer = null;
    triggerNeuralVisiblePage();
  }, delayMs);
}

function openBook(
  book: ParsedBook,
  restoreProgress = true,
  opts: { persistToLibrary?: boolean; silent?: boolean } = {}
): void {
  const { persistToLibrary = true, silent = false } = opts;
  hideGloss();
  hideSelectionCard();
  cancelNeuralTranslation();
  neuralTranslating = false;
  currentBook = book;
  errorMessage = '';
  activeDrawer = 'none';
  settingsOpen = false;
  samplesMenuOpen = false;

  const saved = restoreProgress ? persisted.progressByBook[book.id] : undefined;
  if (saved && saved.chapterIndex >= 0 && saved.chapterIndex < book.chapters.length) {
    currentChapterIndex = saved.chapterIndex;
    currentPageIndex = saved.pageIndex || 0;
  } else {
    currentChapterIndex = 0;
    currentPageIndex = 0;
  }

  persisted.lastOpenedBookId = book.id;
  persistNow();
  if (persistToLibrary) {
    void saveBookToLibrary(book).then(async () => {
      savedLibrary = await listLibraryBooks();
    });
  } else {
    void touchBookInLibrary(book.id).then(async () => {
      savedLibrary = await listLibraryBooks();
    });
  }

  recomputePotential();
  recomputeStats();
  renderApp();
  syncAdBannerVisibility();

  if (saved && settings.layout === 'scroll' && saved.scrollRatio > 0.005) {
    requestAnimationFrame(() => {
      const vp = document.getElementById('reader-viewport');
      if (vp) {
        vp.scrollTop = saved.scrollRatio * Math.max(0, vp.scrollHeight - vp.clientHeight);
      }
    });
  } else if (settings.layout === 'page') {
    requestAnimationFrame(() => measurePagination(true));
  }

  if (settings.neuralMode) {
    scheduleNeuralVisiblePage(180);
  }

  if (!silent) {
    const fmtLabel = book.metadata.format.toUpperCase();
    showToast(`Opened “${book.metadata.title}” (${fmtLabel})`);
  }
}

async function handleFileSelected(file: File): Promise<void> {
  try {
    errorMessage = '';
    const book = await parseBookFile(file);
    openBook(book, true);
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : 'Unable to parse this file.';
    renderApp();
  }
}

function makeButton(
  html: string,
  cls: string,
  onClick: (ev: MouseEvent) => void,
  title?: string
): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = cls;
  btn.innerHTML = html;
  if (title) btn.title = title;
  btn.addEventListener('click', onClick);
  return btn;
}

/* ---------- Token DOM Builder ---------- */
function appendWeavedRuns(
  parent: HTMLElement,
  block: BookBlock,
  opts: WeaveOptions,
  seenInChapter: Set<number>
): void {
  let atStart = true;

  for (const run of block.runs) {
    let target: HTMLElement = parent;
    if (run.style === 'italic') {
      const em = document.createElement('em');
      parent.appendChild(em);
      target = em;
    } else if (run.style === 'bold') {
      const strong = document.createElement('strong');
      parent.appendChild(strong);
      target = strong;
    } else if (run.style === 'bold-italic') {
      const strong = document.createElement('strong');
      const em = document.createElement('em');
      strong.appendChild(em);
      parent.appendChild(strong);
      target = em;
    }

    const tokens = weaveText(run.text, opts, atStart);
    atStart = endsSentence(run.text, atStart);

    for (const tok of tokens) {
      if (tok.kind === 'text') {
        target.appendChild(document.createTextNode(tok.value));
      } else {
        target.appendChild(buildRussianSpan(tok, seenInChapter));
      }
    }
  }
}

function buildRussianSpan(
  tok: Extract<WeaveToken, { kind: 'ru' }>,
  seenInChapter: Set<number>
): HTMLElement {
  const span = document.createElement('span');
  span.className = tok.isCustom ? 'ru-word custom-word' : 'ru-word';

  const ruText = settings.showStress ? tok.ruStressDisplay : tok.ruDisplay;
  const translitText = settings.showStress ? tok.translitDisplay : tok.translitPlainDisplay;

  span.dataset.ru = ruText;
  span.dataset.translit = translitText;
  span.dataset.orig = tok.original;

  if (settings.translitMode === 'inline') {
    const ruby = document.createElement('ruby');
    ruby.className = 'ru-ruby';
    ruby.appendChild(document.createTextNode(ruText));
    const rt = document.createElement('rt');
    rt.textContent = translitText;
    ruby.appendChild(rt);
    span.appendChild(ruby);
  } else {
    span.textContent = ruText;
  }

  const isFirst = !seenInChapter.has(tok.entry.rank);
  seenInChapter.add(tok.entry.rank);

  if (settings.inlineGlossMode === 'always' || (settings.inlineGlossMode === 'first' && isFirst)) {
    const g = document.createElement('span');
    g.className = 'inline-gloss';
    g.textContent = `(${tok.original})`;
    span.appendChild(g);
  }

  const showThisGloss = (pinned: boolean) => {
    openGloss(
      {
        el: span,
        rank: tok.entry.rank,
        original: tok.original,
        matchedBase: tok.matchedBase,
        inflected: tok.inflected,
        isPhrase: Boolean(tok.isPhrase),
        isCustom: Boolean(tok.isCustom),
        grammarNote: tok.grammarNote,
        glossText: tok.entry.gloss,
        ruDisplay: settings.showStress ? tok.ruStressDisplay : tok.ruDisplay,
        translitDisplay: settings.showStress ? tok.translitDisplay : tok.translitPlainDisplay,
        posLabel: tok.isCustom ? 'Custom' : tok.isPhrase ? 'Phrase' : POS_LABELS[tok.entry.pos],
        pinned,
      },
      tok.entry.ru
    );
  };

  span.addEventListener('mouseenter', () => {
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    if (hoverHideTimer !== null) {
      window.clearTimeout(hoverHideTimer);
      hoverHideTimer = null;
    }
    if (activeGloss?.pinned && activeGloss.el !== span) return;
    showThisGloss(false);
  });

  span.addEventListener('mouseleave', () => {
    if (activeGloss?.pinned) return;
    hoverHideTimer = window.setTimeout(() => hideGloss(), 180);
  });

  span.addEventListener('click', (ev) => {
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return; // Don't pop single-word gloss over an active text selection
    ev.stopPropagation();
    if (activeGloss && activeGloss.el === span && activeGloss.pinned) {
      hideGloss();
      return;
    }
    showThisGloss(true);
  });

  return span;
}

/* ---------- Floating Gloss Card ---------- */
function hideGloss(): void {
  if (activeGloss) {
    activeGloss.el.classList.remove('active-word');
    activeGloss = null;
  }
  const existing = document.getElementById('gloss-card');
  if (existing) existing.remove();
}

function openGloss(info: ActiveGloss, speakWord: string): void {
  if (activeGloss?.el && activeGloss.el !== info.el) {
    activeGloss.el.classList.remove('active-word');
  }
  info.el.classList.add('active-word');
  activeGloss = info;

  let card = document.getElementById('gloss-card');
  if (!card) {
    card = document.createElement('div');
    card.id = 'gloss-card';
    card.className = 'gloss-card';
    card.addEventListener('mouseenter', () => {
      if (hoverHideTimer !== null) {
        window.clearTimeout(hoverHideTimer);
        hoverHideTimer = null;
      }
    });
    card.addEventListener('mouseleave', () => {
      if (activeGloss?.pinned) return;
      hoverHideTimer = window.setTimeout(() => hideGloss(), 160);
    });
    card.addEventListener('click', (ev) => ev.stopPropagation());
    document.body.appendChild(card);
  }
  card.innerHTML = '';

  const top = document.createElement('div');
  top.className = 'gloss-top';

  const left = document.createElement('div');
  const ruEl = document.createElement('div');
  ruEl.className = 'gloss-ru';
  ruEl.textContent = info.ruDisplay;
  const trEl = document.createElement('div');
  trEl.className = 'gloss-translit';
  trEl.textContent = info.translitDisplay;
  left.append(ruEl, trEl);

  const rankEl = document.createElement('div');
  rankEl.className = 'gloss-rank';
  rankEl.textContent = info.isCustom ? 'Custom' : `#${info.rank}`;
  top.append(left, rankEl);

  const meaningEl = document.createElement('div');
  meaningEl.className = 'gloss-meaning';
  meaningEl.textContent = info.glossText;

  const meta = document.createElement('div');
  meta.className = 'gloss-meta';
  const posTag = document.createElement('span');
  posTag.className = 'gloss-tag';
  posTag.textContent = info.posLabel;
  meta.appendChild(posTag);

  if (info.grammarNote) {
    const grTag = document.createElement('span');
    grTag.className = 'gloss-grammar';
    grTag.textContent = info.grammarNote;
    meta.appendChild(grTag);
  }

  const occCount = bookStats?.countsByRank.get(info.rank) ?? 0;
  if (occCount > 0) {
    const occEl = document.createElement('span');
    occEl.textContent = `${occCount}× in book`;
    meta.appendChild(occEl);
  }

  const origEl = document.createElement('div');
  origEl.className = 'gloss-orig';
  if (info.inflected && info.matchedBase && info.original.toLowerCase() !== info.matchedBase) {
    origEl.textContent = `In text: “${info.original}” → “${info.matchedBase}”`;
  } else {
    origEl.textContent = `In text: “${info.original}”`;
  }

  const actions = document.createElement('div');
  actions.className = 'gloss-actions';

  if (canSpeakRussian()) {
    actions.appendChild(
      makeButton(
        `${ICONS.volume}<span>Listen</span>`,
        'gloss-action-btn',
        () => speakRussian(speakWord),
        'Pronounce in Russian'
      )
    );
  }

  const isPeeked = info.el.classList.contains('peeked');
  actions.appendChild(
    makeButton(
      `${isPeeked ? ICONS.eyeOff : ICONS.eye}<span>${isPeeked ? 'Show RU' : 'Peek EN'}</span>`,
      'gloss-action-btn',
      () => {
        togglePeekElement(info.el, info.original);
        hideGloss();
      },
      'Flip this occurrence between Russian and English'
    )
  );

  if (info.isCustom) {
    actions.appendChild(
      makeButton(
        `${ICONS.x}<span>Remove</span>`,
        'gloss-action-btn',
        () => {
          customEntries = customEntries.filter(
            (ce) => ce.en.toLowerCase() !== info.matchedBase.toLowerCase()
          );
          persistNow();
          recomputePotential();
          recomputeStats();
          hideGloss();
          renderApp();
          showToast(`Removed custom entry “${info.matchedBase}”`);
        },
        'Remove this custom translation from your dictionary'
      )
    );
  } else if (!info.isPhrase) {
    actions.appendChild(
      makeButton(
        `${ICONS.check}<span>Skip</span>`,
        'gloss-action-btn',
        () => {
          excludedRanks.add(info.rank);
          includedRanks.delete(info.rank);
          persistNow();
          recomputeStats();
          hideGloss();
          renderApp();
          showToast(`Skipped “${speakWord}” — kept in English`);
        },
        'Keep this word in English across the whole book'
      )
    );
  }

  card.append(top, meaningEl, meta, origEl, actions);

  const rect = info.el.getBoundingClientRect();
  const cardRect = card.getBoundingClientRect();
  const margin = 10;
  const bottomLimit = window.innerHeight - getBottomChromeInsetPx() - margin;

  let leftPos = rect.left + rect.width / 2 - cardRect.width / 2;
  leftPos = Math.max(margin, Math.min(window.innerWidth - cardRect.width - margin, leftPos));

  let topPos = rect.bottom + 8;
  if (topPos + cardRect.height > bottomLimit) {
    topPos = rect.top - cardRect.height - 8;
  }
  topPos = Math.max(margin, Math.min(bottomLimit - cardRect.height, topPos));

  card.style.left = `${leftPos}px`;
  card.style.top = `${topPos}px`;
}

/* ---------- Selection Translator Card ---------- */
function hideSelectionCard(): void {
  activeSelection = null;
  activeSelectionReqId++;
  const existing = document.getElementById('selection-card');
  if (existing) existing.remove();
}

function getLocalTranslationDraft(englishText: string): string {
  const toks = weaveText(
    englishText,
    {
      wordLimit: TOTAL_VOCAB_COUNT,
      includeInflections: true,
      usePhrases: true,
      skipProperNouns: false,
      excludedRanks: new Set(),
      includedRanks: new Set(),
      customEntries,
    },
    false
  );
  const draft = toks.map((t) => (t.kind === 'ru' ? t.ruStressDisplay : t.value)).join('').trim();
  const hasAnyCyrillic = /[А-Яа-яЁё]/.test(draft);
  return hasAnyCyrillic ? draft : '';
}

function addOrUpdateCustomEntry(enPhrase: string, ruStress: string): void {
  const cleanEn = enPhrase.trim().replace(/\s+/g, ' ').toLowerCase();
  const cleanRu = ruStress.trim().replace(/\s+/g, ' ');
  if (!cleanEn || !cleanRu) return;

  const existingIdx = customEntries.findIndex((c) => c.en.toLowerCase() === cleanEn);
  const newEntry: CustomDictEntry = {
    id: `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    en: cleanEn,
    ruStress: cleanRu,
    gloss: cleanEn,
    createdAt: Date.now(),
  };
  if (existingIdx >= 0) {
    customEntries[existingIdx] = newEntry;
  } else {
    customEntries = [newEntry, ...customEntries];
  }
  persistNow();
  recomputePotential();
  recomputeStats();
  if (currentBook) {
    rerenderReaderContentOnly();
    const cb = document.getElementById('coverage-badge');
    if (cb && bookStats) {
      const dictTag = isFullDictLoaded ? `${(TOTAL_VOCAB_COUNT / 1000).toFixed(1)}K dict` : 'Core 1K…';
      cb.innerHTML = `<span class="dict-status-dot"></span>${bookStats.coveragePct.toFixed(1)}% woven · ${dictTag}`;
    }
    if (settings.layout === 'page') {
      requestAnimationFrame(() => measurePagination(true));
    }
  } else {
    updateWelcomePreviewOnly();
  }
  showToast(`Saved “${cleanEn}” → “${cleanRu}”`);
}

function openSelectionCard(selInfo: ExtractedSelection): void {
  hideGloss();
  activeSelection = selInfo;
  const reqId = ++activeSelectionReqId;

  let card = document.getElementById('selection-card');
  if (!card) {
    card = document.createElement('div');
    card.id = 'selection-card';
    card.className = 'selection-card';
    card.addEventListener('click', (ev) => ev.stopPropagation());
    card.addEventListener('mousedown', (ev) => ev.stopPropagation());
    card.addEventListener('touchstart', (ev) => ev.stopPropagation(), { passive: true });
    document.body.appendChild(card);
  }
  card.innerHTML = '';

  const head = document.createElement('div');
  head.className = 'selection-head';
  const badge = document.createElement('span');
  badge.className = 'selection-badge';
  badge.textContent = 'Translate Selection';
  const closeBtn = makeButton(ICONS.x, 'btn btn-ghost btn-icon', () => {
    hideSelectionCard();
    window.getSelection()?.removeAllRanges();
  });
  closeBtn.style.width = '26px';
  closeBtn.style.height = '26px';
  head.append(badge, closeBtn);

  const origBox = document.createElement('div');
  origBox.className = 'selection-orig';
  origBox.textContent = selInfo.originalText;

  card.append(head, origBox);

  if (selInfo.hadRussian && selInfo.hadEnglish) {
    const note = document.createElement('div');
    note.className = 'selection-mixed-note';
    note.textContent = 'Mixed selection — using original English text above.';
    card.appendChild(note);
  } else if (selInfo.hadRussian && !selInfo.hadEnglish) {
    const note = document.createElement('div');
    note.className = 'selection-mixed-note';
    note.textContent = 'Recovered original English from woven Russian.';
    card.appendChild(note);
  }

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'selection-input';
  input.placeholder = 'Russian translation…';
  const localDraft = getLocalTranslationDraft(selInfo.originalText);
  const existingCustom = customEntries.find(
    (c) => c.en.toLowerCase() === selInfo.originalText.toLowerCase()
  );
  input.value = existingCustom?.ruStress || localDraft;

  const statusLine = document.createElement('div');
  statusLine.className = 'selection-status';
  if (existingCustom) {
    statusLine.textContent = 'Already in your custom dictionary — edit to update.';
  } else if (localDraft) {
    statusLine.textContent = 'Instant dictionary draft (edit or refine with AI).';
  } else {
    statusLine.textContent = 'Not in offline dict yet — tap AI Translate or type Russian.';
  }

  const actions = document.createElement('div');
  actions.className = 'selection-actions';

  const addBtn = makeButton(
    existingCustom ? 'Update Dict' : '+ Add to Dictionary',
    'selection-add-btn',
    () => {
      const val = input.value.trim();
      if (!val) return;
      addOrUpdateCustomEntry(selInfo.originalText, val);
      hideSelectionCard();
      window.getSelection()?.removeAllRanges();
    }
  );
  addBtn.disabled = !input.value.trim();

  input.addEventListener('input', () => {
    addBtn.disabled = !input.value.trim();
  });
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && input.value.trim()) {
      ev.preventDefault();
      addOrUpdateCustomEntry(selInfo.originalText, input.value.trim());
      hideSelectionCard();
      window.getSelection()?.removeAllRanges();
    } else if (ev.key === 'Escape') {
      hideSelectionCard();
    }
  });

  const runAiTranslate = (): void => {
    statusLine.textContent =
      getNeuralState().status === 'ready'
        ? 'Translating with Neural AI…'
        : 'Loading Neural AI model (~110 MB cached once)…';
    aiBtn.disabled = true;
    void translateSnippetNeural(selInfo.originalText)
      .then((ru) => {
        if (reqId !== activeSelectionReqId) return;
        if (ru) {
          input.value = ru;
          addBtn.disabled = false;
          statusLine.textContent = 'Translated with Neural AI — ready to add!';
        } else {
          statusLine.textContent = 'No translation returned.';
        }
      })
      .catch((err) => {
        if (reqId !== activeSelectionReqId) return;
        statusLine.textContent = err instanceof Error ? err.message : 'AI translation failed.';
      })
      .finally(() => {
        if (reqId === activeSelectionReqId) aiBtn.disabled = false;
      });
  };

  const aiBtn = makeButton(
    `${ICONS.sparkles}<span>AI</span>`,
    'gloss-action-btn',
    () => requestNeuralModelAccess(runAiTranslate),
    'Translate this selection with on-device Neural AI'
  );
  aiBtn.style.flex = '0 0 auto';

  actions.append(addBtn, aiBtn);

  if (canSpeakRussian()) {
    const spkBtn = makeButton(ICONS.volume, 'gloss-action-btn', () => {
      if (input.value.trim()) speakRussian(input.value.trim());
    }, 'Pronounce Russian');
    spkBtn.style.flex = '0 0 34px';
    actions.appendChild(spkBtn);
  }

  card.append(input, statusLine, actions);

  // Position cleanly near the selection on desktop (mobile uses CSS bottom sheet)
  const cardRect = card.getBoundingClientRect();
  const margin = 12;
  const r = selInfo.rect;
  const bottomLimit = window.innerHeight - getBottomChromeInsetPx() - 54;
  let leftPos = r.left + r.width / 2 - cardRect.width / 2;
  leftPos = Math.max(margin, Math.min(window.innerWidth - cardRect.width - margin, leftPos));
  let topPos = r.bottom + 10;
  if (topPos + cardRect.height + margin > bottomLimit) {
    topPos = r.top - cardRect.height - 10;
  }
  topPos = Math.max(64, topPos);
  card.style.left = `${leftPos}px`;
  card.style.top = `${topPos}px`;

  // Auto-upgrade with Neural AI instantaneously if the worker model is already loaded & warm
  if (!existingCustom && getNeuralState().status === 'ready') {
    runAiTranslate();
  }
}

function handleReaderSelectionChange(): void {
  const root =
    document.getElementById('paper-inner') ||
    document.getElementById('paginated-columns') ||
    document.getElementById('welcome-preview-text');
  if (!root) return;

  // Ignore selection changes originating from our own input box inside the selection card
  const activeEl = document.activeElement;
  if (activeEl && activeEl.closest?.('#selection-card')) return;

  const extracted = extractOriginalFromSelection(root);
  if (!extracted) {
    hideSelectionCard();
    return;
  }
  if (
    activeSelection &&
    activeSelection.originalText === extracted.originalText &&
    document.getElementById('selection-card')
  ) {
    return;
  }
  openSelectionCard(extracted);
}

function togglePeekElement(el: HTMLElement, original: string): void {
  const isPeeked = el.classList.toggle('peeked');
  if (isPeeked) {
    el.textContent = original;
  } else {
    const ruText = el.dataset.ru || '';
    const trText = el.dataset.translit || '';
    if (settings.translitMode === 'inline') {
      el.innerHTML = '';
      const ruby = document.createElement('ruby');
      ruby.className = 'ru-ruby';
      ruby.appendChild(document.createTextNode(ruText));
      const rt = document.createElement('rt');
      rt.textContent = trText;
      ruby.appendChild(rt);
      el.appendChild(ruby);
    } else {
      el.textContent = ruText;
    }
  }
}

/* ---------- Pagination Measurement ---------- */
function measurePagination(preservePageIndex = false): void {
  if (!currentBook || settings.layout !== 'page') return;
  const frame = document.getElementById('paginated-frame');
  const cols = document.getElementById('paginated-columns');
  if (!frame || !cols) return;

  cols.style.transform = 'translateX(0px)';
  const gap = 56;
  const frameW = frame.clientWidth;
  const numCols = frameW >= 820 ? 2 : 1;
  const colW = numCols === 2 ? Math.floor((frameW - gap) / 2) : frameW;
  cols.style.columnWidth = `${colW}px`;
  cols.style.columnGap = `${gap}px`;

  requestAnimationFrame(() => {
    const stride = frameW + gap;
    const totalScroll = cols.scrollWidth;
    totalPagesInChapter = Math.max(1, Math.ceil((totalScroll + 4) / stride));
    if (!preservePageIndex) currentPageIndex = 0;
    else currentPageIndex = Math.max(0, Math.min(totalPagesInChapter - 1, currentPageIndex));
    cols.style.transform = `translateX(${-currentPageIndex * stride}px)`;
    updateFooterOnly();
  });
}

function goPage(delta: number): void {
  if (!currentBook) return;
  if (settings.layout === 'scroll') {
    goChapter(currentChapterIndex + delta);
    return;
  }
  const next = currentPageIndex + delta;
  if (next >= 0 && next < totalPagesInChapter) {
    currentPageIndex = next;
    applyPageTransform();
    saveBookProgress();
    updateFooterOnly();
    if (settings.neuralMode) scheduleNeuralVisiblePage(280);
  } else if (delta > 0 && currentChapterIndex + 1 < currentBook.chapters.length) {
    currentChapterIndex++;
    currentPageIndex = 0;
    saveBookProgress(0);
    renderApp();
    requestAnimationFrame(() => {
      measurePagination(false);
      if (settings.neuralMode) scheduleNeuralVisiblePage(280);
    });
  } else if (delta < 0 && currentChapterIndex > 0) {
    currentChapterIndex--;
    currentPageIndex = 9999;
    saveBookProgress(0);
    renderApp();
    requestAnimationFrame(() => {
      measurePagination(true);
      if (settings.neuralMode) scheduleNeuralVisiblePage(280);
    });
  }
}

function applyPageTransform(): void {
  const frame = document.getElementById('paginated-frame');
  const cols = document.getElementById('paginated-columns');
  if (!frame || !cols) return;
  const stride = frame.clientWidth + 56;
  cols.style.transform = `translateX(${-currentPageIndex * stride}px)`;
}

function goChapter(index: number): void {
  if (!currentBook) return;
  const clamped = Math.max(0, Math.min(currentBook.chapters.length - 1, index));
  hideGloss();
  currentChapterIndex = clamped;
  currentPageIndex = 0;
  saveBookProgress(0);
  renderApp();
  const vp = document.getElementById('reader-viewport');
  if (vp) vp.scrollTop = 0;
  if (settings.layout === 'page') {
    requestAnimationFrame(() => {
      measurePagination(false);
      if (settings.neuralMode) scheduleNeuralVisiblePage(280);
    });
  } else if (settings.neuralMode) {
    scheduleNeuralVisiblePage(120);
  }
}

/* ---------- Topbar ---------- */
function renderTopbar(): HTMLElement {
  const bar = document.createElement('header');
  bar.className = 'topbar';

  const left = document.createElement('div');
  left.className = 'topbar-left';

  const brand = makeButton(
    `<span class="brand-mark">${ICONS.bookOpen}</span><span>lingua-franca</span><span class="brand-badge">EN → RU</span>`,
    'brand',
    () => returnToLibrary(),
    'Back to library / drop screen'
  );
  left.appendChild(brand);

  if (currentBook) {
    const div = document.createElement('div');
    div.className = 'topbar-divider';
    left.appendChild(div);

    const heading = document.createElement('div');
    heading.className = 'book-heading';
    const title = document.createElement('div');
    title.className = 'book-heading-title';
    title.textContent = currentBook.metadata.title;
    const author = document.createElement('div');
    author.className = 'book-heading-author';
    author.textContent = currentBook.metadata.author;
    heading.append(title, author);
    left.appendChild(heading);
  }

  const right = document.createElement('div');
  right.className = 'topbar-right';

  const fileInput = document.createElement('input');
  configureBookFileInput(fileInput);
  right.appendChild(fileInput);

  right.appendChild(
    makeButton(
      `${ICONS.upload}<span class="btn-label-mobile-hide">Open Book</span>`,
      'btn btn-primary',
      () => fileInput.click(),
      'Open an .epub, .mobi, .prc, .azw, .html, or .txt file'
    )
  );

  const dd = document.createElement('div');
  dd.className = 'dropdown';
  dd.appendChild(
    makeButton(
      `<span class="btn-label-mobile-hide">Samples</span>${ICONS.chevronDown}`,
      `btn ${samplesMenuOpen ? 'btn-active' : ''}`,
      (ev) => {
        ev.stopPropagation();
        samplesMenuOpen = !samplesMenuOpen;
        settingsOpen = false;
        renderApp();
      },
      'Open a built-in public-domain sample book'
    )
  );

  if (samplesMenuOpen) {
    const menu = document.createElement('div');
    menu.className = 'dropdown-menu';
    menu.addEventListener('click', (ev) => ev.stopPropagation());
    for (const s of SAMPLE_BOOKS) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'dropdown-item';
      const t = document.createElement('span');
      t.className = 'dropdown-item-title';
      t.textContent = s.title;
      const sub = document.createElement('span');
      sub.className = 'dropdown-item-sub';
      sub.textContent = `${s.author} · ${s.subtitle}`;
      item.append(t, sub);
      item.addEventListener('click', () => openBook(loadSampleBook(s.id), true));
      menu.appendChild(item);
    }
    dd.appendChild(menu);
  }
  right.appendChild(dd);

  if (currentBook) {
    right.appendChild(
      makeButton(
        `${ICONS.list}<span class="btn-label-mobile-hide">Chapters</span>`,
        `btn ${activeDrawer === 'chapters' ? 'btn-active' : ''}`,
        () => {
          activeDrawer = activeDrawer === 'chapters' ? 'none' : 'chapters';
          settingsOpen = false;
          renderApp();
        },
        'Toggle chapters table of contents'
      )
    );
  }

  right.appendChild(
    makeButton(
      `${ICONS.vocab}<span class="btn-label-mobile-hide">Words</span>`,
      `btn ${activeDrawer === 'vocab' ? 'btn-active' : ''}`,
      () => {
        activeDrawer = activeDrawer === 'vocab' ? 'none' : 'vocab';
        settingsOpen = false;
        renderApp();
      },
      'Browse and customize the Russian dictionary'
    )
  );

  right.appendChild(
    makeButton(
      `${ICONS.sliders}<span class="btn-label-mobile-hide">Aa</span>`,
      `btn ${settingsOpen ? 'btn-active' : ''}`,
      (ev) => {
        ev.stopPropagation();
        settingsOpen = !settingsOpen;
        samplesMenuOpen = false;
        renderApp();
      },
      'Reader typography, theme, and weaving settings'
    )
  );

  const isFs = Boolean(document.fullscreenElement);
  right.appendChild(
    makeButton(
      isFs ? ICONS.minimize : ICONS.maximize,
      'btn btn-icon',
      () => toggleFullscreen(),
      'Toggle fullscreen reader (F)'
    )
  );

  bar.append(left, right);
  return bar;
}

/* ---------- Diglot Control Strip ---------- */
function renderControlbar(): HTMLElement {
  const bar = document.createElement('div');
  bar.className = 'controlbar';

  const sliderGroup = document.createElement('div');
  sliderGroup.className = 'slider-group';

  const lbl = document.createElement('span');
  lbl.className = 'control-label';
  lbl.textContent = 'Russian Level';

  const range = document.createElement('input');
  range.type = 'range';
  range.className = 'range-input';
  range.min = '0';
  range.max = '100';
  range.step = '1';
  range.value = String(settings.bookPercent);

  const pill = document.createElement('span');
  pill.className = 'word-count-pill';
  pill.id = 'word-count-pill';
  pill.textContent = formatCutoffLabel();

  const presets = document.createElement('div');
  presets.className = 'preset-pills';
  for (const val of [25, 50, 70, 85, 100]) {
    const pBtn = makeButton(
      `${val}%`,
      `preset-pill ${settings.bookPercent === val ? 'active' : ''}`,
      () => {
        settings.bookPercent = val;
        persistNow();
        recomputeStats();
        renderApp();
      }
    );
    presets.appendChild(pBtn);
  }

  const coverage = document.createElement('span');
  coverage.className = 'coverage-badge';
  coverage.id = 'coverage-badge';
  if (bookStats) {
    const dictTag = isFullDictLoaded ? `${(TOTAL_VOCAB_COUNT / 1000).toFixed(1)}K dict` : 'Core 1K…';
    coverage.innerHTML = `<span class="dict-status-dot"></span>${bookStats.coveragePct.toFixed(1)}% woven · ${dictTag}`;
  } else {
    const pStats = computePreviewCoverage();
    const dictTag = isFullDictLoaded ? `${(TOTAL_VOCAB_COUNT / 1000).toFixed(1)}K dict` : 'Loading dict…';
    coverage.innerHTML = `<span class="dict-status-dot"></span>${pStats.coveragePct.toFixed(1)}% preview · ${dictTag}`;
  }

  range.addEventListener('input', () => {
    settings.bookPercent = Number(range.value);
    recomputeStats();
    pill.textContent = formatCutoffLabel();
    updatePresetStates(presets, settings.bookPercent);
    if (currentBook) {
      rerenderReaderContentOnly();
      const cb = document.getElementById('coverage-badge');
      if (cb && bookStats) {
        const dictTag = isFullDictLoaded ? `${(TOTAL_VOCAB_COUNT / 1000).toFixed(1)}K dict` : 'Core 1K…';
        cb.innerHTML = `<span class="dict-status-dot"></span>${bookStats.coveragePct.toFixed(1)}% woven · ${dictTag}`;
      }
    } else {
      updateWelcomePreviewOnly();
      const pStats = computePreviewCoverage();
      const dictTag = isFullDictLoaded ? `${(TOTAL_VOCAB_COUNT / 1000).toFixed(1)}K dict` : 'Loading dict…';
      coverage.innerHTML = `<span class="dict-status-dot"></span>${pStats.coveragePct.toFixed(1)}% preview · ${dictTag}`;
    }
  });
  range.addEventListener('change', () => {
    persistNow();
    if (activeDrawer !== 'none') renderApp();
    if (settings.layout === 'page' && currentBook) {
      requestAnimationFrame(() => measurePagination(true));
    }
  });

  sliderGroup.append(lbl, range, pill, presets, coverage);

  const toggleGroup = document.createElement('div');
  toggleGroup.className = 'toggle-group';

  toggleGroup.appendChild(
    makeButton(
      `Phrases`,
      `chip-toggle ${settings.usePhrases ? 'active' : ''}`,
      () => {
        settings.usePhrases = !settings.usePhrases;
        persistNow();
        recomputePotential();
        recomputeStats();
        renderApp();
      },
      'Translate multi-word phrases, contractions, and Russian case/gender agreement'
    )
  );

  toggleGroup.appendChild(
    makeButton(
      `Stress`,
      `chip-toggle ${settings.showStress ? 'active' : ''}`,
      () => {
        settings.showStress = !settings.showStress;
        persistNow();
        renderApp();
      },
      'Toggle Russian vowel stress marks (S)'
    )
  );

  const trLabels: Record<TranslitMode, string> = {
    off: 'Translit: Off',
    hover: 'Translit: Hover',
    inline: 'Translit: Inline',
  };
  toggleGroup.appendChild(
    makeButton(
      trLabels[settings.translitMode],
      `chip-toggle ${settings.translitMode === 'inline' ? 'active' : ''}`,
      () => {
        const order: TranslitMode[] = ['hover', 'inline', 'off'];
        settings.translitMode = order[(order.indexOf(settings.translitMode) + 1) % order.length];
        persistNow();
        renderApp();
        if (settings.layout === 'page' && currentBook) {
          requestAnimationFrame(() => measurePagination(true));
        }
      },
      'Cycle transliteration mode (T)'
    )
  );

  const glLabels: Record<InlineGlossMode, string> = {
    off: 'Gloss: Hover',
    first: 'Gloss: 1st Seen',
    always: 'Gloss: Always',
  };
  toggleGroup.appendChild(
    makeButton(
      glLabels[settings.inlineGlossMode],
      `chip-toggle ${settings.inlineGlossMode !== 'off' ? 'active' : ''}`,
      () => {
        const order: InlineGlossMode[] = ['off', 'first', 'always'];
        settings.inlineGlossMode =
          order[(order.indexOf(settings.inlineGlossMode) + 1) % order.length];
        persistNow();
        renderApp();
        if (settings.layout === 'page' && currentBook) {
          requestAnimationFrame(() => measurePagination(true));
        }
      },
      'Cycle inline English glosses (G)'
    )
  );

  toggleGroup.appendChild(
    makeButton(
      `${ICONS.sparkles}<span>Neural AI</span>`,
      `chip-toggle ${settings.neuralMode ? 'active' : ''}`,
      () => {
        if (settings.neuralMode) {
          settings.neuralMode = false;
          persistNow();
          recomputeStats();
          renderApp();
          cancelNeuralTranslation();
          neuralTranslating = false;
          return;
        }
        requestNeuralModelAccess(() => {
          settings.neuralMode = true;
          settings.bookPercent = 100;
          persistNow();
          recomputeStats();
          renderApp();
          if (currentBook) {
            scheduleNeuralVisiblePage(120);
          }
        });
      },
      'Toggle full-sentence on-device Neural AI translation (Xenova/opus-mt-en-ru, ~110 MB cached once)'
    )
  );

  bar.append(sliderGroup, toggleGroup);
  return bar;
}

function updatePresetStates(container: HTMLElement, value: number): void {
  const buttons = container.querySelectorAll('.preset-pill');
  buttons.forEach((b) => {
    const pct = Number((b.textContent || '').replace('%', ''));
    b.classList.toggle('active', pct === value);
  });
}

function computePreviewCoverage(): { woven: number; total: number; coveragePct: number } {
  const toks = weaveText(WELCOME_PREVIEW_TEXT, getWeaveOptions(), true);
  let woven = 0;
  let total = 0;
  for (const t of toks) {
    const re = /[A-Za-z]+(?:['’][A-Za-z]+)?/g;
    if (t.kind === 'ru') {
      const n = (t.original.match(re) || []).length || 1;
      woven += n;
      total += n;
    } else {
      const m = t.value.match(re);
      if (m) total += m.length;
    }
  }
  return { woven, total, coveragePct: total > 0 ? (woven / total) * 100 : 0 };
}

function updateWelcomePreviewOnly(): void {
  const preview = document.getElementById('welcome-preview-text');
  if (!preview) return;
  preview.innerHTML = '';
  const block: BookBlock = {
    kind: 'paragraph',
    runs: [{ text: WELCOME_PREVIEW_TEXT, style: 'normal' }],
    text: WELCOME_PREVIEW_TEXT,
  };
  appendWeavedRuns(preview, block, getWeaveOptions(), new Set());
}

/* ---------- Welcome Screen ---------- */
function renderWelcome(): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'welcome-scroll';

  const card = document.createElement('div');
  card.className = 'welcome-card';

  const hero = document.createElement('div');
  hero.className = 'hero';
  hero.innerHTML = `
    <span class="hero-eyebrow">Progressive Diglot Reader · Russian · ${isFullDictLoaded ? `${TOTAL_VOCAB_COUNT.toLocaleString()} Words + Phrases` : '22,000+ Words Loading'}</span>
    <h1>Read English books, learning Russian progressively.</h1>
    <p>Open a DRM-free <strong>.epub</strong> or <strong>.mobi</strong> ebook to slide smoothly from <strong>0%</strong> to <strong>100%</strong> Russian—currently supporting Russian, with conjugations, case agreement, contractions, and whole-phrase translation. Everything runs privately on your device.</p>
  `;
  card.appendChild(hero);

  if (errorMessage) {
    const err = document.createElement('div');
    err.className = 'error-banner';
    err.textContent = errorMessage;
    card.appendChild(err);
  }

  const dz = document.createElement('div');
  dz.className = 'dropzone';
  const hiddenInput = document.createElement('input');
  configureBookFileInput(hiddenInput);

  dz.innerHTML = `
    <div class="dropzone-icon">${ICONS.upload}</div>
    <div class="dropzone-title">Open your .epub or .mobi ebook, or drop it here</div>
    <div class="dropzone-sub">Supports DRM-free .epub, .mobi, .prc, .azw, plus .html, .txt &amp; .md. Zero uploads, zero backend.</div>
  `;
  dz.appendChild(hiddenInput);
  dz.addEventListener('click', () => hiddenInput.click());
  card.appendChild(dz);

  const previewPanel = document.createElement('div');
  previewPanel.className = 'preview-panel';
  const ph = document.createElement('div');
  ph.className = 'preview-header';
  const pl = document.createElement('span');
  pl.className = 'preview-label';
  pl.textContent = `Live Preview — ${formatCutoffLabel()}`;
  const pr = document.createElement('span');
  pr.className = 'preview-label';
  pr.textContent = 'Hover or click any Russian phrase';
  ph.append(pl, pr);

  const pt = document.createElement('p');
  pt.id = 'welcome-preview-text';
  pt.className = 'preview-text';
  const previewBlock: BookBlock = {
    kind: 'paragraph',
    runs: [{ text: WELCOME_PREVIEW_TEXT, style: 'normal' }],
    text: WELCOME_PREVIEW_TEXT,
  };
  appendWeavedRuns(pt, previewBlock, getWeaveOptions(), new Set());
  previewPanel.append(ph, pt);
  card.appendChild(previewPanel);

  // Saved on-device library shelf
  if (savedLibrary.length > 0) {
    const libSection = document.createElement('div');
    libSection.className = 'samples-section';
    const libLabel = document.createElement('div');
    libLabel.className = 'control-label';
    libLabel.textContent = `Saved on this device (${savedLibrary.length})`;
    libSection.appendChild(libLabel);

    const libGrid = document.createElement('div');
    libGrid.className = 'samples-grid';

    for (const item of savedLibrary) {
      const cardBtn = document.createElement('div');
      cardBtn.className = 'library-card';
      cardBtn.setAttribute('role', 'button');
      cardBtn.tabIndex = 0;

      const t = document.createElement('span');
      t.className = 'sample-card-title';
      t.textContent = item.title;
      const a = document.createElement('span');
      a.className = 'sample-card-author';
      a.textContent = item.author;

      const prog = persisted.progressByBook[item.id];
      const chIdx = prog ? Math.min(item.chapterCount - 1, Math.max(0, prog.chapterIndex)) : 0;
      const chPct = prog
        ? Math.round(((chIdx + (prog.scrollRatio || 0)) / Math.max(1, item.chapterCount)) * 100)
        : 0;

      const meta = document.createElement('div');
      meta.className = 'library-card-meta';
      const fmt = document.createElement('span');
      fmt.className = 'library-format-tag';
      fmt.textContent = item.format.toUpperCase();
      const info = document.createElement('span');
      info.textContent = `Ch ${chIdx + 1}/${item.chapterCount} · ${item.totalWords.toLocaleString()} words`;
      meta.append(fmt, info);

      const bar = document.createElement('div');
      bar.className = 'library-progress';
      const fill = document.createElement('div');
      fill.className = 'library-progress-fill';
      fill.style.width = `${Math.max(2, Math.min(100, chPct))}%`;
      bar.appendChild(fill);

      const rm = makeButton(
        ICONS.x,
        'library-remove-btn',
        (ev) => {
          ev.stopPropagation();
          void deleteBookFromLibrary(item.id).then(async () => {
            delete persisted.progressByBook[item.id];
            if (persisted.lastOpenedBookId === item.id) {
              persisted.lastOpenedBookId = null;
            }
            persistNow();
            savedLibrary = await listLibraryBooks();
            renderApp();
            showToast(`Removed “${item.title}” from device library`);
          });
        },
        'Remove book from saved library'
      );

      const reopen = () => {
        void loadBookFromLibrary(item.id).then((book) => {
          if (book) {
            openBook(book, true, { persistToLibrary: false });
          } else {
            showToast('Could not read saved book from browser storage.');
          }
        });
      };
      cardBtn.addEventListener('click', reopen);
      cardBtn.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          reopen();
        }
      });

      cardBtn.append(t, a, meta, bar, rm);
      libGrid.appendChild(cardBtn);
    }

    libSection.appendChild(libGrid);
    card.appendChild(libSection);
  }

  const samples = document.createElement('div');
  samples.className = 'samples-section';
  const sLabel = document.createElement('div');
  sLabel.className = 'control-label';
  sLabel.textContent = 'Or start reading a public-domain sample';
  samples.appendChild(sLabel);

  const grid = document.createElement('div');
  grid.className = 'samples-grid';
  for (const s of SAMPLE_BOOKS) {
    const sc = document.createElement('button');
    sc.type = 'button';
    sc.className = 'sample-card';
    sc.innerHTML = `
      <span class="sample-card-title">${s.title}</span>
      <span class="sample-card-author">${s.author}</span>
      <span class="sample-card-sub">${s.subtitle}</span>
    `;
    sc.addEventListener('click', () => openBook(loadSampleBook(s.id), true));
    grid.appendChild(sc);
  }
  samples.appendChild(grid);
  card.appendChild(samples);

  const welcomeLinks = document.createElement('div');
  welcomeLinks.className = 'welcome-footer-links';
  const aboutBtn = makeButton('About & Licenses', 'footer-link-btn', () => showCreditsModal());
  const privacyLink = document.createElement('a');
  privacyLink.href = './privacy.html';
  privacyLink.target = '_blank';
  privacyLink.rel = 'noopener noreferrer';
  privacyLink.className = 'footer-link-btn';
  privacyLink.textContent = 'Privacy Policy';
  const langNote = document.createElement('span');
  langNote.textContent = 'Currently supporting Russian';
  welcomeLinks.append(langNote, aboutBtn, privacyLink);
  card.appendChild(welcomeLinks);

  wrap.appendChild(card);
  return wrap;
}

/* ---------- Reader Stage ---------- */
function buildChapterContent(inner: HTMLElement): void {
  if (!currentBook) return;
  const ch = currentBook.chapters[currentChapterIndex];
  if (!ch) return;

  const opts = getWeaveOptions();
  const seenInChapter = new Set<number>();

  const meta = document.createElement('div');
  meta.className = 'chapter-meta';
  const metaLeft = document.createElement('span');
  metaLeft.textContent = ch.title;
  const metaRight = document.createElement('span');
  const chCov = chapterCoverageCache.get(ch.id) ?? 0;
  metaRight.textContent = settings.neuralMode
    ? `${ch.wordCount.toLocaleString()} words · Neural AI`
    : `${ch.wordCount.toLocaleString()} words · ${chCov.toFixed(1)}% Russian`;
  meta.append(metaLeft, metaRight);
  inner.appendChild(meta);

  // Neural AI status/opt-in banner at 100% or while neural mode is active
  if (settings.neuralMode) {
    const banner = document.createElement('div');
    banner.className = 'neural-banner';
    const msg = document.createElement('span');
    msg.id = 'neural-banner-msg';
    msg.textContent = getNeuralBannerText();

    const btnRow = document.createElement('div');
    btnRow.style.display = 'flex';
    btnRow.style.gap = '6px';
    btnRow.style.flexWrap = 'wrap';

    const retranslateBtn = makeButton('Translate page', 'neural-banner-btn', () => {
      triggerNeuralVisiblePage();
    });

    const backBtn = makeButton('Back to Diglot', 'neural-banner-btn', () => {
      settings.neuralMode = false;
      cancelNeuralTranslation();
      neuralTranslating = false;
      persistNow();
      renderApp();
    });
    btnRow.append(retranslateBtn, backBtn);
    banner.append(msg, btnRow);
    inner.appendChild(banner);
  } else if (settings.bookPercent >= 100) {
    const banner = document.createElement('div');
    banner.className = 'neural-banner';
    const msg = document.createElement('span');
    msg.textContent = `Dictionary max reached (${chCov.toFixed(1)}% of chapter using ${TOTAL_VOCAB_COUNT.toLocaleString()} words + phrases). Want full fluent Russian on the visible page?`;
    const btn = makeButton('Translate page (Neural AI)', 'neural-banner-btn', () => {
      requestNeuralModelAccess(() => {
        settings.neuralMode = true;
        persistNow();
        renderApp();
        scheduleNeuralVisiblePage(120);
      });
    });
    banner.append(msg, btn);
    inner.appendChild(banner);
  }

  let activeList: HTMLUListElement | null = null;
  for (let bIdx = 0; bIdx < ch.blocks.length; bIdx++) {
    const blk = ch.blocks[bIdx];
    if (blk.kind === 'list-item') {
      if (!activeList) {
        activeList = document.createElement('ul');
        activeList.className = 'book-list';
        inner.appendChild(activeList);
      }
      const li = document.createElement('li');
      renderBlockBody(li, blk, bIdx, opts, seenInChapter);
      activeList.appendChild(li);
      continue;
    }
    activeList = null;

    if (blk.kind === 'divider') {
      const hr = document.createElement('hr');
      hr.className = 'book-divider';
      inner.appendChild(hr);
      continue;
    }

    const tag =
      blk.kind === 'heading1'
        ? 'h1'
        : blk.kind === 'heading2'
          ? 'h2'
          : blk.kind === 'heading3'
            ? 'h3'
            : blk.kind === 'blockquote'
              ? 'blockquote'
              : 'p';
    const el = document.createElement(tag);
    renderBlockBody(el, blk, bIdx, opts, seenInChapter);
    inner.appendChild(el);
  }

  if (settings.layout === 'scroll') {
    const endNav = document.createElement('div');
    endNav.className = 'chapter-end-nav';
    const prevBtn = makeButton(
      `${ICONS.chevronLeft}<span>Previous chapter</span>`,
      'paper-btn',
      () => goChapter(currentChapterIndex - 1)
    );
    prevBtn.disabled = currentChapterIndex === 0;
    const nextBtn = makeButton(
      `<span>Next chapter</span>${ICONS.chevronRight}`,
      'paper-btn',
      () => goChapter(currentChapterIndex + 1)
    );
    nextBtn.disabled = currentChapterIndex >= currentBook.chapters.length - 1;
    endNav.append(prevBtn, nextBtn);
    inner.appendChild(endNav);
  }
}

function renderBlockBody(
  el: HTMLElement,
  blk: BookBlock,
  blockIdx: number,
  opts: WeaveOptions,
  seenInChapter: Set<number>
): void {
  el.dataset.neuralIdx = String(blockIdx);
  if (settings.neuralMode) {
    const cached = getCachedTranslation(blk.text);
    if (cached) {
      el.classList.add('neural-block');
      el.dataset.neuralBound = '1';
      el.dataset.neuralSrc = blk.text;
      el.dataset.neuralRu = cached;
      el.textContent = cached;
      el.title = 'Click to toggle original English';
      el.addEventListener('click', () => {
        const showingOrig = el.classList.toggle('showing-orig');
        el.textContent = showingOrig ? (el.dataset.neuralSrc || blk.text) : (el.dataset.neuralRu || cached);
      });
      return;
    }
  }
  appendWeavedRuns(el, blk, opts, seenInChapter);
}

function rerenderReaderContentOnly(): void {
  const inner = document.getElementById('paper-inner') || document.getElementById('paginated-columns');
  if (!inner) return;
  hideGloss();
  inner.innerHTML = '';
  buildChapterContent(inner);
}

function renderReaderViewport(): HTMLElement {
  const vp = document.createElement('main');
  vp.id = 'reader-viewport';
  vp.className = `reader-viewport ${settings.layout === 'page' ? 'paginated' : ''}`;

  const paper = document.createElement('article');
  paper.className = 'paper';

  if (settings.layout === 'page') {
    const frame = document.createElement('div');
    frame.id = 'paginated-frame';
    frame.className = 'paginated-frame';
    const cols = document.createElement('div');
    cols.id = 'paginated-columns';
    cols.className = 'paper-inner paginated-columns';
    buildChapterContent(cols);
    frame.appendChild(cols);
    paper.appendChild(frame);
  } else {
    const inner = document.createElement('div');
    inner.id = 'paper-inner';
    inner.className = 'paper-inner';
    buildChapterContent(inner);
    paper.appendChild(inner);

    let scrollTick: number | null = null;
    vp.addEventListener('scroll', () => {
      hideGloss();
      if (settings.neuralMode) scheduleNeuralVisiblePage(360);
      if (scrollTick !== null) return;
      scrollTick = window.setTimeout(() => {
        scrollTick = null;
        const max = Math.max(1, vp.scrollHeight - vp.clientHeight);
        saveBookProgress(vp.scrollTop / max);
        updateFooterOnly();
      }, 180);
    });
  }

  vp.appendChild(paper);
  return vp;
}

/* ---------- Drawers ---------- */
function renderChaptersDrawer(): HTMLElement {
  const drawer = document.createElement('aside');
  drawer.className = 'drawer left';

  const header = document.createElement('div');
  header.className = 'drawer-header';
  const title = document.createElement('div');
  title.className = 'drawer-title';
  title.textContent = `Chapters (${currentBook?.chapters.length ?? 0})`;
  header.append(
    title,
    makeButton(ICONS.x, 'btn btn-ghost btn-icon', () => {
      activeDrawer = 'none';
      renderApp();
    })
  );

  const body = document.createElement('div');
  body.className = 'drawer-body';

  if (currentBook) {
    currentBook.chapters.forEach((ch, idx) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = `chapter-item ${idx === currentChapterIndex ? 'active' : ''}`;
      const t = document.createElement('div');
      t.className = 'chapter-item-title';
      t.textContent = ch.title;
      const m = document.createElement('div');
      m.className = 'chapter-item-meta';
      const cov = chapterCoverageCache.get(ch.id) ?? 0;
      m.textContent = `${ch.wordCount.toLocaleString()} words · ${cov.toFixed(1)}% woven`;
      item.append(t, m);
      item.addEventListener('click', () => {
        activeDrawer = 'none';
        goChapter(idx);
      });
      body.appendChild(item);
    });
  }

  drawer.append(header, body);
  return drawer;
}

function renderVocabDrawer(): HTMLElement {
  const drawer = document.createElement('aside');
  drawer.className = 'drawer right';

  const header = document.createElement('div');
  header.className = 'drawer-header';
  const title = document.createElement('div');
  title.className = 'drawer-title';
  title.textContent = `Russian Dictionary (${TOTAL_VOCAB_COUNT.toLocaleString()})`;
  header.append(
    title,
    makeButton(ICONS.x, 'btn btn-ghost btn-icon', () => {
      activeDrawer = 'none';
      renderApp();
    })
  );

  const body = document.createElement('div');
  body.className = 'drawer-body';

  const statsGrid = document.createElement('div');
  statsGrid.className = 'vocab-stats-grid';
  const addStat = (val: string, label: string): void => {
    const box = document.createElement('div');
    box.className = 'stat-box';
    const v = document.createElement('div');
    v.className = 'stat-value';
    v.textContent = val;
    const l = document.createElement('div');
    l.className = 'stat-label';
    l.textContent = label;
    box.append(v, l);
    statsGrid.appendChild(box);
  };
  if (bookStats) {
    addStat(`${bookStats.coveragePct.toFixed(1)}%`, 'Book Woven');
    addStat(`${bookStats.uniqueRanksUsed}`, 'Active Entries');
  } else {
    addStat(`${settings.bookPercent}%`, 'Slider Target');
    addStat(`${TOTAL_VOCAB_COUNT.toLocaleString()}`, 'Dict Size');
  }
  addStat(`${excludedRanks.size}`, 'Skipped / Hidden');
  addStat(`${activeRankCutoff.toLocaleString()}`, 'Rank Cutoff');
  body.appendChild(statsGrid);

  const tabs = document.createElement('div');
  tabs.className = 'tab-bar tab-bar-4';
  const tabDefs: [VocabTab, string][] = [
    ['book', 'In Book'],
    ['all', 'All'],
    ['hidden', `Skip (${excludedRanks.size})`],
    ['custom', `Mine (${customEntries.length})`],
  ];
  for (const [id, label] of tabDefs) {
    tabs.appendChild(
      makeButton(label, `tab-btn ${vocabTab === id ? 'active' : ''}`, () => {
        vocabTab = id;
        renderVocabListOnly(listWrap);
        Array.from(tabs.children).forEach((c, i) =>
          c.classList.toggle('active', tabDefs[i][0] === vocabTab)
        );
      })
    );
  }
  body.appendChild(tabs);

  const filters = document.createElement('div');
  filters.className = 'vocab-filters';
  const sw = document.createElement('div');
  sw.className = 'search-wrap';
  sw.innerHTML = ICONS.search;
  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'input-field';
  searchInput.placeholder = 'Search Russian or English...';
  searchInput.value = vocabSearch;
  searchInput.addEventListener('input', () => {
    vocabSearch = searchInput.value.trim().toLowerCase();
    renderVocabListOnly(listWrap);
  });
  sw.appendChild(searchInput);
  filters.appendChild(sw);

  const posSelect = document.createElement('select');
  posSelect.className = 'select-field';
  posSelect.style.width = '106px';
  const allOpt = document.createElement('option');
  allOpt.value = 'all';
  allOpt.textContent = 'All types';
  posSelect.appendChild(allOpt);
  for (const [k, label] of Object.entries(POS_LABELS)) {
    const o = document.createElement('option');
    o.value = k;
    o.textContent = label;
    if (vocabPosFilter === k) o.selected = true;
    posSelect.appendChild(o);
  }
  posSelect.addEventListener('change', () => {
    vocabPosFilter = posSelect.value as 'all' | PartOfSpeech;
    renderVocabListOnly(listWrap);
  });
  filters.appendChild(posSelect);
  body.appendChild(filters);

  if (vocabTab === 'book') {
    const sortRow = document.createElement('div');
    sortRow.style.display = 'flex';
    sortRow.style.justifyContent = 'space-between';
    sortRow.style.alignItems = 'center';
    const note = document.createElement('span');
    note.style.fontSize = '11px';
    note.style.color = 'var(--text-muted)';
    note.textContent = currentBook ? 'Counts across full book' : 'Open a book to see counts';
    const sortBtn = makeButton(
      `Sort: ${vocabSort === 'count' ? 'Frequency' : 'Rank'}`,
      'tiny-toggle',
      () => {
        vocabSort = vocabSort === 'count' ? 'rank' : 'count';
        sortBtn.textContent = `Sort: ${vocabSort === 'count' ? 'Frequency' : 'Rank'}`;
        renderVocabListOnly(listWrap);
      }
    );
    sortRow.append(note, sortBtn);
    body.appendChild(sortRow);
  }

  if (excludedRanks.size > 0 || includedRanks.size > 0) {
    body.appendChild(
      makeButton(`${ICONS.rotateCcw}<span>Reset custom word overrides</span>`, 'btn', () => {
        excludedRanks.clear();
        includedRanks.clear();
        persistNow();
        recomputeStats();
        renderApp();
        showToast('Cleared custom word overrides');
      })
    );
  }

  const listWrap = document.createElement('div');
  listWrap.style.display = 'flex';
  listWrap.style.flexDirection = 'column';
  listWrap.style.gap = '6px';
  renderVocabListOnly(listWrap);
  body.appendChild(listWrap);

  const attr = makeButton(
    'Lexicon: OpenRussian (CC BY-SA 4.0) & FrequencyWords · Licenses',
    'vocab-attr-btn',
    () => showCreditsModal(),
    'View full data, model, and software attributions'
  );
  body.appendChild(attr);

  drawer.append(header, body);
  return drawer;
}

function renderVocabListOnly(container: HTMLElement): void {
  container.innerHTML = '';

  if (vocabTab === 'custom') {
    const filtered = customEntries.filter((e) => {
      if (!vocabSearch) return true;
      return (
        e.en.toLowerCase().includes(vocabSearch) ||
        e.ruStress.toLowerCase().includes(vocabSearch)
      );
    });
    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.style.fontSize = '12.5px';
      empty.style.color = 'var(--text-muted)';
      empty.style.textAlign = 'center';
      empty.style.padding = '20px 8px';
      empty.textContent =
        'No custom words yet. Select any word or phrase in the book to translate and add it here.';
      container.appendChild(empty);
      return;
    }
    for (const ce of filtered) {
      const row = document.createElement('div');
      row.className = 'vocab-row';
      const main = document.createElement('div');
      main.className = 'vocab-row-main';
      const top = document.createElement('div');
      top.className = 'vocab-row-top';
      const ru = document.createElement('span');
      ru.className = 'vocab-row-ru';
      ru.textContent = settings.showStress ? ce.ruStress : ce.ruStress.replace(/\u0301/g, '');
      const rk = document.createElement('span');
      rk.className = 'vocab-row-rank';
      rk.textContent = 'Custom';
      top.append(ru, rk);
      const gl = document.createElement('div');
      gl.className = 'vocab-row-gloss';
      gl.textContent = ce.en;
      main.append(top, gl);

      const right = document.createElement('div');
      right.className = 'vocab-row-right';
      if (canSpeakRussian()) {
        const spk = makeButton(ICONS.volume, 'tiny-toggle', () => speakRussian(ce.ruStress), 'Pronounce');
        spk.style.padding = '0 6px';
        right.appendChild(spk);
      }
      const del = makeButton('Remove', 'tiny-toggle off', () => {
        customEntries = customEntries.filter((x) => x.id !== ce.id);
        persistNow();
        recomputePotential();
        recomputeStats();
        if (currentBook) rerenderReaderContentOnly();
        else updateWelcomePreviewOnly();
        renderVocabListOnly(container);
      });
      right.appendChild(del);
      row.append(main, right);
      container.appendChild(row);
    }
    return;
  }

  let rows = RUSSIAN_DICT.slice();
  if (vocabTab === 'book') {
    rows = rows.filter((e) => (potentialCountsByRank.get(e.rank) ?? 0) > 0);
  } else if (vocabTab === 'hidden') {
    rows = rows.filter((e) => excludedRanks.has(e.rank));
  }

  if (vocabPosFilter !== 'all') {
    rows = rows.filter((e) => e.pos === vocabPosFilter);
  }

  if (vocabSearch) {
    rows = rows.filter(
      (e) =>
        e.ru.toLowerCase().includes(vocabSearch) ||
        e.translitPlain.toLowerCase().includes(vocabSearch) ||
        e.gloss.toLowerCase().includes(vocabSearch) ||
        e.en.some((w) => w.includes(vocabSearch))
    );
  }

  if (vocabTab === 'book' && vocabSort === 'count') {
    rows.sort(
      (a, b) => (potentialCountsByRank.get(b.rank) ?? 0) - (potentialCountsByRank.get(a.rank) ?? 0)
    );
  } else {
    rows.sort((a, b) => a.rank - b.rank);
  }

  if (rows.length === 0) {
    const empty = document.createElement('div');
    empty.style.fontSize = '12.5px';
    empty.style.color = 'var(--text-muted)';
    empty.style.textAlign = 'center';
    empty.style.padding = '20px 8px';
    empty.textContent =
      vocabTab === 'hidden'
        ? 'No skipped words yet. Click any Russian word in the reader to skip it.'
        : vocabTab === 'book' && !currentBook
          ? 'Open a book or sample to inspect matched vocabulary.'
          : 'No matching words found.';
    container.appendChild(empty);
    return;
  }

  const MAX_RENDER = 250;
  const slice = rows.slice(0, MAX_RENDER);

  for (const e of slice) {
    const active = isRankActive(e.rank);
    const row = document.createElement('div');
    row.className = `vocab-row ${!active ? 'inactive' : ''}`;

    const main = document.createElement('div');
    main.className = 'vocab-row-main';
    const top = document.createElement('div');
    top.className = 'vocab-row-top';
    const ru = document.createElement('span');
    ru.className = 'vocab-row-ru';
    ru.textContent = settings.showStress ? e.ruStress : e.ru;
    const rk = document.createElement('span');
    rk.className = 'vocab-row-rank';
    rk.textContent = `#${e.rank} · ${e.translitPlain}`;
    top.append(ru, rk);

    const gl = document.createElement('div');
    gl.className = 'vocab-row-gloss';
    gl.textContent = e.gloss;
    main.append(top, gl);

    const right = document.createElement('div');
    right.className = 'vocab-row-right';

    const count = potentialCountsByRank.get(e.rank) ?? 0;
    if (count > 0) {
      const cEl = document.createElement('span');
      cEl.className = 'vocab-count';
      cEl.textContent = `${count}×`;
      right.appendChild(cEl);
    }

    if (canSpeakRussian()) {
      const spk = makeButton(ICONS.volume, 'tiny-toggle', () => speakRussian(e.ru), 'Pronounce word');
      spk.style.padding = '0 6px';
      right.appendChild(spk);
    }

    const tgl = makeButton(active ? 'On' : 'Off', `tiny-toggle ${active ? 'on' : 'off'}`, () => {
      if (active) {
        excludedRanks.add(e.rank);
        includedRanks.delete(e.rank);
      } else {
        excludedRanks.delete(e.rank);
        if (e.rank > activeRankCutoff) includedRanks.add(e.rank);
      }
      persistNow();
      recomputeStats();
      if (currentBook) rerenderReaderContentOnly();
      else updateWelcomePreviewOnly();
      const cb = document.getElementById('coverage-badge');
      if (cb && bookStats) {
        const dictTag = isFullDictLoaded ? `${(TOTAL_VOCAB_COUNT / 1000).toFixed(1)}K dict` : 'Core 1K…';
        cb.innerHTML = `<span class="dict-status-dot"></span>${bookStats.coveragePct.toFixed(1)}% woven · ${dictTag}`;
      }
      renderVocabListOnly(container);
    });
    right.appendChild(tgl);

    row.append(main, right);
    container.appendChild(row);
  }

  if (rows.length > MAX_RENDER) {
    const more = document.createElement('div');
    more.style.fontSize = '11px';
    more.style.color = 'var(--text-muted)';
    more.style.textAlign = 'center';
    more.style.padding = '8px';
    more.textContent = `Showing first ${MAX_RENDER} of ${rows.length.toLocaleString()} words — use search or type filter to narrow.`;
    container.appendChild(more);
  }
}

/* ---------- Settings Popover ---------- */
function renderSettingsPopover(): HTMLElement {
  const pop = document.createElement('div');
  pop.className = 'settings-popover';
  pop.addEventListener('click', (ev) => ev.stopPropagation());

  const themeBlock = document.createElement('div');
  themeBlock.className = 'setting-block';
  themeBlock.innerHTML = `<div class="setting-label"><span>Paper Theme</span></div>`;
  const swatches = document.createElement('div');
  swatches.className = 'swatch-row';
  const themeDefs: [ReaderTheme, string, string, string][] = [
    ['ivory', 'Ivory', '#fbf8f1', '#1e2024'],
    ['white', 'White', '#ffffff', '#14161a'],
    ['sepia', 'Sepia', '#f1e5cd', '#2f2418'],
    ['dark', 'Night', '#161a24', '#e5e9f2'],
  ];
  for (const [id, label, bg, fg] of themeDefs) {
    const b = makeButton(label, `swatch-btn ${settings.theme === id ? 'active' : ''}`, () => {
      settings.theme = id;
      applyThemeAndTypography();
      persistNow();
      renderApp();
    });
    b.style.background = bg;
    b.style.color = fg;
    swatches.appendChild(b);
  }
  themeBlock.appendChild(swatches);
  pop.appendChild(themeBlock);

  const layoutBlock = document.createElement('div');
  layoutBlock.className = 'setting-block';
  layoutBlock.innerHTML = `<div class="setting-label"><span>Reading Layout</span></div>`;
  const layoutSeg = document.createElement('div');
  layoutSeg.className = 'segmented';
  for (const [id, label] of [
    ['scroll', 'Continuous Scroll'],
    ['page', 'Page Turn'],
  ] as [ReadingLayout, string][]) {
    layoutSeg.appendChild(
      makeButton(label, `seg-btn ${settings.layout === id ? 'active' : ''}`, () => {
        settings.layout = id;
        persistNow();
        renderApp();
        if (id === 'page' && currentBook) requestAnimationFrame(() => measurePagination(false));
      })
    );
  }
  layoutBlock.appendChild(layoutSeg);
  pop.appendChild(layoutBlock);

  const fontBlock = document.createElement('div');
  fontBlock.className = 'setting-block';
  fontBlock.innerHTML = `<div class="setting-label"><span>Typeface</span></div>`;
  const fontSeg = document.createElement('div');
  fontSeg.className = 'segmented';
  for (const [id, label] of [
    ['serif', 'Serif'],
    ['book', 'Book'],
    ['sans', 'Sans'],
  ] as [FontFamily, string][]) {
    fontSeg.appendChild(
      makeButton(label, `seg-btn ${settings.fontFamily === id ? 'active' : ''}`, () => {
        settings.fontFamily = id;
        applyThemeAndTypography();
        persistNow();
        if (settings.layout === 'page' && currentBook) {
          requestAnimationFrame(() => measurePagination(true));
        }
        renderApp();
      })
    );
  }
  fontBlock.appendChild(fontSeg);
  pop.appendChild(fontBlock);

  const hlBlock = document.createElement('div');
  hlBlock.className = 'setting-block';
  hlBlock.innerHTML = `<div class="setting-label"><span>Russian Highlight</span></div>`;
  const hlSeg = document.createElement('div');
  hlSeg.className = 'segmented';
  for (const [id, label] of [
    ['tint', 'Tint'],
    ['underline', 'Underline'],
    ['plain', 'Plain'],
  ] as [HighlightStyle, string][]) {
    hlSeg.appendChild(
      makeButton(label, `seg-btn ${settings.highlightStyle === id ? 'active' : ''}`, () => {
        settings.highlightStyle = id;
        applyThemeAndTypography();
        persistNow();
        renderApp();
      })
    );
  }
  hlBlock.appendChild(hlSeg);
  pop.appendChild(hlBlock);

  pop.appendChild(
    makeRangeSetting('Font Size', `${settings.fontSize}px`, 14, 28, 1, settings.fontSize, (v) => {
      settings.fontSize = v;
      applyThemeAndTypography();
      if (settings.layout === 'page' && currentBook) requestAnimationFrame(() => measurePagination(true));
      persistNow();
    })
  );

  pop.appendChild(
    makeRangeSetting(
      'Line Spacing',
      settings.lineHeight.toFixed(2),
      1.35,
      2.15,
      0.05,
      settings.lineHeight,
      (v) => {
        settings.lineHeight = v;
        applyThemeAndTypography();
        if (settings.layout === 'page' && currentBook) requestAnimationFrame(() => measurePagination(true));
        persistNow();
      }
    )
  );

  pop.appendChild(
    makeRangeSetting(
      'Column Width',
      `${settings.measureWidth}px`,
      520,
      900,
      20,
      settings.measureWidth,
      (v) => {
        settings.measureWidth = v;
        applyThemeAndTypography();
        persistNow();
      }
    )
  );

  const addCheck = (label: string, checked: boolean, onChange: (v: boolean) => void): void => {
    const lbl = document.createElement('label');
    lbl.className = 'setting-check';
    const sp = document.createElement('span');
    sp.textContent = label;
    const inp = document.createElement('input');
    inp.type = 'checkbox';
    inp.checked = checked;
    inp.addEventListener('change', () => onChange(inp.checked));
    lbl.append(sp, inp);
    pop.appendChild(lbl);
  };

  addCheck('Phrases, contractions & case agreement', settings.usePhrases, (v) => {
    settings.usePhrases = v;
    persistNow();
    recomputePotential();
    recomputeStats();
    renderApp();
  });

  addCheck('Skip capitalized names mid-sentence', settings.skipProperNouns, (v) => {
    settings.skipProperNouns = v;
    persistNow();
    recomputePotential();
    recomputeStats();
    renderApp();
  });

  addCheck('Conjugate & inflect words (-s, -ed, -ing)', settings.includeInflections, (v) => {
    settings.includeInflections = v;
    persistNow();
    recomputePotential();
    recomputeStats();
    renderApp();
  });

  pop.appendChild(
    makeButton(`${ICONS.rotateCcw}<span>Reset reader settings</span>`, 'btn', () => {
      settings = { ...DEFAULT_SETTINGS };
      applyThemeAndTypography();
      persistNow();
      recomputePotential();
      recomputeStats();
      renderApp();
      showToast('Reader settings reset');
    })
  );

  const divider = document.createElement('div');
  divider.className = 'settings-divider';
  pop.appendChild(divider);

  pop.appendChild(
    makeButton('About & Licenses', 'btn', () => showCreditsModal(), 'View attributions, licenses, and privacy policy')
  );

  if (adsState.privacyOptionsRequired) {
    pop.appendChild(
      makeButton('Privacy Options', 'btn', () => {
        settingsOpen = false;
        renderApp();
        void showPrivacyOptions().catch(() => {});
      }, 'Manage your privacy and ad consent preferences')
    );
  }

  return pop;
}

function makeRangeSetting(
  label: string,
  valText: string,
  min: number,
  max: number,
  step: number,
  value: number,
  onInput: (val: number) => void
): HTMLElement {
  const block = document.createElement('div');
  block.className = 'setting-block';
  const lbl = document.createElement('div');
  lbl.className = 'setting-label';
  const name = document.createElement('span');
  name.textContent = label;
  const val = document.createElement('span');
  val.textContent = valText;
  lbl.append(name, val);

  const inp = document.createElement('input');
  inp.type = 'range';
  inp.className = 'range-input';
  inp.style.width = '100%';
  inp.min = String(min);
  inp.max = String(max);
  inp.step = String(step);
  inp.value = String(value);
  inp.addEventListener('input', () => {
    const v = Number(inp.value);
    val.textContent =
      step < 1 ? v.toFixed(2) : label === 'Font Size' || label === 'Column Width' ? `${v}px` : String(v);
    onInput(v);
  });
  block.append(lbl, inp);
  return block;
}

/* ---------- Footer ---------- */
function renderFooter(): HTMLElement {
  const footer = document.createElement('footer');
  footer.className = 'footerbar';
  footer.id = 'footerbar';

  if (!currentBook) {
    const left = document.createElement('div');
    left.className = 'footer-status';
    left.textContent = `Progressive diglot reader · Russian (${TOTAL_VOCAB_COUNT.toLocaleString()} entries + phrases) · 100% on-device`;
    const right = document.createElement('div');
    right.className = 'footer-right';
    const hints = document.createElement('div');
    hints.className = 'footer-hints';
    hints.innerHTML = `<span><span class="kbd">S</span> Stress</span><span><span class="kbd">T</span> Translit</span><span><span class="kbd">G</span> Gloss</span><span><span class="kbd">F</span> Fullscreen</span>`;
    const aboutBtn = makeButton('About & Licenses', 'footer-link-btn', () => showCreditsModal());
    right.append(hints, aboutBtn);
    footer.append(left, right);
    return footer;
  }

  const nav = document.createElement('div');
  nav.className = 'footer-nav';
  const prevBtn = makeButton(
    `${ICONS.chevronLeft}<span>${settings.layout === 'page' ? 'Prev' : 'Ch −'}</span>`,
    'btn',
    () => goPage(-1)
  );
  prevBtn.id = 'footer-prev';
  const nextBtn = makeButton(
    `<span>${settings.layout === 'page' ? 'Next' : 'Ch +'}</span>${ICONS.chevronRight}`,
    'btn',
    () => goPage(1)
  );
  nextBtn.id = 'footer-next';
  nav.append(prevBtn, nextBtn);

  const track = document.createElement('div');
  track.className = 'progress-track';
  const fill = document.createElement('div');
  fill.className = 'progress-fill';
  fill.id = 'progress-fill';
  track.appendChild(fill);

  const status = document.createElement('div');
  status.className = 'footer-status';
  status.id = 'footer-status';

  const hints = document.createElement('div');
  hints.className = 'footer-hints';
  hints.innerHTML = `<span><span class="kbd">←</span>/<span class="kbd">→</span> Nav</span><span><span class="kbd">S</span> Stress</span><span><span class="kbd">T</span> Translit</span><span><span class="kbd">G</span> Gloss</span><span><span class="kbd">F</span> Full</span>`;

  footer.append(nav, track, status, hints);
  queueMicrotask(updateFooterOnly);
  return footer;
}

function updateFooterOnly(): void {
  if (!currentBook) return;
  const status = document.getElementById('footer-status');
  const fill = document.getElementById('progress-fill');
  const prevBtn = document.getElementById('footer-prev') as HTMLButtonElement | null;
  const nextBtn = document.getElementById('footer-next') as HTMLButtonElement | null;
  if (!status || !fill) return;

  const chCount = currentBook.chapters.length;
  let pct = 0;
  let text = '';

  if (settings.layout === 'page') {
    const chProgress = (currentPageIndex + 1) / Math.max(1, totalPagesInChapter);
    pct = ((currentChapterIndex + chProgress) / Math.max(1, chCount)) * 100;
    text = `Ch ${currentChapterIndex + 1}/${chCount} · Page ${currentPageIndex + 1}/${totalPagesInChapter}`;
    if (prevBtn) prevBtn.disabled = currentChapterIndex === 0 && currentPageIndex === 0;
    if (nextBtn) {
      nextBtn.disabled =
        currentChapterIndex === chCount - 1 && currentPageIndex >= totalPagesInChapter - 1;
    }
  } else {
    const vp = document.getElementById('reader-viewport');
    const ratio = vp ? vp.scrollTop / Math.max(1, vp.scrollHeight - vp.clientHeight) : 0;
    pct = ((currentChapterIndex + Math.min(1, ratio)) / Math.max(1, chCount)) * 100;
    const ch = currentBook.chapters[currentChapterIndex];
    const minLeft = Math.max(1, Math.round((ch.wordCount * (1 - ratio)) / 220));
    text = `Ch ${currentChapterIndex + 1}/${chCount} · ${Math.round(pct)}% · ~${minLeft} min left`;
    if (prevBtn) prevBtn.disabled = currentChapterIndex === 0;
    if (nextBtn) nextBtn.disabled = currentChapterIndex >= chCount - 1;
  }

  fill.style.width = `${Math.max(2, Math.min(100, pct))}%`;
  status.textContent = text;
}

/* ---------- Toast ---------- */
function renderToast(): void {
  let el = document.getElementById('toast');
  if (!toastText) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.className = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = toastText;
}

function toggleFullscreen(): void {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
}

/* ---------- Main Render ---------- */
function renderApp(): void {
  applyThemeAndTypography();
  hideGloss();
  app.innerHTML = '';
  app.classList.toggle('fullscreen-mode', Boolean(document.fullscreenElement));

  app.appendChild(renderTopbar());
  app.appendChild(renderControlbar());

  const stage = document.createElement('div');
  stage.className = 'stage';

  if (currentBook) stage.appendChild(renderReaderViewport());
  else stage.appendChild(renderWelcome());

  if (activeDrawer !== 'none') {
    const backdrop = document.createElement('div');
    backdrop.className = 'drawer-backdrop';
    backdrop.addEventListener('click', () => {
      activeDrawer = 'none';
      renderApp();
    });
    stage.appendChild(backdrop);

    if (activeDrawer === 'chapters' && currentBook) stage.appendChild(renderChaptersDrawer());
    else if (activeDrawer === 'vocab') stage.appendChild(renderVocabDrawer());
  }

  app.appendChild(stage);

  if (settingsOpen) app.appendChild(renderSettingsPopover());

  app.appendChild(renderFooter());
  renderToast();
}

/* ---------- Global Events ---------- */
document.addEventListener('click', () => {
  if (activeGloss?.pinned) hideGloss();
  if (settingsOpen || samplesMenuOpen) {
    settingsOpen = false;
    samplesMenuOpen = false;
    renderApp();
  }
});

// Detect text selection inside the reader on both desktop (mouseup) and mobile (selectionchange)
document.addEventListener('selectionchange', () => {
  if (selectionDebounceTimer !== null) window.clearTimeout(selectionDebounceTimer);
  selectionDebounceTimer = window.setTimeout(() => {
    selectionDebounceTimer = null;
    handleReaderSelectionChange();
  }, 260);
});

document.addEventListener('mouseup', () => {
  window.setTimeout(() => handleReaderSelectionChange(), 20);
});

document.addEventListener('keydown', (ev) => {
  const tag = (ev.target as HTMLElement | null)?.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    if (ev.key === 'Escape') (ev.target as HTMLElement).blur();
    return;
  }

  if (ev.key === 'Escape') {
    if (isNeuralConfirmModalOpen()) {
      closeNeuralConfirmModal();
      return;
    }
    if (isCreditsModalOpen()) {
      closeCreditsModal();
      return;
    }
    hideGloss();
    hideSelectionCard();
    if (settingsOpen || samplesMenuOpen || activeDrawer !== 'none') {
      settingsOpen = false;
      samplesMenuOpen = false;
      activeDrawer = 'none';
      renderApp();
    }
    return;
  }

  if (ev.key === 's' || ev.key === 'S') {
    settings.showStress = !settings.showStress;
    persistNow();
    renderApp();
    showToast(`Stress marks ${settings.showStress ? 'on' : 'off'}`);
  } else if (ev.key === 't' || ev.key === 'T') {
    const order: TranslitMode[] = ['hover', 'inline', 'off'];
    settings.translitMode = order[(order.indexOf(settings.translitMode) + 1) % order.length];
    persistNow();
    renderApp();
    showToast(`Transliteration: ${settings.translitMode}`);
  } else if (ev.key === 'g' || ev.key === 'G') {
    const order: InlineGlossMode[] = ['off', 'first', 'always'];
    settings.inlineGlossMode = order[(order.indexOf(settings.inlineGlossMode) + 1) % order.length];
    persistNow();
    renderApp();
    showToast(`Inline English gloss: ${settings.inlineGlossMode}`);
  } else if (ev.key === 'f' || ev.key === 'F') {
    toggleFullscreen();
  } else if (ev.key === 'ArrowRight' && currentBook) {
    goPage(1);
  } else if (ev.key === 'ArrowLeft' && currentBook) {
    goPage(-1);
  }
});

document.addEventListener('fullscreenchange', () => {
  renderApp();
  if (settings.layout === 'page' && currentBook) {
    requestAnimationFrame(() => measurePagination(true));
  }
});

let dragDepth = 0;
window.addEventListener('dragenter', (ev) => {
  ev.preventDefault();
  dragDepth++;
  document.querySelector('.dropzone')?.classList.add('dragover');
});
window.addEventListener('dragover', (ev) => ev.preventDefault());
window.addEventListener('dragleave', (ev) => {
  ev.preventDefault();
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) document.querySelector('.dropzone')?.classList.remove('dragover');
});
window.addEventListener('drop', (ev) => {
  ev.preventDefault();
  dragDepth = 0;
  document.querySelector('.dropzone')?.classList.remove('dragover');
  const f = ev.dataTransfer?.files?.[0];
  if (f) void handleFileSelected(f);
});

window.addEventListener('resize', () => {
  hideGloss();
  if (settings.layout === 'page' && currentBook) measurePagination(true);
});

// Save exact scroll/page position immediately on tab hide or refresh
function flushScrollProgress(): void {
  if (!currentBook) return;
  if (settings.layout === 'scroll') {
    const vp = document.getElementById('reader-viewport');
    if (vp) {
      const max = Math.max(1, vp.scrollHeight - vp.clientHeight);
      saveBookProgress(vp.scrollTop / max);
      return;
    }
  }
  saveBookProgress();
}

window.addEventListener('pagehide', flushScrollProgress);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushScrollProgress();
});

onDictionaryLoaded(() => {
  // Capture exact current reading position before re-rendering with the 21K lexicon
  const prevVp = document.getElementById('reader-viewport');
  const prevScrollRatio =
    prevVp && settings.layout === 'scroll'
      ? prevVp.scrollTop / Math.max(1, prevVp.scrollHeight - prevVp.clientHeight)
      : persisted.progressByBook[currentBook?.id ?? '']?.scrollRatio ?? 0;

  recomputePotential();
  recomputeStats();
  renderApp();

  if (currentBook && settings.layout === 'scroll' && prevScrollRatio > 0.005) {
    requestAnimationFrame(() => {
      const vp = document.getElementById('reader-viewport');
      if (vp) {
        vp.scrollTop = prevScrollRatio * Math.max(0, vp.scrollHeight - vp.clientHeight);
      }
    });
  } else if (currentBook && settings.layout === 'page') {
    requestAnimationFrame(() => measurePagination(true));
  }
  showToast(`Loaded full dictionary (${TOTAL_VOCAB_COUNT.toLocaleString()} entries + inflections)`);
});

onNeuralStateChange(() => {
  if (settings.neuralMode && currentBook) updateNeuralBannerOnly();
});

onAdsStateChange((state) => {
  applyAdsLayout(state);
});

registerBackButtonHandler(() => {
  if (isNeuralConfirmModalOpen()) {
    closeNeuralConfirmModal();
    return true;
  }
  if (isCreditsModalOpen()) {
    closeCreditsModal();
    return true;
  }
  if (document.getElementById('selection-card')) {
    hideSelectionCard();
    window.getSelection()?.removeAllRanges();
    return true;
  }
  if (activeGloss || document.getElementById('gloss-card')) {
    hideGloss();
    return true;
  }
  if (settingsOpen) {
    settingsOpen = false;
    renderApp();
    return true;
  }
  if (samplesMenuOpen) {
    samplesMenuOpen = false;
    renderApp();
    return true;
  }
  if (activeDrawer !== 'none') {
    activeDrawer = 'none';
    renderApp();
    return true;
  }
  if (currentBook) {
    returnToLibrary();
    return true;
  }
  return false;
});

async function hydrateFromDevice(): Promise<void> {
  let restoredBackup = false;
  // If localStorage had no saved data (e.g. cleared independently), recover from IndexedDB backup
  if (
    customEntries.length === 0 &&
    excludedRanks.size === 0 &&
    includedRanks.size === 0 &&
    !persisted.lastOpenedBookId &&
    Object.keys(persisted.progressByBook).length === 0
  ) {
    const backup = await loadIdbStateBackup();
    if (backup) {
      restoredBackup = true;
      settings = { ...backup.settings };
      excludedRanks.clear();
      for (const r of backup.excludedRanks) excludedRanks.add(r);
      includedRanks.clear();
      for (const r of backup.includedRanks) includedRanks.add(r);
      customEntries = [...backup.customEntries];
      persisted.progressByBook = { ...backup.progressByBook };
      persisted.lastOpenedBookId = backup.lastOpenedBookId;
      savePersistedState({
        settings,
        excludedRanks: Array.from(excludedRanks),
        includedRanks: Array.from(includedRanks),
        customEntries,
        progressByBook: persisted.progressByBook,
        lastOpenedBookId: persisted.lastOpenedBookId,
      });
    }
  }

  savedLibrary = await listLibraryBooks();

  // Resume the exact book, chapter, and position that was open before refresh
  if (persisted.lastOpenedBookId && !currentBook) {
    const savedBook = await loadBookFromLibrary(persisted.lastOpenedBookId);
    if (savedBook) {
      openBook(savedBook, true, { persistToLibrary: false, silent: true });
      return;
    }
    persisted.lastOpenedBookId = null;
    persistNow();
  }

  if (!currentBook && (restoredBackup || savedLibrary.length > 0)) {
    recomputePotential();
    recomputeStats();
    renderApp();
  }
}

// Initial instant paint with Core 1,000, then restore saved books/state and load full 21K lexicon
applyAdsLayout(getAdsState());
updateActiveRankCutoff();
renderApp();
void hydrateFromDevice().then(() => {
  syncAdBannerVisibility();
});
void loadFullDictionary();
void initAdsAndConsent()
  .then((state) => {
    applyAdsLayout(state);
    syncAdBannerVisibility();
  })
  .catch(() => {});
