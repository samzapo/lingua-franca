#!/usr/bin/env node
/**
 * Deterministic content licensing audit for Mixlingual.
 *
 * Checks:
 *   1. No ebook or PDF binaries are tracked in Git.
 *   2. Every `previewText` (src/vocab/languages.ts) and `DEFAULT_PREVIEW_TEXT`
 *      (src/main.ts) comes verbatim from an approved sample in src/samples/books.ts.
 *   3. Every sample book title in src/samples/books.ts is registered in THIRD_PARTY_NOTICES.md.
 *   4. Every data pack under public/packs/*.json is attributed in both
 *      DATA_LICENSE.md and THIRD_PARTY_NOTICES.md.
 *   5. No unvetted long multi-sentence string literals (>= 160 chars) appear in
 *      src/ or tests/ outside src/samples/books.ts and approved UI/license copy.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const errors = [];
const warnings = [];

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function normalizeProse(raw) {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/\\(['"`])/g, '$1')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function unescapeJsString(str) {
  return str
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\'/g, "'")
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');
}

function stripTrailingClausePunct(s) {
  return s.replace(/[.…]+$/, '').trim();
}

function isApprovedExcerpt(candidate, sampleCorpus) {
  const norm = normalizeProse(candidate);
  if (!norm) return true;
  if (sampleCorpus.includes(norm)) return true;
  const trimmed = stripTrailingClausePunct(norm);
  return trimmed.length >= 20 && sampleCorpus.includes(trimmed);
}

// 1. Check tracked files for forbidden ebook / document binaries
const FORBIDDEN_EXT_RE = /\.(epub|mobi|prc|azw|azw3|fb2|pdf)$/i;
let trackedFiles = [];
try {
  const out = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' });
  trackedFiles = out.split(/\r?\n/).filter(Boolean);
} catch {
  warnings.push('Could not run `git ls-files`; skipping tracked-file binary check.');
}

for (const file of trackedFiles) {
  if (FORBIDDEN_EXT_RE.test(file)) {
    errors.push(`[binary] Forbidden ebook/document file tracked in Git: ${file}`);
  }
}

// Load sample corpus and registries
const samplesSrc = readText('src/samples/books.ts');
const sampleCorpus = normalizeProse(samplesSrc);
const notices = readText('THIRD_PARTY_NOTICES.md');
const dataLicense = readText('DATA_LICENSE.md');

// 2. Check previewText in src/vocab/languages.ts & DEFAULT_PREVIEW_TEXT in src/main.ts
const languagesSrc = readText('src/vocab/languages.ts');
const previewPropRe = /previewText:\s*(?:'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)")/g;
let previewCount = 0;
for (const m of languagesSrc.matchAll(previewPropRe)) {
  previewCount++;
  const value = unescapeJsString(m[1] ?? m[2] ?? '');
  if (!isApprovedExcerpt(value, sampleCorpus)) {
    errors.push(
      `[preview] src/vocab/languages.ts previewText is not a verbatim excerpt from src/samples/books.ts: "${value.slice(0, 80)}..."`
    );
  }
}
if (previewCount === 0) {
  errors.push('[preview] No previewText entries found in src/vocab/languages.ts');
}

const mainSrc = readText('src/main.ts');
const defaultPreviewRe = /const\s+DEFAULT_PREVIEW_TEXT\s*=\s*(?:'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)")/;
const dm = mainSrc.match(defaultPreviewRe);
if (!dm) {
  errors.push('[preview] DEFAULT_PREVIEW_TEXT not found in src/main.ts');
} else {
  const value = unescapeJsString(dm[1] ?? dm[2] ?? '');
  if (!isApprovedExcerpt(value, sampleCorpus)) {
    errors.push(
      `[preview] src/main.ts DEFAULT_PREVIEW_TEXT is not a verbatim excerpt from src/samples/books.ts: "${value.slice(0, 80)}..."`
    );
  }
}

// 3. Check every sample book title is documented in THIRD_PARTY_NOTICES.md
const sampleTitleRe = /\btitle:\s*(?:'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)")/g;
const sampleTitles = [];
for (const m of samplesSrc.matchAll(sampleTitleRe)) {
  const title = unescapeJsString(m[1] ?? m[2] ?? '').trim();
  if (title && title !== 'string') {
    sampleTitles.push(title);
  }
}
for (const title of sampleTitles) {
  if (!notices.includes(title)) {
    errors.push(
      `[sample-registry] Sample book "${title}" in src/samples/books.ts is missing from THIRD_PARTY_NOTICES.md`
    );
  }
}

// 4. Check every public/packs/*.json is registered in DATA_LICENSE.md and THIRD_PARTY_NOTICES.md
const packsDir = path.join(ROOT, 'public/packs');
const packFiles = fs.existsSync(packsDir)
  ? fs.readdirSync(packsDir).filter((f) => f.endsWith('.json')).sort()
  : [];

for (const packFile of packFiles) {
  const rel = `public/packs/${packFile}`;
  if (!dataLicense.includes(rel)) {
    errors.push(`[data-pack] ${rel} is missing from DATA_LICENSE.md`);
  }
  if (!notices.includes(rel)) {
    errors.push(`[data-pack] ${rel} is missing from THIRD_PARTY_NOTICES.md`);
  }
}

// 5. Flag long unvetted multi-sentence prose string literals in src/ and tests/
const PROSE_SCAN_EXT = /\.(ts|tsx|js|jsx|mjs)$/;
const SKIP_FILES = new Set(['src/samples/books.ts', 'src/ui/credits.ts']);
const STRING_LITERAL_RE = /'((?:\\.|[^'\\\n]){160,})'|"((?:\\.|[^"\\\n]){160,})"/g;

function looksLikeLiteraryProse(s) {
  // Ignore URLs, regexes, HTML/SVG/CSS blobs, code snippets, and technical UI messages
  if (/https?:\/\/|<[a-z/][^>]*>|[{};=>]|class=|style=|data-|\.(?:mobi|epub|prc|azw)\b|\bMixlingual\b/i.test(s)) return false;
  const words = s.match(/[A-Za-z]{2,}/g) || [];
  if (words.length < 24) return false;
  const sentenceBreaks = s.match(/[.!?]["”’']?\s+[A-Z“"']/g) || [];
  return sentenceBreaks.length >= 1;
}

const filesToScan = trackedFiles.length > 0
  ? trackedFiles
  : [];

for (const rel of filesToScan) {
  if (!PROSE_SCAN_EXT.test(rel)) continue;
  if (!(rel.startsWith('src/') || rel.startsWith('tests/'))) continue;
  if (SKIP_FILES.has(rel)) continue;

  const text = readText(rel);
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim().startsWith('//') || line.trim().startsWith('*')) continue;
    for (const m of line.matchAll(STRING_LITERAL_RE)) {
      const value = unescapeJsString(m[1] ?? m[2] ?? '');
      if (!looksLikeLiteraryProse(value)) continue;
      if (!isApprovedExcerpt(value, sampleCorpus)) {
        warnings.push(
          `[prose-review] ${rel}:${i + 1} has a long multi-sentence literal not found in src/samples/books.ts (${value.length} chars): "${value.slice(0, 80)}..."`
        );
      }
    }
  }
}

for (const w of warnings) {
  console.warn(`WARN  ${w}`);
}

if (errors.length > 0) {
  for (const e of errors) {
    console.error(`ERROR ${e}`);
  }
  console.error(`\nContent licensing check FAILED with ${errors.length} error(s).`);
  process.exit(1);
}

console.log(
  `Content licensing check PASSED (${sampleTitles.length} approved sample(s), ${packFiles.length} documented pack(s), ${previewCount + 1} verified preview string(s), ${warnings.length} warning(s)).`
);
