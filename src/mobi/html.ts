import type { BlockKind, BookBlock, BookChapter, InlineStyle, TextRun } from './types';

const WORD_RE = /[A-Za-z]+(?:['’][A-Za-z]+)?/g;
const MAX_AUTO_CHAPTER_WORDS = 3500;

export function countWords(text: string): number {
  const m = text.match(WORD_RE);
  return m ? m.length : 0;
}

function normalizeWhitespace(s: string): string {
  return s.replace(/\u00a0/g, ' ').replace(/[ \t\r\n]+/g, ' ');
}

function combineStyle(parent: InlineStyle, isItalic: boolean, isBold: boolean): InlineStyle {
  const italic = isItalic || parent === 'italic' || parent === 'bold-italic';
  const bold = isBold || parent === 'bold' || parent === 'bold-italic';
  if (italic && bold) return 'bold-italic';
  if (italic) return 'italic';
  if (bold) return 'bold';
  return 'normal';
}

function pushRun(runs: TextRun[], text: string, style: InlineStyle): void {
  if (!text) return;
  const normalized = normalizeWhitespace(text);
  if (!normalized) return;
  if (runs.length > 0 && runs[runs.length - 1].style === style) {
    runs[runs.length - 1].text += normalized;
  } else {
    runs.push({ text: normalized, style });
  }
}

function trimRuns(runs: TextRun[]): TextRun[] {
  if (runs.length === 0) return [];
  const copy = runs.map((r) => ({ ...r }));
  copy[0].text = copy[0].text.replace(/^\s+/, '');
  copy[copy.length - 1].text = copy[copy.length - 1].text.replace(/\s+$/, '');
  return copy.filter((r) => r.text.length > 0);
}

function extractInlineRuns(node: Node, style: InlineStyle, out: TextRun[]): void {
  if (node.nodeType === 3) {
    pushRun(out, node.textContent || '', style);
    return;
  }
  if (node.nodeType !== 1) return;
  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  if (tag === 'script' || tag === 'style' || tag === 'head' || tag === 'title' || tag === 'noscript') {
    return;
  }
  if (tag === 'br') {
    pushRun(out, ' ', style);
    return;
  }
  const nextStyle = combineStyle(
    style,
    tag === 'em' || tag === 'i' || tag === 'cite',
    tag === 'strong' || tag === 'b'
  );
  for (let i = 0; i < el.childNodes.length; i++) {
    extractInlineRuns(el.childNodes[i], nextStyle, out);
  }
}

function makeBlock(kind: BlockKind, runs: TextRun[]): BookBlock | null {
  if (kind === 'divider') {
    return { kind, runs: [], text: '' };
  }
  const trimmed = trimRuns(runs);
  const text = trimmed.map((r) => r.text).join('').trim();
  if (!text) return null;
  return { kind, runs: trimmed, text };
}

function looksLikeChapterHeading(text: string): boolean {
  const t = text.trim();
  if (!t || t.length > 90) return false;
  return /^(chapter|part|book|prologue|epilogue|preface|introduction|appendix|act|scene|section)\b/i.test(t) ||
    /^(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV|XVI|XVII|XVIII|XIX|XX|[0-9]+)[.:\s]*$/.test(t);
}

function splitLongChapter(blocks: BookBlock[], fallbackTitle: string): BookChapter[] {
  const chapters: BookChapter[] = [];
  let current: BookBlock[] = [];
  let currentWords = 0;
  let partNum = 1;

  for (const b of blocks) {
    const bw = countWords(b.text);
    if (currentWords >= MAX_AUTO_CHAPTER_WORDS && b.kind !== 'heading1' && b.kind !== 'heading2') {
      chapters.push({
        id: `ch-${chapters.length + 1}`,
        title: partNum === 1 ? fallbackTitle : `${fallbackTitle} (Part ${partNum})`,
        blocks: current,
        wordCount: currentWords,
      });
      partNum++;
      current = [];
      currentWords = 0;
    }
    current.push(b);
    currentWords += bw;
  }

  if (current.length > 0) {
    chapters.push({
      id: `ch-${chapters.length + 1}`,
      title: partNum === 1 ? fallbackTitle : `${fallbackTitle} (Part ${partNum})`,
      blocks: current,
      wordCount: currentWords,
    });
  }

  return chapters;
}

/**
 * Extract structured blocks from HTML/XHTML content, returning pagebreak indices as well.
 * Uses DOMParser when available (browser) so untrusted scripts are never executed.
 */
export function extractBlocksFromHtml(rawHtml: string): {
  blocks: BookBlock[];
  breakIndices: Set<number>;
} {
  // Strip XML prolog and replace Mobipocket custom pagebreak tag with a standard divider marker
  const cleaned = rawHtml
    .replace(/<\?xml[^>]*\?>/gi, '')
    .replace(/<mbp:pagebreak\s*\/?>/gi, '<hr data-mbp-break="1" />')
    .replace(/<mbp:section[^>]*>/gi, '')
    .replace(/<\/mbp:section>/gi, '')
    .replace(/<br\s*\/?>\s*<br\s*\/?>/gi, '</p><p>');

  if (typeof DOMParser === 'undefined') {
    // Minimal fallback for non-DOM environments (Node unit tests without jsdom)
    const bodyOnly = cleaned
      .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, '')
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
    const stripped = bodyOnly
      .replace(/<hr[^>]*data-mbp-break="1"[^>]*>/gi, '\n\n===PAGEBREAK===\n\n')
      .replace(/<(h[1-3]|p|div|li|blockquote)[^>]*>/gi, '\n\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
      .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)));
    const fallbackBlocks: BookBlock[] = [];
    const fallbackBreaks = new Set<number>();
    const sections = stripped.split(/\n\s*===PAGEBREAK===\s*\n/);
    for (let s = 0; s < sections.length; s++) {
      if (s > 0 && fallbackBlocks.length > 0) fallbackBreaks.add(fallbackBlocks.length);
      const paras = sections[s]
        .split(/\r?\n\s*\r?\n+/)
        .map((p) => p.replace(/\s+/g, ' ').trim())
        .filter((p) => p.length > 0);
      for (const para of paras) {
        const kind: BlockKind = looksLikeChapterHeading(para) ? 'heading2' : 'paragraph';
        fallbackBlocks.push({
          kind,
          runs: [{ text: para, style: 'normal' }],
          text: para,
        });
      }
    }
    return { blocks: fallbackBlocks, breakIndices: fallbackBreaks };
  }

  const doc = new DOMParser().parseFromString(cleaned, 'text/html');
  const body = doc.body;
  const blocks: BookBlock[] = [];
  const breakIndices = new Set<number>();

  let pendingRuns: TextRun[] = [];
  const flushPending = (): void => {
    const blk = makeBlock('paragraph', pendingRuns);
    if (blk) blocks.push(blk);
    pendingRuns = [];
  };

  const walk = (node: Node): void => {
    if (node.nodeType === 3) {
      pushRun(pendingRuns, node.textContent || '', 'normal');
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    const tag = el.tagName.toLowerCase();

    if (tag === 'script' || tag === 'style' || tag === 'head' || tag === 'title' || tag === 'noscript' || tag === 'svg') {
      return;
    }

    if (tag === 'hr') {
      flushPending();
      if (el.getAttribute('data-mbp-break') === '1') {
        breakIndices.add(blocks.length);
      } else {
        blocks.push({ kind: 'divider', runs: [], text: '' });
      }
      return;
    }

    if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4') {
      flushPending();
      const runs: TextRun[] = [];
      extractInlineRuns(el, 'normal', runs);
      const kind: BlockKind = tag === 'h1' ? 'heading1' : tag === 'h2' ? 'heading2' : 'heading3';
      const blk = makeBlock(kind, runs);
      if (blk) blocks.push(blk);
      return;
    }

    if (tag === 'blockquote') {
      flushPending();
      const runs: TextRun[] = [];
      extractInlineRuns(el, 'normal', runs);
      const blk = makeBlock('blockquote', runs);
      if (blk) blocks.push(blk);
      return;
    }

    if (tag === 'li') {
      flushPending();
      const runs: TextRun[] = [];
      extractInlineRuns(el, 'normal', runs);
      const blk = makeBlock('list-item', runs);
      if (blk) blocks.push(blk);
      return;
    }

    if (tag === 'p' || tag === 'center') {
      flushPending();
      // Some older MOBIs nest block tags inside <p> or <center>
      const hasBlockChild = Array.from(el.children).some((c) =>
        ['p', 'div', 'h1', 'h2', 'h3', 'h4', 'hr', 'blockquote', 'ul', 'ol'].includes(c.tagName.toLowerCase())
      );
      if (hasBlockChild) {
        for (let i = 0; i < el.childNodes.length; i++) walk(el.childNodes[i]);
        flushPending();
      } else {
        const runs: TextRun[] = [];
        extractInlineRuns(el, 'normal', runs);
        const text = runs.map((r) => r.text).join('').trim();
        const isHeadingLike = tag === 'center' && text.length > 0 && text.length < 80;
        const kind: BlockKind = isHeadingLike && looksLikeChapterHeading(text) ? 'heading2' : 'paragraph';
        const blk = makeBlock(kind, runs);
        if (blk) blocks.push(blk);
      }
      return;
    }

    if (tag === 'div' || tag === 'section' || tag === 'article' || tag === 'main' || tag === 'ul' || tag === 'ol') {
      flushPending();
      for (let i = 0; i < el.childNodes.length; i++) walk(el.childNodes[i]);
      flushPending();
      return;
    }

    if (tag === 'br') {
      pushRun(pendingRuns, ' ', 'normal');
      return;
    }

    // Inline element at top-level
    const isItalic = tag === 'em' || tag === 'i' || tag === 'cite';
    const isBold = tag === 'strong' || tag === 'b';
    const style = combineStyle('normal', isItalic, isBold);
    const runs: TextRun[] = [];
    extractInlineRuns(el, style, runs);
    for (const r of runs) pushRun(pendingRuns, r.text, r.style);
  };

  for (let i = 0; i < body.childNodes.length; i++) {
    walk(body.childNodes[i]);
  }
  flushPending();

  // Promote short standalone "Chapter N" paragraphs to heading2
  for (const b of blocks) {
    if (b.kind === 'paragraph' && looksLikeChapterHeading(b.text) && b.text.length <= 70) {
      b.kind = 'heading2';
    }
  }

  return { blocks, breakIndices };
}

/**
 * Convert raw MOBI HTML into safe, structured chapters and blocks.
 * Uses DOMParser when available (browser) so untrusted scripts are never executed.
 */
export function htmlToBook(rawHtml: string, bookTitle = 'Book'): BookChapter[] {
  const { blocks, breakIndices } = extractBlocksFromHtml(rawHtml);

  // Group blocks into chapters
  const rawChapters: { title: string; blocks: BookBlock[] }[] = [];
  let currentBlocks: BookBlock[] = [];
  let currentTitle = '';

  const commitChapter = (): void => {
    const meaningful = currentBlocks.filter((b) => b.kind !== 'divider');
    if (meaningful.length === 0) {
      currentBlocks = [];
      currentTitle = '';
      return;
    }
    const title = currentTitle || (rawChapters.length === 0 ? bookTitle : `Section ${rawChapters.length + 1}`);
    rawChapters.push({ title, blocks: currentBlocks });
    currentBlocks = [];
    currentTitle = '';
  };

  for (let i = 0; i < blocks.length; i++) {
    const blk = blocks[i];
    const isPageBreak = breakIndices.has(i);
    const isMajorHeading = blk.kind === 'heading1' || blk.kind === 'heading2';

    if ((isPageBreak || isMajorHeading) && currentBlocks.some((b) => b.kind !== 'divider')) {
      const currentWords = currentBlocks.reduce((acc, b) => acc + countWords(b.text), 0);
      // Avoid tiny single-heading stub chapters on consecutive h1 + h2 titles
      if (currentWords >= 40 || isPageBreak) {
        commitChapter();
      }
    }

    if (isMajorHeading && !currentTitle) {
      currentTitle = blk.text;
    }
    currentBlocks.push(blk);
  }
  commitChapter();

  if (rawChapters.length === 0) {
    return [];
  }

  // If the book ended up as a single giant chapter, split into comfortable sections
  const finalChapters: BookChapter[] = [];
  for (const ch of rawChapters) {
    const wc = ch.blocks.reduce((acc, b) => acc + countWords(b.text), 0);
    if (wc > MAX_AUTO_CHAPTER_WORDS * 1.6 && rawChapters.length === 1) {
      finalChapters.push(...splitLongChapter(ch.blocks, ch.title));
    } else {
      finalChapters.push({
        id: `ch-${finalChapters.length + 1}`,
        title: ch.title,
        blocks: ch.blocks,
        wordCount: wc,
      });
    }
  }

  return finalChapters;
}

export function plainTextToBook(text: string, bookTitle = 'Book'): BookChapter[] {
  const sections = text.split(/\n\s*===PAGEBREAK===\s*\n/);
  const chapters: BookChapter[] = [];

  for (const sec of sections) {
    const paragraphs = sec
      .split(/\r?\n\s*\r?\n+/)
      .map((p) => p.replace(/\s+/g, ' ').trim())
      .filter((p) => p.length > 0);

    if (paragraphs.length === 0) continue;

    let currentBlocks: BookBlock[] = [];
    let currentTitle = '';

    const flush = (): void => {
      if (currentBlocks.length === 0) return;
      const wc = currentBlocks.reduce((acc, b) => acc + countWords(b.text), 0);
      const title = currentTitle || (chapters.length === 0 ? bookTitle : `Section ${chapters.length + 1}`);
      chapters.push({
        id: `ch-${chapters.length + 1}`,
        title,
        blocks: currentBlocks,
        wordCount: wc,
      });
      currentBlocks = [];
      currentTitle = '';
    };

    for (const para of paragraphs) {
      if (looksLikeChapterHeading(para)) {
        if (currentBlocks.length > 0) flush();
        currentTitle = para;
        currentBlocks.push({
          kind: 'heading2',
          runs: [{ text: para, style: 'normal' }],
          text: para,
        });
      } else {
        currentBlocks.push({
          kind: 'paragraph',
          runs: [{ text: para, style: 'normal' }],
          text: para,
        });
      }
    }
    flush();
  }

  if (chapters.length === 1 && chapters[0].wordCount > MAX_AUTO_CHAPTER_WORDS * 1.6) {
    return splitLongChapter(chapters[0].blocks, chapters[0].title);
  }

  return chapters;
}
