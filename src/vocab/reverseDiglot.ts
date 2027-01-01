import { ACTIVE_DICT, ACTIVE_LANG, ENGLISH_TO_ENTRY } from './dictionary';
import { matchCase, transliterateRussian } from './translit';
import type {
  CustomWeaveEntry,
  LanguageId,
  PartOfSpeech,
  VocabEntry,
  WeaveOptions,
} from './types';

export interface ReverseEntryRef {
  entry: VocabEntry;
  /** Best stressed display form matching the surface token (or base lemma with stress) */
  stressedSurface: string;
  /** Lowercase canonical lemma (for display/debugging) */
  lemma: string;
  /** True when matched via inflection table or stem fallback rather than exact lemma */
  inflected: boolean;
}

export type ReverseToken =
  | {
      kind: 'text';
      value: string;
    }
  | {
      /** Target-language word not found in dictionary, closed forms, or custom entries */
      kind: 'unmatched';
      value: string;
    }
  | {
      /** Target-language word kept in the fluent Neural sentence (upgraded with stress/translit/gloss) */
      kind: 'kept';
      /** Raw surface word emitted by the neural model */
      surface: string;
      /** Display text with stress marks (when enabled) */
      targetStressDisplay: string;
      /** Display text without combining stress marks */
      targetDisplay: string;
      /** Transliteration with stress (Russian only) */
      translitDisplay: string;
      /** Plain transliteration without stress (Russian only) */
      translitPlainDisplay: string;
      /** Best short English gloss for tooltip/card */
      englishGloss: string;
      /** Vocabulary entry (synthetic for closed-class or custom items) */
      entry: VocabEntry;
      isCustom: boolean;
      customEn?: string;
      inflected: boolean;
      grammarNote?: string;
    }
  | {
      /** Rare target-language word (above slider cutoff or skipped) swapped back to English */
      kind: 'fallback-en';
      /** Raw surface word emitted by the neural model */
      surface: string;
      /** Stressed target form for hover/tap card */
      targetStressDisplay: string;
      /** Target form without combining stress */
      targetDisplay: string;
      /** Transliteration with stress (Russian only) */
      translitDisplay: string;
      /** Plain transliteration without stress (Russian only) */
      translitPlainDisplay: string;
      /** English replacement displayed inline */
      englishDisplay: string;
      /** Full gloss string shown inside the card */
      englishGloss: string;
      entry: VocabEntry;
      isCustom?: boolean;
      customEn?: string;
      inflected: boolean;
      reason: 'above-level' | 'skipped';
    };

/** Strip combining acute stress marks (U+0301). */
function stripCombiningStress(s: string): string {
  return s.replace(/\u0301/g, '');
}

/** Fold Russian ё -> е for forgiving neural-output matching. */
function foldYo(s: string): string {
  return s.replace(/ё/g, 'е').replace(/Ё/g, 'Е');
}

/** Fold Latin diacritics for forgiving Spanish fallback matching. */
function foldLatinAccents(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function normalizeExact(word: string): string {
  return stripCombiningStress(word).toLowerCase().trim();
}

function normalizeFolded(lang: LanguageId, word: string): string {
  const base = normalizeExact(word);
  return lang === 'ru' ? foldYo(base) : foldLatinAccents(base);
}

/** Apply source word capitalization onto a target string without uppercasing stress-sensitive words needlessly. */
function applySurfaceCase(source: string, target: string): string {
  if (!source || !target) return target;
  const isAllUpper =
    source.length > 1 && source === source.toUpperCase() && source !== source.toLowerCase();
  if (isAllUpper) return target.toUpperCase();
  const first = source[0];
  if (first === first.toUpperCase() && first !== first.toLowerCase()) {
    return target[0].toUpperCase() + target.slice(1);
  }
  return target;
}

/**
 * Closed-class oblique pronouns, determiners, irregular past forms, and particles
 * that frequently appear in fluent Neural MT output even when their base lemma has
 * a different stem (e.g., "меня" -> "я", "него" -> "он", "пошёл" -> "идти").
 *
 * Format: [surfaceForm, stressedSurface, enLookupKeyOrFallback, pos, rankHint]
 */
type ClosedFormRow = [string, string, string, PartOfSpeech, number];

const RU_CLOSED_FORMS: ClosedFormRow[] = [
  // Pronouns (oblique cases)
  ['меня', 'меня́', 'me', 'pron', 6],
  ['мне', 'мне', 'I (to me)', 'pron', 6],
  ['мной', 'мной', 'I (with me)', 'pron', 6],
  ['мною', 'мно́ю', 'I (with me)', 'pron', 6],
  ['тебя', 'тебя́', 'you', 'pron', 20],
  ['тебе', 'тебе́', 'you (to you)', 'pron', 20],
  ['тобой', 'тобо́й', 'you (with you)', 'pron', 20],
  ['тобою', 'тобо́ю', 'you (with you)', 'pron', 20],
  ['его', 'его́', 'his, him', 'pron', 4],
  ['него', 'него́', 'him', 'pron', 4],
  ['ему', 'ему́', 'him (to him)', 'pron', 4],
  ['нему', 'нему́', 'him (to him)', 'pron', 4],
  ['им', 'им', 'him / them', 'pron', 4],
  ['ним', 'ним', 'him', 'pron', 4],
  ['нём', 'нём', 'him (about)', 'pron', 4],
  ['нем', 'нём', 'him (about)', 'pron', 4],
  ['её', 'её', 'her', 'pron', 14],
  ['ее', 'её', 'her', 'pron', 14],
  ['неё', 'неё', 'her', 'pron', 14],
  ['нее', 'неё', 'her', 'pron', 14],
  ['ей', 'ей', 'her (to her)', 'pron', 14],
  ['ней', 'ней', 'her', 'pron', 14],
  ['ею', 'е́ю', 'her (with her)', 'pron', 14],
  ['нею', 'не́ю', 'her (with her)', 'pron', 14],
  ['нас', 'нас', 'us', 'pron', 22],
  ['нам', 'нам', 'us (to us)', 'pron', 22],
  ['нами', 'на́ми', 'us (with us)', 'pron', 22],
  ['вас', 'вас', 'you', 'pron', 24],
  ['вам', 'вам', 'you (to you)', 'pron', 24],
  ['вами', 'ва́ми', 'you (with you)', 'pron', 24],
  ['их', 'их', 'their, them', 'pron', 17],
  ['них', 'них', 'them', 'pron', 17],
  ['ними', 'ни́ми', 'them (with them)', 'pron', 17],
  ['себя', 'себя́', 'oneself', 'pron', 38],
  ['себе', 'себе́', 'oneself', 'pron', 38],
  ['собой', 'собо́й', 'oneself', 'pron', 38],
  ['собою', 'собо́ю', 'oneself', 'pron', 38],
  ['кого', 'кого́', 'whom', 'pron', 46],
  ['кому', 'кому́', 'to whom', 'pron', 46],
  ['кем', 'кем', 'by whom', 'pron', 46],
  ['ком', 'ком', 'about whom', 'pron', 46],
  ['чего', 'чего́', 'what (of)', 'pron', 7],
  ['чему', 'чему́', 'what (to)', 'pron', 7],
  ['чем', 'чем', 'than, with what', 'pron', 7],
  ['чём', 'чём', 'about what', 'pron', 7],
  ['ничего', 'ничего́', 'nothing', 'pron', 83],
  ['никому', 'никому́', 'to nobody', 'pron', 131],
  ['никого', 'никого́', 'nobody', 'pron', 131],
  // Determiners / demonstratives / possessives
  ['это', 'э́то', 'this, it', 'det', 12],
  ['этот', 'э́тот', 'this', 'det', 12],
  ['эта', 'э́та', 'this', 'det', 12],
  ['эти', 'э́ти', 'these', 'det', 12],
  ['эту', 'э́ту', 'this', 'det', 12],
  ['этого', 'э́того', 'this', 'det', 12],
  ['этой', 'э́той', 'this', 'det', 12],
  ['этих', 'э́тих', 'these', 'det', 12],
  ['этому', 'э́тому', 'this', 'det', 12],
  ['этим', 'э́тим', 'this', 'det', 12],
  ['этими', 'э́тими', 'these', 'det', 12],
  ['этом', 'э́том', 'this', 'det', 12],
  ['тот', 'тот', 'that', 'det', 12],
  ['та', 'та', 'that', 'det', 12],
  ['то', 'то', 'that', 'det', 12],
  ['те', 'те', 'those', 'det', 12],
  ['ту', 'ту', 'that', 'det', 12],
  ['того', 'того́', 'that', 'det', 12],
  ['той', 'той', 'that', 'det', 12],
  ['тех', 'тех', 'those', 'det', 12],
  ['тому', 'тому́', 'that', 'det', 12],
  ['тем', 'тем', 'that', 'det', 12],
  ['теми', 'те́ми', 'those', 'det', 12],
  ['том', 'том', 'that', 'det', 12],
  ['все', 'все', 'all, everyone', 'det', 11],
  ['обоим', 'обо́им', 'both', 'num', 225],
  ['обоих', 'обо́их', 'both', 'num', 225],
  ['обоими', 'обо́ими', 'both', 'num', 225],
  ['обеим', 'обе́им', 'both', 'num', 225],
  ['обеих', 'обе́их', 'both', 'num', 225],
  ['обеими', 'обе́ими', 'both', 'num', 225],
  ['двух', 'двух', 'two', 'num', 120],
  ['двум', 'двум', 'two', 'num', 120],
  ['двумя', 'двумя́', 'two', 'num', 120],
  ['трёх', 'трёх', 'three', 'num', 180],
  ['трех', 'трёх', 'three', 'num', 180],
  ['трём', 'трём', 'three', 'num', 180],
  ['трем', 'трём', 'three', 'num', 180],
  ['тремя', 'тремя́', 'three', 'num', 180],
  ['всё', 'всё', 'all, everything', 'det', 11],
  ['весь', 'весь', 'whole, all', 'det', 11],
  ['вся', 'вся', 'whole, all', 'det', 11],
  ['всю', 'всю', 'whole, all', 'det', 11],
  ['всего', 'всего́', 'all, in total', 'det', 11],
  ['всей', 'всей', 'whole', 'det', 11],
  ['всех', 'всех', 'all, everyone', 'pron', 11],
  ['всему', 'всему́', 'everything', 'pron', 11],
  ['всем', 'всем', 'everyone, all', 'pron', 11],
  ['всеми', 'все́ми', 'all', 'pron', 11],
  ['свой', 'свой', "one's own", 'det', 39],
  ['своя', 'своя́', "one's own", 'det', 39],
  ['своё', 'своё', "one's own", 'det', 39],
  ['свое', 'своё', "one's own", 'det', 39],
  ['свои', 'свои́', "one's own", 'det', 39],
  ['свою', 'свою́', "one's own", 'det', 39],
  ['своего', 'своего́', "one's own", 'det', 39],
  ['своей', 'свое́й', "one's own", 'det', 39],
  ['своих', 'свои́х', "one's own", 'det', 39],
  ['своему', 'своему́', "one's own", 'det', 39],
  ['своим', 'свои́м', "one's own", 'det', 39],
  ['своими', 'свои́ми', "one's own", 'det', 39],
  ['своём', 'своём', "one's own", 'det', 39],
  ['мой', 'мой', 'my', 'det', 51],
  ['моя', 'моя́', 'my', 'det', 51],
  ['моё', 'моё', 'my', 'det', 51],
  ['мое', 'моё', 'my', 'det', 51],
  ['мои', 'мои́', 'my', 'det', 51],
  ['мою', 'мою́', 'my', 'det', 51],
  ['моего', 'моего́', 'my', 'det', 51],
  ['моей', 'мое́й', 'my', 'det', 51],
  ['моих', 'мои́х', 'my', 'det', 51],
  ['моему', 'моему́', 'my', 'det', 51],
  ['моим', 'мои́м', 'my', 'det', 51],
  ['моими', 'мои́ми', 'my', 'det', 51],
  ['моём', 'моём', 'my', 'det', 51],
  ['твой', 'твой', 'your', 'det', 51],
  ['твоя', 'твоя́', 'your', 'det', 51],
  ['твоё', 'твоё', 'your', 'det', 51],
  ['твое', 'твоё', 'your', 'det', 51],
  ['твои', 'твои́', 'your', 'det', 51],
  ['твою', 'твою́', 'your', 'det', 51],
  ['твоего', 'твоего́', 'your', 'det', 51],
  ['твоей', 'твое́й', 'your', 'det', 51],
  ['твоих', 'твои́х', 'your', 'det', 51],
  ['твоему', 'твоему́', 'your', 'det', 51],
  ['твоим', 'твои́м', 'your', 'det', 51],
  ['твоими', 'твои́ми', 'your', 'det', 51],
  ['твоём', 'твоём', 'your', 'det', 51],
  ['наш', 'наш', 'our', 'det', 63],
  ['наша', 'на́ша', 'our', 'det', 63],
  ['наше', 'на́ше', 'our', 'det', 63],
  ['наши', 'на́ши', 'our', 'det', 63],
  ['нашу', 'на́шу', 'our', 'det', 63],
  ['нашего', 'на́шего', 'our', 'det', 63],
  ['нашей', 'на́шей', 'our', 'det', 63],
  ['наших', 'на́ших', 'our', 'det', 63],
  ['нашему', 'на́шему', 'our', 'det', 63],
  ['нашим', 'на́шим', 'our', 'det', 63],
  ['нашими', 'на́шими', 'our', 'det', 63],
  ['нашем', 'на́шем', 'our', 'det', 63],
  ['ваш', 'ваш', 'your', 'det', 64],
  ['ваша', 'ва́ша', 'your', 'det', 64],
  ['ваше', 'ва́ше', 'your', 'det', 64],
  ['ваши', 'ва́ши', 'your', 'det', 64],
  ['вашу', 'ва́шу', 'your', 'det', 64],
  ['вашего', 'ва́шего', 'your', 'det', 64],
  ['вашей', 'ва́шей', 'your', 'det', 64],
  ['ваших', 'ва́ших', 'your', 'det', 64],
  ['вашему', 'ва́шему', 'your', 'det', 64],
  ['вашим', 'ва́шим', 'your', 'det', 64],
  ['вашими', 'ва́шими', 'your', 'det', 64],
  ['вашем', 'ва́шем', 'your', 'det', 64],
  ['один', 'оди́н', 'one', 'num', 34],
  ['одна', 'одна́', 'one', 'num', 34],
  ['одно', 'одно́', 'one', 'num', 34],
  ['одни', 'одни́', 'some, alone', 'num', 34],
  ['одну', 'одну́', 'one', 'num', 34],
  ['одного', 'одного́', 'one', 'num', 34],
  ['одной', 'одно́й', 'one', 'num', 34],
  ['одних', 'одни́х', 'one', 'num', 34],
  ['одному', 'одному́', 'one', 'num', 34],
  ['одним', 'одни́м', 'one', 'num', 34],
  ['одними', 'одни́ми', 'one', 'num', 34],
  ['одном', 'одно́м', 'one', 'num', 34],
  ['который', 'кото́рый', 'which, who', 'pron', 30],
  ['которая', 'кото́рая', 'which, who', 'pron', 30],
  ['которое', 'кото́рое', 'which', 'pron', 30],
  ['которые', 'кото́рые', 'which, who', 'pron', 30],
  ['которую', 'кото́рую', 'which, who', 'pron', 30],
  ['которого', 'кото́рого', 'which, whom', 'pron', 30],
  ['которой', 'кото́рой', 'which, whom', 'pron', 30],
  ['которых', 'кото́рых', 'which, whom', 'pron', 30],
  ['которому', 'кото́рому', 'which, whom', 'pron', 30],
  ['которым', 'кото́рым', 'which, whom', 'pron', 30],
  ['которыми', 'кото́рыми', 'which, whom', 'pron', 30],
  ['котором', 'кото́ром', 'which, whom', 'pron', 30],
  ['сам', 'сам', 'oneself', 'det', 71],
  ['сама', 'сама́', 'herself', 'det', 71],
  ['само', 'само́', 'itself', 'det', 71],
  ['сами', 'са́ми', 'themselves', 'det', 71],
  ['такой', 'тако́й', 'such', 'det', 37],
  ['такая', 'така́я', 'such', 'det', 37],
  ['такое', 'тако́е', 'such', 'det', 37],
  ['такие', 'таки́е', 'such', 'det', 37],
  ['такого', 'тако́го', 'such', 'det', 37],
  ['такой', 'тако́й', 'such', 'det', 37],
  ['таких', 'таки́х', 'such', 'det', 37],
  ['таким', 'таки́м', 'such', 'det', 37],
  ['такую', 'таку́ю', 'such', 'det', 37],
  ['какой', 'како́й', 'what kind of', 'det', 41],
  ['какая', 'кака́я', 'what kind of', 'det', 41],
  ['какое', 'како́е', 'what kind of', 'det', 41],
  ['какие', 'каки́е', 'what kind of', 'det', 41],
  ['какого', 'како́го', 'what kind of', 'det', 41],
  ['какой', 'како́й', 'what kind of', 'det', 41],
  ['каких', 'каки́х', 'what kind of', 'det', 41],
  ['каким', 'каки́м', 'what kind of', 'det', 41],
  ['какую', 'каку́ю', 'what kind of', 'det', 41],
  // Core prepositions / variants / particles
  ['во', 'во', 'in', 'prep', 2],
  ['со', 'со', 'with', 'prep', 9],
  ['ко', 'ко', 'to, toward', 'prep', 18],
  ['об', 'об', 'about', 'prep', 33],
  ['обо', 'обо́', 'about', 'prep', 33],
  ['а', 'а', 'and, while', 'conj', 10],
  ['же', 'же', 'indeed', 'part', 26],
  ['ли', 'ли', 'whether', 'part', 88],
  ['бы', 'бы', 'would', 'part', 36],
  ['ни', 'ни', 'neither, nor', 'part', 59],
  ['от', 'от', 'from', 'prep', 27],
  ['у', 'у', 'at, by', 'prep', 19],
  ['к', 'к', 'to, toward', 'prep', 18],
  ['по', 'по', 'along, by', 'prep', 15],
  ['при', 'при', 'at, during', 'prep', 89],
  ['вот', 'вот', 'here is', 'part', 45],
  ['уж', 'уж', 'really, already', 'part', 141],
  ['ведь', 'ведь', 'after all', 'part', 111],
  ['ну', 'ну', 'well', 'intj', 66],
  ['чтобы', 'что́бы', 'so that, to', 'conj', 73],
  ['чтоб', 'чтоб', 'so that, to', 'conj', 73],
  ['нет', 'нет', 'no, not', 'part', 57],
  ['не', 'не', 'not', 'part', 3],
  // High-frequency irregular verb forms (especially "быть" future/past & motion verbs)
  ['был', 'был', 'was', 'verb', 8],
  ['была', 'была́', 'was', 'verb', 8],
  ['было', 'бы́ло', 'was', 'verb', 8],
  ['были', 'бы́ли', 'were', 'verb', 8],
  ['буду', 'бу́ду', 'will be', 'verb', 8],
  ['будешь', 'бу́дешь', 'will be', 'verb', 8],
  ['будет', 'бу́дет', 'will be', 'verb', 8],
  ['будем', 'бу́дем', 'will be', 'verb', 8],
  ['будете', 'бу́дете', 'will be', 'verb', 8],
  ['будут', 'бу́дут', 'will be', 'verb', 8],
  ['будь', 'будь', 'be', 'verb', 8],
  ['будьте', 'бу́дьте', 'be', 'verb', 8],
  ['шёл', 'шёл', 'went, walked', 'verb', 94],
  ['шел', 'шёл', 'went, walked', 'verb', 94],
  ['шла', 'шла', 'went, walked', 'verb', 94],
  ['шло', 'шло', 'went, walked', 'verb', 94],
  ['шли', 'шли', 'went, walked', 'verb', 94],
  ['пошёл', 'пошёл', 'went', 'verb', 158],
  ['пошел', 'пошёл', 'went', 'verb', 158],
  ['пошла', 'пошла́', 'went', 'verb', 158],
  ['пошло', 'пошло́', 'went', 'verb', 158],
  ['пошли', 'пошли́', 'went', 'verb', 158],
  ['пришёл', 'пришёл', 'came, arrived', 'verb', 255],
  ['пришел', 'пришёл', 'came, arrived', 'verb', 255],
  ['пришла', 'пришла́', 'came, arrived', 'verb', 255],
  ['пришло', 'пришло́', 'came, arrived', 'verb', 255],
  ['пришли', 'пришли́', 'came, arrived', 'verb', 255],
  ['ушёл', 'ушёл', 'left, went away', 'verb', 256],
  ['ушел', 'ушёл', 'left, went away', 'verb', 256],
  ['ушла', 'ушла́', 'left, went away', 'verb', 256],
  ['ушло', 'ушло́', 'left, went away', 'verb', 256],
  ['ушли', 'ушли́', 'left, went away', 'verb', 256],
  ['вышел', 'вы́шел', 'went out', 'verb', 175],
  ['вышла', 'вы́шла', 'went out', 'verb', 175],
  ['вышло', 'вы́шло', 'went out', 'verb', 175],
  ['вышли', 'вы́шли', 'went out', 'verb', 175],
  ['вошёл', 'вошёл', 'entered', 'verb', 257],
  ['вошел', 'вошёл', 'entered', 'verb', 257],
  ['вошла', 'вошла́', 'entered', 'verb', 257],
  ['вошло', 'вошло́', 'entered', 'verb', 257],
  ['вошли', 'вошли́', 'entered', 'verb', 257],
  ['нашёл', 'нашёл', 'found', 'verb', 181],
  ['нашел', 'нашёл', 'found', 'verb', 181],
  ['нашла', 'нашла́', 'found', 'verb', 181],
  ['нашло', 'нашло́', 'found', 'verb', 181],
  ['нашли', 'нашли́', 'found', 'verb', 181],
  ['должна', 'должна́', 'must, should', 'adj', 116],
  ['должно', 'должно́', 'must, should', 'adj', 116],
  ['должны', 'должны́', 'must, should', 'adj', 116],
];

const ES_CLOSED_FORMS: ClosedFormRow[] = [
  ['el', 'el', 'the', 'det', 2],
  ['la', 'la', 'the', 'det', 2],
  ['los', 'los', 'the', 'det', 2],
  ['las', 'las', 'the', 'det', 2],
  ['un', 'un', 'a, an', 'det', 4],
  ['una', 'una', 'a, an', 'det', 4],
  ['unos', 'unos', 'some', 'det', 4],
  ['unas', 'unas', 'some', 'det', 4],
  ['al', 'al', 'to the', 'prep', 5],
  ['del', 'del', 'of the', 'prep', 6],
  ['de', 'de', 'of, from', 'prep', 3],
  ['se', 'se', 'oneself', 'pron', 10],
  ['me', 'me', 'me', 'pron', 12],
  ['te', 'te', 'you', 'pron', 14],
  ['lo', 'lo', 'it, him', 'pron', 11],
  ['le', 'le', 'him, her', 'pron', 15],
  ['les', 'les', 'them', 'pron', 18],
  ['nos', 'nos', 'us', 'pron', 20],
  ['os', 'os', 'you', 'pron', 35],
  ['mi', 'mi', 'my', 'det', 22],
  ['mis', 'mis', 'my', 'det', 22],
  ['tu', 'tu', 'your', 'det', 24],
  ['tus', 'tus', 'your', 'det', 24],
  ['su', 'su', 'his, her, their', 'det', 16],
  ['sus', 'sus', 'his, her, their', 'det', 16],
  ['él', 'él', 'he', 'pron', 8],
  ['sí', 'sí', 'yes', 'part', 28],
  ['es', 'es', 'is', 'verb', 7],
  ['son', 'son', 'are', 'verb', 7],
  ['soy', 'soy', 'am', 'verb', 7],
  ['era', 'era', 'was', 'verb', 7],
  ['eran', 'eran', 'were', 'verb', 7],
  ['fue', 'fue', 'was, went', 'verb', 7],
  ['fueron', 'fueron', 'were, went', 'verb', 7],
  ['está', 'está', 'is', 'verb', 9],
  ['están', 'están', 'are', 'verb', 9],
  ['estoy', 'estoy', 'am', 'verb', 9],
  ['estaba', 'estaba', 'was', 'verb', 9],
  ['estaban', 'estaban', 'were', 'verb', 9],
  ['estuvo', 'estuvo', 'was', 'verb', 9],
  ['ha', 'ha', 'has', 'verb', 13],
  ['han', 'han', 'have', 'verb', 13],
  ['he', 'he', 'have', 'verb', 13],
  ['hemos', 'hemos', 'have', 'verb', 13],
  ['había', 'había', 'had, there was', 'verb', 13],
  ['hubo', 'hubo', 'there was', 'verb', 13],
  ['hay', 'hay', 'there is/are', 'verb', 13],
  ['esta', 'esta', 'this', 'det', 19],
  ['este', 'este', 'this', 'det', 19],
  ['estos', 'estos', 'these', 'det', 19],
  ['estas', 'estas', 'these', 'det', 19],
  ['esa', 'esa', 'that', 'det', 21],
  ['ese', 'ese', 'that', 'det', 21],
  ['esos', 'esos', 'those', 'det', 21],
  ['esas', 'esas', 'those', 'det', 21],
];

/** Russian adjective oblique endings -> candidate nominative masculine endings */
const RU_ADJ_SUFFIX_RULES: [string, string[]][] = [
  ['ого', ['ый', 'ой', 'ий']],
  ['его', ['ий', 'ый']],
  ['ому', ['ый', 'ой', 'ий']],
  ['ему', ['ий', 'ый']],
  ['ым', ['ый', 'ой', 'ий']],
  ['им', ['ий', 'ый']],
  ['ом', ['ый', 'ой']],
  ['ем', ['ий']],
  ['ой', ['ый', 'ой', 'ий']],
  ['ей', ['ий']],
  ['ую', ['ый', 'ой', 'ий']],
  ['юю', ['ий']],
  ['ые', ['ый', 'ой']],
  ['ие', ['ий']],
  ['ых', ['ый', 'ой']],
  ['их', ['ий']],
  ['ыми', ['ый', 'ой']],
  ['ими', ['ий']],
  ['ая', ['ый', 'ой', 'ий']],
  ['яя', ['ий']],
  ['ое', ['ый', 'ой']],
  ['ее', ['ий']],
];

/** Russian noun oblique endings -> candidate nominative endings */
const RU_NOUN_SUFFIX_RULES: [string, string[]][] = [
  ['ами', ['а', '', 'ь']],
  ['ями', ['я', 'ь', 'й']],
  ['ах', ['а', '', 'ь']],
  ['ях', ['я', 'ь', 'й']],
  ['ам', ['а', '', 'ь']],
  ['ям', ['я', 'ь', 'й']],
  ['ов', ['', 'о']],
  ['ев', ['й', 'ь', 'е', '']],
  ['ей', ['ь', 'я', '']],
  ['ом', ['', 'о']],
  ['ем', ['ь', 'й', 'е', '']],
  ['ой', ['а']],
  ['ей', ['я', 'ь']],
  ['ою', ['а']],
  ['ую', ['а']],
  ['юю', ['я']],
  ['ии', ['ия', 'ие', 'ий']],
  ['ию', ['ия', 'ие']],
  ['ем', ['е', 'ь']],
  ['е', ['', 'а', 'о', 'е']],
  ['у', ['', 'а', 'о']],
  ['ю', ['я', 'ь', 'й', 'е']],
  ['а', ['', 'о', 'а']],
  ['я', ['ь', 'й', 'е', 'я']],
  ['ы', ['а', '']],
  ['и', ['я', 'ь', '']],
];

interface ReverseIndex {
  lang: LanguageId;
  dictLength: number;
  dictRef: VocabEntry[];
  exact: Map<string, ReverseEntryRef>;
  folded: Map<string, ReverseEntryRef>;
}

let cachedIndex: ReverseIndex | null = null;

function makeSyntheticVocab(
  targetStress: string,
  gloss: string,
  pos: PartOfSpeech,
  rank: number,
  lang: LanguageId
): VocabEntry {
  const target = stripCombiningStress(targetStress);
  return {
    rank,
    target,
    targetStress,
    pos,
    gloss,
    en: [gloss.split(',')[0].trim().toLowerCase()],
    translit: lang === 'ru' ? transliterateRussian(targetStress, true) : '',
    translitPlain: lang === 'ru' ? transliterateRussian(targetStress, false) : '',
  };
}

function registerReverse(
  exact: Map<string, ReverseEntryRef>,
  folded: Map<string, ReverseEntryRef>,
  lang: LanguageId,
  stressedForm: string,
  entry: VocabEntry,
  inflected: boolean
): void {
  if (!stressedForm) return;
  const exKey = normalizeExact(stressedForm);
  if (!exKey) return;
  const prevEx = exact.get(exKey);
  if (!prevEx || entry.rank < prevEx.entry.rank) {
    exact.set(exKey, { entry, stressedSurface: stressedForm, lemma: entry.target, inflected });
  }
  const fKey = normalizeFolded(lang, stressedForm);
  if (!fKey) return;
  const prevF = folded.get(fKey);
  if (!prevF || entry.rank < prevF.entry.rank) {
    folded.set(fKey, { entry, stressedSurface: stressedForm, lemma: entry.target, inflected });
  }
}

export function invalidateReverseIndex(): void {
  cachedIndex = null;
}

function getReverseIndex(lang: LanguageId): ReverseIndex {
  if (
    cachedIndex &&
    cachedIndex.lang === lang &&
    cachedIndex.dictRef === ACTIVE_DICT &&
    cachedIndex.dictLength === ACTIVE_DICT.length
  ) {
    return cachedIndex;
  }

  const exact = new Map<string, ReverseEntryRef>();
  const folded = new Map<string, ReverseEntryRef>();

  // 1. Register every lemma and every inflected cell from ACTIVE_DICT (lowest rank wins ties)
  for (const entry of ACTIVE_DICT) {
    registerReverse(exact, folded, lang, entry.targetStress, entry, false);

    if (entry.verb) {
      if (entry.verb.kind === 'ru') {
        const v = entry.verb;
        for (const form of [
          v.pastM, v.pastF, v.pastN, v.pastPl,
          v.sg1, v.sg2, v.sg3, v.pl1, v.pl2, v.pl3, v.impSg,
        ]) {
          if (form) registerReverse(exact, folded, lang, form, entry, true);
        }
      } else {
        const v = entry.verb;
        for (const form of [
          v.pretSg1, v.pretSg2, v.pretSg3, v.pretPl1, v.pretPl2, v.pretPl3,
          v.presSg1, v.presSg2, v.presSg3, v.presPl1, v.presPl2, v.presPl3,
          v.impSg, v.gerund, v.pp, v.impfSg3,
        ]) {
          if (form) registerReverse(exact, folded, lang, form, entry, true);
        }
      }
    }

    if (entry.noun) {
      const n = entry.noun;
      for (const form of [
        n.plNom, n.sgGen, n.sgDat, n.sgAcc, n.sgInst, n.sgPrep,
        n.plGen, n.plDat, n.plInst, n.plPrep,
      ]) {
        if (form) registerReverse(exact, folded, lang, form, entry, true);
      }
    }

    if (entry.adj) {
      const a = entry.adj;
      for (const form of [
        a.fNom, a.nNom, a.plNom, a.fPl, a.shortM, a.shortF, a.shortN, a.shortPl, a.comp,
      ]) {
        if (form) registerReverse(exact, folded, lang, form, entry, true);
      }
    }
  }

  // 2. Register closed-class pronouns, determiners, prepositions, and irregular verb forms
  const closed = lang === 'ru' ? RU_CLOSED_FORMS : ES_CLOSED_FORMS;
  for (const [surface, stressed, gloss, pos, rankHint] of closed) {
    const firstGlossWord = gloss.split(',')[0].replace(/\([^)]*\)/g, '').trim().toLowerCase();
    const candidate = firstGlossWord && !firstGlossWord.includes(' ')
      ? ENGLISH_TO_ENTRY.get(firstGlossWord)
      : undefined;
    const baseEntry = candidate && candidate.pos === pos ? candidate : undefined;

    const syn = makeSyntheticVocab(
      stressed,
      gloss,
      pos,
      baseEntry ? Math.min(baseEntry.rank, rankHint) : rankHint,
      lang
    );
    const exKey = normalizeExact(surface);
    // Only fill gaps or beat higher-rank noise entries (real pack entries win ties)
    const prevEx = exact.get(exKey);
    if (!prevEx || syn.rank < prevEx.entry.rank) {
      exact.set(exKey, { entry: syn, stressedSurface: stressed, lemma: syn.target, inflected: true });
    }
    const fKey = normalizeFolded(lang, surface);
    if (!folded.has(fKey)) {
      folded.set(fKey, { entry: syn, stressedSurface: stressed, lemma: syn.target, inflected: true });
    }
  }

  cachedIndex = {
    lang,
    dictLength: ACTIVE_DICT.length,
    dictRef: ACTIVE_DICT,
    exact,
    folded,
  };
  return cachedIndex;
}

function lookupRuVerbBase(index: ReverseIndex, key: string, word: string): ReverseEntryRef | null {
  // Check exact verb table hit
  const direct = index.exact.get(key) || index.folded.get(key);
  if (direct && direct.entry.pos === 'verb') {
    return { entry: direct.entry, stressedSurface: word, lemma: direct.lemma, inflected: true };
  }
  // Try stripping past/plural suffixes (-л/-ла/-ло/-ли -> -ть/-ить/-ать/-еть)
  for (const [suf, reps] of [
    ['лись', ['ться', 'ть']],
    ['лось', ['ться', 'ть']],
    ['лась', ['ться', 'ть']],
    ['лся', ['ться', 'ть']],
    ['ли', ['ть']],
    ['ла', ['ть']],
    ['ло', ['ть']],
    ['л', ['ть']],
    ['ся', ['ть']],
    ['сь', ['ть']],
    ['ты', ['ть']],
    ['та', ['ть']],
    ['то', ['ть']],
    ['т', ['ть']],
    ['ны', ['ть']],
    ['на', ['ть']],
    ['но', ['ть']],
    ['н', ['ть']],
  ] as [string, string[]][]) {
    if (key.endsWith(suf) && key.length - suf.length >= 3) {
      const stem = key.slice(0, -suf.length);
      for (const rep of reps) {
        const hit = index.exact.get(stem + rep) || index.folded.get(stem + rep);
        if (hit && hit.entry.pos === 'verb') {
          return { entry: hit.entry, stressedSurface: word, lemma: hit.lemma, inflected: true };
        }
      }
      // Common Russian aspect/stem variant (-ать/-ить/-иться, e.g., случалось -> случиться)
      if (stem.endsWith('а') && stem.length >= 4) {
        const base = stem.slice(0, -1);
        for (const altRep of ['ить', 'иться']) {
          const alt = index.exact.get(base + altRep) || index.folded.get(base + altRep);
          if (alt && alt.entry.pos === 'verb') {
            return { entry: alt.entry, stressedSurface: word, lemma: alt.lemma, inflected: true };
          }
        }
      }
    }
  }
  return null;
}

function lookupReverseToken(index: ReverseIndex, word: string): ReverseEntryRef | null {
  const exKey = normalizeExact(word);
  const direct = index.exact.get(exKey);
  if (direct) return direct;

  const fKey = normalizeFolded(index.lang, word);
  const foldedHit = index.folded.get(fKey);
  if (foldedHit) return foldedHit;

  if (index.lang === 'ru' && fKey.length >= 4) {
    // Try Russian reflexive verbs (-ся/-сь) and short passive participles (-т/-та/-то/-ты, -н/-на/-но/-ны)
    const verbHit = lookupRuVerbBase(index, fKey, word);
    if (verbHit) return verbHit;
    if ((fKey.endsWith('ся') || fKey.endsWith('сь')) && fKey.length >= 6) {
      const stripped = fKey.slice(0, -2);
      const inner = index.exact.get(stripped) || index.folded.get(stripped) || lookupRuVerbBase(index, stripped, word);
      if (inner && inner.entry.pos === 'verb') {
        return { entry: inner.entry, stressedSurface: word, lemma: inner.lemma, inflected: true };
      }
    }

    // Try Russian adjective oblique endings (covers cases not stored in compact AdjForms)
    for (const [suf, replacements] of RU_ADJ_SUFFIX_RULES) {
      if (fKey.endsWith(suf) && fKey.length - suf.length >= 2) {
        const stem = fKey.slice(0, -suf.length);
        for (const rep of replacements) {
          const hit = index.exact.get(stem + rep) || index.folded.get(stem + rep);
          if (hit && hit.entry.pos === 'adj') {
            return { entry: hit.entry, stressedSurface: word, lemma: hit.lemma, inflected: true };
          }
        }
      }
    }
    // Try Russian noun oblique endings fallback
    for (const [suf, replacements] of RU_NOUN_SUFFIX_RULES) {
      if (fKey.endsWith(suf) && fKey.length - suf.length >= 3) {
        const stem = fKey.slice(0, -suf.length);
        for (const rep of replacements) {
          const hit = index.exact.get(stem + rep) || index.folded.get(stem + rep);
          if (hit && hit.entry.pos === 'noun') {
            return { entry: hit.entry, stressedSurface: word, lemma: hit.lemma, inflected: true };
          }
        }
      }
    }
  } else if (index.lang === 'es' && fKey.length >= 5) {
    // Try simple Spanish plural / feminine fallback (-s, -es, -a -> -o)
    if (fKey.endsWith('es') && fKey.length > 5) {
      const hit = index.folded.get(fKey.slice(0, -2));
      if (hit && (hit.entry.pos === 'noun' || hit.entry.pos === 'adj')) {
        return { entry: hit.entry, stressedSurface: word, lemma: hit.lemma, inflected: true };
      }
    }
    if (fKey.endsWith('s')) {
      const hit = index.folded.get(fKey.slice(0, -1));
      if (hit && (hit.entry.pos === 'noun' || hit.entry.pos === 'adj')) {
        return { entry: hit.entry, stressedSurface: word, lemma: hit.lemma, inflected: true };
      }
    }
    if (fKey.endsWith('a')) {
      const hit = index.folded.get(fKey.slice(0, -1) + 'o');
      if (hit && hit.entry.pos === 'adj') {
        return { entry: hit.entry, stressedSurface: word, lemma: hit.lemma, inflected: true };
      }
    }
  }

  return null;
}

const EN_WORD_RE = /[A-Za-z]+(?:['’][A-Za-z]+)?/g;

function extractSourceEnglishWords(sourceEnglish: string): { lower: string; orig: string }[] {
  const out: { lower: string; orig: string }[] = [];
  const matches = sourceEnglish.match(EN_WORD_RE) || [];
  for (const w of matches) {
    out.push({ lower: w.toLowerCase(), orig: w });
  }
  return out;
}

/**
 * Pick the most context-appropriate English gloss for a rare target word by checking
 * which candidate gloss/synonym overlaps the original English paragraph.
 */
export function pickContextualEnglishGloss(
  entry: VocabEntry,
  sourceWords: readonly { lower: string; orig: string }[]
): string {
  const candidates: string[] = [];
  const seen = new Set<string>();
  const addCand = (raw: string): void => {
    const clean = raw
      .replace(/\([^)]*\)/g, '')
      .replace(/^\s*(to|a|an|the)\s+/i, '')
      .trim()
      .toLowerCase();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    candidates.push(clean);
  };

  for (const w of entry.en) addCand(w);
  for (const part of entry.gloss.split(/[;,/]/)) addCand(part);

  // 1. Exact word match against the original English paragraph
  for (const c of candidates) {
    if (c.includes(' ')) continue;
    const hit = sourceWords.find((sw) => sw.lower === c);
    if (hit) return hit.lower;
  }

  // 2. Shared stem prefix match (e.g. "arrive" <-> "arrived", "story" <-> "stories")
  for (const c of candidates) {
    if (c.includes(' ') || c.length < 4) continue;
    const prefix = c.slice(0, Math.min(c.length, 5));
    const hit = sourceWords.find((sw) => sw.lower.length >= 4 && sw.lower.startsWith(prefix));
    if (hit) return hit.lower;
  }

  // 3. Fallback to primary concise gloss
  if (entry.en.length > 0 && entry.en[0].trim()) {
    return entry.en[0].trim();
  }
  const firstGloss = entry.gloss.split(/[;,/]/)[0]?.replace(/\([^)]*\)/g, '').trim();
  return firstGloss || entry.target;
}

interface CustomTargetIndex {
  exact: Map<string, CustomWeaveEntry>;
  blacklisted: Map<string, CustomWeaveEntry>;
  stems: { prefix: string; entry: CustomWeaveEntry }[];
}

function stripTokenPunct(s: string): string {
  return s.replace(/^[^\p{L}\p{M}]+|[^\p{L}\p{M}]+$/gu, '');
}

function buildCustomTargetIndex(
  lang: LanguageId,
  customEntries: readonly CustomWeaveEntry[] | undefined
): CustomTargetIndex {
  const exact = new Map<string, CustomWeaveEntry>();
  const blacklisted = new Map<string, CustomWeaveEntry>();
  const stems: { prefix: string; entry: CustomWeaveEntry }[] = [];
  if (!customEntries) return { exact, blacklisted, stems };

  for (const ce of customEntries) {
    const rawKey = normalizeFolded(lang, ce.targetStress);
    const cleanedWords = rawKey
      .split(/\s+/)
      .map(stripTokenPunct)
      .filter((w) => w.length > 0);
    if (cleanedWords.length === 0) continue;

    if (ce.blacklisted) {
      const joined = cleanedWords.join(' ');
      if (!blacklisted.has(joined)) blacklisted.set(joined, ce);
      if (cleanedWords.length === 1 && !blacklisted.has(cleanedWords[0])) {
        blacklisted.set(cleanedWords[0], ce);
      }
      continue;
    }

    const joined = cleanedWords.join(' ');
    if (!exact.has(joined)) exact.set(joined, ce);
    for (const part of cleanedWords) {
      if (part.length >= 3 && !exact.has(part)) {
        exact.set(part, ce);
      }
      // Allow inflected Russian/Spanish custom words (e.g. "фонаря" -> custom "фона́рь")
      if (lang === 'ru' && part.length >= 5) {
        stems.push({ prefix: part.slice(0, part.length >= 7 ? part.length - 2 : part.length - 1), entry: ce });
      } else if (lang === 'es' && part.length >= 5) {
        stems.push({ prefix: part.slice(0, part.length - 1), entry: ce });
      }
    }
  }
  return { exact, blacklisted, stems };
}

function matchCustomTarget(
  idx: CustomTargetIndex,
  folded: string
): CustomWeaveEntry | undefined {
  const activeExact = idx.exact.get(folded);
  if (activeExact) return activeExact;
  const blExact = idx.blacklisted.get(folded);
  if (blExact) return blExact;
  if (folded.length >= 5) {
    for (const s of idx.stems) {
      if (folded.startsWith(s.prefix) && s.prefix.length >= 4) {
        return s.entry;
      }
    }
  }
  return undefined;
}

/** True when any target-language token could not be mapped back to English or a known entry. */
export function hasUnmatchedTarget(tokens: readonly ReverseToken[]): boolean {
  return tokens.some((t) => t.kind === 'unmatched');
}

/**
 * True when an active (non-blacklisted) custom dictionary entry's English text appears in
 * `sourceEnglish` yet was paraphrased away by the neural model and missing from `tokens`.
 */
export function hasMissingActiveCustom(
  tokens: readonly ReverseToken[],
  sourceEnglish: string,
  customEntries: readonly CustomWeaveEntry[] | undefined
): boolean {
  if (!customEntries || customEntries.length === 0) return false;
  const active = customEntries.filter((c) => !c.blacklisted && c.en.trim().length > 0);
  if (active.length === 0) return false;
  const srcLower = ` ${sourceEnglish.toLowerCase().replace(/[^a-z0-9'’]+/g, ' ').trim()} `;
  const keptCustomEn = new Set<string>();
  for (const t of tokens) {
    if (t.kind === 'kept' && t.isCustom && t.customEn) {
      keptCustomEn.add(t.customEn.toLowerCase().trim());
    }
  }
  for (const ce of active) {
    const enNorm = ce.en.toLowerCase().replace(/[^a-z0-9'’]+/g, ' ').trim();
    if (!enNorm) continue;
    if (srcLower.includes(` ${enNorm} `) && !keptCustomEn.has(ce.en.toLowerCase().trim())) {
      return true;
    }
  }
  return false;
}

const TARGET_TOKEN_RE = {
  ru: /[А-Яа-яЁё\u0301]+(?:-[А-Яа-яЁё\u0301]+)*/g,
  es: /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+/g,
};

function isSentenceStartBefore(text: string, index: number): boolean {
  let j = index - 1;
  while (j >= 0) {
    const ch = text[j];
    if (
      ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' ||
      ch === '"' || ch === '“' || ch === '«' || ch === '„' ||
      ch === "'" || ch === '‘' || ch === '(' || ch === '[' ||
      ch === '—' || ch === '–'
    ) {
      j--;
      continue;
    }
    return ch === '.' || ch === '!' || ch === '?' || ch === ':' || ch === '…';
  }
  return true;
}

/**
 * Reverse Diglot processor:
 * Starts from a fluent Neural target-language sentence `translatedText`, annotates
 * every word via the reverse OpenRussian / Spanish dictionary (restoring stress marks,
 * transliteration, frequency rank, and word-level glosses), and swaps ONLY rare words
 * above `opts.wordLimit` (or inside `opts.excludedRanks`) back to English.
 */
export function reverseWeaveNeuralText(
  translatedText: string,
  sourceEnglish: string,
  opts: WeaveOptions
): ReverseToken[] {
  const lang: LanguageId | null = opts.lang ?? ACTIVE_LANG;
  if (!lang || ACTIVE_DICT.length === 0) {
    return [{ kind: 'text', value: translatedText }];
  }

  const index = getReverseIndex(lang);
  const customIdx = buildCustomTargetIndex(lang, opts.customEntries);
  const sourceWords = extractSourceEnglishWords(sourceEnglish);
  const re = new RegExp(TARGET_TOKEN_RE[lang].source, 'g');

  const tokens: ReverseToken[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(translatedText)) !== null) {
    const surface = match[0];
    const start = match.index;
    if (start > cursor) {
      tokens.push({ kind: 'text', value: translatedText.slice(cursor, start) });
    }
    cursor = start + surface.length;

    const folded = normalizeFolded(lang, surface);
    const customHit = matchCustomTarget(customIdx, folded);

    // 1. User custom dictionary entries (highest priority — either always kept, or forced back to English if blacklisted)
    if (customHit) {
      const targetStressRaw =
        lang === 'ru' && customHit.targetStress && normalizeFolded(lang, customHit.targetStress) === folded
          ? applySurfaceCase(surface, customHit.targetStress)
          : surface;
      const targetPlain = stripCombiningStress(targetStressRaw);
      const syn = makeSyntheticVocab(targetStressRaw, customHit.gloss || customHit.en, 'adv', 0, lang);
      if (customHit.blacklisted) {
        tokens.push({
          kind: 'fallback-en',
          surface,
          targetStressDisplay: targetStressRaw,
          targetDisplay: targetPlain,
          translitDisplay: lang === 'ru' ? transliterateRussian(targetStressRaw, true) : '',
          translitPlainDisplay: lang === 'ru' ? transliterateRussian(targetStressRaw, false) : '',
          englishDisplay: matchCase(surface, customHit.en),
          englishGloss: customHit.gloss || customHit.en,
          entry: syn,
          isCustom: true,
          customEn: customHit.en,
          inflected: false,
          reason: 'skipped',
        });
        continue;
      }
      tokens.push({
        kind: 'kept',
        surface,
        targetStressDisplay: targetStressRaw,
        targetDisplay: targetPlain,
        translitDisplay: lang === 'ru' ? transliterateRussian(targetStressRaw, true) : '',
        translitPlainDisplay: lang === 'ru' ? transliterateRussian(targetStressRaw, false) : '',
        englishGloss: customHit.gloss || customHit.en,
        entry: syn,
        isCustom: true,
        customEn: customHit.en,
        inflected: false,
        grammarNote: 'Custom entry',
      });
      continue;
    }

    // 2. Look up word in the reverse index (exact -> ё/accent folded -> stem fallback)
    const ref = lookupReverseToken(index, surface);
    if (!ref) {
      // Unmatched word (e.g., transliterated proper noun, synonym missing from pack, or neologism)
      tokens.push({ kind: 'unmatched', value: surface });
      continue;
    }

    // Guard proper nouns that happen to match a common word mid-sentence (only when capitalized mid-sentence)
    const isCap =
      surface[0] !== surface[0].toLowerCase() && surface[0] === surface[0].toUpperCase();
    const isAllCaps = surface.length > 1 && surface === surface.toUpperCase();
    if (isCap && !isAllCaps && !isSentenceStartBefore(translatedText, start)) {
      tokens.push({ kind: 'unmatched', value: surface });
      continue;
    }

    const { entry, stressedSurface, inflected } = ref;
    const rank = entry.rank;
    const isSkipped = opts.excludedRanks.has(rank);
    const isPinned = opts.includedRanks.has(rank);
    const keepInTarget = isPinned || (!isSkipped && rank <= opts.wordLimit);

    // Preserve exact surface capitalization and restore OpenRussian stress marks when available
    const stressedDisplay =
      lang === 'ru'
        ? applySurfaceCase(surface, stressedSurface)
        : surface;
    const plainDisplay = stripCombiningStress(stressedDisplay);
    const trStress = lang === 'ru' ? transliterateRussian(stressedDisplay, true) : '';
    const trPlain = lang === 'ru' ? transliterateRussian(stressedDisplay, false) : '';

    if (keepInTarget) {
      tokens.push({
        kind: 'kept',
        surface,
        targetStressDisplay: stressedDisplay,
        targetDisplay: plainDisplay,
        translitDisplay: trStress,
        translitPlainDisplay: trPlain,
        englishGloss: pickContextualEnglishGloss(entry, sourceWords),
        entry,
        isCustom: false,
        inflected,
      });
    } else {
      const enBase = pickContextualEnglishGloss(entry, sourceWords);
      tokens.push({
        kind: 'fallback-en',
        surface,
        targetStressDisplay: stressedDisplay,
        targetDisplay: plainDisplay,
        translitDisplay: trStress,
        translitPlainDisplay: trPlain,
        englishDisplay: matchCase(surface, enBase),
        englishGloss: entry.gloss,
        entry,
        inflected,
        reason: isSkipped ? 'skipped' : 'above-level',
      });
    }
  }

  if (cursor < translatedText.length) {
    tokens.push({ kind: 'text', value: translatedText.slice(cursor) });
  }

  return tokens;
}
