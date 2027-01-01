import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'vitest';
import { parseBookFile } from '__REPO_ROOT__/src/mobi/parser';
import { loadSampleBook } from '__REPO_ROOT__/src/samples/books';
import { installLanguagePackRows, TOTAL_VOCAB_COUNT } from '__REPO_ROOT__/src/vocab/dictionary';
import { getLanguageMeta } from '__REPO_ROOT__/src/vocab/languages';
import {
  hasUnmatchedTarget,
  invalidateReverseIndex,
  reverseWeaveNeuralText,
  type ReverseToken,
} from '__REPO_ROOT__/src/vocab/reverseDiglot';
import type {
  CompactVocabRow,
  LanguageId,
  LanguagePackFile,
  WeaveOptions,
} from '__REPO_ROOT__/src/vocab/types';
import {
  buildCumulativeCoverage,
  computeBookStats,
  rankCutoffForPercent,
  weaveText,
} from '__REPO_ROOT__/src/vocab/weaver';

const REPO_ROOT = '__REPO_ROOT__';
const LANG = (process.env.AUDIT_LANG || 'ru') as LanguageId;
const MODE = process.env.AUDIT_MODE || 'both';
const BOOK_ARG = process.env.AUDIT_BOOK || 'sample_alice';
const LEVELS_RAW = process.env.AUDIT_LEVELS || '';
const CHAPTERS_ARG = process.env.AUDIT_CHAPTERS || 'auto';
const PARAS_PER_CH = Math.max(1, Number(process.env.AUDIT_PARAS || '10'));
const CACHE_PATH = process.env.AUDIT_CACHE || '';
const OUT_PATH = process.env.AUDIT_OUT || '';
const NO_NEURAL = process.env.AUDIT_NO_NEURAL === '1';
const REGEN_CACHE = process.env.AUDIT_REGEN_CACHE === '1';

const DEFAULT_FORWARD_LEVELS = [25, 50, 70, 85];
const DEFAULT_REVERSE_LEVELS = [50, 70, 85, 95];

interface CachedPara {
  chIdx: number;
  chTitle: string;
  pIdx: number;
  source: string;
  translated: string;
}

const ABBREV_END_RE =
  /(?:^|[\s(“"'])(?:Mr|Mrs|Ms|Dr|St|Prof|Jr|Sr|vs|etc|vol|no|ch|fig|eq|a\.m|p\.m|u\.s|[A-Za-z])\.$/i;

function splitIntoSentences(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const raw = trimmed.match(/[^.!?]+(?:[.!?]+["”’)\]]*|$)/g) || [trimmed];
  const sentences: string[] = [];
  for (const seg of raw) {
    const clean = seg.trim();
    if (!clean) continue;
    if (sentences.length > 0 && ABBREV_END_RE.test(sentences[sentences.length - 1])) {
      sentences[sentences.length - 1] += ' ' + clean;
    } else if (sentences.length > 0 && clean.length <= 2 && /^[.!?'"”’)\]]+$/.test(clean)) {
      sentences[sentences.length - 1] += clean;
    } else {
      sentences.push(clean);
    }
  }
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

function parseLevels(raw: string, fallback: number[]): number[] {
  if (!raw.trim()) return fallback;
  const nums = raw
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n >= 0 && n <= 100);
  return nums.length > 0 ? nums : fallback;
}

function makeFileFromDisk(filePath: string): File {
  const buf = fs.readFileSync(filePath);
  const name = path.basename(filePath);
  return {
    name,
    size: buf.byteLength,
    type: 'application/octet-stream',
    arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    text: async () => buf.toString('utf8'),
  } as unknown as File;
}

function pickChapterIndices(total: number, arg: string): number[] {
  if (total <= 0) return [];
  if (arg !== 'auto') {
    return arg
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((i) => Number.isInteger(i) && i >= 0 && i < total);
  }
  if (total <= 5) return Array.from({ length: total }, (_, i) => i);
  const picks = new Set<number>();
  for (let k = 0; k < 5; k++) {
    picks.add(Math.round((k * (total - 1)) / 4));
  }
  return Array.from(picks).sort((a, b) => a - b);
}

function countRepeatedTrigrams(text: string): number {
  const words = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length < 6) return 0;
  const counts = new Map<string, number>();
  for (let i = 0; i <= words.length - 3; i++) {
    const tri = `${words[i]} ${words[i + 1]} ${words[i + 2]}`;
    counts.set(tri, (counts.get(tri) ?? 0) + 1);
  }
  let dupes = 0;
  for (const c of counts.values()) {
    if (c >= 2) dupes++;
  }
  return dupes;
}

function hasMultisyllabicMissingStress(display: string, stressed: string): boolean {
  const vowels = (display.match(/[аеёиоуыэюяАЕЁИОУЫЭЮЯ]/g) || []).length;
  return vowels >= 2 && !stressed.includes('\u0301') && !/[ёЁ]/.test(display);
}

function targetScriptRe(lang: LanguageId): RegExp {
  return lang === 'ru' ? /[А-Яа-яЁё]/ : /[ÁÉÍÓÚÜÑáéíóúüñ]/;
}

describe('Mixlingual iterative audit runner', () => {
  it('audits forward and/or reverse diglot modes across configured mix levels', async () => {
    const packPath = path.join(REPO_ROOT, 'public/packs', `${LANG}.json`);
    const pack = JSON.parse(fs.readFileSync(packPath, 'utf8')) as LanguagePackFile;
    const rows: CompactVocabRow[] = pack.rows;
    installLanguagePackRows(LANG, rows);
    invalidateReverseIndex();

    const meta = getLanguageMeta(LANG);
    const isSample = ['sample_alice', 'sample_wild', 'sample_pride'].includes(BOOK_ARG);
    const book = isSample
      ? loadSampleBook(BOOK_ARG)
      : await parseBookFile(makeFileFromDisk(BOOK_ARG));

    const fullOpts: WeaveOptions = {
      lang: LANG,
      wordLimit: TOTAL_VOCAB_COUNT,
      includeInflections: true,
      usePhrases: true,
      skipProperNouns: true,
      excludedRanks: new Set(),
      includedRanks: new Set(),
    };
    const fullStats = computeBookStats(book.chapters, fullOpts);
    const cum = buildCumulativeCoverage(fullStats.countsByRank, TOTAL_VOCAB_COUNT);

    const chosenIndices = pickChapterIndices(book.chapters.length, CHAPTERS_ARG);
    const sampledParas: { chIdx: number; chTitle: string; pIdx: number; source: string }[] = [];
    for (const chIdx of chosenIndices) {
      const ch = book.chapters[chIdx];
      const paras = ch.blocks
        .filter((b) => b.kind === 'paragraph' && b.text.trim().length >= 35)
        .slice(0, PARAS_PER_CH);
      for (let pIdx = 0; pIdx < paras.length; pIdx++) {
        sampledParas.push({
          chIdx,
          chTitle: ch.title,
          pIdx,
          source: paras[pIdx].text.trim(),
        });
      }
    }

    const lines: string[] = [];
    lines.push(`MIXLINGUAL AUDIT REPORT — ${book.metadata.title} (${LANG.toUpperCase()} / mode=${MODE})`);
    lines.push(`Chapters sampled (${chosenIndices.length}): ${chosenIndices.map((i) => `#${i} "${book.chapters[i].title}"`).join(', ')}`);
    lines.push(`Paragraphs sampled: ${sampledParas.length} | Dict entries: ${TOTAL_VOCAB_COUNT}`);
    lines.push(`Full-pack potential coverage: ${fullStats.coveragePct.toFixed(1)}%`);
    lines.push('');

    // ---------- FORWARD DIGLOT ----------
    if (MODE === 'forward' || MODE === 'both') {
      const forwardLevels = parseLevels(LEVELS_RAW, DEFAULT_FORWARD_LEVELS);
      lines.push(`================ FORWARD DIGLOT (${forwardLevels.join('%, ')}%) ================`);
      for (const pct of forwardLevels) {
        const cutoff = rankCutoffForPercent(pct, cum, TOTAL_VOCAB_COUNT);
        const opts: WeaveOptions = { ...fullOpts, wordLimit: cutoff };
        let totalWords = 0;
        let wovenWords = 0;
        let targetTokens = 0;
        let phraseTokens = 0;
        let switches = 0;
        let danglingArticles = 0;
        let strayCopula = 0;
        let romanOrAcronymHits = 0;
        let missingStress = 0;
        const samples: string[] = [];

        for (let i = 0; i < sampledParas.length; i++) {
          const p = sampledParas[i];
          const toks = weaveText(p.source, opts, true);
          let lastLang: '' | 'en' | 'l2' = '';
          let rendered = '';

          for (let tIdx = 0; tIdx < toks.length; tIdx++) {
            const t = toks[tIdx];
            if (t.kind === 'target') {
              const wLen = (t.original.match(/[A-Za-z]+(?:['’][A-Za-z]+)?/g) || []).length || 1;
              totalWords += wLen;
              wovenWords += wLen;
              targetTokens++;
              if (t.isPhrase) phraseTokens++;
              if (lastLang === 'en') switches++;
              lastLang = 'l2';
              rendered += `[${t.targetDisplay}]`;

              if (LANG === 'ru' && hasMultisyllabicMissingStress(t.targetDisplay, t.targetStressDisplay)) {
                missingStress++;
              }
              if (LANG === 'ru' && /^(есть|быть)$/i.test(t.targetDisplay) && /\b(am|is|are)\b/i.test(t.original)) {
                strayCopula++;
              }
              const prevText = tIdx >= 1 && toks[tIdx - 1].kind === 'text' ? toks[tIdx - 1].value : '';
              const origTrim = t.original.trim();
              if (
                /^(?:AM|PM|US|USA|AI|TV|EST|PST)$/.test(origTrim) &&
                !/^\d/.test(origTrim) &&
                !/^(?:утра́|дня́|ве́чера|но́чи|утра|дня|вечера|ночи)$/i.test(t.targetDisplay)
              ) {
                romanOrAcronymHits++;
              } else if (
                /^[IVX]{1,4}$/.test(origTrim) &&
                /\b(?:Chapter|Part|Act|Book|Volume|Section)\s+$/i.test(prevText)
              ) {
                romanOrAcronymHits++;
              }
              if (LANG === 'ru' && tIdx >= 1) {
                if (
                  /\b(?:a|an|the)\s+$/i.test(prevText) &&
                  (t.entry.pos === 'noun' || (t.isPhrase && /\s/.test(t.original)))
                ) {
                  danglingArticles++;
                }
              }
            } else {
              const words = t.value.match(/[A-Za-z]+(?:['’][A-Za-z]+)?/g) || [];
              if (words.length > 0) {
                totalWords += words.length;
                if (lastLang === 'l2') switches++;
                lastLang = 'en';
              }
              rendered += t.value;
            }
          }

          if (samples.length < 3 && i % Math.max(1, Math.floor(sampledParas.length / 3)) === 0) {
            samples.push(`  [Ch ${p.chIdx} P${p.pIdx}] ${rendered.slice(0, 320)}${rendered.length > 320 ? '…' : ''}`);
          }
        }

        const wovenPct = totalWords > 0 ? ((wovenWords / totalWords) * 100).toFixed(1) : '0.0';
        const avgSwitches = sampledParas.length > 0 ? (switches / sampledParas.length).toFixed(2) : '0.00';
        lines.push(`LEVEL ${pct}% (rank <= #${cutoff}): woven=${wovenWords}/${totalWords} (${wovenPct}%) | targets=${targetTokens} (phrases=${phraseTokens}) | avg switches/para=${avgSwitches}`);
        lines.push(`  Flags: danglingArticles=${danglingArticles}, strayCopula=${strayCopula}, acronymOrRomanHits=${romanOrAcronymHits}, missingStress=${missingStress}`);
        for (const s of samples) lines.push(s);
        lines.push('');
      }
    }

    // ---------- REVERSE DIGLOT ----------
    if (MODE === 'reverse' || MODE === 'both') {
      const reverseLevels = parseLevels(LEVELS_RAW, DEFAULT_REVERSE_LEVELS);
      let cachedParas: CachedPara[] = [];
      const hasCache = CACHE_PATH && fs.existsSync(CACHE_PATH) && !REGEN_CACHE;

      if (hasCache) {
        cachedParas = JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8')) as CachedPara[];
        lines.push(`REVERSE DIGLOT cache loaded: ${cachedParas.length} paragraphs from ${CACHE_PATH}`);
      } else if (NO_NEURAL) {
        lines.push('REVERSE DIGLOT skipped: no cache found and AUDIT_NO_NEURAL=1.');
      } else {
        const transformersPath = path.join(
          REPO_ROOT,
          'node_modules/@huggingface/transformers/dist/transformers.node.cjs'
        );
        const mod = (await import(transformersPath)) as unknown as {
          pipeline: (
            task: string,
            modelId: string,
            options?: Record<string, unknown>
          ) => Promise<(text: string, opts?: Record<string, unknown>) => Promise<{ translation_text: string }[]>>;
        };
        const pipe = await mod.pipeline('translation', meta.neuralModel, { dtype: 'q8' });
        for (const p of sampledParas) {
          const parts = splitIntoSentences(p.source);
          const outParts: string[] = [];
          for (const part of parts) {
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
          cachedParas.push({ ...p, translated: outParts.join(' ') });
        }
        if (CACHE_PATH) {
          fs.mkdirSync(path.dirname(CACHE_PATH), { recursive: true });
          fs.writeFileSync(CACHE_PATH, JSON.stringify(cachedParas, null, 2), 'utf8');
          lines.push(`REVERSE DIGLOT cache generated (${meta.neuralModel}, sentence-split, q8): ${cachedParas.length} paragraphs -> ${CACHE_PATH}`);
        }
      }

      if (cachedParas.length > 0) {
        let possibleTruncations = 0;
        let repetitionLoops = 0;
        for (const p of cachedParas) {
          const srcW = (p.source.match(/[A-Za-z]+/g) || []).length;
          const trW = (p.translated.match(/\p{L}+/gu) || []).length;
          if (srcW >= 12 && trW / Math.max(1, srcW) < 0.45) possibleTruncations++;
          if (countRepeatedTrigrams(p.translated) > 0) repetitionLoops++;
        }
        lines.push(`OPUS-MT source quality: possibleTruncations=${possibleTruncations}/${cachedParas.length}, repetitionLoops=${repetitionLoops}/${cachedParas.length}`);
        lines.push('');

        lines.push(`================ REVERSE DIGLOT (${reverseLevels.join('%, ')}%) ================`);
        for (const pct of reverseLevels) {
          const cutoff = rankCutoffForPercent(pct, cum, TOTAL_VOCAB_COUNT);
          const opts: WeaveOptions = { ...fullOpts, wordLimit: cutoff };
          let trueReverse = 0;
          let fallbackToForward = 0;
          let kept = 0;
          let swappedEn = 0;
          let unmatched = 0;
          let switches = 0;
          let lowercaseI = 0;
          let targetInEnFallback = 0;
          let multiWordFallbacks = 0;
          let missingStressKept = 0;
          const unmLower = new Map<string, number>();
          const unmCap = new Map<string, number>();
          const multiSamples: string[] = [];
          const samples: string[] = [];
          const trRe = targetScriptRe(LANG);

          for (let i = 0; i < cachedParas.length; i++) {
            const p = cachedParas[i];
            const toks: ReverseToken[] = reverseWeaveNeuralText(p.translated, p.source, opts);
            if (hasUnmatchedTarget(toks)) fallbackToForward++;
            else trueReverse++;

            let lastLang: '' | 'l2' | 'en' = '';
            let rendered = '';
            for (const t of toks) {
              if (t.kind === 'kept') {
                kept++;
                if (lastLang === 'en') switches++;
                lastLang = 'l2';
                rendered += `[${t.targetDisplay}]`;
                if (LANG === 'ru' && hasMultisyllabicMissingStress(t.targetDisplay, t.targetStressDisplay)) {
                  missingStressKept++;
                }
              } else if (t.kind === 'fallback-en') {
                swappedEn++;
                if (lastLang === 'l2') switches++;
                lastLang = 'en';
                rendered += t.englishDisplay;
                if (t.englishDisplay === 'i') lowercaseI++;
                if (LANG === 'ru' && trRe.test(t.englishDisplay)) targetInEnFallback++;
                if (t.englishDisplay.includes(' ')) {
                  multiWordFallbacks++;
                  if (multiSamples.length < 10) multiSamples.push(`${t.surface}->"${t.englishDisplay}"`);
                }
              } else if (t.kind === 'unmatched') {
                unmatched++;
                if (lastLang === 'en') switches++;
                lastLang = 'l2';
                rendered += `{${t.value}}`;
                const isCap = t.value[0] !== t.value[0].toLowerCase() && t.value[0] === t.value[0].toUpperCase();
                const map = isCap ? unmCap : unmLower;
                map.set(t.value, (map.get(t.value) ?? 0) + 1);
              } else {
                rendered += t.value;
              }
            }

            if (samples.length < 3 && i % Math.max(1, Math.floor(cachedParas.length / 3)) === 0) {
              samples.push(`  [Ch ${p.chIdx} P${p.pIdx}] ${rendered.slice(0, 320)}${rendered.length > 320 ? '…' : ''}`);
            }
          }

          const totalTok = kept + swappedEn + unmatched;
          const stayPct = ((trueReverse / cachedParas.length) * 100).toFixed(1);
          const keptPct = totalTok > 0 ? ((kept / totalTok) * 100).toFixed(1) : '0.0';
          const swapPct = totalTok > 0 ? ((swappedEn / totalTok) * 100).toFixed(1) : '0.0';
          const unmPct = totalTok > 0 ? ((unmatched / totalTok) * 100).toFixed(1) : '0.0';
          const avgSw = (switches / cachedParas.length).toFixed(2);
          lines.push(`LEVEL ${pct}% (rank <= #${cutoff}): TRUE Reverse=${trueReverse}/${cachedParas.length} (${stayPct}%) | Fallback-to-Forward=${fallbackToForward}`);
          lines.push(`  Tokens: kept=${kept} (${keptPct}%), swappedEN=${swappedEn} (${swapPct}%), unmatched=${unmatched} (${unmPct}%) | avg switches/para=${avgSw}`);
          lines.push(`  Flags: lowercaseI=${lowercaseI}, targetInEnFallback=${targetInEnFallback}, multiWordFallbacks=${multiWordFallbacks}, missingStressKept=${missingStressKept}`);
          if (multiSamples.length > 0) lines.push(`  Multi-word fallbacks: ${multiSamples.join(', ')}`);
          const topLower = Array.from(unmLower.entries()).sort((a, b) => b[1] - a[1]).slice(0, 25);
          const topCap = Array.from(unmCap.entries()).sort((a, b) => b[1] - a[1]).slice(0, 20);
          if (topLower.length > 0) lines.push(`  Top lowercase unmatched (${unmLower.size} unique): ${topLower.map(([w, c]) => `${w}(${c})`).join(', ')}`);
          if (topCap.length > 0) lines.push(`  Top capitalized unmatched (${unmCap.size} unique): ${topCap.map(([w, c]) => `${w}(${c})`).join(', ')}`);
          for (const s of samples) lines.push(s);
          lines.push('');
        }
      }
    }

    const report = lines.join('\n') + '\n';
    if (OUT_PATH) {
      fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
      fs.writeFileSync(OUT_PATH, report, 'utf8');
    }
    console.log(report);
  }, 600000);
});
