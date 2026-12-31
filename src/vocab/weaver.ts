import { ENGLISH_TO_ENTRY, RUSSIAN_1000 } from './dictionary';
import { matchCase } from './translit';
import type { BookVocabStats, VocabEntry, WeaveOptions, WeaveToken } from './types';
import type { BookChapter } from '../mobi/types';

/** Irregular English surface forms mapped to base dictionary triggers. */
const IRREGULAR_MAP: Record<string, string> = {
  // Verbs
  went: 'go',
  gone: 'go',
  going: 'go',
  goes: 'go',
  saw: 'see',
  seen: 'see',
  came: 'come',
  made: 'make',
  took: 'take',
  taken: 'take',
  gave: 'give',
  given: 'give',
  found: 'find',
  thought: 'think',
  told: 'tell',
  knew: 'know',
  known: 'know',
  left: 'leave',
  felt: 'feel',
  became: 'become',
  began: 'begin',
  begun: 'begin',
  ran: 'run',
  running: 'run',
  sat: 'sit',
  sitting: 'sit',
  stood: 'stand',
  got: 'get',
  gotten: 'get',
  getting: 'get',
  held: 'hold',
  kept: 'keep',
  brought: 'bring',
  wrote: 'write',
  written: 'write',
  spoke: 'speak',
  spoken: 'speak',
  heard: 'hear',
  slept: 'sleep',
  met: 'meet',
  paid: 'pay',
  bought: 'buy',
  sold: 'sell',
  ate: 'eat',
  eaten: 'eat',
  drank: 'drink',
  drunk: 'drink',
  sang: 'sing',
  sung: 'sing',
  flew: 'fly',
  flown: 'fly',
  drove: 'drive',
  driven: 'drive',
  rode: 'ride',
  ridden: 'ride',
  rose: 'rise',
  risen: 'rise',
  lay: 'lie',
  lain: 'lie',
  fell: 'fall',
  fallen: 'fall',
  threw: 'throw',
  thrown: 'throw',
  broke: 'break',
  broken: 'break',
  chose: 'choose',
  chosen: 'choose',
  lost: 'lose',
  built: 'build',
  sent: 'send',
  spent: 'spend',
  taught: 'teach',
  understood: 'understand',
  forgot: 'forget',
  forgotten: 'forget',
  forgave: 'forgive',
  forgiven: 'forgive',
  grew: 'grow',
  grown: 'grow',
  hid: 'hide',
  hidden: 'hide',
  stole: 'steal',
  stolen: 'steal',
  struck: 'strike',
  swam: 'swim',
  swum: 'swim',
  woke: 'wake',
  woken: 'wake',
  won: 'win',
  fought: 'fight',
  led: 'lead',
  drew: 'draw',
  drawn: 'draw',
  hung: 'hang',
  had: 'have',
  has: 'have',
  having: 'have',
  did: 'do',
  does: 'do',
  doing: 'do',
  done: 'do',
  // Nouns
  men: 'man',
  women: 'woman',
  feet: 'foot',
  teeth: 'tooth',
  mice: 'mouse',
  wolves: 'wolf',
  lives: 'life',
  leaves: 'leaf',
  knives: 'knife',
  wives: 'wife',
  halves: 'half',
  people: 'people',
  children: 'children',
  // Adjectives
  better: 'good',
  best: 'good',
  worse: 'bad',
  worst: 'bad',
};

/** Very common words where naive suffix stripping produces false matches (skip stemming). */
const NO_STEM = new Set([
  'his',
  'its',
  'this',
  'as',
  'us',
  'was',
  'has',
  'is',
  'yes',
  'gas',
  'bus',
  'plus',
  'thus',
  'less',
  'mess',
  'boss',
  'loss',
  'toss',
  'bless',
  'dress',
  'press',
  'grass',
  'glass',
  'class',
  'pass',
  'mass',
  'cross',
  'across',
  'morning',
  'evening',
  'nothing',
  'thing',
  'things',
  'king',
  'ring',
  'sing',
  'wing',
  'spring',
  'string',
  'bring',
  'during',
  'ceiling',
  'feeling',
  'meeting',
  'wedding',
  'beginning',
  'being',
  'bed',
  'red',
  'fed',
  'led',
  'shed',
  'need',
  'feed',
  'seed',
  'speed',
  'indeed',
  'hundred',
  'tired',
  'wicked',
  'naked',
  'scared',
  'united',
]);

/** Words that are frequently capitalized as proper nouns/titles when mid-sentence. */
const SAFE_MID_SENTENCE_CAP = new Set(['i']);

interface ResolvedMatch {
  entry: VocabEntry;
  matchedBase: string;
  inflected: boolean;
}

function isRankActive(rank: number, opts: WeaveOptions): boolean {
  if (opts.excludedRanks.has(rank)) return false;
  if (opts.includedRanks.has(rank)) return true;
  return rank <= opts.wordLimit;
}

function resolveWord(lower: string, opts: WeaveOptions): ResolvedMatch | null {
  // 1. Direct exact lookup
  const exact = ENGLISH_TO_ENTRY.get(lower);
  if (exact && isRankActive(exact.rank, opts)) {
    return { entry: exact, matchedBase: lower, inflected: false };
  }

  if (!opts.includeInflections || lower.length < 3) {
    return null;
  }

  // 2. Irregular forms
  const irr = IRREGULAR_MAP[lower];
  if (irr) {
    const entry = ENGLISH_TO_ENTRY.get(irr);
    if (entry && isRankActive(entry.rank, opts)) {
      return { entry, matchedBase: irr, inflected: lower !== irr };
    }
  }

  if (NO_STEM.has(lower)) {
    return null;
  }

  const candidates: string[] = [];

  // Plural / 3rd person singular
  if (lower.endsWith('ies') && lower.length > 4) {
    candidates.push(lower.slice(0, -3) + 'y');
  } else if (lower.endsWith('es') && lower.length > 4) {
    candidates.push(lower.slice(0, -2));
    candidates.push(lower.slice(0, -1));
  } else if (lower.endsWith('s') && !lower.endsWith('ss') && lower.length > 3) {
    candidates.push(lower.slice(0, -1));
  }

  // Past tense -ed
  if (lower.endsWith('ied') && lower.length > 4) {
    candidates.push(lower.slice(0, -3) + 'y');
  } else if (lower.endsWith('ed') && lower.length > 4) {
    const stem = lower.slice(0, -2);
    candidates.push(stem);
    candidates.push(stem + 'e');
    if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
      candidates.push(stem.slice(0, -1));
    }
  }

  // Progressive -ing
  if (lower.endsWith('ing') && lower.length > 5) {
    const stem = lower.slice(0, -3);
    candidates.push(stem);
    candidates.push(stem + 'e');
    if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
      candidates.push(stem.slice(0, -1));
    }
  }

  // Adverbs -ly? Skip most to avoid confusing adj/adv; keep clean -er/-est on adjectives only
  for (const cand of candidates) {
    const entry = ENGLISH_TO_ENTRY.get(cand);
    if (entry && isRankActive(entry.rank, opts)) {
      return { entry, matchedBase: cand, inflected: true };
    }
  }

  return null;
}

// Match ASCII words including contractions so we leave contractions (don't, I'm, it's) intact
const TOKEN_RE = /[A-Za-z]+(?:['’][A-Za-z]+)?/g;

const ABBREVIATIONS = new Set(['mr', 'mrs', 'ms', 'dr', 'st', 'prof', 'jr', 'sr', 'vs', 'etc', 'vol', 'no', 'ch']);

function isSentenceStart(text: string, index: number): boolean {
  let j = index - 1;
  while (j >= 0) {
    const ch = text[j];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '"' || ch === '“' || ch === "'" || ch === '‘' || ch === '(' || ch === '[' || ch === '—' || ch === '–') {
      j--;
      continue;
    }
    if (ch === '.') {
      // Check whether the period belongs to a common title/abbreviation like "Mr." or "Mrs."
      let k = j - 1;
      while (k >= 0 && /[A-Za-z]/.test(text[k])) k--;
      const prevWord = text.slice(k + 1, j).toLowerCase();
      if (ABBREVIATIONS.has(prevWord) || prevWord.length === 1) {
        return false;
      }
      return true;
    }
    return ch === '!' || ch === '?' || ch === ':' || ch === '…';
  }
  return true;
}

/**
 * Tokenize a text run into plain text and woven Russian word tokens.
 */
export function weaveText(
  text: string,
  opts: WeaveOptions,
  startsSentence = true
): WeaveToken[] {
  const tokens: WeaveToken[] = [];
  let cursor = 0;
  TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = TOKEN_RE.exec(text)) !== null) {
    const word = match[0];
    const start = match.index;

    if (start > cursor) {
      tokens.push({ kind: 'text', value: text.slice(cursor, start) });
    }
    cursor = start + word.length;

    // Leave contractions / possessives intact (e.g. "don't", "Alice's", "I'm")
    if (word.includes("'") || word.includes('’')) {
      tokens.push({ kind: 'text', value: word });
      continue;
    }

    const lower = word.toLowerCase();

    // Skip mid-sentence capitalized proper nouns (e.g., "Mr. White", "Aunt May")
    const isCap = word[0] !== word[0].toLowerCase() && word[0] === word[0].toUpperCase();
    const isAllCaps = word.length > 1 && word === word.toUpperCase();
    if (
      opts.skipProperNouns &&
      isCap &&
      !isAllCaps &&
      !SAFE_MID_SENTENCE_CAP.has(lower)
    ) {
      const atStart = start === 0 ? startsSentence : isSentenceStart(text, start);
      if (!atStart) {
        tokens.push({ kind: 'text', value: word });
        continue;
      }
    }

    const resolved = resolveWord(lower, opts);
    if (!resolved) {
      tokens.push({ kind: 'text', value: word });
      continue;
    }

    const { entry, matchedBase, inflected } = resolved;
    const atStart = start === 0 ? startsSentence : isSentenceStart(text, start);
    // In Russian, the pronoun "я" (I) is lowercase except at the start of a sentence.
    const caseSource = lower === 'i' && !atStart ? 'i' : word;
    tokens.push({
      kind: 'ru',
      original: word,
      matchedBase,
      inflected,
      entry,
      ruDisplay: matchCase(caseSource, entry.ru),
      ruStressDisplay: matchCase(caseSource, entry.ruStress),
      translitDisplay: matchCase(caseSource, entry.translit),
      translitPlainDisplay: matchCase(caseSource, entry.translitPlain),
    });
  }

  if (cursor < text.length) {
    tokens.push({ kind: 'text', value: text.slice(cursor) });
  }

  return tokens;
}

/** Check whether the end of a text run closes a sentence. */
export function endsSentence(text: string, fallback: boolean): boolean {
  let j = text.length - 1;
  while (j >= 0) {
    const ch = text[j];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '"' || ch === '”' || ch === "'" || ch === '’' || ch === ')' || ch === ']') {
      j--;
      continue;
    }
    return ch === '.' || ch === '!' || ch === '?' || ch === ':' || ch === '…';
  }
  return fallback;
}

/**
 * Compute coverage & word occurrence stats across chapters using the current WeaveOptions.
 */
export function computeBookStats(chapters: BookChapter[], opts: WeaveOptions): BookVocabStats {
  let totalWords = 0;
  let wovenWords = 0;
  const countsByRank = new Map<number, number>();

  for (const ch of chapters) {
    for (const blk of ch.blocks) {
      let atStart = true;
      for (const run of blk.runs) {
        const toks = weaveText(run.text, opts, atStart);
        atStart = endsSentence(run.text, atStart);
        for (const t of toks) {
          if (t.kind === 'ru') {
            totalWords++;
            wovenWords++;
            countsByRank.set(t.entry.rank, (countsByRank.get(t.entry.rank) ?? 0) + 1);
          } else {
            const m = t.value.match(TOKEN_RE);
            if (m) totalWords += m.length;
          }
        }
      }
    }
  }

  return {
    totalWords,
    wovenWords,
    coveragePct: totalWords > 0 ? Math.round((wovenWords / totalWords) * 1000) / 10 : 0,
    uniqueRanksUsed: countsByRank.size,
    countsByRank,
  };
}

/**
 * Count occurrences across the book for ALL 1,000 entries (ignoring slider limit),
 * useful for showing in the Vocabulary Browser how often each word appears in the book.
 */
export function computeFullBookPotential(chapters: BookChapter[], includeInflections: boolean): Map<number, number> {
  const fullOpts: WeaveOptions = {
    wordLimit: RUSSIAN_1000.length,
    includeInflections,
    skipProperNouns: true,
    excludedRanks: new Set(),
    includedRanks: new Set(),
  };
  return computeBookStats(chapters, fullOpts).countsByRank;
}
