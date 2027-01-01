import type { BookChapter } from '../mobi/types';
import { ACTIVE_DICT, ACTIVE_LANG, ENGLISH_TO_ENTRY, VOCAB_BY_RANK } from './dictionary';
import { CONTRACTION_MAP, normalizeApostrophe, PHRASES_BY_FIRST_TOKEN } from './phrases';
import { ES_CONTRACTION_MAP, ES_PHRASES_BY_FIRST_TOKEN } from './phrases-es';
import { matchCase, transliterateRussian } from './translit';
import type {
  BookVocabStats,
  CustomWeaveEntry,
  EsVerbForms,
  LanguageId,
  NounForms,
  RuVerbForms,
  VerbForms,
  VocabEntry,
  WeaveOptions,
  WeaveToken,
} from './types';

/** Irregular English surface forms mapped to base trigger + grammatical hint. */
type EngForm = 'base' | 'past' | 'pp' | 'pres3' | 'ing' | 'pl' | 'comp';

const IRREGULAR_MAP: Record<string, { base: string; form: EngForm }> = {
  // Verbs
  went: { base: 'go', form: 'past' },
  gone: { base: 'go', form: 'pp' },
  going: { base: 'go', form: 'ing' },
  walking: { base: 'walk', form: 'ing' },
  goes: { base: 'go', form: 'pres3' },
  saw: { base: 'see', form: 'past' },
  seen: { base: 'see', form: 'pp' },
  came: { base: 'come', form: 'past' },
  made: { base: 'make', form: 'past' },
  took: { base: 'take', form: 'past' },
  taken: { base: 'take', form: 'pp' },
  gave: { base: 'give', form: 'past' },
  given: { base: 'give', form: 'pp' },
  found: { base: 'find', form: 'past' },
  thought: { base: 'think', form: 'past' },
  told: { base: 'tell', form: 'past' },
  knew: { base: 'know', form: 'past' },
  known: { base: 'know', form: 'pp' },
  left: { base: 'leave', form: 'past' },
  felt: { base: 'feel', form: 'past' },
  became: { base: 'become', form: 'past' },
  began: { base: 'begin', form: 'past' },
  begun: { base: 'begin', form: 'pp' },
  ran: { base: 'run', form: 'past' },
  running: { base: 'run', form: 'ing' },
  sat: { base: 'sit', form: 'past' },
  sitting: { base: 'sit', form: 'ing' },
  stood: { base: 'stand', form: 'past' },
  got: { base: 'get', form: 'past' },
  gotten: { base: 'get', form: 'pp' },
  getting: { base: 'get', form: 'ing' },
  held: { base: 'hold', form: 'past' },
  kept: { base: 'keep', form: 'past' },
  brought: { base: 'bring', form: 'past' },
  wrote: { base: 'write', form: 'past' },
  written: { base: 'write', form: 'pp' },
  spoke: { base: 'speak', form: 'past' },
  spoken: { base: 'speak', form: 'pp' },
  heard: { base: 'hear', form: 'past' },
  slept: { base: 'sleep', form: 'past' },
  met: { base: 'meet', form: 'past' },
  paid: { base: 'pay', form: 'past' },
  bought: { base: 'buy', form: 'past' },
  sold: { base: 'sell', form: 'past' },
  ate: { base: 'eat', form: 'past' },
  eaten: { base: 'eat', form: 'pp' },
  drank: { base: 'drink', form: 'past' },
  drunk: { base: 'drink', form: 'pp' },
  sang: { base: 'sing', form: 'past' },
  sung: { base: 'sing', form: 'pp' },
  flew: { base: 'fly', form: 'past' },
  flown: { base: 'fly', form: 'pp' },
  drove: { base: 'drive', form: 'past' },
  driven: { base: 'drive', form: 'pp' },
  rode: { base: 'ride', form: 'past' },
  ridden: { base: 'ride', form: 'pp' },
  rose: { base: 'rise', form: 'past' },
  risen: { base: 'rise', form: 'pp' },
  lay: { base: 'lie', form: 'past' },
  lain: { base: 'lie', form: 'pp' },
  fell: { base: 'fall', form: 'past' },
  fallen: { base: 'fall', form: 'pp' },
  threw: { base: 'throw', form: 'past' },
  thrown: { base: 'throw', form: 'pp' },
  broke: { base: 'break', form: 'past' },
  broken: { base: 'break', form: 'pp' },
  chose: { base: 'choose', form: 'past' },
  chosen: { base: 'choose', form: 'pp' },
  lost: { base: 'lose', form: 'past' },
  built: { base: 'build', form: 'past' },
  sent: { base: 'send', form: 'past' },
  spent: { base: 'spend', form: 'past' },
  taught: { base: 'teach', form: 'past' },
  understood: { base: 'understand', form: 'past' },
  forgot: { base: 'forget', form: 'past' },
  forgotten: { base: 'forget', form: 'pp' },
  forgave: { base: 'forgive', form: 'past' },
  forgiven: { base: 'forgive', form: 'pp' },
  grew: { base: 'grow', form: 'past' },
  grown: { base: 'grow', form: 'pp' },
  hid: { base: 'hide', form: 'past' },
  hidden: { base: 'hide', form: 'pp' },
  stole: { base: 'steal', form: 'past' },
  stolen: { base: 'steal', form: 'pp' },
  struck: { base: 'strike', form: 'past' },
  swam: { base: 'swim', form: 'past' },
  swum: { base: 'swim', form: 'pp' },
  woke: { base: 'wake', form: 'past' },
  woken: { base: 'wake', form: 'pp' },
  won: { base: 'win', form: 'past' },
  fought: { base: 'fight', form: 'past' },
  led: { base: 'lead', form: 'past' },
  drew: { base: 'draw', form: 'past' },
  drawn: { base: 'draw', form: 'pp' },
  hung: { base: 'hang', form: 'past' },
  said: { base: 'say', form: 'past' },
  says: { base: 'speak', form: 'pres3' },
  had: { base: 'have', form: 'past' },
  has: { base: 'have', form: 'pres3' },
  having: { base: 'have', form: 'ing' },
  did: { base: 'do', form: 'past' },
  does: { base: 'do', form: 'pres3' },
  doing: { base: 'do', form: 'ing' },
  done: { base: 'do', form: 'pp' },
  was: { base: 'be', form: 'past' },
  were: { base: 'be', form: 'past' },
  is: { base: 'be', form: 'pres3' },
  am: { base: 'be', form: 'base' },
  are: { base: 'be', form: 'base' },
  been: { base: 'be', form: 'pp' },
  // Nouns
  men: { base: 'man', form: 'pl' },
  women: { base: 'woman', form: 'pl' },
  feet: { base: 'foot', form: 'pl' },
  teeth: { base: 'tooth', form: 'pl' },
  mice: { base: 'mouse', form: 'pl' },
  wolves: { base: 'wolf', form: 'pl' },
  lives: { base: 'life', form: 'pl' },
  leaves: { base: 'leaf', form: 'pl' },
  knives: { base: 'knife', form: 'pl' },
  wives: { base: 'wife', form: 'pl' },
  halves: { base: 'half', form: 'pl' },
  people: { base: 'person', form: 'pl' },
  children: { base: 'child', form: 'pl' },
  // Adjectives
  better: { base: 'good', form: 'comp' },
  worse: { base: 'bad', form: 'comp' },
  bigger: { base: 'big', form: 'comp' },
  smaller: { base: 'small', form: 'comp' },
  older: { base: 'old', form: 'comp' },
  younger: { base: 'young', form: 'comp' },
  longer: { base: 'long', form: 'comp' },
  shorter: { base: 'short', form: 'comp' },
  higher: { base: 'high', form: 'comp' },
  faster: { base: 'fast', form: 'comp' },
  stronger: { base: 'strong', form: 'comp' },
  closer: { base: 'close', form: 'comp' },
  harder: { base: 'hard', form: 'comp' },
  easier: { base: 'easy', form: 'comp' },
  brighter: { base: 'bright', form: 'comp' },
  darker: { base: 'dark', form: 'comp' },
  colder: { base: 'cold', form: 'comp' },
  warmer: { base: 'warm', form: 'comp' },
};

const NO_STEM = new Set([
  'his', 'its', 'this', 'as', 'us', 'was', 'has', 'is', 'yes', 'gas', 'bus', 'plus', 'thus',
  'less', 'mess', 'boss', 'loss', 'toss', 'bless', 'dress', 'press', 'grass', 'glass', 'class',
  'pass', 'mass', 'cross', 'across', 'morning', 'evening', 'nothing', 'something', 'anything',
  'everything', 'thing', 'things', 'king', 'ring', 'sing', 'wing', 'spring', 'string', 'bring',
  'during', 'ceiling', 'feeling', 'meeting', 'wedding', 'beginning', 'being', 'bed', 'red', 'fed',
  'led', 'shed', 'need', 'feed', 'seed', 'speed', 'indeed', 'hundred', 'tired', 'wicked', 'naked',
  'scared', 'united', 'never', 'ever', 'over', 'under', 'after', 'other', 'water', 'matter',
  'letter', 'number', 'member', 'silver', 'father', 'mother', 'sister', 'brother', 'winter',
  'summer', 'flower', 'finger', 'corner', 'dinner', 'supper', 'power', 'tower', 'river', 'paper',
  'another', 'together', 'however', 'whether', 'either', 'neither', 'better', 'order', 'wonder',
  'shoulder', 'monster', 'player', 'baker', 'owner', 'center', 'season', 'reason', 'person',
  'prison', 'lesson', 'garden', 'golden', 'broken', 'open', 'even', 'seven', 'eleven', 'often',
  'listen', 'sudden', 'hidden', 'wooden', 'between', 'green', 'queen', 'screen', 'fifteen',
  'series', 'species', 'means', 'news', 'always', 'sometimes', 'perhaps', 'towards', 'backwards',
  'forwards', 'upwards', 'downwards', 'outside', 'inside', 'beside', 'besides',
]);

const MODALS = new Set([
  'can', 'could', 'will', 'would', 'shall', 'should', 'must', 'might', 'may', 'cannot',
  "can't", "couldn't", "won't", "wouldn't", "shouldn't", "mustn't", "don't", "doesn't", "didn't",
]);

function looksLikeEnglishPlural(word: string): boolean {
  if (!word || word.length < 4) return false;
  if (!word.endsWith('s') || word.endsWith('ss') || word.endsWith('us') || word.endsWith('is') || word.endsWith('as')) {
    return false;
  }
  return !NO_STEM.has(word);
}

const POSS_DETERMINERS: Record<string, { m: string; f: string; n: string; pl: string; rank: number; gloss: string }> = {
  my: { m: 'мой', f: 'моя́', n: 'моё', pl: 'мои́', rank: 51, gloss: 'my' },
  your: { m: 'ваш', f: 'ва́ша', n: 'ва́ше', pl: 'ва́ши', rank: 64, gloss: 'your' },
  our: { m: 'наш', f: 'на́ша', n: 'на́ше', pl: 'на́ши', rank: 63, gloss: 'our' },
  own: { m: 'свой', f: 'своя́', n: 'своё', pl: 'свои́', rank: 39, gloss: "one's own" },
  this: { m: 'э́тот', f: 'э́та', n: 'э́то', pl: 'э́ти', rank: 12, gloss: 'this' },
  one: { m: 'оди́н', f: 'одна́', n: 'одно́', pl: 'одни́', rank: 34, gloss: 'one' },
  every: { m: 'ка́ждый', f: 'ка́ждая', n: 'ка́ждое', pl: 'ка́ждые', rank: 112, gloss: 'every' },
  each: { m: 'ка́ждый', f: 'ка́ждая', n: 'ка́ждое', pl: 'ка́ждые', rank: 112, gloss: 'each' },
  no: { m: 'никако́й', f: 'никака́я', n: 'никако́е', pl: 'никаки́е', rank: 57, gloss: 'no' },
};

type CaseKey = 'gen' | 'dat' | 'acc' | 'inst' | 'prep';

const PREP_CASE: Record<string, { ruStress: string; caseKey: CaseKey; label: string; rank: number }> = {
  in: { ruStress: 'в', caseKey: 'prep', label: 'Prepositional', rank: 2 },
  at: { ruStress: 'в', caseKey: 'prep', label: 'Prepositional', rank: 2 },
  on: { ruStress: 'на', caseKey: 'prep', label: 'Prepositional', rank: 5 },
  upon: { ruStress: 'на', caseKey: 'prep', label: 'Prepositional', rank: 5 },
  about: { ruStress: 'о', caseKey: 'prep', label: 'Prepositional', rank: 33 },
  with: { ruStress: 'с', caseKey: 'inst', label: 'Instrumental', rank: 9 },
  under: { ruStress: 'под', caseKey: 'inst', label: 'Instrumental', rank: 67 },
  beneath: { ruStress: 'под', caseKey: 'inst', label: 'Instrumental', rank: 67 },
  over: { ruStress: 'над', caseKey: 'inst', label: 'Instrumental', rank: 128 },
  above: { ruStress: 'над', caseKey: 'inst', label: 'Instrumental', rank: 128 },
  behind: { ruStress: 'за', caseKey: 'inst', label: 'Instrumental', rank: 23 },
  from: { ruStress: 'из', caseKey: 'gen', label: 'Genitive', rank: 21 },
  without: { ruStress: 'без', caseKey: 'gen', label: 'Genitive', rank: 92 },
  for: { ruStress: 'для', caseKey: 'gen', label: 'Genitive', rank: 44 },
  until: { ruStress: 'до', caseKey: 'gen', label: 'Genitive', rank: 52 },
  till: { ruStress: 'до', caseKey: 'gen', label: 'Genitive', rank: 52 },
  near: { ruStress: 'о́коло', caseKey: 'gen', label: 'Genitive', rank: 365 },
  toward: { ruStress: 'к', caseKey: 'dat', label: 'Dative', rank: 18 },
  towards: { ruStress: 'к', caseKey: 'dat', label: 'Dative', rank: 18 },
  through: { ruStress: 'че́рез', caseKey: 'acc', label: 'Accusative', rank: 108 },
  across: { ruStress: 'че́рез', caseKey: 'acc', label: 'Accusative', rank: 108 },
};

const ARTICLES = new Set(['a', 'an', 'the']);
const SAFE_MID_SENTENCE_CAP = new Set(['i']);
const ABBREVIATIONS = new Set(['mr', 'mrs', 'ms', 'dr', 'st', 'prof', 'jr', 'sr', 'vs', 'etc', 'vol', 'no', 'ch']);

/** Grammatical subject context carried forward across a clause. */
type SubjectCue = '1sg' | '2pl' | '3sg_m' | '3sg_f' | '3sg_n' | '3pl';

interface ResolvedMatch {
  entry: VocabEntry;
  matchedBase: string;
  inflected: boolean;
  engForm: EngForm;
}

function stripStress(s: string): string {
  return s.replace(/\u0301/g, '');
}

function isRankActive(rank: number, opts: WeaveOptions): boolean {
  if (opts.excludedRanks.has(rank)) return false;
  if (opts.includedRanks.has(rank)) return true;
  return rank <= opts.wordLimit;
}

function makeSyntheticEntry(
  lang: LanguageId,
  targetStress: string,
  gloss: string,
  rank: number,
  en: string,
  pos: VocabEntry['pos'] = 'adv'
): VocabEntry {
  const target = lang === 'ru' ? stripStress(targetStress) : targetStress;
  return {
    rank,
    target,
    targetStress,
    pos,
    gloss,
    en: [en],
    translit: lang === 'ru' ? transliterateRussian(targetStress, true) : '',
    translitPlain: lang === 'ru' ? transliterateRussian(targetStress, false) : '',
  };
}

function resolveWord(lower: string, opts: WeaveOptions): ResolvedMatch | null {
  // Check irregular table first when inflections enabled so e.g. "said" knows form='past'
  if (opts.includeInflections) {
    const irr = IRREGULAR_MAP[lower];
    if (irr) {
      const entry = ENGLISH_TO_ENTRY.get(irr.base);
      if (entry && isRankActive(entry.rank, opts)) {
        return { entry, matchedBase: irr.base, inflected: lower !== irr.base, engForm: irr.form };
      }
    }
  }

  // Exact lookup
  const exact = ENGLISH_TO_ENTRY.get(lower);
  if (exact && isRankActive(exact.rank, opts)) {
    return { entry: exact, matchedBase: lower, inflected: false, engForm: 'base' };
  }

  if (!opts.includeInflections || lower.length < 3 || NO_STEM.has(lower)) {
    return null;
  }

  const attempts: { cand: string; form: EngForm }[] = [];

  if (lower.endsWith('ies') && lower.length > 4) {
    attempts.push({ cand: lower.slice(0, -3) + 'y', form: 'pl' });
  } else if (lower.endsWith('es') && lower.length > 4) {
    attempts.push({ cand: lower.slice(0, -2), form: 'pl' });
    attempts.push({ cand: lower.slice(0, -1), form: 'pl' });
  } else if (lower.endsWith('s') && !lower.endsWith('ss') && lower.length > 3) {
    attempts.push({ cand: lower.slice(0, -1), form: 'pl' });
  }

  if (lower.endsWith('ied') && lower.length > 4) {
    attempts.push({ cand: lower.slice(0, -3) + 'y', form: 'past' });
  } else if (lower.endsWith('ed') && lower.length > 4) {
    const stem = lower.slice(0, -2);
    attempts.push({ cand: stem, form: 'past' });
    attempts.push({ cand: stem + 'e', form: 'past' });
    if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
      attempts.push({ cand: stem.slice(0, -1), form: 'past' });
    }
  }

  if (lower.endsWith('ing') && lower.length > 5) {
    const stem = lower.slice(0, -3);
    attempts.push({ cand: stem, form: 'ing' });
    attempts.push({ cand: stem + 'e', form: 'ing' });
    if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
      attempts.push({ cand: stem.slice(0, -1), form: 'ing' });
    }
  }

  if (lower.endsWith('er') && lower.length > 5) {
    const stem = lower.slice(0, -2);
    attempts.push({ cand: stem, form: 'comp' });
    attempts.push({ cand: stem + 'e', form: 'comp' });
    if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
      attempts.push({ cand: stem.slice(0, -1), form: 'comp' });
    }
  }

  for (const { cand, form } of attempts) {
    const entry = ENGLISH_TO_ENTRY.get(cand);
    if (!entry || !isRankActive(entry.rank, opts)) continue;
    // Avoid applying -er comparative matching to nouns/verbs (only adjectives!)
    if (form === 'comp' && entry.pos !== 'adj') continue;
    // If suffix was -s/-es/-ies on a verb, treat as 3rd-person singular present
    const refinedForm: EngForm = form === 'pl' && entry.pos === 'verb' ? 'pres3' : form;
    return { entry, matchedBase: cand, inflected: true, engForm: refinedForm };
  }

  return null;
}

function pickRuVerbForm(
  v: RuVerbForms,
  engForm: EngForm,
  subject: SubjectCue,
  afterToOrModal: boolean
): { form: string; note: string } | null {
  if (afterToOrModal) {
    return null;
  }
  if (engForm === 'past' || engForm === 'pp') {
    if (subject === '3sg_f' && v.pastF) return { form: v.pastF, note: 'Past feminine' };
    if (subject === '3sg_n' && v.pastN) return { form: v.pastN, note: 'Past neuter' };
    if ((subject === '3pl' || subject === '2pl') && v.pastPl) return { form: v.pastPl, note: 'Past plural' };
    if (v.pastM) return { form: v.pastM, note: 'Past masculine' };
  }
  if (engForm === 'pres3') {
    if (v.sg3) return { form: v.sg3, note: 'Present/future 3sg' };
  }
  if (engForm === 'ing') {
    if (subject === '1sg' && v.sg1) return { form: v.sg1, note: '1sg form' };
    if (subject === '3pl' && v.pl3) return { form: v.pl3, note: '3pl form' };
    if (v.sg3) return { form: v.sg3, note: 'Active form' };
  }
  if (engForm === 'base') {
    if (subject === '1sg' && v.sg1) return { form: v.sg1, note: 'Present/future 1sg' };
    if (subject === '2pl' && v.pl2) return { form: v.pl2, note: 'Present/future 2pl' };
    if (subject === '3pl' && v.pl3) return { form: v.pl3, note: 'Present/future 3pl' };
    if ((subject === '3sg_m' || subject === '3sg_f' || subject === '3sg_n') && v.sg3) {
      return { form: v.sg3, note: 'Present/future 3sg' };
    }
  }
  return null;
}

function pickEsVerbForm(
  v: EsVerbForms,
  engForm: EngForm,
  subject: SubjectCue,
  afterToOrModal: boolean
): { form: string; note: string } | null {
  if (afterToOrModal) {
    return null;
  }
  if (engForm === 'past' || engForm === 'pp') {
    if (subject === '1sg' && v.pretSg1) return { form: v.pretSg1, note: 'Preterite 1sg' };
    if (subject === '2pl' && v.pretPl1) return { form: v.pretPl1, note: 'Preterite 1pl/2pl' };
    if (subject === '3pl' && v.pretPl3) return { form: v.pretPl3, note: 'Preterite 3pl' };
    if (v.pretSg3) return { form: v.pretSg3, note: 'Preterite 3sg' };
  }
  if (engForm === 'pres3') {
    if (v.presSg3) return { form: v.presSg3, note: 'Present 3sg' };
  }
  if (engForm === 'ing') {
    if (v.gerund) return { form: v.gerund, note: 'Gerund' };
  }
  if (engForm === 'base') {
    if (subject === '1sg' && v.presSg1) return { form: v.presSg1, note: 'Present 1sg' };
    if (subject === '3pl' && v.presPl3) return { form: v.presPl3, note: 'Present 3pl' };
    if (subject === '2pl' && v.presSg2) return { form: v.presSg2, note: 'Present 2sg' };
    if ((subject === '3sg_m' || subject === '3sg_f' || subject === '3sg_n') && v.presSg3) {
      return { form: v.presSg3, note: 'Present 3sg' };
    }
  }
  return null;
}

function pickVerbForm(
  v: VerbForms,
  engForm: EngForm,
  subject: SubjectCue,
  afterToOrModal: boolean
): { form: string; note: string } | null {
  if (v.kind === 'es') return pickEsVerbForm(v, engForm, subject, afterToOrModal);
  return pickRuVerbForm(v, engForm, subject, afterToOrModal);
}

function pickNounCase(noun: NounForms, caseKey: CaseKey, plural: boolean): string {
  if (plural) {
    if (caseKey === 'gen') return noun.plGen || noun.plNom;
    if (caseKey === 'dat') return noun.plDat || noun.plNom;
    if (caseKey === 'inst') return noun.plInst || noun.plNom;
    if (caseKey === 'prep') return noun.plPrep || noun.plNom;
    return noun.plNom;
  }
  if (caseKey === 'gen') return noun.sgGen || '';
  if (caseKey === 'dat') return noun.sgDat || '';
  if (caseKey === 'acc') return noun.sgAcc || '';
  if (caseKey === 'inst') return noun.sgInst || '';
  if (caseKey === 'prep') return noun.sgPrep || '';
  return '';
}

function agreeAdjGender(lang: LanguageId, entry: VocabEntry, gender: NounForms['gender'], isPlural: boolean): string {
  const a = entry.adj;
  if (!a) return entry.targetStress;
  if (lang === 'es') {
    if (isPlural && gender === 'f' && a.fPl) return a.fPl;
    if (isPlural && a.plNom) return a.plNom;
    if (gender === 'f' && a.fNom) return a.fNom;
    return entry.targetStress;
  }
  if (isPlural && a.plNom) return a.plNom;
  if (gender === 'f' && a.fNom) return a.fNom;
  if (gender === 'n' && a.nNom) return a.nNom;
  return entry.targetStress;
}

const ES_PREP_MAP: Record<string, { target: string; rank: number; contractWithEl?: string }> = {
  in: { target: 'en', rank: 2 },
  at: { target: 'en', rank: 2 },
  on: { target: 'en', rank: 5 },
  upon: { target: 'sobre', rank: 5 },
  about: { target: 'sobre', rank: 33 },
  with: { target: 'con', rank: 9 },
  without: { target: 'sin', rank: 92 },
  for: { target: 'para', rank: 44 },
  from: { target: 'de', rank: 21, contractWithEl: 'del' },
  of: { target: 'de', rank: 10, contractWithEl: 'del' },
  to: { target: 'a', rank: 12, contractWithEl: 'al' },
  toward: { target: 'hacia', rank: 18 },
  towards: { target: 'hacia', rank: 18 },
  under: { target: 'bajo', rank: 67 },
  beneath: { target: 'bajo', rank: 67 },
  over: { target: 'sobre', rank: 128 },
  above: { target: 'sobre', rank: 128 },
  behind: { target: 'detrás de', rank: 23, contractWithEl: 'detrás del' },
  until: { target: 'hasta', rank: 52 },
  till: { target: 'hasta', rank: 52 },
  through: { target: 'a través de', rank: 108, contractWithEl: 'a través del' },
  across: { target: 'a través de', rank: 108, contractWithEl: 'a través del' },
};

const ES_POSS_DETERMINERS: Record<string, { sg: string; pl: string; m?: string; f?: string; mPl?: string; fPl?: string; rank: number }> = {
  my: { sg: 'mi', pl: 'mis', rank: 15 },
  your: { sg: 'tu', pl: 'tus', rank: 18 },
  his: { sg: 'su', pl: 'sus', rank: 20 },
  her: { sg: 'su', pl: 'sus', rank: 20 },
  its: { sg: 'su', pl: 'sus', rank: 22 },
  their: { sg: 'su', pl: 'sus', rank: 24 },
  our: { sg: 'nuestro', f: 'nuestra', pl: 'nuestros', mPl: 'nuestros', fPl: 'nuestras', rank: 45 },
  this: { sg: 'este', f: 'esta', pl: 'estos', mPl: 'estos', fPl: 'estas', rank: 12 },
  that: { sg: 'ese', f: 'esa', pl: 'esos', mPl: 'esos', fPl: 'esas', rank: 14 },
  the: { sg: 'el', f: 'la', pl: 'los', mPl: 'los', fPl: 'las', rank: 6 },
  a: { sg: 'un', f: 'una', pl: 'unos', mPl: 'unos', fPl: 'unas', rank: 8 },
  an: { sg: 'un', f: 'una', pl: 'unos', mPl: 'unos', fPl: 'unas', rank: 8 },
};

function getEsTimeOfDay(hour: number, period: 'am' | 'pm'): { target: string; gloss: string; note: string } {
  const h = hour % 12;
  if (period === 'am') {
    if (h >= 0 && h <= 4) {
      return { target: 'de la madrugada', gloss: 'at night (AM)', note: 'Time of day' };
    }
    return { target: 'de la mañana', gloss: 'in the morning (AM)', note: 'Time of day' };
  }
  if (h >= 0 && h <= 6) {
    return { target: 'de la tarde', gloss: 'in the afternoon (PM)', note: 'Time of day' };
  }
  return { target: 'de la noche', gloss: 'in the evening/night (PM)', note: 'Time of day' };
}

interface IndexedCustomEntry {
  entry: CustomWeaveEntry;
  tokens: string[];
  normEn: string;
}

const customIndexCache = new WeakMap<readonly CustomWeaveEntry[], Map<string, IndexedCustomEntry[]>>();

function getCustomIndex(list: readonly CustomWeaveEntry[] | undefined): Map<string, IndexedCustomEntry[]> | null {
  if (!list || list.length === 0) return null;
  const cached = customIndexCache.get(list);
  if (cached) return cached;
  const map = new Map<string, IndexedCustomEntry[]>();
  for (const entry of list) {
    const normEn = normalizeApostrophe(entry.en.trim()).replace(/\s+/g, ' ');
    if (!normEn) continue;
    const tokens = normEn.split(' ');
    const first = tokens[0];
    let bucket = map.get(first);
    if (!bucket) {
      bucket = [];
      map.set(first, bucket);
    }
    bucket.push({ entry, tokens, normEn });
  }
  for (const bucket of map.values()) {
    bucket.sort((a, b) => b.tokens.length - a.tokens.length);
  }
  customIndexCache.set(list, map);
  return map;
}

function buildTargetToken(
  lang: LanguageId,
  original: string,
  matchedBase: string,
  entry: VocabEntry,
  targetStressOverride: string | null,
  opts: {
    inflected: boolean;
    isPhrase?: boolean;
    isCustom?: boolean;
    grammarNote?: string;
    atSentenceStart: boolean;
  }
): Extract<WeaveToken, { kind: 'target' }> {
  const targetStressRaw = targetStressOverride || entry.targetStress;
  const targetRaw = lang === 'ru' ? stripStress(targetStressRaw) : targetStressRaw;
  const trStressRaw =
    lang === 'ru'
      ? targetStressOverride
        ? transliterateRussian(targetStressRaw, true)
        : entry.translit
      : '';
  const trPlainRaw =
    lang === 'ru'
      ? targetStressOverride
        ? transliterateRussian(targetStressRaw, false)
        : entry.translitPlain
      : '';

  const lowerFirst = original.toLowerCase();
  const isSingleI =
    lowerFirst === 'i' ||
    lowerFirst.startsWith("i'") ||
    lowerFirst.startsWith('i’') ||
    lowerFirst.startsWith('i ');
  const caseSource = isSingleI && !opts.atSentenceStart ? 'i' : original;

  return {
    kind: 'target',
    original,
    matchedBase,
    inflected: opts.inflected,
    isPhrase: opts.isPhrase,
    isCustom: opts.isCustom,
    grammarNote: opts.grammarNote,
    entry,
    targetDisplay: matchCase(caseSource, targetRaw),
    targetStressDisplay: matchCase(caseSource, targetStressRaw),
    translitDisplay: trStressRaw ? matchCase(caseSource, trStressRaw) : '',
    translitPlainDisplay: trPlainRaw ? matchCase(caseSource, trPlainRaw) : '',
  };
}

interface RawChunk {
  kind: 'word' | 'sep';
  value: string;
  start: number;
  end: number;
}

// Preserve words including contractions (don't, I've, Alice's) as single chunks
const CHUNK_RE = /[A-Za-z]+(?:['’][A-Za-z]+)?/g;

function tokenizeChunks(text: string): RawChunk[] {
  const chunks: RawChunk[] = [];
  let cursor = 0;
  CHUNK_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = CHUNK_RE.exec(text)) !== null) {
    if (m.index > cursor) {
      chunks.push({ kind: 'sep', value: text.slice(cursor, m.index), start: cursor, end: m.index });
    }
    chunks.push({ kind: 'word', value: m[0], start: m.index, end: m.index + m[0].length });
    cursor = m.index + m[0].length;
  }
  if (cursor < text.length) {
    chunks.push({ kind: 'sep', value: text.slice(cursor), start: cursor, end: text.length });
  }
  return chunks;
}

function isSentenceStart(text: string, index: number): boolean {
  let j = index - 1;
  while (j >= 0) {
    const ch = text[j];
    if (
      ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' ||
      ch === '"' || ch === '“' || ch === "'" || ch === '‘' ||
      ch === '(' || ch === '[' || ch === '—' || ch === '–'
    ) {
      j--;
      continue;
    }
    if (ch === '.') {
      let k = j - 1;
      while (k >= 0 && /[A-Za-z]/.test(text[k])) k--;
      const prevWord = text.slice(k + 1, j).toLowerCase();
      if (ABBREVIATIONS.has(prevWord) || prevWord.length === 1) return false;
      return true;
    }
    return ch === '!' || ch === '?' || ch === ':' || ch === '…';
  }
  return true;
}

function detectSubjectCue(lower: string, prevCue: SubjectCue, isProperCap: boolean): SubjectCue {
  if (lower === 'i' || lower.startsWith("i'")) return '1sg';
  if (lower === 'you' || lower.startsWith("you'")) return '2pl';
  if (lower === 'we' || lower.startsWith("we'")) return '2pl';
  if (lower === 'they' || lower.startsWith("they'")) return '3pl';
  if (lower === 'she' || lower === 'her' || lower.startsWith("she'")) return '3sg_f';
  if (lower === 'he' || lower === 'him' || lower.startsWith("he'")) return '3sg_m';
  if (lower === 'it' || lower.startsWith("it'") || lower === 'that' || lower === 'this') return '3sg_n';
  if (isProperCap) return '3sg_m';
  return prevCue;
}

function isOnlySpaces(sep: string): boolean {
  return sep.length > 0 && /^[ \t]+$/.test(sep);
}

const PRON_BE_PHRASES = new Set([
  'i am', 'i was', 'he is', 'he was', 'she is', 'she was',
  'it is', 'it was', 'we are', 'we were', 'they are', 'they were',
  'you are', 'you were',
]);

const MID_ADVERBS = new Set([
  'just', 'still', 'already', 'only', 'also', 'always', 'never', 'really', 'even', 'simply', 'probably', 'actually',
]);

const AM_PM_RE = /(?:^|[\s(—–])(\d{1,2})(?::(\d{2}))?\s*$/;

function getRussianTimeOfDay(hour: number, period: 'am' | 'pm'): { ruStress: string; gloss: string; note: string } {
  const h = hour % 12;
  if (period === 'am') {
    if (h >= 0 && h <= 3) {
      return { ruStress: 'но́чи', gloss: 'at night (AM)', note: 'Time of day (genitive)' };
    }
    return { ruStress: 'утра́', gloss: 'in the morning (AM)', note: 'Time of day (genitive)' };
  }
  if (h >= 0 && h <= 4) {
    return { ruStress: 'дня', gloss: 'in the afternoon (PM)', note: 'Time of day (genitive)' };
  }
  return { ruStress: 'ве́чера', gloss: 'in the evening (PM)', note: 'Time of day (genitive)' };
}

/**
 * Weave English text into Russian using:
 * 1) Multi-word phrases & idioms (longest match first)
 * 2) English contractions
 * 3) Dynamic Russian phrase agreement (prep+case, poss/adj+noun, be+V-ing, have+just+V-ed, to+V)
 * 4) Full OpenRussian verb conjugations, noun plurals, and adjective comparatives
 */
const ROMAN_NUMERAL_RE = /^(?=[IVXLC]{2,}$)L?X{0,3}(IX|IV|V?I{0,3})$/;
const ROMAN_I_CUE_BEFORE_RE =
  /\b(?:chapter|ch|part|pt|book|bk|act|scene|section|sec|volume|vol|no|num|figure|fig|table|appendix|article|canto|stanza|war|type|mark|mk|grade|class|level|tier|phase|stage|episode|ep|king|queen|prince|pope|henry|george|james|charles|edward|elizabeth|louis|john|paul|richard|william|alexander|nicholas|peter|ivan|catherine|philip|frederick|napoleon|caesar|pius|leo|gregory|benedict)\.?\s+$/i;
const ROMAN_I_AFTER_RE = /^\s*(?:[.—–:\-]|$)/;

function isStandaloneRomanNumeral(origWord: string, text: string, start: number, end: number): boolean {
  if (ROMAN_NUMERAL_RE.test(origWord)) return true;
  if (origWord !== 'I' && origWord !== 'V' && origWord !== 'X') return false;
  const before = text.slice(Math.max(0, start - 20), start);
  if (ROMAN_I_CUE_BEFORE_RE.test(before)) return true;
  // Bare heading / outline marker like "I", "I.", "I — Title"
  if (start === 0) {
    const after = text.slice(end, end + 6);
    if (ROMAN_I_AFTER_RE.test(after) && !/^\s*[.!]\s*$/.test(text.slice(end)) || text.trim() === origWord) {
      if (text.trim() === origWord || /^\s*[—–:\-]/.test(after) || /^\s*\.(?:\s+[A-Z]|\s*$)/.test(after)) {
        return true;
      }
    }
  }
  return false;
}

export function weaveText(
  text: string,
  opts: WeaveOptions,
  startsSentence = true
): WeaveToken[] {
  const lang: LanguageId | null = opts.lang ?? ACTIVE_LANG;
  if (!lang || (opts.wordLimit <= 0 && (!opts.customEntries || opts.customEntries.length === 0))) {
    return [{ kind: 'text', value: text }];
  }

  const phrasesByFirst = lang === 'es' ? ES_PHRASES_BY_FIRST_TOKEN : PHRASES_BY_FIRST_TOKEN;
  const contractionMap = lang === 'es' ? ES_CONTRACTION_MAP : CONTRACTION_MAP;

  const chunks = tokenizeChunks(text);
  const tokens: WeaveToken[] = [];
  const customIdx = getCustomIndex(opts.customEntries);

  let subject: SubjectCue = '3sg_m';
  let prevLower = '';

  const isProperNounAt = (chunk: RawChunk): boolean => {
    if (!opts.skipProperNouns) return false;
    const w = chunk.value;
    if (w.includes("'") || w.includes('’')) return false;
    const lower = w.toLowerCase();
    if (SAFE_MID_SENTENCE_CAP.has(lower)) return false;
    const isCap = w[0] !== w[0].toLowerCase() && w[0] === w[0].toUpperCase();
    const isAllCaps = w.length > 1 && w === w.toUpperCase();
    if (!isCap || isAllCaps) return false;
    const atStart = chunk.start === 0 ? startsSentence : isSentenceStart(text, chunk.start);
    return !atStart;
  };

  // Helper to collect up to `maxWords` consecutive word indices separated strictly by spaces
  const collectPhraseIndices = (idx: number, maxWords: number): number[] => {
    const indices = [idx];
    let cur = idx;
    while (indices.length < maxWords && cur + 2 < chunks.length) {
      const sep = chunks[cur + 1];
      const nxt = chunks[cur + 2];
      if (sep.kind !== 'sep' || !isOnlySpaces(sep.value) || nxt.kind !== 'word') break;
      indices.push(cur + 2);
      cur += 2;
    }
    return indices;
  };

  let i = 0;
  while (i < chunks.length) {
    const chunk = chunks[i];
    if (chunk.kind === 'sep') {
      if (/[.!?]/.test(chunk.value)) {
        subject = '3sg_m';
        prevLower = '';
      }
      tokens.push({ kind: 'text', value: chunk.value });
      i++;
      continue;
    }

    const origWord = chunk.value;
    const lower = normalizeApostrophe(origWord);
    const atStart = chunk.start === 0 ? startsSentence : isSentenceStart(text, chunk.start);
    const proper = isProperNounAt(chunk);

    // ------------------------------------------------------------------
    // -1. User-added custom dictionary entries (highest priority: always
    //     active regardless of slider % or proper-noun heuristics)
    // ------------------------------------------------------------------
    if (customIdx) {
      const cBucket = customIdx.get(lower);
      if (cBucket) {
        const win = collectPhraseIndices(i, 8);
        const winLowers = win.map((ci) => normalizeApostrophe(chunks[ci].value));
        let hit: IndexedCustomEntry | null = null;
        for (const ce of cBucket) {
          if (ce.tokens.length > win.length) continue;
          let ok = true;
          for (let k = 0; k < ce.tokens.length; k++) {
            if (winLowers[k] !== ce.tokens[k]) {
              ok = false;
              break;
            }
          }
          if (ok) {
            hit = ce;
            break;
          }
        }
        if (hit) {
          const endIdx = win[hit.tokens.length - 1];
          const origSpan = text.slice(chunk.start, chunks[endIdx].end);
          if (hit.entry.blacklisted) {
            tokens.push({ kind: 'text', value: origSpan });
            subject = detectSubjectCue(lower, subject, false);
            prevLower = winLowers[hit.tokens.length - 1];
            i = endIdx + 1;
            continue;
          }
          const syn = makeSyntheticEntry(
            lang,
            hit.entry.targetStress,
            hit.entry.gloss || hit.entry.en,
            0,
            hit.normEn,
            'adv'
          );
          tokens.push(
            buildTargetToken(lang, origSpan, hit.normEn, syn, hit.entry.targetStress, {
              inflected: true,
              isPhrase: hit.tokens.length > 1,
              isCustom: true,
              grammarNote: 'Custom entry',
              atSentenceStart: atStart,
            })
          );
          subject = detectSubjectCue(lower, subject, false);
          prevLower = winLowers[hit.tokens.length - 1];
          i = endIdx + 1;
          continue;
        }
      }
    }

    // ------------------------------------------------------------------
    // 0. Clock time AM / PM
    // ------------------------------------------------------------------
    if (lower === 'am' || lower === 'pm') {
      const before = text.slice(Math.max(0, chunk.start - 12), chunk.start);
      const timeMatch = before.match(AM_PM_RE);
      if (timeMatch && opts.usePhrases) {
        const hour = Number(timeMatch[1]);
        if (hour >= 0 && hour <= 23 && isRankActive(80, opts)) {
          const tod =
            lang === 'es'
              ? getEsTimeOfDay(hour, lower)
              : (() => {
                  const r = getRussianTimeOfDay(hour, lower);
                  return { target: r.ruStress, gloss: r.gloss, note: r.note };
                })();
          const syn = makeSyntheticEntry(lang, tod.target, tod.gloss, 80, lower, 'noun');
          tokens.push(
            buildTargetToken(lang, origWord, lower, syn, tod.target, {
              inflected: true,
              isPhrase: true,
              grammarNote: tod.note,
              atSentenceStart: false,
            })
          );
          const last = tokens[tokens.length - 1];
          if (last.kind === 'target') {
            last.targetDisplay = lang === 'ru' ? tod.target.replace(/\u0301/g, '') : tod.target;
            last.targetStressDisplay = tod.target;
            last.translitDisplay = lang === 'ru' ? transliterateRussian(tod.target, true) : '';
            last.translitPlainDisplay = lang === 'ru' ? transliterateRussian(tod.target, false) : '';
          }
          prevLower = lower;
          i++;
          continue;
        }
      }
      if (timeMatch || (origWord === 'AM' && prevLower !== 'i') || origWord === 'PM') {
        tokens.push({ kind: 'text', value: origWord });
        prevLower = lower;
        i++;
        continue;
      }
    }
    if (origWord === 'US' || isStandaloneRomanNumeral(origWord, text, chunk.start, chunk.end)) {
      tokens.push({ kind: 'text', value: origWord });
      prevLower = lower;
      i++;
      continue;
    }

    // Translate "at" before a clock time
    if (opts.usePhrases && lower === 'at' && isRankActive(2, opts)) {
      const nxtChunk = i + 2 < chunks.length ? chunks[i + 2] : null;
      const sep = i + 1 < chunks.length ? chunks[i + 1] : null;
      const afterText = sep?.kind === 'sep' ? text.slice(chunk.end, Math.min(text.length, chunk.end + 8)) : '';
      if (/^\s+\d{1,2}:\d{2}/.test(afterText) && (!nxtChunk || nxtChunk.kind !== 'word' || /^[aApP][mM]$/.test(nxtChunk.value))) {
        const prepTime = lang === 'es' ? 'a las' : 'в';
        const syn = makeSyntheticEntry(lang, prepTime, 'at (time)', 2, 'at', 'prep');
        tokens.push(
          buildTargetToken(lang, origWord, 'at', syn, prepTime, {
            inflected: true,
            isPhrase: true,
            grammarNote: 'Clock time preposition',
            atSentenceStart: atStart,
          })
        );
        prevLower = lower;
        i++;
        continue;
      }
    }

    // ------------------------------------------------------------------
    // 1. Fixed multi-word phrase lookup (up to 5 words, longest match)
    // ------------------------------------------------------------------
    if (opts.usePhrases && !proper) {
      const bucket = phrasesByFirst.get(lower);
      if (bucket) {
        const win = collectPhraseIndices(i, 5);
        const winLowers = win.map((ci) => normalizeApostrophe(chunks[ci].value));
        let matchedPhrase = null;
        for (const phrase of bucket) {
          if (phrase.tokens.length > win.length) continue;
          if (!isRankActive(phrase.rank, opts)) continue;
          let ok = true;
          for (let k = 0; k < phrase.tokens.length; k++) {
            if (winLowers[k] !== phrase.tokens[k]) {
              ok = false;
              break;
            }
          }
          if (ok) {
            if (PRON_BE_PHRASES.has(phrase.en) && win.length > phrase.tokens.length) {
              const after1 = winLowers[phrase.tokens.length];
              const after2 = win.length > phrase.tokens.length + 1 ? winLowers[phrase.tokens.length + 1] : '';
              const nextIsProgressive =
                after1 === 'being' ||
                (after1.endsWith('ing') && after1.length > 4) ||
                (MID_ADVERBS.has(after1) && after2.endsWith('ing') && after2.length > 4);
              if (nextIsProgressive) continue;
            }
            matchedPhrase = phrase;
            break;
          }
        }
        if (matchedPhrase) {
          const endIdx = win[matchedPhrase.tokens.length - 1];
          const origSpan = text.slice(chunk.start, chunks[endIdx].end);
          const syn = makeSyntheticEntry(
            lang,
            matchedPhrase.targetStress,
            matchedPhrase.gloss,
            matchedPhrase.rank,
            matchedPhrase.en,
            'adv'
          );
          tokens.push(
            buildTargetToken(lang, origSpan, matchedPhrase.en, syn, matchedPhrase.targetStress, {
              inflected: true,
              isPhrase: true,
              grammarNote: matchedPhrase.grammarNote || 'Phrase',
              atSentenceStart: atStart,
            })
          );
          subject = detectSubjectCue(lower, subject, false);
          prevLower = winLowers[matchedPhrase.tokens.length - 1];
          i = endIdx + 1;
          continue;
        }
      }
    }

    // ------------------------------------------------------------------
    // 2. Dynamic "to + VERB" -> target infinitive (folds redundant "to")
    // ------------------------------------------------------------------
    if (opts.usePhrases && opts.includeInflections && lower === 'to') {
      const win = collectPhraseIndices(i, 2);
      if (win.length === 2 && !isProperNounAt(chunks[win[1]])) {
        const nxtLower = normalizeApostrophe(chunks[win[1]].value);
        const nxtMatch = resolveWord(nxtLower, opts);
        if (nxtMatch && nxtMatch.entry.pos === 'verb' && nxtMatch.engForm === 'base') {
          const origSpan = text.slice(chunk.start, chunks[win[1]].end);
          tokens.push(
            buildTargetToken(lang, origSpan, `to ${nxtMatch.matchedBase}`, nxtMatch.entry, nxtMatch.entry.targetStress, {
              inflected: true,
              isPhrase: true,
              grammarNote: 'Infinitive phrase',
              atSentenceStart: atStart,
            })
          );
          prevLower = nxtLower;
          i = win[1] + 1;
          continue;
        }
      }
    }

    // ------------------------------------------------------------------
    // 3. Dynamic "be + [adverb?] + V-ing" / "be + being + V-pp"
    // ------------------------------------------------------------------
    if (
      opts.usePhrases &&
      opts.includeInflections &&
      (lower === 'is' || lower === 'are' || lower === 'am' || lower === 'was' || lower === 'were')
    ) {
      const win = collectPhraseIndices(i, 3);
      let vIdx = 1;
      let isPassiveBeing = false;
      let midAdvEntry: VocabEntry | null = null;
      let midAdvOrig = '';
      if (win.length >= 3) {
        const midLower = normalizeApostrophe(chunks[win[1]].value);
        if (midLower === 'being') {
          vIdx = 2;
          isPassiveBeing = true;
        } else if (MID_ADVERBS.has(midLower) && !isProperNounAt(chunks[win[1]])) {
          const advRes = resolveWord(midLower, opts);
          if (advRes) {
            vIdx = 2;
            midAdvEntry = advRes.entry;
            midAdvOrig = chunks[win[1]].value;
          }
        }
      }
      if (win.length > vIdx && !isProperNounAt(chunks[win[vIdx]])) {
        const nxtLower = normalizeApostrophe(chunks[win[vIdx]].value);
        const nxtMatch = resolveWord(nxtLower, opts);
        const expectedForm = isPassiveBeing
          ? nxtMatch?.engForm === 'past' || nxtMatch?.engForm === 'pp'
          : nxtMatch?.engForm === 'ing';
        if (nxtMatch && nxtMatch.entry.pos === 'verb' && expectedForm && nxtMatch.entry.verb) {
          const isPastBe = lower === 'was' || lower === 'were';
          if (lang === 'es' && nxtMatch.entry.verb.kind === 'es' && nxtMatch.entry.verb.gerund && !isPassiveBeing) {
            const estarForm = isPastBe
              ? subject === '1sg' || subject === '3sg_m' || subject === '3sg_f' || subject === '3sg_n'
                ? 'estaba'
                : subject === '3pl'
                  ? 'estaban'
                  : 'estabas'
              : lower === 'am'
                ? 'estoy'
                : lower === 'are'
                  ? subject === '3pl'
                    ? 'están'
                    : 'estás'
                  : 'está';
            const out = midAdvEntry
              ? `${estarForm} ${midAdvEntry.targetStress} ${nxtMatch.entry.verb.gerund}`
              : `${estarForm} ${nxtMatch.entry.verb.gerund}`;
            const origSpan = text.slice(chunk.start, chunks[win[vIdx]].end);
            const baseOut = midAdvEntry ? `${lower} ${midAdvOrig.toLowerCase()} ${nxtLower}` : `${lower} ${nxtLower}`;
            tokens.push(
              buildTargetToken(lang, origSpan, baseOut, nxtMatch.entry, out, {
                inflected: true,
                isPhrase: true,
                grammarNote: isPastBe ? 'Past progressive' : 'Present progressive',
                atSentenceStart: atStart,
              })
            );
            prevLower = nxtLower;
            i = win[vIdx] + 1;
            continue;
          }
          const engForm: EngForm = isPastBe
            ? 'past'
            : subject === '1sg' || lower === 'am'
              ? 'base'
              : subject === '3pl' || lower === 'are'
                ? 'base'
                : 'pres3';
          const conj = pickVerbForm(nxtMatch.entry.verb, engForm, subject, false);
          if (conj) {
            const origSpan = text.slice(chunk.start, chunks[win[vIdx]].end);
            const targetOut = midAdvEntry ? `${midAdvEntry.targetStress} ${conj.form}` : conj.form;
            const baseOut = midAdvEntry ? `${lower} ${midAdvOrig.toLowerCase()} ${nxtLower}` : `${lower} ${nxtLower}`;
            tokens.push(
              buildTargetToken(lang, origSpan, baseOut, nxtMatch.entry, targetOut, {
                inflected: true,
                isPhrase: true,
                grammarNote: conj.note,
                atSentenceStart: atStart,
              })
            );
            prevLower = nxtLower;
            i = win[vIdx] + 1;
            continue;
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // 3b. Dynamic "have/has/had + [adverb?] + been" -> past copula
    //     (Russian never uses "иметь был" — just "был/была/было/были")
    // ------------------------------------------------------------------
    if (
      opts.usePhrases &&
      (lower === 'had' || lower === 'has' || lower === 'have') &&
      isRankActive(8, opts)
    ) {
      const win = collectPhraseIndices(i, 3);
      let beenPos = -1;
      if (win.length >= 2 && normalizeApostrophe(chunks[win[1]].value) === 'been') {
        beenPos = 1;
      } else if (
        win.length >= 3 &&
        MID_ADVERBS.has(normalizeApostrophe(chunks[win[1]].value)) &&
        normalizeApostrophe(chunks[win[2]].value) === 'been'
      ) {
        beenPos = 2;
      }
      if (beenPos >= 1) {
        const isPluralSubj =
          subject === '3pl' ||
          subject === '2pl' ||
          looksLikeEnglishPlural(prevLower);
        const origSpan = text.slice(chunk.start, chunks[win[beenPos]].end);
        const midAdv = beenPos === 2 ? resolveWord(normalizeApostrophe(chunks[win[1]].value), opts) : null;
        if (lang === 'ru') {
          const copula = isPluralSubj
            ? 'бы́ли'
            : subject === '3sg_f'
              ? 'была́'
              : subject === '3sg_n'
                ? 'бы́ло'
                : 'был';
          const out = midAdv ? `${midAdv.entry.targetStress} ${copula}` : copula;
          const syn = makeSyntheticEntry(lang, out, 'had/has been', 8, `${lower} been`, 'verb');
          tokens.push(
            buildTargetToken(lang, origSpan, `${lower} been`, syn, out, {
              inflected: true,
              isPhrase: true,
              grammarNote: 'Past passive / perfect (no literal “have”)',
              atSentenceStart: atStart,
            })
          );
          prevLower = 'been';
          i = win[beenPos] + 1;
          continue;
        } else {
          const aux =
            lower === 'had'
              ? isPluralSubj
                ? 'habían sido'
                : 'había sido'
              : isPluralSubj
                ? 'han sido'
                : 'ha sido';
          const out = midAdv ? `${midAdv.entry.targetStress} ${aux}` : aux;
          const syn = makeSyntheticEntry(lang, out, 'had/has been', 8, `${lower} been`, 'verb');
          tokens.push(
            buildTargetToken(lang, origSpan, `${lower} been`, syn, out, {
              inflected: true,
              isPhrase: true,
              grammarNote: 'Perfect passive',
              atSentenceStart: atStart,
            })
          );
          prevLower = 'been';
          i = win[beenPos] + 1;
          continue;
        }
      }
    }

    // ------------------------------------------------------------------
    // 3c. Russian omits present-tense copula "am / is / are" in most clauses
    //     (prefer dropping redundant "есть" rather than unnatural literal translation)
    // ------------------------------------------------------------------
    if (
      lang === 'ru' &&
      opts.usePhrases &&
      (lower === 'am' || lower === 'is' || lower === 'are') &&
      !atStart &&
      prevLower !== 'there' &&
      prevLower !== 'here' &&
      i + 2 < chunks.length &&
      chunks[i + 1].kind === 'sep' &&
      isOnlySpaces(chunks[i + 1].value) &&
      chunks[i + 2].kind === 'word'
    ) {
      // Skip "is/am/are" and its following space; leave the acting predicate/noun intact
      i += 2;
      continue;
    }

    // ------------------------------------------------------------------
    // 3d. Russian "like" as comparison ("dazzling, like fireworks") -> "как"
    // ------------------------------------------------------------------
    if (
      lang === 'ru' &&
      opts.usePhrases &&
      lower === 'like' &&
      isRankActive(14, opts)
    ) {
      const prevSep = i > 0 && chunks[i - 1].kind === 'sep' ? chunks[i - 1].value : '';
      const afterComma = /[,;—–]/.test(prevSep);
      const isVerbSubjectBefore =
        !afterComma &&
        /^(i|you|we|they|he|she|it|who|that|to|really|also|always|never|still|don't|doesn't|didn't|won't|wouldn't|couldn't|shouldn't|can't|can|could|will|would|should|must|do|does|did)$/.test(
          prevLower
        );
      if (afterComma || (prevLower && !isVerbSubjectBefore)) {
        const syn = makeSyntheticEntry(lang, 'как', 'like, as', 14, 'like', 'prep');
        tokens.push(
          buildTargetToken(lang, origWord, 'like', syn, 'как', {
            inflected: true,
            isPhrase: true,
            grammarNote: 'Comparison (“as / like”)',
            atSentenceStart: atStart,
          })
        );
        prevLower = lower;
        i++;
        continue;
      }
    }

    // ------------------------------------------------------------------
    // 4. Dynamic "prep + [art?] + noun"
    // ------------------------------------------------------------------
    if (opts.usePhrases && opts.includeInflections && !proper) {
      if (lang === 'ru' && lower in PREP_CASE) {
        const prepInfo = PREP_CASE[lower];
        if (isRankActive(prepInfo.rank, opts)) {
          const win = collectPhraseIndices(i, 3);
          let targetPos = 1;
          if (win.length >= 3 && ARTICLES.has(normalizeApostrophe(chunks[win[1]].value))) {
            targetPos = 2;
          }
          if (win.length > targetPos && !isProperNounAt(chunks[win[targetPos]])) {
            const nounLower = normalizeApostrophe(chunks[win[targetPos]].value);
            const nounMatch = resolveWord(nounLower, opts);
            if (nounMatch && nounMatch.entry.pos === 'noun' && nounMatch.entry.noun) {
              const isPl = nounMatch.engForm === 'pl';
              const inflectedNoun = pickNounCase(nounMatch.entry.noun, prepInfo.caseKey, isPl);
              if (inflectedNoun) {
                const phraseRu = `${prepInfo.ruStress} ${inflectedNoun}`;
                const origSpan = text.slice(chunk.start, chunks[win[targetPos]].end);
                tokens.push(
                  buildTargetToken(lang, origSpan, `${lower} ${nounMatch.matchedBase}`, nounMatch.entry, phraseRu, {
                    inflected: true,
                    isPhrase: true,
                    grammarNote: `${prepInfo.label} case${isPl ? ' (plural)' : ''}`,
                    atSentenceStart: atStart,
                  })
                );
                prevLower = nounLower;
                i = win[targetPos] + 1;
                continue;
              }
            }
          }
        }
      } else if (lang === 'es' && lower in ES_PREP_MAP) {
        const prepInfo = ES_PREP_MAP[lower];
        if (isRankActive(prepInfo.rank, opts)) {
          const win = collectPhraseIndices(i, 3);
          const hasArt = win.length >= 3 && ARTICLES.has(normalizeApostrophe(chunks[win[1]].value));
          const targetPos = hasArt ? 2 : 1;
          if (win.length > targetPos && !isProperNounAt(chunks[win[targetPos]])) {
            const nounLower = normalizeApostrophe(chunks[win[targetPos]].value);
            const nounMatch = resolveWord(nounLower, opts);
            if (nounMatch && nounMatch.entry.pos === 'noun' && nounMatch.entry.noun) {
              const isPl = nounMatch.engForm === 'pl';
              const gender = nounMatch.entry.noun.gender;
              const nounEs = isPl && nounMatch.entry.noun.plNom ? nounMatch.entry.noun.plNom : nounMatch.entry.target;
              let phraseEs = `${prepInfo.target} ${nounEs}`;
              if (hasArt) {
                const artLower = normalizeApostrophe(chunks[win[1]].value);
                if (artLower === 'the') {
                  if (!isPl && gender !== 'f' && prepInfo.contractWithEl) {
                    phraseEs = `${prepInfo.contractWithEl} ${nounEs}`;
                  } else {
                    const art = isPl ? (gender === 'f' ? 'las' : 'los') : gender === 'f' ? 'la' : 'el';
                    phraseEs = `${prepInfo.target} ${art} ${nounEs}`;
                  }
                } else {
                  const art = isPl ? (gender === 'f' ? 'unas' : 'unos') : gender === 'f' ? 'una' : 'un';
                  phraseEs = `${prepInfo.target} ${art} ${nounEs}`;
                }
              }
              const origSpan = text.slice(chunk.start, chunks[win[targetPos]].end);
              tokens.push(
                buildTargetToken(lang, origSpan, `${lower} ${nounMatch.matchedBase}`, nounMatch.entry, phraseEs, {
                  inflected: true,
                  isPhrase: true,
                  grammarNote: `Preposition phrase${isPl ? ' (plural)' : gender === 'f' ? ' (fem.)' : gender === 'm' ? ' (masc.)' : ''}`,
                  atSentenceStart: atStart,
                })
              );
              prevLower = nounLower;
              i = win[targetPos] + 1;
              continue;
            }
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // 4b. Russian has no articles: absorb "a / an / the" into a translated
    //     noun (or [adj +] noun) right after it, keeping Peek EN exact.
    // ------------------------------------------------------------------
    if (lang === 'ru' && opts.usePhrases && ARTICLES.has(lower) && !proper) {
      const win = collectPhraseIndices(i, 3);
      if (win.length >= 2 && !isProperNounAt(chunks[win[1]])) {
        const w1Lower = normalizeApostrophe(chunks[win[1]].value);

        // Check if a non-blacklisted custom entry immediately follows the article
        let absorbedCustom = false;
        if (customIdx) {
          const cBucket = customIdx.get(w1Lower);
          if (cBucket) {
            const cWin = collectPhraseIndices(win[1], 8);
            const cWinLowers = cWin.map((ci) => normalizeApostrophe(chunks[ci].value));
            for (const ce of cBucket) {
              if (ce.tokens.length > cWin.length) continue;
              let ok = true;
              for (let k = 0; k < ce.tokens.length; k++) {
                if (cWinLowers[k] !== ce.tokens[k]) {
                  ok = false;
                  break;
                }
              }
              if (ok) {
                if (!ce.entry.blacklisted) {
                  const endIdx = cWin[ce.tokens.length - 1];
                  const origSpan = text.slice(chunk.start, chunks[endIdx].end);
                  const syn = makeSyntheticEntry(
                    lang,
                    ce.entry.targetStress,
                    ce.entry.gloss || ce.entry.en,
                    0,
                    ce.normEn,
                    'noun'
                  );
                  tokens.push(
                    buildTargetToken(lang, origSpan, ce.normEn, syn, ce.entry.targetStress, {
                      inflected: true,
                      isPhrase: ce.tokens.length > 1,
                      isCustom: true,
                      grammarNote: 'Custom entry (article absorbed)',
                      atSentenceStart: atStart,
                    })
                  );
                  prevLower = cWinLowers[ce.tokens.length - 1];
                  i = endIdx + 1;
                  absorbedCustom = true;
                }
                break;
              }
            }
          }
        }
        if (absorbedCustom) continue;

        const w1Match = resolveWord(w1Lower, opts);
        if (w1Match && w1Match.entry.pos === 'noun') {
          const isPl = w1Match.engForm === 'pl' && Boolean(w1Match.entry.noun?.plNom);
          const gender = w1Match.entry.noun?.gender;
          const nounTarget = isPl ? w1Match.entry.noun!.plNom : w1Match.entry.targetStress;
          const origSpan = text.slice(chunk.start, chunks[win[1]].end);
          tokens.push(
            buildTargetToken(lang, origSpan, w1Match.matchedBase, w1Match.entry, nounTarget, {
              inflected: isPl,
              isPhrase: false,
              grammarNote: isPl ? 'Plural (article absorbed)' : 'Article absorbed',
              atSentenceStart: atStart,
            })
          );
          subject = isPl ? '3pl' : gender === 'f' ? '3sg_f' : gender === 'n' ? '3sg_n' : '3sg_m';
          prevLower = w1Lower;
          i = win[1] + 1;
          continue;
        }

        if (win.length === 3 && !isProperNounAt(chunks[win[2]]) && w1Match && w1Match.entry.pos === 'adj' && w1Match.engForm === 'base') {
          const w2Lower = normalizeApostrophe(chunks[win[2]].value);
          const w2Match = resolveWord(w2Lower, opts);
          if (w2Match && w2Match.entry.pos === 'noun' && w2Match.entry.noun) {
            const isPl = w2Match.engForm === 'pl' && Boolean(w2Match.entry.noun.plNom);
            const gender = w2Match.entry.noun.gender;
            const agreedAdj = w1Match.entry.adj
              ? agreeAdjGender(lang, w1Match.entry, gender, isPl)
              : w1Match.entry.targetStress;
            const nounTarget = isPl ? w2Match.entry.noun.plNom : w2Match.entry.targetStress;
            const origSpan = text.slice(chunk.start, chunks[win[2]].end);
            tokens.push(
              buildTargetToken(lang, origSpan, `${w1Match.matchedBase} ${w2Match.matchedBase}`, w2Match.entry, `${agreedAdj} ${nounTarget}`, {
                inflected: true,
                isPhrase: true,
                grammarNote: `Agreed (${isPl ? 'plural' : gender === 'f' ? 'fem.' : gender === 'n' ? 'neut.' : 'masc.'}, article absorbed)`,
                atSentenceStart: atStart,
              })
            );
            subject = isPl ? '3pl' : gender === 'f' ? '3sg_f' : gender === 'n' ? '3sg_n' : '3sg_m';
            prevLower = w2Lower;
            i = win[2] + 1;
            continue;
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // 5. Dynamic "[det/poss/adj] + noun" -> gender/number agreement!
    // ------------------------------------------------------------------
    if (opts.usePhrases && opts.includeInflections && !proper) {
      const win = collectPhraseIndices(i, 2);
      if (win.length === 2 && !isProperNounAt(chunks[win[1]])) {
        const nxtLower = normalizeApostrophe(chunks[win[1]].value);
        const nounMatch = resolveWord(nxtLower, opts);
        if (nounMatch && nounMatch.entry.pos === 'noun' && nounMatch.entry.noun) {
          const isPl = nounMatch.engForm === 'pl';
          const gender = nounMatch.entry.noun.gender;
          const nounTarget =
            isPl && nounMatch.entry.noun.plNom ? nounMatch.entry.noun.plNom : nounMatch.entry.targetStress;

          if (lang === 'ru') {
            const poss = POSS_DETERMINERS[lower];
            if (poss && isRankActive(poss.rank, opts) && (isPl || gender === 'm' || gender === 'f' || gender === 'n')) {
              const agreedDet = isPl ? poss.pl : gender === 'f' ? poss.f : gender === 'n' ? poss.n : poss.m;
              const origSpan = text.slice(chunk.start, chunks[win[1]].end);
              tokens.push(
                buildTargetToken(lang, origSpan, `${lower} ${nounMatch.matchedBase}`, nounMatch.entry, `${agreedDet} ${nounTarget}`, {
                  inflected: true,
                  isPhrase: true,
                  grammarNote: `Agreed (${isPl ? 'plural' : gender === 'f' ? 'fem.' : gender === 'n' ? 'neut.' : 'masc.'})`,
                  atSentenceStart: atStart,
                })
              );
              prevLower = nxtLower;
              i = win[1] + 1;
              continue;
            }
          } else {
            const poss = ES_POSS_DETERMINERS[lower];
            if (poss && isRankActive(poss.rank, opts) && (isPl || gender === 'm' || gender === 'f')) {
              const agreedDet = isPl
                ? gender === 'f'
                  ? poss.fPl || poss.pl
                  : poss.mPl || poss.pl
                : gender === 'f'
                  ? poss.f || poss.sg
                  : poss.sg;
              const origSpan = text.slice(chunk.start, chunks[win[1]].end);
              tokens.push(
                buildTargetToken(lang, origSpan, `${lower} ${nounMatch.matchedBase}`, nounMatch.entry, `${agreedDet} ${nounTarget}`, {
                  inflected: true,
                  isPhrase: true,
                  grammarNote: `Agreed (${isPl ? 'plural' : gender === 'f' ? 'fem.' : 'masc.'})`,
                  atSentenceStart: atStart,
                })
              );
              prevLower = nxtLower;
              i = win[1] + 1;
              continue;
            }
          }

          const adjMatch = resolveWord(lower, opts);
          if (adjMatch && adjMatch.entry.pos === 'adj' && adjMatch.entry.adj && adjMatch.engForm === 'base') {
            const agreedAdj = agreeAdjGender(lang, adjMatch.entry, gender, isPl);
            const origSpan = text.slice(chunk.start, chunks[win[1]].end);
            const combined = lang === 'es' ? `${nounTarget} ${agreedAdj}` : `${agreedAdj} ${nounTarget}`;
            tokens.push(
              buildTargetToken(lang, origSpan, `${adjMatch.matchedBase} ${nounMatch.matchedBase}`, nounMatch.entry, combined, {
                inflected: true,
                isPhrase: true,
                grammarNote: `Agreed (${isPl ? 'plural' : gender === 'f' ? 'fem.' : gender === 'n' ? 'neut.' : 'masc.'})`,
                atSentenceStart: atStart,
              })
            );
            prevLower = nxtLower;
            i = win[1] + 1;
            continue;
          }
        } else if (lang === 'ru' && lower in POSS_DETERMINERS && looksLikeEnglishPlural(nxtLower)) {
          // Agree possessive determiner to plural even when the English plural noun is not in the pack (e.g. "my shoelaces" -> "мои́ shoelaces")
          const poss = POSS_DETERMINERS[lower];
          if (isRankActive(poss.rank, opts)) {
            const syn = makeSyntheticEntry(lang, poss.pl, poss.gloss, poss.rank, lower, 'det');
            tokens.push(
              buildTargetToken(lang, origWord, lower, syn, poss.pl, {
                inflected: true,
                isPhrase: false,
                grammarNote: 'Agreed (plural)',
                atSentenceStart: atStart,
              })
            );
            prevLower = lower;
            i++;
            continue;
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // 6. Contractions (skip proper possessives like "Alice's" / "Carl's")
    // ------------------------------------------------------------------
    if (lower.includes("'")) {
      const rawContr = opts.usePhrases ? contractionMap[lower] : undefined;
      if (rawContr && isRankActive(rawContr.rank, opts)) {
        const contrTarget = 'targetStress' in rawContr ? rawContr.targetStress : rawContr.target;
        const syn = makeSyntheticEntry(lang, contrTarget, rawContr.gloss, rawContr.rank, lower, 'pron');
        tokens.push(
          buildTargetToken(lang, origWord, lower, syn, contrTarget, {
            inflected: true,
            isPhrase: true,
            grammarNote: rawContr.note,
            atSentenceStart: atStart,
          })
        );
        subject = detectSubjectCue(lower, subject, false);
        prevLower = lower;
        i++;
        continue;
      }
      tokens.push({ kind: 'text', value: origWord });
      subject = detectSubjectCue(lower, subject, proper);
      prevLower = lower;
      i++;
      continue;
    }

    // Skip mid-sentence proper nouns
    if (proper) {
      tokens.push({ kind: 'text', value: origWord });
      subject = '3sg_m';
      prevLower = lower;
      i++;
      continue;
    }

    // ------------------------------------------------------------------
    // 7. Single-word resolution + morphological inflection
    // ------------------------------------------------------------------
    const resolved = resolveWord(lower, opts);
    if (!resolved) {
      tokens.push({ kind: 'text', value: origWord });
      subject = detectSubjectCue(lower, subject, false);
      prevLower = lower;
      i++;
      continue;
    }

    const { entry, matchedBase, inflected, engForm } = resolved;
    let targetStressOverride: string | null = null;
    let grammarNote: string | undefined;

    if (opts.includeInflections) {
      const afterToOrModal = prevLower === 'to' || MODALS.has(prevLower);
      if (entry.pos === 'verb' && entry.verb) {
        const conj = pickVerbForm(entry.verb, engForm, subject, afterToOrModal);
        if (conj) {
          targetStressOverride = conj.form;
          grammarNote = conj.note;
        }
      } else if (entry.pos === 'noun' && entry.noun && engForm === 'pl' && entry.noun.plNom) {
        targetStressOverride = entry.noun.plNom;
        grammarNote = 'Plural';
      } else if (entry.pos === 'adj' && entry.adj && engForm === 'comp' && entry.adj.comp) {
        targetStressOverride = entry.adj.comp;
        grammarNote = 'Comparative';
      }
    }

    tokens.push(
      buildTargetToken(lang, origWord, matchedBase, entry, targetStressOverride, {
        inflected: inflected || Boolean(targetStressOverride),
        grammarNote,
        atSentenceStart: atStart,
      })
    );

    subject = detectSubjectCue(lower, subject, false);
    prevLower = lower;
    i++;
  }

  return tokens;
}

/** Check whether the end of a text run closes a sentence. */
export function endsSentence(text: string, fallback: boolean): boolean {
  let j = text.length - 1;
  while (j >= 0) {
    const ch = text[j];
    if (
      ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' ||
      ch === '"' || ch === '”' || ch === "'" || ch === '’' || ch === ')' || ch === ']'
    ) {
      j--;
      continue;
    }
    return ch === '.' || ch === '!' || ch === '?' || ch === ':' || ch === '…';
  }
  return fallback;
}

const WORD_COUNT_RE = /[A-Za-z]+(?:['’][A-Za-z]+)?/g;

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
          if (t.kind === 'target') {
            const wLen = (t.original.match(WORD_COUNT_RE) || []).length || 1;
            totalWords += wLen;
            wovenWords += wLen;
            countsByRank.set(t.entry.rank, (countsByRank.get(t.entry.rank) ?? 0) + wLen);
          } else {
            const m = t.value.match(WORD_COUNT_RE);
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
 * Build a cumulative histogram of how many book words are covered at each rank 1..maxRank,
 * so the 0% -> 100% slider can map any target percentage to a rank cutoff in O(log N).
 */
export function buildCumulativeCoverage(
  countsByRank: Map<number, number>,
  maxRank = Math.max(ACTIVE_DICT.length, VOCAB_BY_RANK.size)
): Uint32Array {
  const cum = new Uint32Array(maxRank + 1);
  let running = 0;
  for (let r = 1; r <= maxRank; r++) {
    running += countsByRank.get(r) ?? 0;
    cum[r] = running;
  }
  return cum;
}

export function rankCutoffForPercent(
  targetPercent: number,
  cum: Uint32Array,
  maxDictRank: number
): number {
  if (targetPercent <= 0) return 0;
  if (targetPercent >= 100) return maxDictRank;
  const maxCovered = cum[cum.length - 1] ?? 0;
  if (maxCovered === 0) {
    return Math.round((targetPercent / 100) * maxDictRank);
  }
  const targetCount = (targetPercent / 100) * maxCovered;
  let lo = 1;
  let hi = cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] < targetCount) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
