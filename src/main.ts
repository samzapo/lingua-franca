import './styles.css';
import { parseBookFile } from './mobi/parser';
import type { BookBlock, ParsedBook } from './mobi/types';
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
import {
  closeFeedbackModal,
  installErrorCapture,
  isFeedbackModalOpen,
  openFeedbackModal,
} from './ui/feedback';
import {
  applyFlashcardLevelUp,
  buildFlashcardDeck,
  closeFlashcardsModal,
  isFlashcardsModalOpen,
  openFlashcardsModal,
  type FlashcardItem,
} from './ui/flashcards';
import { ICONS } from './ui/icons';
import {
  PAGE_GESTURE_IGNORE_SELECTOR,
  classifySwipeGesture,
  classifyTapZone,
} from './ui/pageGestures';
import { extractOriginalFromSelection, type ExtractedSelection } from './ui/selection';
import { canSpeak, speakText } from './ui/speech';
import {
  ACTIVE_DICT,
  ACTIVE_LANG,
  ENGLISH_TO_ENTRY,
  POS_LABELS,
  TOTAL_VOCAB_COUNT,
  clearActiveDictionary,
  installLanguagePackRows,
  isPackLoaded,
  onDictionaryLoaded,
} from './vocab/dictionary';
import {
  LANGUAGE_PACKS,
  getLanguageMeta,
  type LanguagePackMeta,
} from './vocab/languages';
import {
  cancelNeuralTranslation,
  getCachedTranslation,
  getNeuralState,
  onNeuralStateChange,
  preloadNeuralModel,
  setActiveNeuralModel,
  startChapterNeuralTranslation,
  translateSnippetNeural,
} from './vocab/neural';
import {
  downloadAndInstallPack,
  listInstalledPacks,
  loadPackFromCache,
  removeInstalledPack,
  type InstalledPackInfo,
} from './vocab/packs';
import type {
  BookVocabStats,
  LanguageId,
  PartOfSpeech,
  WeaveOptions,
  WeaveToken,
} from './vocab/types';
import {
  hasMissingActiveCustom,
  hasUnmatchedTarget,
  reverseWeaveNeuralText,
  type ReverseToken,
} from './vocab/reverseDiglot';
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
  isReverse?: boolean;
  isFallbackEn?: boolean;
  fallbackReason?: 'above-level' | 'skipped';
  customEn?: string;
  grammarNote?: string;
  glossText: string;
  targetDisplay: string;
  translitDisplay: string;
  posLabel: string;
  pinned: boolean;
}

const DEFAULT_PREVIEW_TEXT =
  "Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do: once or twice she had peeped into the book her sister was reading.";

const FONT_CSS_MAP: Record<FontFamily, string> = {
  serif: 'var(--font-serif)',
  book: 'var(--font-book)',
  sans: 'var(--font-sans)',
};

const persisted: PersistedState = loadPersistedState();
let settings: AppSettings = { ...persisted.settings };
const excludedRanks = new Set<number>(
  settings.activeLanguage ? persisted.excludedRanksByLang[settings.activeLanguage] ?? [] : []
);
const includedRanks = new Set<number>(
  settings.activeLanguage ? persisted.includedRanksByLang[settings.activeLanguage] ?? [] : []
);
const tempFlashcardRanks = new Set<number>(
  settings.activeLanguage ? persisted.tempFlashcardRanksByLang[settings.activeLanguage] ?? [] : []
);
let customEntries: CustomDictEntry[] = settings.activeLanguage
  ? [...(persisted.customEntriesByLang[settings.activeLanguage] ?? [])]
  : [];

let installedPacks: InstalledPackInfo[] = [];
const packDownloadState = new Map<
  LanguageId,
  { downloading: boolean; progress: number; phase: string; error: string }
>();

function getActiveMeta(): LanguagePackMeta | null {
  return settings.activeLanguage ? getLanguageMeta(settings.activeLanguage) : null;
}

function isNeuralActive(): boolean {
  return Boolean(settings.neuralMode && settings.activeLanguage && isPackLoaded && getActiveMeta());
}

function getPreviewText(): string {
  return getActiveMeta()?.previewText ?? DEFAULT_PREVIEW_TEXT;
}

function isPackInstalledLocal(lang: LanguageId): boolean {
  return installedPacks.some((p) => p.lang === lang);
}

function loadPerLangUserSets(lang: LanguageId | null): void {
  excludedRanks.clear();
  includedRanks.clear();
  tempFlashcardRanks.clear();
  customEntries = [];
  if (!lang) return;
  for (const r of persisted.excludedRanksByLang[lang] ?? []) excludedRanks.add(r);
  for (const r of persisted.includedRanksByLang[lang] ?? []) includedRanks.add(r);
  for (const r of persisted.tempFlashcardRanksByLang[lang] ?? []) tempFlashcardRanks.add(r);
  customEntries = [...(persisted.customEntriesByLang[lang] ?? [])];
}

function savePerLangUserSets(lang: LanguageId | null): void {
  if (!lang) return;
  persisted.excludedRanksByLang[lang] = Array.from(excludedRanks);
  persisted.includedRanksByLang[lang] = Array.from(includedRanks);
  persisted.tempFlashcardRanksByLang[lang] = Array.from(tempFlashcardRanks);
  persisted.customEntriesByLang[lang] = [...customEntries];
}

async function activateInstalledLanguage(lang: LanguageId, opts: { silent?: boolean } = {}): Promise<boolean> {
  const cached = await loadPackFromCache(lang);
  if (!cached) return false;
  if (settings.activeLanguage && settings.activeLanguage !== lang) {
    savePerLangUserSets(settings.activeLanguage);
  }
  settings.activeLanguage = lang;
  const meta = getLanguageMeta(lang);
  if (!meta.hasStress) settings.showStress = false;
  if (!meta.hasTranslit) settings.translitMode = 'off';
  cancelNeuralTranslation();
  neuralTranslating = false;
  setActiveNeuralModel(meta.neuralModel);
  loadPerLangUserSets(lang);
  persistNow();
  installLanguagePackRows(lang, cached.rows);
  if (!opts.silent) {
    showToast(`Switched to ${meta.name} (${cached.rows.length.toLocaleString()} entries)`);
  }
  return true;
}

async function handleDownloadPack(lang: LanguageId): Promise<void> {
  const cur = packDownloadState.get(lang);
  if (cur?.downloading) return;
  packDownloadState.set(lang, {
    downloading: true,
    progress: 0,
    phase: 'Downloading dictionary…',
    error: '',
  });
  renderApp();
  const meta = getLanguageMeta(lang);

  const updatePackDomProgress = (pct: number, phaseText: string): void => {
    const bar = document.getElementById(`pack-progress-${lang}`);
    const lbl = document.getElementById(`pack-progress-lbl-${lang}`);
    const ph = document.getElementById(`pack-phase-${lang}`);
    if (bar) bar.style.width = `${pct}%`;
    if (lbl) lbl.textContent = `${pct}%`;
    if (ph) ph.textContent = phaseText;
  };

  try {
    // 1. Dictionary download (0% -> 10%)
    const pack = await downloadAndInstallPack(lang, (pct) => {
      const overall = Math.min(10, Math.round(pct * 0.1));
      const phase = `Downloading dictionary… ${pct}%`;
      packDownloadState.set(lang, { downloading: true, progress: overall, phase, error: '' });
      updatePackDomProgress(overall, phase);
    });
    installedPacks = await listInstalledPacks();

    if (settings.activeLanguage && settings.activeLanguage !== lang) {
      savePerLangUserSets(settings.activeLanguage);
    }
    settings.activeLanguage = lang;
    settings.showStress = meta.hasStress;
    settings.translitMode = meta.hasTranslit ? 'hover' : 'off';
    settings.neuralMode = true; // Reverse Diglot is standard once pack is installed
    cancelNeuralTranslation();
    neuralTranslating = false;
    setActiveNeuralModel(meta.neuralModel);
    loadPerLangUserSets(lang);
    persistNow();
    installLanguagePackRows(lang, pack.rows);

    // 2. Preload the bundled on-device translation model (10% -> 100%)
    const phaseInit = 'Downloading translation model…';
    packDownloadState.set(lang, { downloading: true, progress: 10, phase: phaseInit, error: '' });
    renderApp();

    const unsub = onNeuralStateChange(() => {
      const ns = getNeuralState();
      if (ns.model !== meta.neuralModel) return;
      if (ns.status === 'compiling') {
        const phase = 'Preparing offline model…';
        packDownloadState.set(lang, { downloading: true, progress: 99, phase, error: '' });
        updatePackDomProgress(99, phase);
      } else if (ns.status === 'loading') {
        const overall = 10 + Math.round(Math.max(0, Math.min(100, ns.progress)) * 0.89);
        const phase = `Downloading offline model… ${ns.progress}%`;
        packDownloadState.set(lang, { downloading: true, progress: overall, phase, error: '' });
        updatePackDomProgress(overall, phase);
      }
    });

    try {
      await preloadNeuralModel(meta.neuralModel);
      showToast(`${meta.name} ready offline (dictionary + translation model)`);
    } catch {
      showToast(`${meta.name} dictionary ready — model will finish downloading when online`);
    } finally {
      unsub();
      packDownloadState.delete(lang);
      renderApp();
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Download failed.';
    packDownloadState.set(lang, { downloading: false, progress: 0, phase: '', error: msg });
    renderApp();
    showToast(`${meta.name} download failed`);
  }
}

async function handleRemovePack(lang: LanguageId): Promise<void> {
  await removeInstalledPack(lang);
  installedPacks = await listInstalledPacks();
  const meta = getLanguageMeta(lang);
  if (settings.activeLanguage === lang) {
    savePerLangUserSets(lang);
    settings.activeLanguage = null;
    settings.neuralMode = false;
    cancelNeuralTranslation();
    neuralTranslating = false;
    setActiveNeuralModel('');
    loadPerLangUserSets(null);
    persistNow();
    clearActiveDictionary();
  } else {
    renderApp();
  }
  showToast(`Removed ${meta.name} pack from device`);
}

let currentBook: ParsedBook | null = null;
let currentChapterIndex = 0;
let currentPageIndex = 0;
let totalPagesInChapter = 1;
let savedLibrary: LibraryBookSummary[] = [];
let lastSwipeAt = 0;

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

function getBottomChromeInsetPx(): number {
  return readBottomSafeAreaInsetPx();
}

declare const __APP_VERSION__: string;
declare const __APP_BUILD_ID__: string;

function showCreditsModal(): void {
  const shouldCloseMenus = settingsOpen || samplesMenuOpen;
  settingsOpen = false;
  samplesMenuOpen = false;
  if (shouldCloseMenus) renderApp();
  openCreditsModal({
    onOpenFeedback: () => showFeedbackModal('bug'),
  });
}

function showFeedbackModal(defaultKind: 'bug' | 'feature' = 'bug'): void {
  const shouldCloseMenus = settingsOpen || samplesMenuOpen;
  settingsOpen = false;
  samplesMenuOpen = false;
  if (shouldCloseMenus) renderApp();
  openFeedbackModal({
    defaultKind,
    getContext: () => ({
      appVersion: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.3.2',
      buildId: typeof __APP_BUILD_ID__ === 'string' ? __APP_BUILD_ID__ : 'dev',
      platform: isAndroidNative() ? 'android-capacitor' : 'web',
      activeLanguage: settings.activeLanguage,
      installedLanguages: installedPacks.map((p) => p.lang),
      bookLoaded: Boolean(currentBook),
      bookFormat: currentBook?.metadata.format,
      chapterIndex: currentChapterIndex,
      chapterCount: currentBook?.chapters.length,
      bookPercent: settings.bookPercent,
      neuralMode: settings.neuralMode,
      layout: settings.layout,
      theme: settings.theme,
    }),
  });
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
  void listLibraryBooks().then((list) => {
    savedLibrary = list;
    if (!currentBook) renderApp();
  });
}

function persistNow(): void {
  persisted.settings = { ...settings };
  savePerLangUserSets(settings.activeLanguage);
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
  if (!isPackLoaded || TOTAL_VOCAB_COUNT === 0) {
    return 'No language pack';
  }
  if (isNeuralActive() && settings.bookPercent >= 100) {
    return '100% · Reverse';
  }
  if (settings.bookPercent >= 100) {
    return `100% · all ${(TOTAL_VOCAB_COUNT / 1000).toFixed(1)}K`;
  }
  if (settings.bookPercent <= 0) {
    return '0% · English';
  }
  if (isNeuralActive()) {
    return `${settings.bookPercent}% · Reverse`;
  }
  const rankLabel =
    activeRankCutoff >= 1000
      ? `${(activeRankCutoff / 1000).toFixed(activeRankCutoff >= 10000 ? 0 : 1)}K`
      : String(activeRankCutoff);
  return `${settings.bookPercent}% · top ${rankLabel}`;
}

function getWeaveOptions(): WeaveOptions {
  return {
    lang: settings.activeLanguage ?? undefined,
    wordLimit: isPackLoaded ? activeRankCutoff : 0,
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
    lang: settings.activeLanguage ?? undefined,
    wordLimit: isPackLoaded ? TOTAL_VOCAB_COUNT : 0,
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

function shouldShowNeuralBanner(): boolean {
  if (!isNeuralActive()) return false;
  const nState = getNeuralState();
  return (
    nState.status === 'loading' ||
    nState.status === 'compiling' ||
    nState.status === 'error' ||
    neuralTranslating
  );
}

function getNeuralBannerText(): string {
  const nState = getNeuralState();
  const langName = getActiveMeta()?.name ?? 'target';
  if (nState.status === 'loading') {
    const detail = nState.detail ? ` (${nState.detail})` : '';
    return `Downloading ${langName} offline model… ${nState.progress}%${detail}`;
  }
  if (nState.status === 'compiling') {
    return `Preparing offline model… (first run takes ~5–20s)`;
  }
  if (nState.status === 'error') {
    return `Offline model unavailable (${nState.error}) — using instant Diglot dictionary.`;
  }
  if (neuralTranslating) {
    return `Translating page… ${neuralChapterDone}/${neuralChapterTotal}`;
  }
  return '';
}

function updateNeuralBannerOnly(): void {
  const banner = document.getElementById('neural-status-banner');
  const show = shouldShowNeuralBanner();
  if (!banner) {
    // Dynamically show banner if work starts after chapter rendered cleanly
    if (show && currentBook) {
      const inner = document.getElementById('paper-inner') || document.getElementById('paginated-columns');
      const metaEl = inner?.querySelector('.chapter-meta');
      if (inner && metaEl) {
        const b = buildNeuralStatusBanner();
        metaEl.insertAdjacentElement('afterend', b);
      }
    }
    return;
  }
  if (!show) {
    banner.remove();
    return;
  }
  const msgEl = document.getElementById('neural-banner-msg');
  if (msgEl) msgEl.textContent = getNeuralBannerText();
  const retryBtn = banner.querySelector<HTMLButtonElement>('[data-role="neural-retry"]');
  if (retryBtn) {
    retryBtn.style.display = getNeuralState().status === 'error' ? '' : 'none';
  }
}

function buildNeuralStatusBanner(): HTMLElement {
  const banner = document.createElement('div');
  banner.id = 'neural-status-banner';
  banner.className = 'neural-banner';
  const msg = document.createElement('span');
  msg.id = 'neural-banner-msg';
  msg.textContent = getNeuralBannerText();
  const retryBtn = makeButton('Retry', 'neural-banner-btn', () => {
    triggerNeuralVisiblePage();
  });
  retryBtn.dataset.role = 'neural-retry';
  retryBtn.style.display = getNeuralState().status === 'error' ? '' : 'none';
  banner.append(msg, retryBtn);
  return banner;
}

function bindGlossHoverAndClick(span: HTMLElement, showThisGloss: (pinned: boolean) => void): void {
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
    if (Date.now() - lastSwipeAt < 450) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    ev.stopPropagation();
    if (activeGloss && activeGloss.el === span && activeGloss.pinned) {
      hideGloss();
      return;
    }
    showThisGloss(true);
  });
}

function buildReverseKeptSpan(
  tok: Extract<ReverseToken, { kind: 'kept' }>,
  seenInChapter: Set<number>
): HTMLElement {
  const meta = getActiveMeta();
  const useStress = Boolean(meta?.hasStress && settings.showStress);
  const useTranslit = Boolean(meta?.hasTranslit && settings.translitMode === 'inline');

  const span = document.createElement('span');
  span.className = tok.isCustom ? 'ru-word custom-word' : 'ru-word';

  const targetText = useStress ? tok.targetStressDisplay : tok.targetDisplay;
  const translitText = meta?.hasTranslit
    ? useStress
      ? tok.translitDisplay
      : tok.translitPlainDisplay
    : '';

  span.dataset.ru = targetText;
  span.dataset.translit = translitText;
  span.dataset.orig = tok.englishGloss;

  if (useTranslit && translitText) {
    const ruby = document.createElement('ruby');
    ruby.className = 'ru-ruby';
    ruby.appendChild(document.createTextNode(targetText));
    const rt = document.createElement('rt');
    rt.textContent = translitText;
    ruby.appendChild(rt);
    span.appendChild(ruby);
  } else {
    span.textContent = targetText;
  }

  const isFirst = !seenInChapter.has(tok.entry.rank);
  seenInChapter.add(tok.entry.rank);

  if (settings.inlineGlossMode === 'always' || (settings.inlineGlossMode === 'first' && isFirst)) {
    const g = document.createElement('span');
    g.className = 'inline-gloss';
    g.textContent = `(${tok.englishGloss})`;
    span.appendChild(g);
  }

  bindGlossHoverAndClick(span, (pinned) => {
    openGloss(
      {
        el: span,
        rank: tok.entry.rank,
        original: tok.englishGloss,
        matchedBase: tok.entry.target,
        inflected: tok.inflected,
        isPhrase: false,
        isCustom: tok.isCustom,
        isReverse: true,
        customEn: tok.customEn,
        grammarNote: tok.grammarNote,
        glossText: tok.entry.gloss,
        targetDisplay: targetText,
        translitDisplay: translitText,
        posLabel: tok.isCustom ? 'Custom' : POS_LABELS[tok.entry.pos],
        pinned,
      },
      tok.entry.target
    );
  });

  return span;
}

function buildReverseFallbackSpan(
  tok: Extract<ReverseToken, { kind: 'fallback-en' }>
): HTMLElement {
  const meta = getActiveMeta();
  const useStress = Boolean(meta?.hasStress && settings.showStress);

  const span = document.createElement('span');
  span.className = 'fallback-en-word';

  const targetText = useStress ? tok.targetStressDisplay : tok.targetDisplay;
  const translitText = meta?.hasTranslit
    ? useStress
      ? tok.translitDisplay
      : tok.translitPlainDisplay
    : '';

  span.dataset.en = tok.englishDisplay;
  span.dataset.ru = targetText;
  span.dataset.translit = translitText;
  span.dataset.orig = tok.englishDisplay;
  span.textContent = tok.englishDisplay;

  bindGlossHoverAndClick(span, (pinned) => {
    openGloss(
      {
        el: span,
        rank: tok.entry.rank,
        original: tok.englishDisplay,
        matchedBase: tok.entry.target,
        inflected: tok.inflected,
        isPhrase: false,
        isCustom: Boolean(tok.isCustom),
        customEn: tok.customEn,
        isReverse: true,
        isFallbackEn: true,
        fallbackReason: tok.reason,
        grammarNote: tok.reason === 'skipped' ? 'Blacklisted' : 'Above level',
        glossText: tok.englishGloss,
        targetDisplay: targetText,
        translitDisplay: translitText,
        posLabel: tok.isCustom ? 'Custom' : POS_LABELS[tok.entry.pos],
        pinned,
      },
      tok.entry.target
    );
  });

  return span;
}

function populateNeuralBlockContent(
  el: HTMLElement,
  source: string,
  translated: string,
  seenInChapter: Set<number>,
  showingOrig: boolean,
  forceReverseView = false
): void {
  const meta = getActiveMeta();
  const code = meta?.shortCode ?? 'L2';
  el.innerHTML = '';
  el.classList.add('neural-block');
  el.classList.toggle('showing-orig', showingOrig);
  el.title = showingOrig ? 'Click to return to translation' : '';

  const peekBtn = document.createElement('button');
  peekBtn.type = 'button';
  peekBtn.className = showingOrig ? 'para-peek-btn active' : 'para-peek-btn';

  if (showingOrig) {
    el.appendChild(document.createTextNode(source));
    peekBtn.textContent = code;
    peekBtn.title = `Show ${meta?.name ?? 'translated'} paragraph`;
    peekBtn.setAttribute('aria-label', `Show ${meta?.name ?? 'translated'} paragraph`);
    peekBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      hideGloss();
      populateNeuralBlockContent(
        el,
        el.dataset.neuralSrc || source,
        el.dataset.neuralRu || translated,
        new Set(),
        false,
        true
      );
    });
    el.appendChild(peekBtn);
    return;
  }

  const opts = getWeaveOptions();
  const tokens = reverseWeaveNeuralText(translated, source, opts);
  const needsEnglishBase =
    !forceReverseView &&
    settings.bookPercent < 100 &&
    (hasUnmatchedTarget(tokens) || hasMissingActiveCustom(tokens, source, customEntries));

  if (needsEnglishBase) {
    // Keep unhighlighted words strictly in English and ensure every custom dictionary entry appears highlighted in target language
    const tempBlock: BookBlock = {
      kind: 'paragraph',
      text: source,
      runs: [{ text: source, style: 'normal' }],
    };
    appendWeavedRuns(el, tempBlock, opts, seenInChapter);
    peekBtn.textContent = code;
    peekBtn.title = `Peek full ${meta?.name ?? 'translated'} sentence`;
    peekBtn.setAttribute('aria-label', `Peek full ${meta?.name ?? 'translated'} sentence`);
    peekBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      hideGloss();
      populateNeuralBlockContent(
        el,
        el.dataset.neuralSrc || source,
        el.dataset.neuralRu || translated,
        new Set(),
        false,
        true
      );
    });
    el.appendChild(peekBtn);
    return;
  }

  for (const tok of tokens) {
    if (tok.kind === 'text' || tok.kind === 'unmatched') {
      el.appendChild(document.createTextNode(tok.value));
    } else if (tok.kind === 'kept') {
      el.appendChild(buildReverseKeptSpan(tok, seenInChapter));
    } else {
      el.appendChild(buildReverseFallbackSpan(tok));
    }
  }
  peekBtn.textContent = 'EN';
  peekBtn.title = 'Show original English paragraph';
  peekBtn.setAttribute('aria-label', 'Show original English paragraph');
  peekBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    hideGloss();
    populateNeuralBlockContent(
      el,
      el.dataset.neuralSrc || source,
      el.dataset.neuralRu || translated,
      new Set(),
      true,
      false
    );
  });

  el.appendChild(peekBtn);
}

function renderNeuralBlock(
  el: HTMLElement,
  source: string,
  translated: string,
  seenInChapter: Set<number>
): void {
  el.dataset.neuralSrc = source;
  el.dataset.neuralRu = translated;
  populateNeuralBlockContent(el, source, translated, seenInChapter, settings.bookPercent <= 0);

  if (el.dataset.neuralBound !== '1') {
    el.dataset.neuralBound = '1';
    el.addEventListener('click', () => {
      if (!el.classList.contains('showing-orig')) return;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed) return;
      hideGloss();
      populateNeuralBlockContent(
        el,
        el.dataset.neuralSrc || source,
        el.dataset.neuralRu || translated,
        new Set(),
        false
      );
    });
  }
}

function patchNeuralBlockInPlace(idx: number, source: string, translated: string): void {
  const el = document.querySelector<HTMLElement>(`[data-neural-idx="${idx}"]`);
  if (!el) return;
  renderNeuralBlock(el, source, translated, new Set());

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
  if (!getActiveMeta() || !isPackLoaded) {
    settings.neuralMode = false;
    cancelNeuralTranslation();
    neuralTranslating = false;
    setActiveNeuralModel('');
    return;
  }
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
  if (!isNeuralActive() || !currentBook) return;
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

  if (isNeuralActive()) {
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
        target.appendChild(buildTargetSpan(tok, seenInChapter));
      }
    }
  }
}

function buildTargetSpan(
  tok: Extract<WeaveToken, { kind: 'target' }>,
  seenInChapter: Set<number>
): HTMLElement {
  const meta = getActiveMeta();
  const useStress = Boolean(meta?.hasStress && settings.showStress);
  const useTranslit = Boolean(meta?.hasTranslit && settings.translitMode === 'inline');

  const span = document.createElement('span');
  span.className = tok.isCustom ? 'ru-word custom-word' : 'ru-word';

  const targetText = useStress ? tok.targetStressDisplay : tok.targetDisplay;
  const translitText = meta?.hasTranslit
    ? useStress
      ? tok.translitDisplay
      : tok.translitPlainDisplay
    : '';

  span.dataset.ru = targetText;
  span.dataset.translit = translitText;
  span.dataset.orig = tok.original;

  if (useTranslit && translitText) {
    const ruby = document.createElement('ruby');
    ruby.className = 'ru-ruby';
    ruby.appendChild(document.createTextNode(targetText));
    const rt = document.createElement('rt');
    rt.textContent = translitText;
    ruby.appendChild(rt);
    span.appendChild(ruby);
  } else {
    span.textContent = targetText;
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
        targetDisplay: useStress ? tok.targetStressDisplay : tok.targetDisplay,
        translitDisplay: meta?.hasTranslit
          ? useStress
            ? tok.translitDisplay
            : tok.translitPlainDisplay
          : '',
        posLabel: tok.isCustom ? 'Custom' : tok.isPhrase ? 'Phrase' : POS_LABELS[tok.entry.pos],
        pinned,
      },
      tok.entry.target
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
    if (Date.now() - lastSwipeAt < 450) return;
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

function openGloss(info: ActiveGloss, lemmaWord: string): void {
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
  ruEl.textContent = info.targetDisplay;
  left.appendChild(ruEl);
  if (info.translitDisplay) {
    const trEl = document.createElement('div');
    trEl.className = 'gloss-translit';
    trEl.textContent = info.translitDisplay;
    left.appendChild(trEl);
  }

  const rankEl = document.createElement('div');
  rankEl.className = 'gloss-rank';
  rankEl.textContent = info.isCustom ? 'Custom' : info.rank > 0 ? `#${info.rank}` : 'Matched';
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
  if (info.isFallbackEn) {
    origEl.textContent =
      info.fallbackReason === 'skipped'
        ? 'In your Blacklist (shown in English)'
        : 'Shown in English (above slider level)';
  } else if (info.isReverse) {
    const plainDisp = info.targetDisplay.replace(/\u0301/g, '').toLowerCase();
    if (info.inflected && info.matchedBase && plainDisp !== info.matchedBase.toLowerCase()) {
      origEl.textContent = `Context: “${info.original}” · base “${info.matchedBase}”`;
    } else {
      origEl.textContent = `Context: “${info.original}”`;
    }
  } else if (info.inflected && info.matchedBase && info.original.toLowerCase() !== info.matchedBase) {
    origEl.textContent = `In text: “${info.original}” → “${info.matchedBase}”`;
  } else {
    origEl.textContent = `In text: “${info.original}”`;
  }

  const actions = document.createElement('div');
  actions.className = 'gloss-actions';

  const activeMeta = getActiveMeta();
  if (canSpeak() && activeMeta) {
    const displayed = info.targetDisplay;
    const isAllCaps =
      displayed.length > 1 &&
      displayed === displayed.toUpperCase() &&
      displayed !== displayed.toLowerCase();
    const spokenText = isAllCaps ? displayed.toLowerCase() : displayed;
    actions.appendChild(
      makeButton(
        `${ICONS.volume}<span>Listen</span>`,
        'gloss-action-btn',
        () => speakText(spokenText, activeMeta.ttsLang),
        `Pronounce in ${activeMeta.name}`
      )
    );
  }

  if (info.isFallbackEn) {
    const isPeekedTarget = info.el.classList.contains('peeked-target');
    actions.appendChild(
      makeButton(
        `${isPeekedTarget ? ICONS.eyeOff : ICONS.eye}<span>${isPeekedTarget ? 'Show EN' : `Show ${activeMeta?.shortCode ?? 'L2'}`}</span>`,
        'gloss-action-btn',
        () => {
          toggleFallbackPeekElement(info.el);
          hideGloss();
        },
        `Flip this occurrence between English and ${activeMeta?.name ?? 'target language'}`
      )
    );
  } else {
    const isPeeked = info.el.classList.contains('peeked');
    actions.appendChild(
      makeButton(
        `${isPeeked ? ICONS.eyeOff : ICONS.eye}<span>${isPeeked ? `Show ${activeMeta?.shortCode ?? 'L2'}` : 'Peek EN'}</span>`,
        'gloss-action-btn',
        () => {
          togglePeekElement(info.el, info.original);
          hideGloss();
        },
        `Flip this occurrence between ${activeMeta?.name ?? 'target language'} and English`
      )
    );
  }

  if (info.isCustom && info.isFallbackEn) {
    const targetKey = info.customEn ?? info.original;
    actions.appendChild(
      makeButton(
        `${ICONS.check}<span>Restore</span>`,
        'gloss-action-btn',
        () => {
          customEntries = customEntries.map((ce) =>
            ce.en.toLowerCase() === targetKey.toLowerCase()
              ? { ...ce, blacklisted: false }
              : ce
          );
          persistNow();
          recomputePotential();
          recomputeStats();
          hideGloss();
          renderApp();
          showToast(`Restored “${targetKey}” from Blacklist`);
        },
        `Restore “${targetKey}” back to ${activeMeta?.name ?? 'target language'}`
      )
    );
  } else if (info.isCustom) {
    const blKey = info.customEn ?? info.matchedBase;
    actions.appendChild(
      makeButton(
        `${ICONS.ban}<span>Blacklist</span>`,
        'gloss-action-btn',
        () => {
          customEntries = customEntries.map((ce) =>
            ce.en.toLowerCase() === blKey.toLowerCase()
              ? { ...ce, blacklisted: true }
              : ce
          );
          persistNow();
          recomputePotential();
          recomputeStats();
          hideGloss();
          renderApp();
          showToast(`Blacklisted “${blKey}” — kept in English`);
        },
        'Move to Blacklist and keep in English (also added to Flashcards)'
      )
    );
  } else if (info.isFallbackEn) {
    const isBl = info.fallbackReason === 'skipped';
    actions.appendChild(
      makeButton(
        `${ICONS.check}<span>${isBl ? 'Restore' : 'Learn'}</span>`,
        'gloss-action-btn',
        () => {
          if (info.rank > 0) {
            excludedRanks.delete(info.rank);
            includedRanks.add(info.rank);
            persistNow();
            recomputeStats();
            hideGloss();
            renderApp();
            showToast(
              isBl
                ? `Restored “${lemmaWord}” from Blacklist`
                : `Pinned “${lemmaWord}” — kept in ${activeMeta?.name ?? 'target language'}`
            );
          } else {
            addOrUpdateCustomEntry(info.original, info.targetDisplay, { blacklisted: false });
            hideGloss();
            showToast(`Added “${info.original}” → “${info.targetDisplay}” to Custom Dictionary`);
          }
        },
        `Keep this word in ${activeMeta?.name ?? 'target language'} across the whole book`
      )
    );
  } else if (!info.isPhrase) {
    actions.appendChild(
      makeButton(
        `${ICONS.ban}<span>Blacklist</span>`,
        'gloss-action-btn',
        () => {
          excludedRanks.add(info.rank);
          includedRanks.delete(info.rank);
          persistNow();
          recomputeStats();
          hideGloss();
          renderApp();
          showToast(`Blacklisted “${lemmaWord}” — kept in English`);
        },
        'Haven’t learned yet — move to Blacklist & keep in English'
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
  const meta = getActiveMeta();
  if (!meta || !isPackLoaded) return '';
  const toks = weaveText(
    englishText,
    {
      lang: meta.id,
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
  const draft = toks.map((t) => (t.kind === 'target' ? t.targetStressDisplay : t.value)).join('').trim();
  if (meta.script === 'cyrillic') {
    return /[А-Яа-яЁё]/.test(draft) ? draft : '';
  }
  return draft && draft.toLowerCase() !== englishText.trim().toLowerCase() ? draft : '';
}

function addOrUpdateCustomEntry(
  enPhrase: string,
  targetStress: string,
  opts: { blacklisted?: boolean } = {}
): void {
  const cleanEn = enPhrase.trim().replace(/\s+/g, ' ').toLowerCase();
  const cleanTarget = targetStress.trim().replace(/\s+/g, ' ');
  if (!cleanEn || !cleanTarget) return;

  const existingIdx = customEntries.findIndex((c) => c.en.toLowerCase() === cleanEn);
  const newEntry: CustomDictEntry = {
    id: `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    en: cleanEn,
    targetStress: cleanTarget,
    gloss: cleanEn,
    blacklisted: Boolean(opts.blacklisted),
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
      const dictTag = `${(TOTAL_VOCAB_COUNT / 1000).toFixed(1)}K dict`;
      cb.innerHTML = `<span class="dict-status-dot"></span>${bookStats.coveragePct.toFixed(1)}% woven · ${dictTag}`;
    }
    if (settings.layout === 'page') {
      requestAnimationFrame(() => measurePagination(true));
    }
  } else {
    updateWelcomePreviewOnly();
  }
  showToast(
    opts.blacklisted
      ? `Blacklisted “${cleanEn}” — kept in English`
      : `Saved “${cleanEn}” → “${cleanTarget}”`
  );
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
    note.textContent = 'Recovered original English from woven text.';
    card.appendChild(note);
  }

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'selection-input';
  const activeMetaSel = getActiveMeta();
  input.placeholder = `${activeMetaSel?.name ?? 'Target'} translation…`;
  const localDraft = getLocalTranslationDraft(selInfo.originalText);
  const existingCustom = customEntries.find(
    (c) => c.en.toLowerCase() === selInfo.originalText.toLowerCase()
  );
  const matchingDictEntry = ENGLISH_TO_ENTRY.get(selInfo.originalText.trim().toLowerCase());
  input.value = existingCustom?.targetStress || localDraft;

  const statusLine = document.createElement('div');
  statusLine.className = 'selection-status';
  if (existingCustom?.blacklisted) {
    statusLine.textContent = 'Currently blacklisted — save to restore into target language.';
  } else if (existingCustom) {
    statusLine.textContent = 'Already in your custom dictionary — edit to update or blacklist.';
  } else if (localDraft) {
    statusLine.textContent = 'Instant draft — refining with offline model…';
  } else if (activeMetaSel && isPackLoaded) {
    statusLine.textContent =
      getNeuralState().status === 'ready'
        ? 'Translating…'
        : `Loading ${activeMetaSel.name} offline model…`;
  } else {
    statusLine.textContent = 'Download a language pack to translate.';
  }

  const actions = document.createElement('div');
  actions.className = 'selection-actions';

  const addBtn = makeButton(
    existingCustom && !existingCustom.blacklisted ? 'Update Dict' : '+ Add to Dictionary',
    'selection-add-btn',
    () => {
      const val = input.value.trim();
      if (!val) return;
      addOrUpdateCustomEntry(selInfo.originalText, val, { blacklisted: false });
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
      addOrUpdateCustomEntry(selInfo.originalText, input.value.trim(), { blacklisted: false });
      hideSelectionCard();
      window.getSelection()?.removeAllRanges();
    } else if (ev.key === 'Escape') {
      hideSelectionCard();
    }
  });

  actions.append(addBtn);

  if (activeMetaSel && isPackLoaded) {
    const canBlacklist = Boolean(
      selInfo.hadRussian || existingCustom || matchingDictEntry
    );
    if (canBlacklist) {
      const blBtn = makeButton(
        `${ICONS.ban}<span>Blacklist</span>`,
        'gloss-action-btn',
        () => {
          if (existingCustom) {
            existingCustom.blacklisted = true;
            persistNow();
            recomputePotential();
            recomputeStats();
            if (currentBook) rerenderReaderContentOnly();
            else updateWelcomePreviewOnly();
            showToast(`Blacklisted “${existingCustom.en}” — kept in English`);
          } else if (matchingDictEntry && !selInfo.originalText.includes(' ')) {
            excludedRanks.add(matchingDictEntry.rank);
            includedRanks.delete(matchingDictEntry.rank);
            persistNow();
            recomputeStats();
            if (currentBook) rerenderReaderContentOnly();
            else updateWelcomePreviewOnly();
            showToast(`Blacklisted “${matchingDictEntry.target}” — kept in English`);
          } else {
            const targetHint =
              input.value.trim() || localDraft || selInfo.displayText || selInfo.originalText;
            addOrUpdateCustomEntry(selInfo.originalText, targetHint, { blacklisted: true });
          }
          hideSelectionCard();
          window.getSelection()?.removeAllRanges();
        },
        'Keep this word or phrase in English (move to Blacklist & Flashcards)'
      );
      blBtn.style.flex = '0 0 auto';
      actions.appendChild(blBtn);
    }
  }

  if (canSpeak() && activeMetaSel) {
    const spkBtn = makeButton(ICONS.volume, 'gloss-action-btn', () => {
      if (input.value.trim()) speakText(input.value.trim(), activeMetaSel.ttsLang);
    }, `Pronounce ${activeMetaSel.name}`);
    spkBtn.style.flex = '0 0 34px';
    actions.appendChild(spkBtn);
  }

  card.append(input, statusLine, actions);

  // Position strictly clear of the selected text on BOTH mobile and desktop:
  // - If selection is in the bottom half of the viewport, dock at the TOP (above selection).
  // - If selection is in the top half, dock at the BOTTOM (below selection).
  const margin = 12;
  const r = selInfo.rect;
  const selCenterY = (r.top + r.bottom) / 2;
  const inBottomHalf = selCenterY > window.innerHeight / 2;
  card.classList.toggle('dock-top', inBottomHalf);
  card.classList.toggle('dock-bottom', !inBottomHalf);

  const cardRect = card.getBoundingClientRect();
  const topChrome =
    (document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 56) +
    Math.max(0, (document.querySelector('.controlbar')?.getBoundingClientRect().height ?? 48));
  const bottomLimit = window.innerHeight - getBottomChromeInsetPx() - 54;
  let leftPos = r.left + r.width / 2 - cardRect.width / 2;
  leftPos = Math.max(margin, Math.min(window.innerWidth - cardRect.width - margin, leftPos));

  let topPos: number;
  if (inBottomHalf) {
    topPos = Math.max(topChrome + 8, r.top - cardRect.height - 12);
    // Guarantee the card stays strictly above the selection when room exists
    if (topPos + cardRect.height > r.top - 6 && r.top - 6 - (topChrome + 8) > 80) {
      topPos = topChrome + 8;
    }
  } else {
    topPos = r.bottom + 12;
    if (topPos + cardRect.height > bottomLimit) {
      topPos = Math.max(topChrome + 8, bottomLimit - cardRect.height);
    }
  }
  card.style.left = `${leftPos}px`;
  card.style.top = `${topPos}px`;

  // Always auto-translate via the language pack's bundled on-device model (no separate AI button)
  if (!existingCustom && activeMetaSel && isPackLoaded) {
    void translateSnippetNeural(selInfo.originalText)
      .then((translated) => {
        if (reqId !== activeSelectionReqId) return;
        if (translated) {
          input.value = translated;
          addBtn.disabled = false;
          if (
            localDraft &&
            localDraft.replace(/\u0301/g, '').toLowerCase() !==
              translated.replace(/\u0301/g, '').toLowerCase()
          ) {
            statusLine.innerHTML = '';
            statusLine.appendChild(document.createTextNode('Ready to add · '));
            const draftBtn = makeButton(
              `Use draft: “${localDraft}”`,
              'footer-link-btn',
              () => {
                input.value = localDraft;
                addBtn.disabled = false;
              },
              'Replace with the concise Diglot draft'
            );
            draftBtn.style.fontSize = '11px';
            draftBtn.style.padding = '0';
            draftBtn.style.height = 'auto';
            statusLine.appendChild(draftBtn);
          } else {
            statusLine.textContent = 'Ready to add to your dictionary.';
          }
        } else {
          statusLine.textContent = localDraft
            ? 'Dictionary draft ready.'
            : `Type ${activeMetaSel.name} translation above.`;
        }
      })
      .catch(() => {
        if (reqId !== activeSelectionReqId) return;
        statusLine.textContent = localDraft
          ? 'Using dictionary draft (offline model unavailable).'
          : `Offline model unavailable — type ${activeMetaSel.name} translation.`;
      });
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

function toggleFallbackPeekElement(el: HTMLElement): void {
  const isPeeked = el.classList.toggle('peeked-target');
  if (isPeeked) {
    const ruText = el.dataset.ru || '';
    const trText = el.dataset.translit || '';
    if (getActiveMeta()?.hasTranslit && settings.translitMode === 'inline' && trText) {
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
  } else {
    el.textContent = el.dataset.en || el.dataset.orig || '';
  }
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
  hideGloss();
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
    if (isNeuralActive()) scheduleNeuralVisiblePage(280);
  } else if (delta > 0 && currentChapterIndex + 1 < currentBook.chapters.length) {
    currentChapterIndex++;
    currentPageIndex = 0;
    saveBookProgress(0);
    renderApp();
    requestAnimationFrame(() => {
      measurePagination(false);
      if (isNeuralActive()) scheduleNeuralVisiblePage(280);
    });
  } else if (delta < 0 && currentChapterIndex > 0) {
    currentChapterIndex--;
    currentPageIndex = 9999;
    saveBookProgress(0);
    renderApp();
    requestAnimationFrame(() => {
      measurePagination(true);
      if (isNeuralActive()) scheduleNeuralVisiblePage(280);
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
      if (isNeuralActive()) scheduleNeuralVisiblePage(280);
    });
  } else if (isNeuralActive()) {
    scheduleNeuralVisiblePage(120);
  }
}

/* ---------- Topbar ---------- */
function renderTopbar(): HTMLElement {
  const bar = document.createElement('header');
  bar.className = 'topbar';

  const left = document.createElement('div');
  left.className = 'topbar-left';

  const badgeText = getActiveMeta() ? `EN → ${getActiveMeta()!.shortCode}` : 'Pick language';
  const brand = makeButton(
    `<span class="brand-mark">${ICONS.bookOpen}</span><span>Mixlingual</span><span class="brand-badge">${badgeText}</span>`,
    'brand',
    () => returnToLibrary(),
    'Back to library / language packs'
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
      `<span class="btn-label-mobile-hide">Books</span>${ICONS.chevronDown}`,
      `btn ${samplesMenuOpen ? 'btn-active' : ''}`,
      (ev) => {
        ev.stopPropagation();
        samplesMenuOpen = !samplesMenuOpen;
        settingsOpen = false;
        renderApp();
      },
      'Switch book from your library or public-domain samples'
    )
  );

  if (samplesMenuOpen) {
    const menu = document.createElement('div');
    menu.className = 'dropdown-menu dropdown-menu-scrollable';
    menu.addEventListener('click', (ev) => ev.stopPropagation());

    if (savedLibrary.length > 0) {
      const libHeader = document.createElement('div');
      libHeader.className = 'dropdown-section-label';
      libHeader.textContent = `Your Library (${savedLibrary.length})`;
      menu.appendChild(libHeader);

      for (const libItem of savedLibrary) {
        const isCurrent = currentBook?.id === libItem.id;
        const item = document.createElement('button');
        item.type = 'button';
        item.className = `dropdown-item ${isCurrent ? 'is-current' : ''}`;
        const t = document.createElement('span');
        t.className = 'dropdown-item-title';
        t.textContent = libItem.title;
        const prog = persisted.progressByBook[libItem.id];
        const chIdx = prog ? Math.min(libItem.chapterCount - 1, Math.max(0, prog.chapterIndex)) : 0;
        const sub = document.createElement('span');
        sub.className = 'dropdown-item-sub';
        sub.textContent = `${libItem.author} · ${libItem.format.toUpperCase()} · Ch ${chIdx + 1}/${libItem.chapterCount}`;
        item.append(t, sub);
        item.addEventListener('click', () => {
          samplesMenuOpen = false;
          void loadBookFromLibrary(libItem.id).then((book) => {
            if (book) openBook(book, true, { persistToLibrary: false });
            else showToast('Could not read saved book from browser storage.');
          });
        });
        menu.appendChild(item);
      }

      const sep = document.createElement('div');
      sep.className = 'dropdown-divider';
      menu.appendChild(sep);
    }

    const sampleHeader = document.createElement('div');
    sampleHeader.className = 'dropdown-section-label';
    sampleHeader.textContent = 'Public-Domain Samples';
    menu.appendChild(sampleHeader);

    for (const s of SAMPLE_BOOKS) {
      const isCurrent = currentBook?.metadata.title === s.title;
      const item = document.createElement('button');
      item.type = 'button';
      item.className = `dropdown-item ${isCurrent ? 'is-current' : ''}`;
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
      'Browse and customize the active dictionary'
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

  const metaCtrl = getActiveMeta();
  const hasActivePack = Boolean(metaCtrl && isPackLoaded);
  const neuralActive = isNeuralActive();

  const sliderGroup = document.createElement('div');
  sliderGroup.className = 'slider-group';

  const lbl = document.createElement('span');
  lbl.className = 'control-label';
  lbl.textContent = hasActivePack && metaCtrl ? `${metaCtrl.name} Level` : 'Language Level';

  const range = document.createElement('input');
  range.type = 'range';
  range.className = 'range-input';
  range.min = '0';
  range.max = '100';
  range.step = '1';
  range.value = String(hasActivePack ? settings.bookPercent : 0);
  range.disabled = !hasActivePack;
  if (!hasActivePack) {
    range.title = 'Download a language pack first';
  }

  let pill: HTMLElement;
  if (hasActivePack) {
    pill = document.createElement('span');
    pill.className = 'word-count-pill';
    pill.id = 'word-count-pill';
    pill.textContent = formatCutoffLabel();
  } else {
    pill = makeButton(
      'No language pack',
      'word-count-pill is-empty',
      () => returnToLibrary(),
      'Choose a language pack to download'
    );
    pill.id = 'word-count-pill';
  }

  const presets = document.createElement('div');
  presets.className = 'preset-pills';
  for (const val of [25, 50, 70, 85, 100]) {
    const pBtn = makeButton(
      `${val}%`,
      `preset-pill ${hasActivePack && settings.bookPercent === val ? 'active' : ''}`,
      () => {
        if (!hasActivePack) return;
        settings.bookPercent = val;
        persistNow();
        recomputeStats();
        renderApp();
      }
    );
    pBtn.disabled = !hasActivePack;
    presets.appendChild(pBtn);
  }

  const coverage = document.createElement('span');
  coverage.className = 'coverage-badge';
  coverage.id = 'coverage-badge';
  const dictLabel = hasActivePack
    ? `${metaCtrl?.shortCode ?? ''} ${(TOTAL_VOCAB_COUNT / 1000).toFixed(1)}K`.trim()
    : 'No pack';
  if (hasActivePack && bookStats) {
    coverage.innerHTML = `<span class="dict-status-dot"></span>${bookStats.coveragePct.toFixed(1)}% woven · ${dictLabel}`;
  } else if (hasActivePack) {
    const pStats = computePreviewCoverage();
    coverage.innerHTML = `<span class="dict-status-dot"></span>${pStats.coveragePct.toFixed(1)}% preview · ${dictLabel}`;
  } else {
    coverage.textContent = currentBook ? 'Pick a language pack' : 'Select a language pack below';
  }

  range.addEventListener('input', () => {
    if (!hasActivePack) return;
    settings.bookPercent = Number(range.value);
    recomputeStats();
    pill.textContent = formatCutoffLabel();
    updatePresetStates(presets, settings.bookPercent);
    if (currentBook) {
      rerenderReaderContentOnly();
      const cb = document.getElementById('coverage-badge');
      if (cb && bookStats) {
        cb.innerHTML = `<span class="dict-status-dot"></span>${bookStats.coveragePct.toFixed(1)}% woven · ${dictLabel}`;
      }
    } else if (isPackLoaded) {
      updateWelcomePreviewOnly();
      const pStats = computePreviewCoverage();
      coverage.innerHTML = `<span class="dict-status-dot"></span>${pStats.coveragePct.toFixed(1)}% preview · ${dictLabel}`;
    }
  });
  range.addEventListener('change', () => {
    if (!hasActivePack) return;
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
      `<span>${neuralActive ? 'Reverse Diglot' : 'Diglot'}</span>`,
      `chip-toggle mode-toggle-btn ${neuralActive ? 'active' : ''} ${!hasActivePack ? 'is-dimmed' : ''}`,
      () => {
        if (!hasActivePack || !metaCtrl) {
          showToast('Download a language pack first');
          return;
        }
        settings.neuralMode = !settings.neuralMode;
        persistNow();
        recomputeStats();
        renderApp();
        if (settings.neuralMode) {
          if (currentBook) scheduleNeuralVisiblePage(120);
        } else {
          cancelNeuralTranslation();
          neuralTranslating = false;
        }
      },
      hasActivePack
        ? 'Toggle between Diglot (English base) and Reverse Diglot (fluent target grammar with rare words in English)'
        : 'Download a language pack first'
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

function renderLanguagePackSection(compact = false): HTMLElement {
  const section = document.createElement('div');
  section.className = compact ? 'setting-block' : 'samples-section';
  const label = document.createElement('div');
  label.className = compact ? 'setting-label' : 'control-label';
  const activeCount = installedPacks.length;
  label.innerHTML = compact
    ? `<span>Language Packs</span><span>${activeCount} installed</span>`
    : `Language Packs (${activeCount} installed · opt-in, cached offline)`;
  section.appendChild(label);

  const grid = document.createElement('div');
  grid.className = compact ? 'settings-lang-list' : 'lang-packs-grid';

  for (const pack of LANGUAGE_PACKS) {
    const installed = isPackInstalledLocal(pack.id);
    const active = settings.activeLanguage === pack.id && isPackLoaded;
    const dl = packDownloadState.get(pack.id);

    const cardEl = document.createElement('div');
    cardEl.className = compact
      ? `settings-lang-row ${active ? 'active' : ''}`
      : `lang-pack-card ${active ? 'active' : ''}`;

    const info = document.createElement('div');
    info.className = 'lang-pack-info';
    const titleRow = document.createElement('div');
    titleRow.className = 'lang-pack-title-row';
    const nameEl = document.createElement('span');
    nameEl.className = 'sample-card-title';
    nameEl.textContent = `${pack.name} (${pack.nativeName})`;
    const badge = document.createElement('span');
    badge.className = 'library-format-tag';
    badge.textContent = active ? 'ACTIVE' : installed ? 'INSTALLED' : pack.approxTotalSize;
    titleRow.append(nameEl, badge);
    info.appendChild(titleRow);

    if (!compact) {
      const sub = document.createElement('div');
      sub.className = 'lang-pack-sub';
      sub.textContent = `${pack.entrySummary} · ${pack.licenseLabel} (Wi-Fi recommended)`;
      info.appendChild(sub);
    }

    if (dl?.error) {
      const errEl = document.createElement('div');
      errEl.className = 'lang-pack-error';
      errEl.textContent = dl.error;
      info.appendChild(errEl);
    }

    if (dl?.downloading) {
      if (dl.phase) {
        const phEl = document.createElement('div');
        phEl.className = 'lang-pack-sub';
        phEl.id = `pack-phase-${pack.id}`;
        phEl.textContent = dl.phase;
        info.appendChild(phEl);
      }
      const progWrap = document.createElement('div');
      progWrap.className = 'lang-progress-wrap';
      const track = document.createElement('div');
      track.className = 'library-progress';
      const fill = document.createElement('div');
      fill.className = 'library-progress-fill';
      fill.id = `pack-progress-${pack.id}`;
      fill.style.width = `${dl.progress}%`;
      track.appendChild(fill);
      const lbl = document.createElement('span');
      lbl.className = 'lang-progress-lbl';
      lbl.id = `pack-progress-lbl-${pack.id}`;
      lbl.textContent = `${dl.progress}%`;
      progWrap.append(track, lbl);
      info.appendChild(progWrap);
    }

    const actions = document.createElement('div');
    actions.className = 'lang-pack-actions';
    if (dl?.downloading) {
      const busy = makeButton('Downloading…', 'btn', () => {});
      busy.disabled = true;
      actions.appendChild(busy);
    } else if (!installed) {
      actions.appendChild(
        makeButton(
          `Download (${pack.approxTotalSize})`,
          'btn btn-primary',
          () => void handleDownloadPack(pack.id)
        )
      );
    } else {
      if (!active) {
        actions.appendChild(
          makeButton('Use', 'btn btn-primary', () => void activateInstalledLanguage(pack.id))
        );
      }
      actions.appendChild(
        makeButton(
          'Remove',
          'tiny-toggle off',
          () => void handleRemovePack(pack.id),
          `Remove ${pack.name} pack from device`
        )
      );
    }

    cardEl.append(info, actions);
    grid.appendChild(cardEl);
  }

  section.appendChild(grid);
  return section;
}

function computePreviewCoverage(): { woven: number; total: number; coveragePct: number } {
  const sampleText = getPreviewText();
  const toks = weaveText(sampleText, getWeaveOptions(), true);
  let woven = 0;
  let total = 0;
  for (const t of toks) {
    const re = /[A-Za-z]+(?:['’][A-Za-z]+)?/g;
    if (t.kind === 'target') {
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
  const sampleText = getPreviewText();
  const block: BookBlock = {
    kind: 'paragraph',
    runs: [{ text: sampleText, style: 'normal' }],
    text: sampleText,
  };
  appendWeavedRuns(preview, block, getWeaveOptions(), new Set());
}

/* ---------- Welcome Screen ---------- */
function renderWelcome(): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'welcome-scroll';

  const card = document.createElement('div');
  card.className = 'welcome-card';

  const meta = getActiveMeta();
  const hero = document.createElement('div');
  hero.className = 'hero';
  hero.innerHTML = meta && isPackLoaded
    ? `
    <span class="hero-eyebrow">Progressive Diglot Reader · ${meta.name} · ${TOTAL_VOCAB_COUNT.toLocaleString()} Words + Phrases</span>
    <h1>Read English books, learning ${meta.name} progressively.</h1>
    <p>Open a DRM-free <strong>.epub</strong> or <strong>.mobi</strong> ebook to slide smoothly from <strong>0%</strong> to <strong>100%</strong> ${meta.name}—with conjugations, agreement, contractions, and whole-phrase translation. Everything runs privately on your device.</p>
  `
    : `
    <span class="hero-eyebrow">Progressive Diglot Reader · Opt-In Language Packs</span>
    <h1>Read English books, learning a new language progressively.</h1>
    <p>Start with zero bloated downloads. Pick a language pack below (<strong>Spanish</strong> or <strong>Russian</strong>), then open any DRM-free <strong>.epub</strong> or <strong>.mobi</strong> ebook to slide smoothly from <strong>0%</strong> to <strong>100%</strong> immersion. Ad-free and 100% on-device.</p>
  `;
  card.appendChild(hero);

  if (errorMessage) {
    const err = document.createElement('div');
    err.className = 'error-banner';
    err.textContent = errorMessage;
    card.appendChild(err);
  }

  // Opt-in Language Packs (start with none installed!)
  card.appendChild(renderLanguagePackSection(false));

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
  pl.textContent = meta && isPackLoaded ? `Live Preview — ${formatCutoffLabel()}` : 'Sample Passage';
  const pr = document.createElement('span');
  pr.className = 'preview-label';
  pr.textContent = meta && isPackLoaded ? `Hover or click any ${meta.name} phrase` : 'Download a language pack above to weave words';
  ph.append(pl, pr);

  const pt = document.createElement('p');
  pt.id = 'welcome-preview-text';
  pt.className = 'preview-text';
  const sampleText = getPreviewText();
  const previewBlock: BookBlock = {
    kind: 'paragraph',
    runs: [{ text: sampleText, style: 'normal' }],
    text: sampleText,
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
  const activeWelcomeMeta = getActiveMeta();
  langNote.textContent = activeWelcomeMeta && isPackLoaded
    ? `Active pack: ${activeWelcomeMeta.name}`
    : 'Opt-in packs: Spanish & Russian';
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
  const activeMetaHdr = getActiveMeta();
  metaRight.textContent = isNeuralActive()
    ? settings.bookPercent >= 100
      ? `${ch.wordCount.toLocaleString()} words · Reverse Diglot`
      : settings.bookPercent <= 0
        ? `${ch.wordCount.toLocaleString()} words · English only`
        : `${ch.wordCount.toLocaleString()} words · ${settings.bookPercent}% Reverse Diglot`
    : activeMetaHdr && isPackLoaded
      ? `${ch.wordCount.toLocaleString()} words · ${chCov.toFixed(1)}% ${activeMetaHdr.name}`
      : `${ch.wordCount.toLocaleString()} words · English only`;
  meta.append(metaLeft, metaRight);
  inner.appendChild(meta);

  // Prompt to pick a language pack if user opened a book before installing one
  if (!activeMetaHdr || !isPackLoaded) {
    const banner = document.createElement('div');
    banner.className = 'neural-banner';
    const msg = document.createElement('span');
    msg.textContent = 'No language pack installed yet. Pick Spanish or Russian to start reading.';
    const btn = makeButton('Choose language pack', 'neural-banner-btn', () => {
      returnToLibrary();
    });
    banner.append(msg, btn);
    inner.appendChild(banner);
  } else if (shouldShowNeuralBanner()) {
    inner.appendChild(buildNeuralStatusBanner());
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
  if (isNeuralActive()) {
    const cached = getCachedTranslation(blk.text);
    if (cached) {
      renderNeuralBlock(el, blk.text, cached, seenInChapter);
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

function attachReaderPageGestures(vp: HTMLElement): void {
  let touchState: {
    x: number;
    y: number;
    t: number;
    ignored: boolean;
    hadSelection: boolean;
  } | null = null;
  let pointerDownPos: { x: number; y: number } | null = null;

  const isIgnoredClickTarget = (target: EventTarget | null): boolean =>
    target instanceof Element && Boolean(target.closest(PAGE_GESTURE_IGNORE_SELECTOR));

  const isIgnoredTouchTarget = (target: EventTarget | null): boolean =>
    target instanceof Element &&
    Boolean(
      target.closest(
        'button, a, input, textarea, select, label, .gloss-card, .selection-card, .drawer, .popover, .neural-block.showing-orig'
      )
    );

  const hasOpenOverlay = (): boolean =>
    Boolean(activeGloss?.pinned) ||
    Boolean(activeSelection) ||
    settingsOpen ||
    samplesMenuOpen ||
    activeDrawer !== 'none' ||
    isFlashcardsModalOpen() ||
    isCreditsModalOpen() ||
    isFeedbackModalOpen();

  const turnByGesture = (delta: -1 | 1, viaSwipe: boolean): void => {
    if (settings.layout === 'page' || viaSwipe) {
      goPage(delta);
    } else {
      const step = Math.max(120, Math.round(vp.clientHeight * 0.88));
      vp.scrollBy({ top: delta * step, behavior: 'smooth' });
    }
  };

  vp.addEventListener(
    'touchstart',
    (ev) => {
      if (ev.touches.length !== 1) {
        touchState = null;
        return;
      }
      const touch = ev.touches[0];
      const sel = window.getSelection();
      touchState = {
        x: touch.clientX,
        y: touch.clientY,
        t: Date.now(),
        ignored: hasOpenOverlay() || isIgnoredTouchTarget(ev.target),
        hadSelection: Boolean(sel && !sel.isCollapsed),
      };
    },
    { passive: true }
  );

  vp.addEventListener(
    'touchcancel',
    () => {
      touchState = null;
    },
    { passive: true }
  );

  vp.addEventListener(
    'touchend',
    (ev) => {
      if (!touchState) return;
      const start = touchState;
      touchState = null;
      if (start.ignored || start.hadSelection || ev.changedTouches.length !== 1) return;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed) return;
      const touch = ev.changedTouches[0];
      const dir = classifySwipeGesture(
        touch.clientX - start.x,
        touch.clientY - start.y,
        Date.now() - start.t
      );
      if (dir !== 0) {
        lastSwipeAt = Date.now();
        turnByGesture(dir, true);
      }
    },
    { passive: true }
  );

  vp.addEventListener('pointerdown', (ev) => {
    pointerDownPos = { x: ev.clientX, y: ev.clientY };
  });

  vp.addEventListener('click', (ev) => {
    if (Date.now() - lastSwipeAt < 450) return;
    if (ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.altKey || ev.shiftKey) return;
    if (hasOpenOverlay()) return;
    if (isIgnoredClickTarget(ev.target)) return;
    if (
      pointerDownPos &&
      Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y) > 10
    ) {
      return;
    }
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    const rect = vp.getBoundingClientRect();
    const dir = classifyTapZone(ev.clientX, rect.left, rect.width);
    if (dir !== 0) {
      turnByGesture(dir, false);
    }
  });
}

function renderReaderViewport(): HTMLElement {
  const vp = document.createElement('main');
  vp.id = 'reader-viewport';
  vp.className = `reader-viewport ${settings.layout === 'page' ? 'paginated' : ''}`;
  attachReaderPageGestures(vp);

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
      if (isNeuralActive()) scheduleNeuralVisiblePage(360);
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
  const dictMeta = getActiveMeta();
  const title = document.createElement('div');
  title.className = 'drawer-title';
  title.textContent =
    dictMeta && isPackLoaded
      ? `${dictMeta.name} Dictionary (${TOTAL_VOCAB_COUNT.toLocaleString()})`
      : 'Dictionary (No pack)';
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
  const blacklistedCustomCount = customEntries.filter((c) => c.blacklisted).length;
  const activeCustomCount = customEntries.length - blacklistedCustomCount;
  const totalBlacklistCount = excludedRanks.size + blacklistedCustomCount;
  addStat(`${totalBlacklistCount}`, 'Blacklisted');
  addStat(`${activeRankCutoff.toLocaleString()}`, 'Rank Cutoff');
  body.appendChild(statsGrid);

  const tabs = document.createElement('div');
  tabs.className = 'tab-bar tab-bar-4';
  const tabDefs: [VocabTab, string][] = [
    ['book', 'In Book'],
    ['all', 'All'],
    ['hidden', `Blacklist (${totalBlacklistCount})`],
    ['custom', `Custom (${activeCustomCount + tempFlashcardRanks.size})`],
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
  searchInput.placeholder =
    dictMeta && isPackLoaded ? `Search ${dictMeta.name} or English...` : 'Search words...';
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

  if (excludedRanks.size > 0 || includedRanks.size > 0 || tempFlashcardRanks.size > 0) {
    body.appendChild(
      makeButton(`${ICONS.rotateCcw}<span>Reset custom word overrides</span>`, 'btn', () => {
        excludedRanks.clear();
        includedRanks.clear();
        tempFlashcardRanks.clear();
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
    dictMeta && isPackLoaded
      ? `Lexicon: ${dictMeta.sourceLabel} (${dictMeta.licenseLabel}) · Licenses`
      : 'Licenses & Data Attributions',
    'vocab-attr-btn',
    () => showCreditsModal(),
    'View full data, model, and software attributions'
  );
  body.appendChild(attr);

  drawer.append(header, body);
  return drawer;
}

function openFlashcardsFromUi(): void {
  settingsOpen = false;
  samplesMenuOpen = false;
  activeDrawer = 'none';
  renderApp();

  const meta = getActiveMeta();
  const deck = buildFlashcardDeck({
    dict: ACTIVE_DICT,
    excludedRanks,
    includedRanks,
    customEntries,
    potentialCountsByRank,
    cumulativeCoverage,
    bookPercent: settings.bookPercent,
    hasBook: Boolean(currentBook),
  });

  openFlashcardsModal({
    deck,
    meta: isPackLoaded ? meta : null,
    showStress: settings.showStress,
    onMarkLearned: (card: FlashcardItem) => {
      if (card.kind === 'custom' && card.customId) {
        customEntries = customEntries.map((c) =>
          c.id === card.customId ? { ...c, blacklisted: false } : c
        );
        persistNow();
        recomputePotential();
        recomputeStats();
      } else if (card.rank !== undefined) {
        excludedRanks.delete(card.rank);
        if (card.source === 'next5') {
          // Temporary dictionary add for the active +5% flashcard band; removed when deck completes
          includedRanks.add(card.rank);
          tempFlashcardRanks.add(card.rank);
        } else if (card.rank > activeRankCutoff) {
          includedRanks.add(card.rank);
        }
        persistNow();
        recomputeStats();
      }
      if (currentBook) rerenderReaderContentOnly();
      else updateWelcomePreviewOnly();
    },
    onMarkStillLearning: (card: FlashcardItem) => {
      if (card.kind === 'custom' && card.customId) {
        customEntries = customEntries.map((c) =>
          c.id === card.customId ? { ...c, blacklisted: true } : c
        );
        persistNow();
        recomputePotential();
        recomputeStats();
      } else if (card.rank !== undefined) {
        excludedRanks.add(card.rank);
        includedRanks.delete(card.rank);
        tempFlashcardRanks.delete(card.rank);
        persistNow();
        recomputeStats();
      }
      if (currentBook) rerenderReaderContentOnly();
      else updateWelcomePreviewOnly();
    },
    onDeckComplete: () => {
      const res = applyFlashcardLevelUp({
        bookPercent: settings.bookPercent,
        includedRanks,
        tempFlashcardRanks,
        cumulativeCoverage,
        dictLength: TOTAL_VOCAB_COUNT,
        hasBook: Boolean(currentBook),
      });
      settings.bookPercent = res.nextPct;
      persistNow();
      recomputeStats();
      renderApp();
      if (res.nextPct > res.prevPct) {
        const tempNote =
          res.clearedTempCount > 0
            ? ` (cleared ${res.clearedTempCount} temp add${res.clearedTempCount === 1 ? '' : 's'})`
            : '';
        showToast(`Level up! Now at ${res.nextPct}%${tempNote}`);
      } else {
        showToast('All flashcards complete!');
      }
      return res;
    },
    onContinueNextLevel: () => {
      openFlashcardsFromUi();
    },
  });
}

function renderVocabListOnly(container: HTMLElement): void {
  container.innerHTML = '';
  const activeMetaV = getActiveMeta();

  if (vocabTab === 'custom') {
    const filtered = customEntries.filter((e) => {
      if (e.blacklisted) return false;
      if (!vocabSearch) return true;
      return (
        e.en.toLowerCase().includes(vocabSearch) ||
        e.targetStress.toLowerCase().includes(vocabSearch)
      );
    });
    const tempEntries =
      tempFlashcardRanks.size > 0
        ? ACTIVE_DICT.filter((e) => {
            if (!tempFlashcardRanks.has(e.rank)) return false;
            if (!vocabSearch) return true;
            return (
              e.target.toLowerCase().includes(vocabSearch) ||
              (e.translitPlain && e.translitPlain.toLowerCase().includes(vocabSearch)) ||
              e.gloss.toLowerCase().includes(vocabSearch) ||
              e.en.some((w) => w.includes(vocabSearch))
            );
          })
        : [];

    if (filtered.length === 0 && tempEntries.length === 0) {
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
      ru.textContent =
        activeMetaV?.hasStress && settings.showStress
          ? ce.targetStress
          : ce.targetStress.replace(/\u0301/g, '');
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
      if (canSpeak() && activeMetaV) {
        const spk = makeButton(ICONS.volume, 'tiny-toggle', () => speakText(ce.targetStress, activeMetaV.ttsLang), 'Pronounce');
        spk.style.padding = '0 6px';
        right.appendChild(spk);
      }
      const bl = makeButton(
        'Blacklist',
        'tiny-toggle off',
        () => {
          customEntries = customEntries.map((x) =>
            x.id === ce.id ? { ...x, blacklisted: true } : x
          );
          persistNow();
          recomputePotential();
          recomputeStats();
          if (currentBook) rerenderReaderContentOnly();
          else updateWelcomePreviewOnly();
          renderVocabListOnly(container);
        },
        'Move to Blacklist and keep in English'
      );
      const del = makeButton('Remove', 'tiny-toggle off', () => {
        customEntries = customEntries.filter((x) => x.id !== ce.id);
        persistNow();
        recomputePotential();
        recomputeStats();
        if (currentBook) rerenderReaderContentOnly();
        else updateWelcomePreviewOnly();
        renderVocabListOnly(container);
      });
      right.append(bl, del);
      row.append(main, right);
      container.appendChild(row);
    }

    for (const te of tempEntries) {
      const row = document.createElement('div');
      row.className = 'vocab-row';
      const main = document.createElement('div');
      main.className = 'vocab-row-main';
      const top = document.createElement('div');
      top.className = 'vocab-row-top';
      const ru = document.createElement('span');
      ru.className = 'vocab-row-ru';
      ru.textContent =
        activeMetaV?.hasStress && settings.showStress ? te.targetStress : te.target;
      const rk = document.createElement('span');
      rk.className = 'vocab-row-rank';
      rk.textContent = `#${te.rank} · Temp · Next 5%`;
      top.append(ru, rk);
      const gl = document.createElement('div');
      gl.className = 'vocab-row-gloss';
      gl.textContent = te.gloss;
      main.append(top, gl);

      const right = document.createElement('div');
      right.className = 'vocab-row-right';
      if (canSpeak() && activeMetaV) {
        const spk = makeButton(ICONS.volume, 'tiny-toggle', () => speakText(te.target, activeMetaV.ttsLang), 'Pronounce');
        spk.style.padding = '0 6px';
        right.appendChild(spk);
      }
      right.appendChild(
        makeButton('Remove', 'tiny-toggle off', () => {
          tempFlashcardRanks.delete(te.rank);
          includedRanks.delete(te.rank);
          persistNow();
          recomputeStats();
          if (currentBook) rerenderReaderContentOnly();
          else updateWelcomePreviewOnly();
          renderVocabListOnly(container);
        })
      );
      row.append(main, right);
      container.appendChild(row);
    }
    return;
  }

  if (vocabTab === 'hidden') {
    if (isPackLoaded) {
      container.appendChild(
        makeButton(
          `${ICONS.flashcards}<span>Study Flashcards (Blacklist + next 5%)</span>`,
          'btn btn-primary',
          () => openFlashcardsFromUi()
        )
      );
    }

    const blCustom = customEntries.filter((e) => {
      if (!e.blacklisted) return false;
      if (!vocabSearch) return true;
      return (
        e.en.toLowerCase().includes(vocabSearch) ||
        e.targetStress.toLowerCase().includes(vocabSearch)
      );
    });
    for (const ce of blCustom) {
      const row = document.createElement('div');
      row.className = 'vocab-row inactive';
      const main = document.createElement('div');
      main.className = 'vocab-row-main';
      const top = document.createElement('div');
      top.className = 'vocab-row-top';
      const ru = document.createElement('span');
      ru.className = 'vocab-row-ru';
      ru.textContent =
        activeMetaV?.hasStress && settings.showStress
          ? ce.targetStress
          : ce.targetStress.replace(/\u0301/g, '');
      const rk = document.createElement('span');
      rk.className = 'vocab-row-rank';
      rk.textContent = 'Custom · Blacklisted';
      top.append(ru, rk);
      const gl = document.createElement('div');
      gl.className = 'vocab-row-gloss';
      gl.textContent = ce.en;
      main.append(top, gl);

      const right = document.createElement('div');
      right.className = 'vocab-row-right';
      if (canSpeak() && activeMetaV) {
        const spk = makeButton(ICONS.volume, 'tiny-toggle', () => speakText(ce.targetStress, activeMetaV.ttsLang), 'Pronounce');
        spk.style.padding = '0 6px';
        right.appendChild(spk);
      }
      right.appendChild(
        makeButton('Restore', 'tiny-toggle on', () => {
          customEntries = customEntries.map((x) =>
            x.id === ce.id ? { ...x, blacklisted: false } : x
          );
          persistNow();
          recomputePotential();
          recomputeStats();
          if (currentBook) rerenderReaderContentOnly();
          else updateWelcomePreviewOnly();
          renderVocabListOnly(container);
        })
      );
      right.appendChild(
        makeButton('Delete', 'tiny-toggle off', () => {
          customEntries = customEntries.filter((x) => x.id !== ce.id);
          persistNow();
          recomputePotential();
          recomputeStats();
          if (currentBook) rerenderReaderContentOnly();
          else updateWelcomePreviewOnly();
          renderVocabListOnly(container);
        })
      );
      row.append(main, right);
      container.appendChild(row);
    }
  }

  const activeMetaList = getActiveMeta();
  let rows = ACTIVE_DICT.slice();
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
        e.target.toLowerCase().includes(vocabSearch) ||
        (e.translitPlain && e.translitPlain.toLowerCase().includes(vocabSearch)) ||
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
    if (vocabTab === 'hidden' && customEntries.some((c) => c.blacklisted)) {
      return;
    }
    const empty = document.createElement('div');
    empty.style.fontSize = '12.5px';
    empty.style.color = 'var(--text-muted)';
    empty.style.textAlign = 'center';
    empty.style.padding = '20px 8px';
    empty.textContent = !isPackLoaded
      ? 'No language pack installed yet. Download Spanish or Russian from the home screen or Options.'
      : vocabTab === 'hidden'
        ? 'Blacklist is empty. Tap or select any translation in the reader and choose Blacklist to move it back to English.'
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
    ru.textContent = activeMetaList?.hasStress && settings.showStress ? e.targetStress : e.target;
    const rk = document.createElement('span');
    rk.className = 'vocab-row-rank';
    rk.textContent = e.translitPlain ? `#${e.rank} · ${e.translitPlain}` : `#${e.rank}`;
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

    if (canSpeak() && activeMetaList) {
      const spk = makeButton(ICONS.volume, 'tiny-toggle', () => speakText(e.target, activeMetaList.ttsLang), 'Pronounce word');
      spk.style.padding = '0 6px';
      right.appendChild(spk);
    }

    const toggleLabel = vocabTab === 'hidden' ? 'Restore' : active ? 'On' : 'Off';
    const tgl = makeButton(toggleLabel, `tiny-toggle ${active || vocabTab === 'hidden' ? 'on' : 'off'}`, () => {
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
        const dictTag = `${activeMetaList?.shortCode ?? ''} ${(TOTAL_VOCAB_COUNT / 1000).toFixed(1)}K`.trim();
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

  // Flashcards shortcut (Blacklist + next +5% difficulty words in the book)
  const metaOpt = getActiveMeta();
  if (metaOpt && isPackLoaded) {
    const deckPreview = buildFlashcardDeck({
      dict: ACTIVE_DICT,
      excludedRanks,
      includedRanks,
      customEntries,
      potentialCountsByRank,
      cumulativeCoverage,
      bookPercent: settings.bookPercent,
      hasBook: Boolean(currentBook),
    });
    const fcBtn = makeButton(
      `${ICONS.flashcards}<span>Flashcards · ${deckPreview.blacklistCount} blacklist + ${deckPreview.next5Count} next 5%</span>`,
      'btn btn-primary flashcards-entry-btn',
      () => openFlashcardsFromUi(),
      'Study words from your Blacklist plus the next 5% up in difficulty'
    );
    pop.appendChild(fcBtn);
  }

  pop.appendChild(renderLanguagePackSection(true));

  if (metaOpt && isPackLoaded) {
    const aidsBlock = document.createElement('div');
    aidsBlock.className = 'setting-block';
    aidsBlock.innerHTML = `<div class="setting-label"><span>Reading Aids</span></div>`;
    const aidsRow = document.createElement('div');
    aidsRow.className = 'toggle-group';

    if (metaOpt.hasStress) {
      aidsRow.appendChild(
        makeButton(
          'Stress',
          `chip-toggle ${settings.showStress ? 'active' : ''}`,
          () => {
            settings.showStress = !settings.showStress;
            persistNow();
            renderApp();
          },
          'Toggle vowel stress marks (S)'
        )
      );
    }

    if (metaOpt.hasTranslit) {
      const trLabels: Record<TranslitMode, string> = {
        off: 'Translit: Off',
        hover: 'Translit: Hover',
        inline: 'Translit: Inline',
      };
      aidsRow.appendChild(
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
    }

    const glLabels: Record<InlineGlossMode, string> = {
      off: 'Gloss: Hover',
      first: 'Gloss: 1st Seen',
      always: 'Gloss: Always',
    };
    aidsRow.appendChild(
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

    aidsBlock.appendChild(aidsRow);
    pop.appendChild(aidsBlock);
  }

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
  hlBlock.innerHTML = `<div class="setting-label"><span>Translated Highlight</span></div>`;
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
    makeButton('Report Bug / Feature', 'btn', () => showFeedbackModal('bug'), 'Report an issue or suggest a feature')
  );

  pop.appendChild(
    makeButton('About & Licenses', 'btn', () => showCreditsModal(), 'View attributions, licenses, and privacy policy')
  );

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
    const metaFt = getActiveMeta();
    left.textContent = metaFt && isPackLoaded
      ? `Progressive diglot reader · ${metaFt.name} (${TOTAL_VOCAB_COUNT.toLocaleString()} entries + phrases) · 100% on-device`
      : `Progressive diglot reader · Opt-in language packs (Spanish & Russian) · Ad-free & on-device`;
    const right = document.createElement('div');
    right.className = 'footer-right';
    const hints = document.createElement('div');
    hints.className = 'footer-hints';
    const parts: string[] = [];
    if (metaFt?.hasStress) parts.push(`<span><span class="kbd">S</span> Stress</span>`);
    if (metaFt?.hasTranslit) parts.push(`<span><span class="kbd">T</span> Translit</span>`);
    parts.push(`<span><span class="kbd">G</span> Gloss</span>`, `<span><span class="kbd">F</span> Fullscreen</span>`);
    hints.innerHTML = parts.join('');
    const feedbackBtn = makeButton('Feedback / Bugs', 'footer-link-btn', () => showFeedbackModal('bug'));
    const aboutBtn = makeButton('About & Licenses', 'footer-link-btn', () => showCreditsModal());
    right.append(hints, feedbackBtn, aboutBtn);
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
    if (isFlashcardsModalOpen()) {
      closeFlashcardsModal();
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
    if (!getActiveMeta()?.hasStress) return;
    settings.showStress = !settings.showStress;
    persistNow();
    renderApp();
    showToast(`Stress marks ${settings.showStress ? 'on' : 'off'}`);
  } else if (ev.key === 't' || ev.key === 'T') {
    if (!getActiveMeta()?.hasTranslit) return;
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
});

onNeuralStateChange(() => {
  if (isNeuralActive() && currentBook) updateNeuralBannerOnly();
});

registerBackButtonHandler(() => {
  if (isFeedbackModalOpen()) {
    closeFeedbackModal();
    return true;
  }
  if (isFlashcardsModalOpen()) {
    closeFlashcardsModal();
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
  if (
    Object.keys(persisted.excludedRanksByLang).length === 0 &&
    Object.keys(persisted.includedRanksByLang).length === 0 &&
    Object.keys(persisted.customEntriesByLang).length === 0 &&
    !persisted.lastOpenedBookId &&
    Object.keys(persisted.progressByBook).length === 0
  ) {
    const backup = await loadIdbStateBackup();
    if (backup) {
      restoredBackup = true;
      settings = { ...backup.settings };
      persisted.excludedRanksByLang = { ...backup.excludedRanksByLang };
      persisted.includedRanksByLang = { ...backup.includedRanksByLang };
      persisted.tempFlashcardRanksByLang = { ...backup.tempFlashcardRanksByLang };
      persisted.customEntriesByLang = { ...backup.customEntriesByLang };
      persisted.progressByBook = { ...backup.progressByBook };
      persisted.lastOpenedBookId = backup.lastOpenedBookId;
      loadPerLangUserSets(settings.activeLanguage);
      persistNow();
    }
  }

  // Load list of opt-in language packs already cached on device (starts with NONE on fresh install!)
  installedPacks = await listInstalledPacks();

  if (settings.activeLanguage && isPackInstalledLocal(settings.activeLanguage)) {
    await activateInstalledLanguage(settings.activeLanguage, { silent: true });
  } else {
    // Active language is unset or its cache was cleared — keep Neural AI disarmed
    const changed = Boolean(settings.activeLanguage || settings.neuralMode);
    settings.activeLanguage = null;
    settings.neuralMode = false;
    cancelNeuralTranslation();
    neuralTranslating = false;
    setActiveNeuralModel('');
    if (changed) persistNow();
  }

  savedLibrary = await listLibraryBooks();

  if (persisted.lastOpenedBookId && !currentBook) {
    const savedBook = await loadBookFromLibrary(persisted.lastOpenedBookId);
    if (savedBook) {
      openBook(savedBook, true, { persistToLibrary: false, silent: true });
      return;
    }
    persisted.lastOpenedBookId = null;
    persistNow();
  }

  if (!currentBook && (restoredBackup || savedLibrary.length > 0 || installedPacks.length > 0 || ACTIVE_LANG === null)) {
    recomputePotential();
    recomputeStats();
    renderApp();
  }
}

// Capture recent runtime errors for opt-in bug report context (never includes book prose)
installErrorCapture();

// Initial paint with ZERO language packs pre-downloaded; restore cached packs/books if present
updateActiveRankCutoff();
renderApp();
void hydrateFromDevice();
