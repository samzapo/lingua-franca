/**
 * Reconstruct the original English text from a browser DOM selection inside the reader,
 * even when the selection spans a mix of woven Russian spans and plain English text.
 */
export interface ExtractedSelection {
  originalText: string;
  displayText: string;
  hadRussian: boolean;
  hadEnglish: boolean;
  rect: DOMRect;
}

const EDGE_PUNCT_RE = /^[\s"“”'‘’()[\]{},;:!?…—–.]+|[\s"“”'‘’()[\]{},;:!?…—–.]+$/g;

export function cleanSelectionPhrase(raw: string): string {
  return raw.replace(/\s+/g, ' ').replace(EDGE_PUNCT_RE, '').trim();
}

function getEnclosingRuWord(node: Node, root: HTMLElement): HTMLElement | null {
  let cur: Node | null = node.nodeType === 1 ? node : node.parentNode;
  while (cur && cur !== root) {
    if (cur.nodeType === 1) {
      const el = cur as HTMLElement;
      if (el.classList.contains('ru-word') || el.classList.contains('peeked-target')) {
        return el;
      }
    }
    cur = cur.parentNode;
  }
  return null;
}

function isHiddenHelper(node: Node, root: HTMLElement): boolean {
  let cur: Node | null = node.nodeType === 1 ? node : node.parentNode;
  while (cur && cur !== root) {
    if (cur.nodeType === 1) {
      const el = cur as HTMLElement;
      const tag = el.tagName.toLowerCase();
      if (tag === 'rt' || tag === 'rp' || el.classList.contains('inline-gloss') || el.classList.contains('para-peek-btn')) {
        return true;
      }
    }
    cur = cur.parentNode;
  }
  return false;
}

function getEnclosingNeuralBlock(node: Node, root: HTMLElement): HTMLElement | null {
  let cur: Node | null = node.nodeType === 1 ? node : node.parentNode;
  while (cur && cur !== root) {
    if (cur.nodeType === 1 && (cur as HTMLElement).classList.contains('neural-block')) {
      return cur as HTMLElement;
    }
    cur = cur.parentNode;
  }
  return null;
}

export function extractOriginalFromSelection(root: HTMLElement): ExtractedSelection | null {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;

  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer) && range.commonAncestorContainer !== root) {
    // Allow when the ancestor *contains* root (e.g. select inside viewport) only if intersection is non-empty
    if (!range.intersectsNode(root)) return null;
  }

  // Ignore selections inside UI banners/buttons/nav inside the paper
  const startEl =
    range.startContainer.nodeType === 1
      ? (range.startContainer as HTMLElement)
      : range.startContainer.parentElement;
  if (
    startEl?.closest('.neural-banner') ||
    startEl?.closest('.chapter-meta') ||
    startEl?.closest('.chapter-end-nav')
  ) {
    return null;
  }

  const displayText = sel.toString().replace(/\s+/g, ' ').trim();
  if (!displayText) return null;

  // If the entire selection sits inside a single plain (un-annotated) Neural AI translated block,
  // use the displayed selection or block's stored original English text.
  // Annotated Reverse Diglot blocks contain .ru-word / .fallback-en-word spans and fall through to walk().
  const startNeural = getEnclosingNeuralBlock(range.startContainer, root);
  const endNeural = getEnclosingNeuralBlock(range.endContainer, root);
  if (startNeural && startNeural === endNeural) {
    const isShowingOrig = startNeural.classList.contains('showing-orig');
    const hasReverseTokens =
      !isShowingOrig &&
      startNeural.querySelector('.ru-word, .fallback-en-word') !== null;
    if (!hasReverseTokens) {
      const src = startNeural.dataset.neuralSrc || displayText;
      const clean = cleanSelectionPhrase(isShowingOrig ? displayText : src);
      if (!clean) return null;
      const rect = range.getBoundingClientRect();
      return {
        originalText: clean.slice(0, 220),
        displayText: displayText.slice(0, 220),
        hadRussian: !isShowingOrig,
        hadEnglish: isShowingOrig,
        rect,
      };
    }
  }

  // If the entire selection sits inside a single woven Russian span, return its exact original English text.
  const startRu = getEnclosingRuWord(range.startContainer, root);
  const endRu = getEnclosingRuWord(range.endContainer, root);
  if (startRu && startRu === endRu && startRu.dataset.orig) {
    const clean = cleanSelectionPhrase(startRu.dataset.orig);
    if (!clean) return null;
    return {
      originalText: clean,
      displayText,
      hadRussian: true,
      hadEnglish: false,
      rect: range.getBoundingClientRect(),
    };
  }

  // Walk all nodes intersecting the range, replacing every .ru-word span with its dataset.orig
  const parts: string[] = [];
  const visitedRu = new Set<HTMLElement>();
  let hadRussian = false;
  let hadEnglish = false;

  const walk = (node: Node): void => {
    if (!range.intersectsNode(node)) return;

    if (node.nodeType === 1) {
      const el = node as HTMLElement;
      const tag = el.tagName.toLowerCase();
      if (
        tag === 'rt' ||
        tag === 'rp' ||
        el.classList.contains('inline-gloss') ||
        el.classList.contains('para-peek-btn') ||
        el.classList.contains('neural-banner') ||
        el.classList.contains('chapter-meta') ||
        el.classList.contains('chapter-end-nav')
      ) {
        return;
      }
      if (el.classList.contains('ru-word') || el.classList.contains('peeked-target')) {
        if (!visitedRu.has(el)) {
          visitedRu.add(el);
          const orig = el.dataset.orig || el.textContent || '';
          if (orig) {
            parts.push(orig);
            hadRussian = true;
          }
        }
        return;
      }
      for (let i = 0; i < el.childNodes.length; i++) {
        walk(el.childNodes[i]);
      }
      return;
    }

    if (node.nodeType === 3) {
      if (isHiddenHelper(node, root)) return;
      const ruOwner = getEnclosingRuWord(node, root);
      if (ruOwner) {
        if (!visitedRu.has(ruOwner)) {
          visitedRu.add(ruOwner);
          const orig = ruOwner.dataset.orig || node.textContent || '';
          if (orig) {
            parts.push(orig);
            hadRussian = true;
          }
        }
        return;
      }

      const raw = node.textContent || '';
      const start = node === range.startContainer ? range.startOffset : 0;
      const end = node === range.endContainer ? range.endOffset : raw.length;
      const slice = raw.slice(Math.max(0, start), Math.min(raw.length, end));
      if (slice) {
        parts.push(slice);
        if (/[A-Za-z]/.test(slice)) hadEnglish = true;
      }
    }
  };

  walk(range.commonAncestorContainer);

  const originalText = cleanSelectionPhrase(parts.join(''));
  if (!originalText || originalText.length > 220) return null;
  // Require at least one Latin letter so bare punctuation/numbers don't open the card
  if (!/[A-Za-z]/.test(originalText)) return null;

  return {
    originalText,
    displayText: displayText.slice(0, 220),
    hadRussian,
    hadEnglish,
    rect: range.getBoundingClientRect(),
  };
}
