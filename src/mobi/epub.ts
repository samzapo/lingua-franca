import { countWords, extractBlocksFromHtml } from './html';
import type { BookChapter, ParsedBook } from './types';
import { ZipArchive } from './zip';

export class EpubParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EpubParseError';
  }
}

/** Resolve a relative href against a POSIX directory path inside the EPUB archive. */
export function resolveEpubPath(baseDir: string, href: string): string {
  const withoutFrag = href.split('#')[0].split('?')[0];
  let decoded = withoutFrag;
  try {
    decoded = decodeURIComponent(withoutFrag);
  } catch {
    // Keep original if percent-encoding is malformed
  }
  if (decoded.startsWith('/')) {
    return normalizePosix(decoded.slice(1));
  }
  const joined = baseDir ? `${baseDir}/${decoded}` : decoded;
  return normalizePosix(joined);
}

function dirnamePosix(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx === -1 ? '' : path.slice(0, idx);
}

function normalizePosix(path: string): string {
  const parts = path.split('/');
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      out.pop();
    } else {
      out.push(part);
    }
  }
  return out.join('/');
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)));
}

function getTagText(xml: string, tagPattern: string): string | undefined {
  const re = new RegExp(`<(?:[a-zA-Z0-9_-]+:)?${tagPattern}\\b[^>]*>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${tagPattern}>`, 'i');
  const m = xml.match(re);
  if (!m) return undefined;
  const cleaned = decodeXmlEntities(m[1].replace(/<[^>]+>/g, '').trim());
  return cleaned || undefined;
}

function getAttr(tag: string, attrName: string): string | undefined {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const m = tag.match(re);
  if (!m) return undefined;
  return decodeXmlEntities(m[1] ?? m[2] ?? '');
}

function parseContainerOpfPath(containerXml: string): string | undefined {
  const m = containerXml.match(/<rootfile\b[^>]*>/i);
  if (!m) return undefined;
  return getAttr(m[0], 'full-path');
}

interface ManifestItem {
  id: string;
  href: string;
  mediaType: string;
  properties: string;
}

interface OpfPackage {
  title?: string;
  author?: string;
  publisher?: string;
  language?: string;
  description?: string;
  manifest: Map<string, ManifestItem>;
  spineIds: string[];
  tocId?: string;
}

function parseOpf(opfXml: string): OpfPackage {
  const manifest = new Map<string, ManifestItem>();
  const itemRe = /<item\b[^>]*\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = itemRe.exec(opfXml)) !== null) {
    const tag = m[0];
    const id = getAttr(tag, 'id');
    const href = getAttr(tag, 'href');
    if (!id || !href) continue;
    manifest.set(id, {
      id,
      href,
      mediaType: (getAttr(tag, 'media-type') || '').toLowerCase(),
      properties: (getAttr(tag, 'properties') || '').toLowerCase(),
    });
  }

  const spineTagMatch = opfXml.match(/<spine\b[^>]*>/i);
  const tocId = spineTagMatch ? getAttr(spineTagMatch[0], 'toc') : undefined;

  const spineIds: string[] = [];
  const spineMatch = opfXml.match(/<spine\b[^>]*>([\s\S]*?)<\/spine>/i);
  if (spineMatch) {
    const refRe = /<itemref\b[^>]*\/?>/gi;
    while ((m = refRe.exec(spineMatch[1])) !== null) {
      const idref = getAttr(m[0], 'idref');
      if (idref) spineIds.push(idref);
    }
  }

  return {
    title: getTagText(opfXml, 'title'),
    author: getTagText(opfXml, 'creator'),
    publisher: getTagText(opfXml, 'publisher'),
    language: getTagText(opfXml, 'language'),
    description: getTagText(opfXml, 'description'),
    manifest,
    spineIds,
    tocId,
  };
}

function parseNcxTitles(ncxXml: string, ncxDir: string): Map<string, string> {
  const map = new Map<string, string>();
  const navPointRe = /<navPoint\b[^>]*>([\s\S]*?)<content\b([^>]*)\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = navPointRe.exec(ncxXml)) !== null) {
    const labelBlock = m[1];
    const contentAttrs = m[2];
    const text = getTagText(labelBlock, 'text');
    const src = getAttr(`<content ${contentAttrs}>`, 'src');
    if (!text || !src) continue;
    const resolved = resolveEpubPath(ncxDir, src).toLowerCase();
    if (!map.has(resolved)) {
      map.set(resolved, text);
    }
  }
  return map;
}

function parseNavXhtmlTitles(navHtml: string, navDir: string): Map<string, string> {
  const map = new Map<string, string>();
  const tocMatch =
    navHtml.match(/<nav\b[^>]*epub:type\s*=\s*["']toc["'][^>]*>([\s\S]*?)<\/nav>/i) ||
    navHtml.match(/<nav\b[^>]*>([\s\S]*?)<\/nav>/i);
  if (!tocMatch) return map;

  const anchorRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = anchorRe.exec(tocMatch[1])) !== null) {
    const href = getAttr(`<a ${m[1]}>`, 'href');
    const text = decodeXmlEntities(m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
    if (!href || !text) continue;
    const resolved = resolveEpubPath(navDir, href).toLowerCase();
    if (!map.has(resolved)) {
      map.set(resolved, text);
    }
  }
  return map;
}

function hasContentDrm(encryptionXml: string): boolean {
  // Font obfuscation (Adobe/IDPF) uses encryption.xml without locking readable book text.
  const encBlocks = encryptionXml.match(/<EncryptedData\b[\s\S]*?<\/EncryptedData>/gi) || [];
  for (const blk of encBlocks) {
    const lower = blk.toLowerCase();
    const isFontObfuscation =
      lower.includes('font-mangling') ||
      lower.includes('idpf.org/2008/embedding') ||
      lower.includes('ns.adobe.com/pdf/enc#rc') ||
      lower.includes('.ttf') ||
      lower.includes('.otf') ||
      lower.includes('.woff');
    if (!isFontObfuscation && (lower.includes('.xhtml') || lower.includes('.html') || lower.includes('.htm'))) {
      return true;
    }
  }
  return false;
}

function hashSeed(seed: string, length: number): string {
  let h = 2166136261;
  const sample = seed.slice(0, 4096) + ':' + length;
  for (let i = 0; i < sample.length; i++) {
    h ^= sample.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 'ep_' + (h >>> 0).toString(36);
}

export async function parseEpubBuffer(buffer: ArrayBuffer, fileName = 'book.epub'): Promise<ParsedBook> {
  const zip = new ZipArchive(buffer);
  const warnings: string[] = [];

  if (zip.has('META-INF/encryption.xml')) {
    const encXml = await zip.readText('META-INF/encryption.xml');
    if (hasContentDrm(encXml)) {
      throw new EpubParseError(
        'This EPUB is DRM-protected (encrypted). Please open a DRM-free .epub, .mobi, .prc, .azw, .html, or .txt file.'
      );
    }
  }

  let opfPath: string | undefined;
  if (zip.has('META-INF/container.xml')) {
    const containerXml = await zip.readText('META-INF/container.xml');
    opfPath = parseContainerOpfPath(containerXml);
  }
  if (!opfPath || !zip.findEntryCaseInsensitive(opfPath)) {
    opfPath = zip.listNames().find((n) => n.toLowerCase().endsWith('.opf'));
  }
  if (!opfPath) {
    throw new EpubParseError('Could not find an OPF package file inside this EPUB.');
  }

  const opfDir = dirnamePosix(opfPath);
  const opfXml = await zip.readText(opfPath);
  const opf = parseOpf(opfXml);

  if (opf.spineIds.length === 0) {
    throw new EpubParseError('This EPUB does not declare any reading chapters in its spine.');
  }

  // Extract chapter titles from EPUB 3 nav.xhtml or EPUB 2 toc.ncx
  let tocTitles = new Map<string, string>();
  const navItem = Array.from(opf.manifest.values()).find((it) =>
    it.properties.split(/\s+/).includes('nav')
  );
  if (navItem) {
    const navPath = resolveEpubPath(opfDir, navItem.href);
    if (zip.findEntryCaseInsensitive(navPath)) {
      const navHtml = await zip.readText(navPath);
      tocTitles = parseNavXhtmlTitles(navHtml, dirnamePosix(navPath));
    }
  }
  if (tocTitles.size === 0) {
    const ncxItem =
      (opf.tocId ? opf.manifest.get(opf.tocId) : undefined) ||
      Array.from(opf.manifest.values()).find(
        (it) =>
          it.mediaType === 'application/x-dtbncx+xml' || it.href.toLowerCase().endsWith('.ncx')
      );
    if (ncxItem) {
      const ncxPath = resolveEpubPath(opfDir, ncxItem.href);
      if (zip.findEntryCaseInsensitive(ncxPath)) {
        const ncxXml = await zip.readText(ncxPath);
        tocTitles = parseNcxTitles(ncxXml, dirnamePosix(ncxPath));
      }
    }
  }

  const chapters: BookChapter[] = [];
  let totalWords = 0;
  let lastHeadingTitle = '';

  for (const idref of opf.spineIds) {
    const item = opf.manifest.get(idref);
    if (!item) continue;
    const isHtml =
      item.mediaType.includes('html') ||
      item.mediaType.includes('xml') ||
      /\.(xhtml|html|htm)$/i.test(item.href);
    if (!isHtml) continue;

    const fullPath = resolveEpubPath(opfDir, item.href);
    if (!zip.findEntryCaseInsensitive(fullPath)) {
      warnings.push(`Skipped missing spine entry: ${fullPath}`);
      continue;
    }

    const rawXhtml = await zip.readText(fullPath);
    const { blocks } = extractBlocksFromHtml(rawXhtml);
    const wc = blocks.reduce((acc, b) => acc + countWords(b.text), 0);
    if (wc === 0) continue; // Skip image-only cover/divider pages

    const tocTitle = tocTitles.get(fullPath.toLowerCase());
    const headingBlock = blocks.find(
      (b) => b.kind === 'heading1' || b.kind === 'heading2' || b.kind === 'heading3'
    );
    let title = tocTitle || headingBlock?.text || '';
    if (!title) {
      if (lastHeadingTitle && /split_\d+/i.test(fullPath)) {
        title = `${lastHeadingTitle} (cont.)`;
      } else {
        title = `Section ${chapters.length + 1}`;
      }
    } else {
      lastHeadingTitle = title;
    }

    chapters.push({
      id: `ch-${chapters.length + 1}`,
      title: title.slice(0, 120),
      blocks,
      wordCount: wc,
    });
    totalWords += wc;
  }

  if (chapters.length === 0 || totalWords === 0) {
    throw new EpubParseError('Parsed the EPUB successfully, but no readable text chapters were found.');
  }

  const fallbackTitle = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  const title = opf.title || fallbackTitle || 'Untitled Book';

  return {
    id: hashSeed(title + ':' + (opf.author || ''), buffer.byteLength),
    metadata: {
      title,
      author: opf.author || 'Unknown Author',
      publisher: opf.publisher,
      description: opf.description,
      language: opf.language,
      format: 'epub',
      encoding: 'UTF-8',
      compression: 'ZIP / Deflate',
    },
    chapters,
    totalWords,
    warnings,
  };
}
