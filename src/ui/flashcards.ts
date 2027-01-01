import type { CustomDictEntry } from '../state/store';
import { ICONS } from './icons';
import { canSpeak, speakText } from './speech';
import { POS_LABELS } from '../vocab/dictionary';
import type { LanguagePackMeta } from '../vocab/languages';
import type { VocabEntry } from '../vocab/types';
import { rankCutoffForPercent } from '../vocab/weaver';

export type FlashcardSource = 'blacklist' | 'next5';
export type FlashcardFilter = 'all' | 'blacklist' | 'next5';

export interface FlashcardItem {
  id: string;
  source: FlashcardSource;
  kind: 'dict' | 'custom';
  rank?: number;
  customId?: string;
  target: string;
  targetStress: string;
  translit: string;
  translitPlain: string;
  english: string;
  posLabel: string;
  bookCount: number;
}

export interface FlashcardDeck {
  cards: FlashcardItem[];
  blacklistCount: number;
  next5Count: number;
  next5Total: number;
  lowPct: number;
  highPct: number;
}

export interface BuildFlashcardDeckInput {
  dict: readonly VocabEntry[];
  excludedRanks: ReadonlySet<number>;
  includedRanks: ReadonlySet<number>;
  customEntries: readonly CustomDictEntry[];
  potentialCountsByRank: ReadonlyMap<number, number>;
  cumulativeCoverage: Uint32Array;
  bookPercent: number;
  hasBook: boolean;
  maxNext5Cards?: number;
}

function stripCombiningStress(s: string): string {
  return s.replace(/\u0301/g, '');
}

/**
 * Build the Flashcards study deck:
 * 1. All blacklisted words (dictionary ranks in `excludedRanks` + blacklisted custom entries).
 * 2. The next +5% up in difficulty of words in the current book (or preview curve when no book is open),
 *    excluding words already blacklisted or explicitly pinned.
 */
export function buildFlashcardDeck(input: BuildFlashcardDeckInput): FlashcardDeck {
  const {
    dict,
    excludedRanks,
    includedRanks,
    customEntries,
    potentialCountsByRank,
    cumulativeCoverage,
    bookPercent,
    hasBook,
    maxNext5Cards = 100,
  } = input;

  const dictByRank = new Map<number, VocabEntry>();
  for (const e of dict) dictByRank.set(e.rank, e);

  const blacklistCards: FlashcardItem[] = [];

  // 1a. Blacklisted custom entries (newest first)
  const blacklistedCustom = customEntries
    .filter((c) => c.blacklisted)
    .slice()
    .sort((a, b) => b.createdAt - a.createdAt);

  for (const ce of blacklistedCustom) {
    blacklistCards.push({
      id: `c:${ce.id}`,
      source: 'blacklist',
      kind: 'custom',
      customId: ce.id,
      target: stripCombiningStress(ce.targetStress),
      targetStress: ce.targetStress,
      translit: '',
      translitPlain: '',
      english: ce.gloss || ce.en,
      posLabel: 'Custom',
      bookCount: 0,
    });
  }

  // 1b. Blacklisted dictionary entries (sorted by book occurrences desc, then rank asc)
  const blacklistedDict: FlashcardItem[] = [];
  for (const rank of excludedRanks) {
    const entry = dictByRank.get(rank);
    if (!entry) continue;
    blacklistedDict.push({
      id: `d:${entry.rank}`,
      source: 'blacklist',
      kind: 'dict',
      rank: entry.rank,
      target: entry.target,
      targetStress: entry.targetStress,
      translit: entry.translit,
      translitPlain: entry.translitPlain,
      english: entry.gloss,
      posLabel: POS_LABELS[entry.pos],
      bookCount: potentialCountsByRank.get(entry.rank) ?? 0,
    });
  }
  blacklistedDict.sort((a, b) => {
    if (b.bookCount !== a.bookCount) return b.bookCount - a.bookCount;
    return (a.rank ?? 0) - (b.rank ?? 0);
  });
  blacklistCards.push(...blacklistedDict);

  // 2. Next +5% up in difficulty
  const lowPct = Math.max(0, Math.min(100, Math.round(bookPercent)));
  const highPct = Math.min(100, lowPct + 5);
  const next5Candidates: FlashcardItem[] = [];

  if (dict.length > 0 && lowPct < 100) {
    let lowRank: number;
    let highRank: number;
    if (hasBook && cumulativeCoverage.length > 1) {
      lowRank = rankCutoffForPercent(lowPct, cumulativeCoverage, dict.length);
      highRank = rankCutoffForPercent(highPct, cumulativeCoverage, dict.length);
    } else {
      lowRank = lowPct <= 0 ? 0 : Math.max(25, Math.round(Math.pow(lowPct / 100, 3.0) * dict.length));
      highRank = highPct >= 100 ? dict.length : Math.max(25, Math.round(Math.pow(highPct / 100, 3.0) * dict.length));
    }

    for (const entry of dict) {
      if (entry.rank <= lowRank || entry.rank > highRank) continue;
      if (excludedRanks.has(entry.rank) || includedRanks.has(entry.rank)) continue;
      const count = potentialCountsByRank.get(entry.rank) ?? 0;
      if (hasBook && count <= 0) continue;
      next5Candidates.push({
        id: `d:${entry.rank}`,
        source: 'next5',
        kind: 'dict',
        rank: entry.rank,
        target: entry.target,
        targetStress: entry.targetStress,
        translit: entry.translit,
        translitPlain: entry.translitPlain,
        english: entry.gloss,
        posLabel: POS_LABELS[entry.pos],
        bookCount: count,
      });
    }

    next5Candidates.sort((a, b) => {
      if (b.bookCount !== a.bookCount) return b.bookCount - a.bookCount;
      return (a.rank ?? 0) - (b.rank ?? 0);
    });
  }

  const next5Total = next5Candidates.length;
  const next5Cards = next5Candidates.slice(0, maxNext5Cards);

  return {
    cards: [...blacklistCards, ...next5Cards],
    blacklistCount: blacklistCards.length,
    next5Count: next5Cards.length,
    next5Total,
    lowPct,
    highPct,
  };
}

export interface FlashcardLevelUpResult {
  prevPct: number;
  nextPct: number;
  newCutoff: number;
  clearedTempCount: number;
}

/**
 * Step the translation slider up by +5% (capped at 100%) when all flashcards in the deck
 * are completed, removing temporary flashcard adds (and any redundant pins now covered by
 * the new slider level) while preserving deliberate user pins above the new cutoff.
 */
export function applyFlashcardLevelUp(params: {
  bookPercent: number;
  includedRanks: Set<number>;
  tempFlashcardRanks: Set<number>;
  cumulativeCoverage: Uint32Array;
  dictLength: number;
  hasBook: boolean;
}): FlashcardLevelUpResult {
  const { bookPercent, includedRanks, tempFlashcardRanks, cumulativeCoverage, dictLength, hasBook } = params;
  const prevPct = Math.max(0, Math.min(100, Math.round(bookPercent)));
  const nextPct = Math.min(100, prevPct + 5);

  const newCutoff = hasBook && cumulativeCoverage.length > 1
    ? rankCutoffForPercent(nextPct, cumulativeCoverage, dictLength)
    : nextPct >= 100
      ? dictLength
      : nextPct <= 0
        ? 0
        : Math.max(25, Math.round(Math.pow(nextPct / 100, 3.0) * dictLength));

  const clearedTempCount = tempFlashcardRanks.size;
  for (const r of tempFlashcardRanks) {
    includedRanks.delete(r);
  }
  tempFlashcardRanks.clear();

  // Also tidy any non-temp pins now naturally covered by the new slider cutoff
  for (const r of Array.from(includedRanks)) {
    if (r <= newCutoff) {
      includedRanks.delete(r);
    }
  }

  return { prevPct, nextPct, newCutoff, clearedTempCount };
}

const FLASHCARDS_MODAL_ID = 'flashcards-modal-backdrop';
let keydownHandler: ((ev: KeyboardEvent) => void) | null = null;

export function isFlashcardsModalOpen(): boolean {
  return Boolean(document.getElementById(FLASHCARDS_MODAL_ID));
}

export function closeFlashcardsModal(): void {
  if (keydownHandler) {
    document.removeEventListener('keydown', keydownHandler);
    keydownHandler = null;
  }
  const el = document.getElementById(FLASHCARDS_MODAL_ID);
  if (el) el.remove();
}

export interface OpenFlashcardsOptions {
  deck: FlashcardDeck;
  meta: LanguagePackMeta | null;
  showStress: boolean;
  onMarkLearned: (card: FlashcardItem) => void;
  onMarkStillLearning: (card: FlashcardItem) => void;
  onDeckComplete?: () => FlashcardLevelUpResult | null;
  onContinueNextLevel?: () => void;
}

function makeModalBtn(
  html: string,
  className: string,
  onClick: () => void,
  title?: string
): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = className;
  b.innerHTML = html;
  if (title) b.title = title;
  b.addEventListener('click', onClick);
  return b;
}

export function openFlashcardsModal(opts: OpenFlashcardsOptions): void {
  closeFlashcardsModal();

  const { deck, meta, showStress, onMarkLearned, onMarkStillLearning, onDeckComplete, onContinueNextLevel } = opts;

  let activeFilter: FlashcardFilter = 'all';
  let sessionCards: FlashcardItem[] = deck.cards.slice();
  let index = 0;
  let flipped = false;
  let showHint = false;
  let reviewedCount = 0;
  const learnedIds = new Set<string>();
  let deckCompletedResult: FlashcardLevelUpResult | null = null;

  const backdrop = document.createElement('div');
  backdrop.id = FLASHCARDS_MODAL_ID;
  backdrop.className = 'modal-backdrop';
  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) closeFlashcardsModal();
  });

  const dialog = document.createElement('div');
  dialog.className = 'modal-card flashcard-modal';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'flashcards-modal-title');
  dialog.addEventListener('click', (ev) => ev.stopPropagation());

  const header = document.createElement('div');
  header.className = 'modal-header';
  const titleWrap = document.createElement('div');
  const title = document.createElement('h2');
  title.id = 'flashcards-modal-title';
  title.className = 'modal-title';
  title.textContent = 'Flashcards';
  const subtitle = document.createElement('div');
  subtitle.className = 'modal-subtitle';
  const next5Range = deck.lowPct < 100 ? `${deck.lowPct}%→${deck.highPct}%` : 'max';
  const next5Part =
    deck.next5Total > deck.next5Count
      ? `${deck.next5Count} of ${deck.next5Total} next 5% (${next5Range})`
      : `${deck.next5Count} next 5% (${next5Range})`;
  subtitle.textContent = `${deck.blacklistCount} blacklisted · ${next5Part}`;
  titleWrap.append(title, subtitle);

  const closeBtn = makeModalBtn(
    ICONS.x,
    'btn btn-ghost btn-icon modal-close-btn',
    () => closeFlashcardsModal(),
    'Close flashcards'
  );
  closeBtn.setAttribute('aria-label', 'Close flashcards');
  header.append(titleWrap, closeBtn);

  const body = document.createElement('div');
  body.className = 'modal-body flashcard-body';

  const footer = document.createElement('div');
  footer.className = 'modal-footer flashcard-footer';

  const rebuildSession = (shuffle = false): void => {
    const base =
      activeFilter === 'all'
        ? deck.cards
        : deck.cards.filter((c) => c.source === activeFilter);
    sessionCards = base.filter((c) => !learnedIds.has(c.id));
    if (shuffle) {
      for (let i = sessionCards.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [sessionCards[i], sessionCards[j]] = [sessionCards[j], sessionCards[i]];
      }
    }
    index = 0;
    flipped = false;
    showHint = false;
    render();
  };

  const flipCard = (): void => {
    if (sessionCards.length === 0) return;
    flipped = !flipped;
    render();
  };

  const stepCard = (delta: number): void => {
    if (sessionCards.length === 0) return;
    index = (index + delta + sessionCards.length) % sessionCards.length;
    flipped = false;
    showHint = false;
    render();
  };

  const render = (): void => {
    body.innerHTML = '';
    footer.innerHTML = '';

    // Filter tabs
    const filterRow = document.createElement('div');
    filterRow.className = 'flashcard-filters';
    const filterDefs: [FlashcardFilter, string][] = [
      ['all', `All (${deck.cards.length})`],
      ['blacklist', `Blacklist (${deck.blacklistCount})`],
      ['next5', `Next 5% (${deck.next5Count})`],
    ];
    for (const [id, label] of filterDefs) {
      const btn = makeModalBtn(
        label,
        `flashcard-filter-btn ${activeFilter === id ? 'active' : ''}`,
        () => {
          activeFilter = id;
          rebuildSession(false);
        }
      );
      filterRow.appendChild(btn);
    }
    body.appendChild(filterRow);

    if (!meta) {
      const empty = document.createElement('div');
      empty.className = 'flashcard-empty';
      empty.textContent = 'Download a language pack first to study flashcards.';
      body.appendChild(empty);
      return;
    }

    if (sessionCards.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'flashcard-empty';
      if (deckCompletedResult) {
        const { prevPct, nextPct, clearedTempCount } = deckCompletedResult;
        const clearedNote =
          clearedTempCount > 0
            ? `<br/>Cleared ${clearedTempCount} temporary dictionary add${clearedTempCount === 1 ? '' : 's'} — now built into your level.`
            : '';
        if (nextPct > prevPct) {
          empty.innerHTML = `<strong>Level up! ${prevPct}% → ${nextPct}%</strong><br/>All ${deck.cards.length} flashcard${deck.cards.length === 1 ? '' : 's'} complete.${clearedNote}`;
        } else {
          empty.innerHTML = `<strong>All flashcards complete!</strong><br/>You reviewed all ${deck.cards.length} card${deck.cards.length === 1 ? '' : 's'}.${clearedNote}`;
        }
        if (nextPct < 100 && onContinueNextLevel) {
          footer.appendChild(
            makeModalBtn(
              `Study next 5% (${nextPct}%→${Math.min(100, nextPct + 5)}%)`,
              'btn btn-primary',
              () => onContinueNextLevel()
            )
          );
        }
        footer.appendChild(
          makeModalBtn('Done', 'btn modal-secondary-btn', () => closeFlashcardsModal())
        );
      } else if (learnedIds.size > 0 && deck.cards.length > 0) {
        const remaining = deck.cards.length - learnedIds.size;
        empty.innerHTML = `<strong>${activeFilter === 'blacklist' ? 'Blacklist' : 'Next 5%'} cards complete!</strong><br/>${remaining} card${remaining === 1 ? '' : 's'} left in the full deck to step up +5%.`;
        footer.appendChild(
          makeModalBtn(`Show remaining (${remaining})`, 'btn btn-primary', () => {
            activeFilter = 'all';
            rebuildSession(false);
          })
        );
      } else {
        empty.textContent =
          activeFilter === 'blacklist'
            ? 'Your Blacklist is empty. Tap any word in the reader and choose Blacklist to add it here.'
            : activeFilter === 'next5'
              ? deck.lowPct >= 100
                ? 'You are already at 100% of the book — lower the slider to study the next 5% band.'
                : 'No unlearned words found in the next 5% band.'
              : 'No cards to study yet. Blacklist words or lower the slider below 100%.';
      }
      body.appendChild(empty);
      return;
    }

    const card = sessionCards[index];
    const progressRow = document.createElement('div');
    progressRow.className = 'flashcard-progress-row';
    const progressText = document.createElement('span');
    progressText.textContent = `Card ${index + 1} of ${sessionCards.length}`;
    const reviewedEl = document.createElement('span');
    reviewedEl.textContent = reviewedCount > 0 ? `${reviewedCount} reviewed · ${learnedIds.size} got it` : 'Tap card to flip';
    progressRow.append(progressText, reviewedEl);
    body.appendChild(progressRow);

    const track = document.createElement('div');
    track.className = 'library-progress';
    const fill = document.createElement('div');
    fill.className = 'library-progress-fill';
    fill.style.width = `${Math.round(((index + 1) / sessionCards.length) * 100)}%`;
    track.appendChild(fill);
    body.appendChild(track);

    // Main flashcard surface
    const surface = document.createElement('div');
    surface.className = `flashcard-surface ${flipped ? 'is-flipped' : ''}`;
    surface.tabIndex = 0;
    surface.setAttribute('role', 'button');
    surface.setAttribute('aria-label', flipped ? 'Hide answer' : 'Reveal translation');
    surface.addEventListener('click', (ev) => {
      if ((ev.target as HTMLElement).closest('button')) return;
      flipCard();
    });

    const cardTop = document.createElement('div');
    cardTop.className = 'flashcard-card-top';
    const srcBadge = document.createElement('span');
    srcBadge.className = `flashcard-source-badge ${card.source === 'blacklist' ? 'is-blacklist' : 'is-next5'}`;
    srcBadge.textContent = card.source === 'blacklist' ? 'Blacklist' : 'Next 5%';
    const topRight = document.createElement('div');
    topRight.className = 'flashcard-card-top-right';
    const targetDisplay = meta.hasStress && showStress ? card.targetStress : card.target;
    if (canSpeak()) {
      const spk = makeModalBtn(
        `${ICONS.volume}<span>Listen</span>`,
        'flashcard-mini-btn',
        () => speakText(targetDisplay, meta.ttsLang),
        `Pronounce in ${meta.name}`
      );
      topRight.appendChild(spk);
    }
    if (meta.hasTranslit && card.translit) {
      const trBtn = makeModalBtn(
        showHint || flipped ? 'Hide hint' : 'Translit',
        'flashcard-mini-btn',
        () => {
          showHint = !showHint;
          render();
        }
      );
      topRight.appendChild(trBtn);
    }
    cardTop.append(srcBadge, topRight);

    const center = document.createElement('div');
    center.className = 'flashcard-center';
    const wordEl = document.createElement('div');
    wordEl.className = 'flashcard-word';
    wordEl.textContent = targetDisplay;
    center.appendChild(wordEl);

    if (meta.hasTranslit && (showHint || flipped) && card.translit) {
      const trEl = document.createElement('div');
      trEl.className = 'flashcard-translit';
      trEl.textContent = showStress ? card.translit : card.translitPlain;
      center.appendChild(trEl);
    }

    if (flipped) {
      const divider = document.createElement('div');
      divider.className = 'flashcard-divider';
      const ansEl = document.createElement('div');
      ansEl.className = 'flashcard-answer';
      ansEl.textContent = card.english;
      const metaLine = document.createElement('div');
      metaLine.className = 'flashcard-meta';
      const bits: string[] = [card.posLabel];
      if (card.rank) bits.push(`#${card.rank}`);
      if (card.bookCount > 0) bits.push(`${card.bookCount}× in book`);
      metaLine.textContent = bits.join(' · ');
      center.append(divider, ansEl, metaLine);
    } else {
      const tapHint = document.createElement('div');
      tapHint.className = 'flashcard-tap-hint';
      tapHint.textContent = 'Tap to reveal English';
      center.appendChild(tapHint);
    }

    surface.append(cardTop, center);
    body.appendChild(surface);

    // Footer actions
    const navLeft = document.createElement('div');
    navLeft.className = 'flashcard-nav-group';
    navLeft.appendChild(
      makeModalBtn(ICONS.chevronLeft, 'btn modal-secondary-btn btn-icon', () => stepCard(-1), 'Previous card')
    );
    navLeft.appendChild(
      makeModalBtn('Shuffle', 'btn modal-secondary-btn', () => rebuildSession(true), 'Shuffle deck')
    );

    const studyGroup = document.createElement('div');
    studyGroup.className = 'flashcard-study-group';
    if (!flipped) {
      studyGroup.appendChild(
        makeModalBtn('Show Answer', 'btn btn-primary', () => flipCard())
      );
    } else {
      studyGroup.appendChild(
        makeModalBtn(
          'Still learning',
          'btn modal-secondary-btn',
          () => {
            onMarkStillLearning(card);
            reviewedCount++;
            // Re-queue a few positions later if there are multiple cards
            sessionCards.splice(index, 1);
            const insertAt = Math.min(sessionCards.length, index + 3);
            sessionCards.splice(insertAt, 0, card);
            if (index >= sessionCards.length) index = 0;
            flipped = false;
            showHint = false;
            render();
          },
          'Keep in Blacklist and review again shortly'
        )
      );
      studyGroup.appendChild(
        makeModalBtn(
          `${ICONS.check}<span>Got it</span>`,
          'btn btn-primary',
          () => {
            onMarkLearned(card);
            learnedIds.add(card.id);
            reviewedCount++;
            sessionCards.splice(index, 1);
            if (index >= sessionCards.length) index = 0;
            flipped = false;
            showHint = false;
            if (
              !deckCompletedResult &&
              deck.cards.length > 0 &&
              deck.cards.every((c) => learnedIds.has(c.id))
            ) {
              deckCompletedResult = onDeckComplete?.() ?? {
                prevPct: deck.lowPct,
                nextPct: deck.highPct,
                newCutoff: 0,
                clearedTempCount: 0,
              };
            }
            render();
          },
          card.source === 'blacklist'
            ? 'Remove from Blacklist and keep translated'
            : 'Temporarily add to your dictionary (cleared once you complete this +5% deck)'
        )
      );
    }

    const nextBtn = makeModalBtn(ICONS.chevronRight, 'btn modal-secondary-btn btn-icon', () => stepCard(1), 'Next card');
    footer.append(navLeft, studyGroup, nextBtn);
  };

  keydownHandler = (ev: KeyboardEvent): void => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      closeFlashcardsModal();
    } else if (ev.key === ' ' || ev.key === 'Enter') {
      ev.preventDefault();
      flipCard();
    } else if (ev.key === 'ArrowRight') {
      ev.preventDefault();
      stepCard(1);
    } else if (ev.key === 'ArrowLeft') {
      ev.preventDefault();
      stepCard(-1);
    }
  };
  document.addEventListener('keydown', keydownHandler);

  dialog.append(header, body, footer);
  backdrop.appendChild(dialog);
  document.body.appendChild(backdrop);
  render();
}
