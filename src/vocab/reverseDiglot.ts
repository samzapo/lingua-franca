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
 * Closed-class oblique pronouns, determiners, irregular verb forms, particles,
 * and everyday synonyms absent from forward-deduplicated language packs.
 *
 * Format: [surfaceForm, stressedSurface, enLookupKeyOrFallback, pos, rankHint]
 */
type ClosedFormRow = [string, string, string, PartOfSpeech, number];

const RU_CLOSED_FORMS: ClosedFormRow[] = [
  // Pronouns (oblique cases + informal "ты")
  ['ты', 'ты', 'you', 'pron', 20],
  ['меня', 'меня́', 'me', 'pron', 6],
  ['мне', 'мне', 'me, I', 'pron', 6],
  ['мной', 'мной', 'me, I', 'pron', 6],
  ['мною', 'мно́ю', 'me, I', 'pron', 6],
  ['тебя', 'тебя́', 'you', 'pron', 20],
  ['тебе', 'тебе́', 'you', 'pron', 20],
  ['тобой', 'тобо́й', 'you', 'pron', 20],
  ['тобою', 'тобо́ю', 'you', 'pron', 20],
  ['его', 'его́', 'his, him', 'pron', 4],
  ['него', 'него́', 'him', 'pron', 4],
  ['ему', 'ему́', 'him', 'pron', 4],
  ['нему', 'нему́', 'him', 'pron', 4],
  ['им', 'им', 'him, them', 'pron', 4],
  ['ним', 'ним', 'him', 'pron', 4],
  ['нём', 'нём', 'him', 'pron', 4],
  ['нем', 'нём', 'him', 'pron', 4],
  ['её', 'её', 'her', 'pron', 14],
  ['ее', 'её', 'her', 'pron', 14],
  ['неё', 'неё', 'her', 'pron', 14],
  ['нее', 'неё', 'her', 'pron', 14],
  ['ей', 'ей', 'her', 'pron', 14],
  ['ней', 'ней', 'her', 'pron', 14],
  ['ею', 'е́ю', 'her', 'pron', 14],
  ['нею', 'не́ю', 'her', 'pron', 14],
  ['нас', 'нас', 'us', 'pron', 22],
  ['нам', 'нам', 'us', 'pron', 22],
  ['нами', 'на́ми', 'us', 'pron', 22],
  ['вас', 'вас', 'you', 'pron', 24],
  ['вам', 'вам', 'you', 'pron', 24],
  ['вами', 'ва́ми', 'you', 'pron', 24],
  ['их', 'их', 'their, them', 'pron', 17],
  ['них', 'них', 'them', 'pron', 17],
  ['ними', 'ни́ми', 'them', 'pron', 17],
  ['себя', 'себя́', 'oneself, myself, herself, himself', 'pron', 38],
  ['себе', 'себе́', 'oneself, myself, herself, himself', 'pron', 38],
  ['собой', 'собо́й', 'oneself, myself, herself, himself', 'pron', 38],
  ['собою', 'собо́ю', 'oneself, myself, herself, himself', 'pron', 38],
  ['кого', 'кого́', 'whom, who', 'pron', 46],
  ['кому', 'кому́', 'whom, who', 'pron', 46],
  ['кем', 'кем', 'whom, who', 'pron', 46],
  ['ком', 'ком', 'whom, who', 'pron', 46],
  ['чего', 'чего́', 'what', 'pron', 7],
  ['чему', 'чему́', 'what', 'pron', 7],
  ['чем', 'чем', 'than, what', 'pron', 7],
  ['чём', 'чём', 'what', 'pron', 7],
  ['ничего', 'ничего́', 'nothing', 'pron', 83],
  ['нечего', 'не́чего', 'nothing', 'pron', 340],
  ['некого', 'не́кого', 'nobody', 'pron', 520],
  ['никому', 'никому́', 'nobody, no one', 'pron', 131],
  ['никого', 'никого́', 'nobody, no one', 'pron', 131],
  ['ничем', 'ниче́м', 'nothing', 'pron', 180],
  ['никем', 'нике́м', 'nobody', 'pron', 280],
  // Determiners / demonstratives / possessives / quantifiers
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
  ['обе', 'о́бе', 'both', 'num', 225],
  ['обоим', 'обо́им', 'both', 'num', 225],
  ['обоих', 'обо́их', 'both', 'num', 225],
  ['обоими', 'обо́ими', 'both', 'num', 225],
  ['обеим', 'обе́им', 'both', 'num', 225],
  ['обеих', 'обе́их', 'both', 'num', 225],
  ['обеими', 'обе́ими', 'both', 'num', 225],
  ['две', 'две', 'two', 'num', 115],
  ['двух', 'двух', 'two', 'num', 120],
  ['двум', 'двум', 'two', 'num', 120],
  ['двумя', 'двумя́', 'two', 'num', 120],
  ['трёх', 'трёх', 'three', 'num', 180],
  ['трех', 'трёх', 'three', 'num', 180],
  ['трём', 'трём', 'three', 'num', 180],
  ['трем', 'трём', 'three', 'num', 180],
  ['тремя', 'тремя́', 'three', 'num', 180],
  ['четырёх', 'четырёх', 'four', 'num', 240],
  ['четырех', 'четырёх', 'four', 'num', 240],
  ['пяти', 'пяти́', 'five', 'num', 240],
  ['шести', 'шести́', 'six', 'num', 300],
  ['семи', 'семи́', 'seven', 'num', 320],
  ['восьми', 'восьми́', 'eight', 'num', 340],
  ['девяти', 'девяти́', 'nine', 'num', 360],
  ['десяти', 'десяти́', 'ten', 'num', 260],
  ['всё', 'всё', 'all, everything', 'det', 11],
  ['весь', 'весь', 'whole, all', 'det', 11],
  ['вся', 'вся', 'whole, all', 'det', 11],
  ['всю', 'всю', 'whole, all', 'det', 11],
  ['всего', 'всего́', 'all, total', 'det', 11],
  ['всей', 'всей', 'whole, all', 'det', 11],
  ['всех', 'всех', 'all, everyone', 'pron', 11],
  ['всему', 'всему́', 'everything', 'pron', 11],
  ['всем', 'всем', 'everyone, all', 'pron', 11],
  ['всеми', 'все́ми', 'all', 'pron', 11],
  ['свой', 'свой', 'own, my, her, his', 'det', 39],
  ['своя', 'своя́', 'own, my, her, his', 'det', 39],
  ['своё', 'своё', 'own, my, her, his', 'det', 39],
  ['свое', 'своё', 'own, my, her, his', 'det', 39],
  ['свои', 'свои́', 'own, my, her, his', 'det', 39],
  ['свою', 'свою́', 'own, my, her, his', 'det', 39],
  ['своего', 'своего́', 'own, my, her, his', 'det', 39],
  ['своей', 'свое́й', 'own, my, her, his', 'det', 39],
  ['своих', 'свои́х', 'own, my, her, his', 'det', 39],
  ['своему', 'своему́', 'own, my, her, his', 'det', 39],
  ['своим', 'свои́м', 'own, my, her, his', 'det', 39],
  ['своими', 'свои́ми', 'own, my, her, his', 'det', 39],
  ['своём', 'своём', 'own, my, her, his', 'det', 39],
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
  ['сам', 'сам', 'myself, himself, oneself', 'det', 71],
  ['сама', 'сама́', 'herself', 'det', 71],
  ['само', 'само́', 'itself', 'det', 71],
  ['сами', 'са́ми', 'themselves', 'det', 71],
  ['такой', 'тако́й', 'such', 'det', 37],
  ['такая', 'така́я', 'such', 'det', 37],
  ['такое', 'тако́е', 'such', 'det', 37],
  ['такие', 'таки́е', 'such', 'det', 37],
  ['такого', 'тако́го', 'such', 'det', 37],
  ['таких', 'таки́х', 'such', 'det', 37],
  ['таким', 'таки́м', 'such', 'det', 37],
  ['такую', 'таку́ю', 'such', 'det', 37],
  ['какой', 'како́й', 'what, which', 'det', 41],
  ['какая', 'кака́я', 'what, which', 'det', 41],
  ['какое', 'како́е', 'what, which', 'det', 41],
  ['какие', 'каки́е', 'what, which', 'det', 41],
  ['какого', 'како́го', 'what, which', 'det', 41],
  ['каких', 'каки́х', 'what, which', 'det', 41],
  ['каким', 'каки́м', 'what, which', 'det', 41],
  ['какую', 'каку́ю', 'what, which', 'det', 41],
  ['некоторый', 'не́который', 'some, certain', 'det', 210],
  ['некоторая', 'не́которая', 'some, certain', 'det', 210],
  ['некоторое', 'не́которое', 'some, certain', 'det', 210],
  ['некоторые', 'не́которые', 'some, certain', 'det', 210],
  ['некоторых', 'не́которых', 'some, certain', 'det', 210],
  ['некоторым', 'не́которым', 'some, certain', 'det', 210],
  ['некоторыми', 'не́которыми', 'some, certain', 'det', 210],
  ['нескольких', 'не́скольких', 'several, few', 'det', 190],
  ['нескольким', 'не́скольким', 'several, few', 'det', 190],
  ['несколькими', 'не́сколькими', 'several, few', 'det', 190],
  ['большинство', 'большинство́', 'most, majority', 'noun', 240],
  ['большинства', 'большинства́', 'most, majority', 'noun', 240],
  ['большинству', 'большинству́', 'most, majority', 'noun', 240],
  ['большинством', 'большинство́м', 'most, majority', 'noun', 240],
  ['большинстве', 'большинстве́', 'most, majority', 'noun', 240],
  ['многие', 'мно́гие', 'many', 'det', 175],
  ['многих', 'мно́гих', 'many', 'det', 175],
  ['многим', 'мно́гим', 'many', 'det', 175],
  ['многими', 'мно́гими', 'many', 'det', 175],
  // Core prepositions / conjunctions / adverbs / particles / interjections
  ['во', 'во', 'in', 'prep', 2],
  ['со', 'со', 'with', 'prep', 9],
  ['ко', 'ко', 'to, toward', 'prep', 18],
  ['об', 'об', 'about', 'prep', 33],
  ['обо', 'обо́', 'about', 'prep', 33],
  ['а', 'а', 'and, but, while', 'conj', 10],
  ['же', 'же', 'indeed, same', 'part', 26],
  ['ж', 'ж', 'indeed, then', 'part', 85],
  ['ли', 'ли', 'whether, if', 'part', 88],
  ['бы', 'бы', 'would', 'part', 36],
  ['ни', 'ни', 'neither, nor', 'part', 59],
  ['либо', 'ли́бо', 'either, or', 'conj', 220],
  ['от', 'от', 'from', 'prep', 27],
  ['у', 'у', 'at, by', 'prep', 19],
  ['к', 'к', 'to, toward', 'prep', 18],
  ['по', 'по', 'along, by, on', 'prep', 15],
  ['при', 'при', 'at, during', 'prep', 89],
  ['около', 'о́коло', 'near, about, around', 'prep', 170],
  ['мимо', 'ми́мо', 'past, by', 'prep', 320],
  ['вне', 'вне', 'outside, out', 'prep', 380],
  ['посреди', 'посреди́', 'amid, middle', 'prep', 520],
  ['посередине', 'посереди́не', 'middle', 'adv', 620],
  ['спустя', 'спустя́', 'after, later', 'prep', 340],
  ['вот', 'вот', 'here', 'part', 45],
  ['уж', 'уж', 'really, already', 'part', 141],
  ['ведь', 'ведь', 'after all, surely', 'part', 111],
  ['ну', 'ну', 'well', 'intj', 66],
  ['боже', 'бо́же', 'dear, god', 'intj', 320],
  ['ох', 'ох', 'oh', 'intj', 260],
  ['ах', 'ах', 'ah, oh', 'intj', 320],
  ['эх', 'эх', 'ah, oh', 'intj', 480],
  ['увы', 'увы́', 'alas', 'intj', 950],
  ['чтобы', 'что́бы', 'to, so that', 'conj', 73],
  ['чтоб', 'чтоб', 'to, so that', 'conj', 73],
  ['нет', 'нет', 'no, not', 'part', 57],
  ['не', 'не', 'not', 'part', 3],
  ['тогда', 'тогда́', 'then', 'adv', 42],
  ['также', 'та́кже', 'also, too', 'adv', 95],
  ['сколько', 'ско́лько', 'many, much', 'adv', 110],
  ['более', 'бо́лее', 'more', 'adv', 150],
  ['менее', 'ме́нее', 'less', 'adv', 320],
  ['вполне', 'вполне́', 'quite, completely', 'adv', 310],
  ['гораздо', 'гора́здо', 'much, far', 'adv', 280],
  ['близко', 'бли́зко', 'close, near', 'adv', 270],
  ['немного', 'немно́го', 'little, slightly, bit', 'adv', 145],
  ['намного', 'намно́го', 'much, far', 'adv', 280],
  ['слишком', 'сли́шком', 'too', 'adv', 160],
  ['сюда', 'сюда́', 'here', 'adv', 165],
  ['туда', 'туда́', 'there', 'adv', 165],
  ['отсюда', 'отсю́да', 'here, hence', 'adv', 380],
  ['оттуда', 'отту́да', 'there, thence', 'adv', 380],
  ['вовремя', 'во́время', 'timely, time', 'adv', 420],
  ['примерно', 'приме́рно', 'approximately, about', 'adv', 310],
  ['прежде', 'пре́жде', 'before, first', 'adv', 290],
  ['насчёт', 'насчёт', 'about', 'prep', 360],
  ['насчет', 'насчёт', 'about', 'prep', 360],
  ['насколько', 'наско́лько', 'far, much', 'adv', 340],
  ['из-за', 'из-за', 'because, from', 'prep', 155],
  ['из-под', 'из-под', 'from under', 'prep', 360],
  ['всё-таки', 'всё-таки', 'still, after all, anyway', 'part', 230],
  ['все-таки', 'всё-таки', 'still, after all, anyway', 'part', 230],
  ['по-прежнему', 'по-пре́жнему', 'still', 'adv', 350],
  ['по-видимому', 'по-ви́димому', 'apparently, probably', 'adv', 480],
  ['во-первых', 'во-пе́рвых', 'first, firstly', 'adv', 380],
  ['во-вторых', 'во-вторы́х', 'second, secondly', 'adv', 420],
  ['наконец-то', 'наконе́ц-то', 'finally, at last', 'adv', 280],
  ['кое-что', 'ко́е-что', 'something', 'pron', 320],
  ['кое-кто', 'ко́е-кто', 'someone', 'pron', 380],
  ['кое-как', 'ко́е-как', 'somehow', 'adv', 480],
  // High-frequency comparatives
  ['дольше', 'до́льше', 'longer', 'adv', 310],
  ['быстрее', 'быстре́е', 'faster, quicker', 'adv', 260],
  ['дальше', 'да́льше', 'further, farther, next', 'adv', 180],
  ['раньше', 'ра́ньше', 'earlier, before', 'adv', 210],
  ['позже', 'по́зже', 'later', 'adv', 230],
  ['легче', 'ле́гче', 'easier, lighter', 'adv', 290],
  ['проще', 'про́ще', 'simpler, easier', 'adv', 320],
  ['тише', 'ти́ше', 'quieter', 'adv', 380],
  ['громче', 'гро́мче', 'louder', 'adv', 420],
  ['сильнее', 'сильне́е', 'stronger, harder', 'adv', 340],
  ['теплее', 'тепле́е', 'warmer', 'adv', 460],
  ['холоднее', 'холодне́е', 'colder', 'adv', 460],
  ['темнее', 'темне́е', 'darker', 'adv', 480],
  ['светлее', 'светле́е', 'brighter, lighter', 'adv', 480],
  ['старше', 'ста́рше', 'older', 'adj', 340],
  ['моложе', 'моло́же', 'younger', 'adj', 420],
  ['чаще', 'ча́ще', 'more often', 'adv', 340],
  ['глубже', 'глу́бже', 'deeper', 'adv', 440],
  ['шире', 'ши́ре', 'wider', 'adv', 460],
  // High-frequency irregular & aspectual verb forms absent from forward-deduplicated pack
  ['был', 'был', 'was', 'verb', 8],
  ['была', 'была́', 'was', 'verb', 8],
  ['было', 'бы́ло', 'was', 'verb', 8],
  ['были', 'бы́ли', 'were', 'verb', 8],
  ['буду', 'бу́ду', 'will', 'verb', 8],
  ['будешь', 'бу́дешь', 'will', 'verb', 8],
  ['будет', 'бу́дет', 'will', 'verb', 8],
  ['будем', 'бу́дем', 'will', 'verb', 8],
  ['будете', 'бу́дете', 'will', 'verb', 8],
  ['будут', 'бу́дут', 'will', 'verb', 8],
  ['будь', 'будь', 'be', 'verb', 8],
  ['будьте', 'бу́дьте', 'be', 'verb', 8],
  ['шёл', 'шёл', 'went, walked', 'verb', 94],
  ['шел', 'шёл', 'went, walked', 'verb', 94],
  ['шла', 'шла', 'went, walked', 'verb', 94],
  ['шло', 'шло', 'went, walked', 'verb', 94],
  ['шли', 'шли', 'went, walked', 'verb', 94],
  ['пойти', 'пойти́', 'go', 'verb', 155],
  ['пойду', 'пойду́', 'go', 'verb', 155],
  ['пойдёшь', 'пойдёшь', 'go', 'verb', 155],
  ['пойдёт', 'пойдёт', 'go', 'verb', 155],
  ['пойдём', 'пойдём', 'go', 'verb', 155],
  ['пойдут', 'пойду́т', 'go', 'verb', 155],
  ['пошёл', 'пошёл', 'went', 'verb', 158],
  ['пошел', 'пошёл', 'went', 'verb', 158],
  ['пошла', 'пошла́', 'went', 'verb', 158],
  ['пошло', 'пошло́', 'went', 'verb', 158],
  ['пошли', 'пошли́', 'went', 'verb', 158],
  ['прийти', 'прийти́', 'come, arrive', 'verb', 195],
  ['приду', 'приду́', 'come', 'verb', 195],
  ['придёт', 'придёт', 'come', 'verb', 195],
  ['придут', 'приду́т', 'come', 'verb', 195],
  ['пришёл', 'пришёл', 'came, arrived', 'verb', 195],
  ['пришел', 'пришёл', 'came, arrived', 'verb', 195],
  ['пришла', 'пришла́', 'came, arrived', 'verb', 195],
  ['пришло', 'пришло́', 'came, arrived', 'verb', 195],
  ['пришли', 'пришли́', 'came, arrived', 'verb', 195],
  ['уйти', 'уйти́', 'leave', 'verb', 210],
  ['ушёл', 'ушёл', 'left', 'verb', 210],
  ['ушел', 'ушёл', 'left', 'verb', 210],
  ['ушла', 'ушла́', 'left', 'verb', 210],
  ['ушло', 'ушло́', 'left', 'verb', 210],
  ['ушли', 'ушли́', 'left', 'verb', 210],
  ['выйти', 'вы́йти', 'exit, leave', 'verb', 175],
  ['вышел', 'вы́шел', 'left, exited', 'verb', 175],
  ['вышла', 'вы́шла', 'left, exited', 'verb', 175],
  ['вышло', 'вы́шло', 'left, exited', 'verb', 175],
  ['вышли', 'вы́шли', 'left, exited', 'verb', 175],
  ['зайти', 'зайти́', 'enter, drop by', 'verb', 290],
  ['зашёл', 'зашёл', 'entered', 'verb', 290],
  ['зашел', 'зашёл', 'entered', 'verb', 290],
  ['зашла', 'зашла́', 'entered', 'verb', 290],
  ['зашли', 'зашли́', 'entered', 'verb', 290],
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
  ['пытаться', 'пыта́ться', 'try, attempt', 'verb', 220],
  ['пытался', 'пыта́лся', 'tried, attempted', 'verb', 220],
  ['пыталась', 'пыта́лась', 'tried, attempted', 'verb', 220],
  ['пыталось', 'пыта́лось', 'tried, attempted', 'verb', 220],
  ['пытались', 'пыта́лись', 'tried, attempted', 'verb', 220],
  ['пытаюсь', 'пыта́юсь', 'try, attempt', 'verb', 220],
  ['пытаешься', 'пыта́ешься', 'try, attempt', 'verb', 220],
  ['пытается', 'пыта́ется', 'tries, attempts', 'verb', 220],
  ['пытаемся', 'пыта́емся', 'try, attempt', 'verb', 220],
  ['пытаетесь', 'пыта́етесь', 'try, attempt', 'verb', 220],
  ['пытаются', 'пыта́ются', 'try, attempt', 'verb', 220],
  ['пытаясь', 'пыта́ясь', 'trying, attempting', 'verb', 220],
  ['попытаться', 'попыта́ться', 'try, attempt', 'verb', 240],
  ['попытался', 'попыта́лся', 'tried, attempted', 'verb', 240],
  ['попыталась', 'попыта́лась', 'tried, attempted', 'verb', 240],
  ['попытались', 'попыта́лись', 'tried, attempted', 'verb', 240],
  ['произойти', 'произойти́', 'happen, occur', 'verb', 235],
  ['произойдёт', 'произойдёт', 'happen, occur', 'verb', 235],
  ['произошёл', 'произошёл', 'happened, occurred', 'verb', 235],
  ['произошел', 'произошёл', 'happened, occurred', 'verb', 235],
  ['произошла', 'произошла́', 'happened, occurred', 'verb', 235],
  ['произошло', 'произошло́', 'happened, occurred', 'verb', 235],
  ['произошли', 'произошли́', 'happened, occurred', 'verb', 235],
  ['пользоваться', 'по́льзоваться', 'use', 'verb', 320],
  ['пользуюсь', 'по́льзуюсь', 'use', 'verb', 320],
  ['пользуется', 'по́льзуется', 'uses', 'verb', 320],
  ['пользуются', 'по́льзуются', 'use', 'verb', 320],
  ['пользовался', 'по́льзовался', 'used', 'verb', 320],
  ['пользовалась', 'по́льзовалась', 'used', 'verb', 320],
  ['пользовались', 'по́льзовались', 'used', 'verb', 320],
  ['заставлять', 'заставля́ть', 'make, force', 'verb', 290],
  ['заставлял', 'заставля́л', 'made, forced', 'verb', 290],
  ['заставляла', 'заставля́ла', 'made, forced', 'verb', 290],
  ['заставляли', 'заставля́ли', 'made, forced', 'verb', 290],
  ['заставляет', 'заставля́ет', 'makes, forces', 'verb', 290],
  ['заставляют', 'заставля́ют', 'make, force', 'verb', 290],
  ['заставить', 'заста́вить', 'make, force', 'verb', 290],
  ['заставил', 'заста́вил', 'made, forced', 'verb', 290],
  ['заставила', 'заста́вила', 'made, forced', 'verb', 290],
  ['заставили', 'заста́вили', 'made, forced', 'verb', 290],
  ['лежать', 'лежа́ть', 'lie, lay', 'verb', 210],
  ['лежал', 'лежа́л', 'lay, lied', 'verb', 210],
  ['лежала', 'лежа́ла', 'lay', 'verb', 210],
  ['лежало', 'лежа́ло', 'lay', 'verb', 210],
  ['лежали', 'лежа́ли', 'lay', 'verb', 210],
  ['лежит', 'лежи́т', 'lies', 'verb', 210],
  ['лежат', 'лежа́т', 'lie', 'verb', 210],
  ['лечь', 'лечь', 'lie down', 'verb', 320],
  ['лёг', 'лёг', 'lay down', 'verb', 320],
  ['лег', 'лёг', 'lay down', 'verb', 320],
  ['легла', 'легла́', 'lay down', 'verb', 320],
  ['легли', 'легли́', 'lay down', 'verb', 320],
  ['принять', 'приня́ть', 'take, accept', 'verb', 220],
  ['принял', 'при́нял', 'took, accepted', 'verb', 220],
  ['приняла', 'приняла́', 'took, accepted', 'verb', 220],
  ['приняло', 'при́няло', 'took, accepted', 'verb', 220],
  ['приняли', 'при́няли', 'took, accepted', 'verb', 220],
  ['примет', 'при́мет', 'take, accept', 'verb', 220],
  ['принимать', 'принима́ть', 'take, accept', 'verb', 240],
  ['принимал', 'принима́л', 'took, accepted', 'verb', 240],
  ['принимала', 'принима́ла', 'took, accepted', 'verb', 240],
  ['принимали', 'принима́ли', 'took, accepted', 'verb', 240],
  ['принимает', 'принима́ет', 'takes, accepts', 'verb', 240],
  ['проснуться', 'просну́ться', 'wake', 'verb', 380],
  ['проснулся', 'просну́лся', 'woke', 'verb', 380],
  ['проснулась', 'просну́лась', 'woke', 'verb', 380],
  ['проснулись', 'просну́лись', 'woke', 'verb', 380],
  ['попасть', 'попа́сть', 'get, hit, reach', 'verb', 240],
  ['попал', 'попа́л', 'got, hit', 'verb', 240],
  ['попала', 'попа́ла', 'got, hit', 'verb', 240],
  ['попало', 'попа́ло', 'got, hit', 'verb', 240],
  ['попали', 'попа́ли', 'got, hit', 'verb', 240],
  ['попадёт', 'попадёт', 'gets, hits', 'verb', 240],
  ['попадут', 'попаду́т', 'get, hit', 'verb', 240],
  ['звать', 'звать', 'call, name', 'verb', 210],
  ['зову', 'зову́', 'call', 'verb', 210],
  ['зовёт', 'зовёт', 'calls', 'verb', 210],
  ['зовут', 'зову́т', 'call, named', 'verb', 210],
  ['звал', 'звал', 'called', 'verb', 210],
  ['звала', 'звала́', 'called', 'verb', 210],
  ['звали', 'зва́ли', 'called', 'verb', 210],
  ['назвать', 'назва́ть', 'call, name', 'verb', 230],
  ['назвал', 'назва́л', 'called, named', 'verb', 230],
  ['назвала', 'назвала́', 'called, named', 'verb', 230],
  ['назвали', 'назва́ли', 'called, named', 'verb', 230],
  ['названа', 'на́звана', 'called, named', 'verb', 230],
  ['назван', 'на́зван', 'called, named', 'verb', 230],
  ['падать', 'па́дать', 'fall, drop', 'verb', 290],
  ['падаю', 'па́даю', 'fall', 'verb', 290],
  ['падает', 'па́дает', 'falls', 'verb', 290],
  ['падают', 'па́дают', 'fall', 'verb', 290],
  ['падал', 'па́дал', 'fell', 'verb', 290],
  ['падала', 'па́дала', 'fell', 'verb', 290],
  ['падали', 'па́дали', 'fell', 'verb', 290],
  ['падая', 'па́дая', 'falling', 'verb', 290],
  ['пробовать', 'про́бовать', 'try, taste', 'verb', 310],
  ['пробовал', 'про́бовал', 'tried', 'verb', 310],
  ['пробовала', 'про́бовала', 'tried', 'verb', 310],
  ['пробовали', 'про́бовали', 'tried', 'verb', 310],
  ['пробует', 'про́бует', 'tries', 'verb', 310],
  ['удаться', 'уда́ться', 'manage, succeed', 'verb', 290],
  ['удалось', 'удало́сь', 'managed, succeeded', 'verb', 290],
  ['удастся', 'уда́стся', 'manage, succeed', 'verb', 290],
  ['удавалось', 'удава́лось', 'managed', 'verb', 290],
  ['вынуть', 'вы́нуть', 'take, pull', 'verb', 480],
  ['вынул', 'вы́нул', 'took, pulled', 'verb', 480],
  ['вынула', 'вы́нула', 'took, pulled', 'verb', 480],
  ['вынули', 'вы́нули', 'took, pulled', 'verb', 480],
  ['торопиться', 'торопи́ться', 'hurry, rush', 'verb', 460],
  ['торопился', 'торопи́лся', 'hurried', 'verb', 460],
  ['торопилась', 'торопи́лась', 'hurried', 'verb', 460],
  ['торопились', 'торопи́лись', 'hurried', 'verb', 460],
  ['торопясь', 'торопя́сь', 'hurrying', 'verb', 460],
  ['поторопиться', 'поторопи́ться', 'hurry', 'verb', 460],
  ['поторопись', 'поторопи́сь', 'hurry', 'verb', 460],
  ['поторопитесь', 'поторопи́тесь', 'hurry', 'verb', 460],
  ['притвориться', 'притвори́ться', 'pretend', 'verb', 680],
  ['притворился', 'притвори́лся', 'pretended', 'verb', 680],
  ['притворилась', 'притвори́лась', 'pretended', 'verb', 680],
  ['притворись', 'притвори́сь', 'pretend', 'verb', 680],
  ['настоять', 'настоя́ть', 'insist', 'verb', 620],
  ['настоял', 'настоя́л', 'insisted', 'verb', 620],
  ['настояла', 'настоя́ла', 'insisted', 'verb', 620],
  ['настояли', 'настоя́ли', 'insisted', 'verb', 620],
  ['ремонтировать', 'ремонти́ровать', 'fix, repair', 'verb', 820],
  ['ремонтировал', 'ремонти́ровал', 'fixed, repaired', 'verb', 820],
  ['ремонтируя', 'ремонти́руя', 'fixing, repairing', 'verb', 820],
  ['согреться', 'согре́ться', 'warm', 'verb', 920],
  ['согрелся', 'согре́лся', 'warmed', 'verb', 920],
  ['согрелась', 'согре́лась', 'warmed', 'verb', 920],
  ['согрелись', 'согре́лись', 'warmed', 'verb', 920],
  ['ревновать', 'ревнова́ть', 'jealous, envy', 'verb', 880],
  ['ревную', 'ревну́ю', 'jealous', 'verb', 880],
  ['ревнует', 'ревну́ет', 'jealous', 'verb', 880],
  ['подскочить', 'подскочи́ть', 'jump, leap', 'verb', 850],
  ['подскочил', 'подскочи́л', 'jumped, leaped', 'verb', 850],
  ['подскочила', 'подскочи́ла', 'jumped, leaped', 'verb', 850],
  ['подскочили', 'подскочи́ли', 'jumped, leaped', 'verb', 850],
  ['вспыхнуть', 'вспы́хнуть', 'flash, flare', 'verb', 780],
  ['вспыхнул', 'вспы́хнул', 'flashed', 'verb', 780],
  ['вспыхнула', 'вспы́хнула', 'flashed', 'verb', 780],
  ['вспыхнуло', 'вспы́хнуло', 'flashed', 'verb', 780],
  ['проехать', 'прое́хать', 'pass, ride', 'verb', 520],
  ['проехал', 'прое́хал', 'passed', 'verb', 520],
  ['проехала', 'прое́хала', 'passed', 'verb', 520],
  ['проехали', 'прое́хали', 'passed', 'verb', 520],
  ['сесть', 'сесть', 'sit', 'verb', 260],
  ['сел', 'сел', 'sat', 'verb', 260],
  ['села', 'се́ла', 'sat', 'verb', 260],
  ['село', 'се́ло', 'sat', 'verb', 260],
  ['сели', 'се́ли', 'sat', 'verb', 260],
  ['встать', 'встать', 'stand, get up', 'verb', 240],
  ['встал', 'встал', 'stood', 'verb', 240],
  ['встала', 'вста́ла', 'stood', 'verb', 240],
  ['встали', 'вста́ли', 'stood', 'verb', 240],
  ['собираться', 'собира́ться', 'gather, going', 'verb', 260],
  ['собираюсь', 'собира́юсь', 'going', 'verb', 260],
  ['собираешься', 'собира́ешься', 'going', 'verb', 260],
  ['собирается', 'собира́ется', 'going', 'verb', 260],
  ['собираемся', 'собира́емся', 'going', 'verb', 260],
  ['собираются', 'собира́ются', 'going', 'verb', 260],
  ['собирался', 'собира́лся', 'going', 'verb', 260],
  ['собиралась', 'собира́лась', 'going', 'verb', 260],
  ['собирались', 'собира́лись', 'going', 'verb', 260],
  ['снять', 'снять', 'take off, remove', 'verb', 340],
  ['снял', 'снял', 'removed', 'verb', 340],
  ['сняла', 'сняла́', 'removed', 'verb', 340],
  ['сняли', 'сня́ли', 'removed', 'verb', 340],
  ['убивать', 'убива́ть', 'kill', 'verb', 260],
  ['убиваю', 'убива́ю', 'kill', 'verb', 260],
  ['убивает', 'убива́ет', 'kills', 'verb', 260],
  ['убивают', 'убива́ют', 'kill', 'verb', 260],
  ['убивал', 'убива́л', 'killed', 'verb', 260],
  ['убивали', 'убива́ли', 'killed', 'verb', 260],
  ['лгать', 'лгать', 'lie', 'verb', 480],
  ['лгу', 'лгу', 'lie', 'verb', 480],
  ['лжёшь', 'лжёшь', 'lie', 'verb', 480],
  ['лжёт', 'лжёт', 'lies', 'verb', 480],
  ['лгал', 'лгал', 'lied', 'verb', 480],
  ['лгала', 'лгала́', 'lied', 'verb', 480],
  ['застрять', 'застря́ть', 'stuck', 'verb', 520],
  ['застрял', 'застря́л', 'stuck', 'verb', 520],
  ['застряла', 'застря́ла', 'stuck', 'verb', 520],
  ['застряли', 'застря́ли', 'stuck', 'verb', 520],
  ['подниматься', 'поднима́ться', 'rise, climb', 'verb', 360],
  ['поднимался', 'поднима́лся', 'rose, climbed', 'verb', 360],
  ['поднималась', 'поднима́лась', 'rose, climbed', 'verb', 360],
  ['поднимались', 'поднима́лись', 'rose, climbed', 'verb', 360],
  ['спуститься', 'спусти́ться', 'descend, go down', 'verb', 480],
  ['спустился', 'спусти́лся', 'descended', 'verb', 480],
  ['спустилась', 'спусти́лась', 'descended', 'verb', 480],
  ['спустились', 'спусти́лись', 'descended', 'verb', 480],
  ['спускаться', 'спуска́ться', 'descend', 'verb', 480],
  ['спускался', 'спуска́лся', 'descended', 'verb', 480],
  ['спускалась', 'спуска́лась', 'descended', 'verb', 480],
  ['поспешить', 'поспеши́ть', 'hurry, rush', 'verb', 620],
  ['поспешил', 'поспеши́л', 'hurried, rushed', 'verb', 620],
  ['поспешила', 'поспеши́ла', 'hurried, rushed', 'verb', 620],
  ['поспешили', 'поспеши́ли', 'hurried, rushed', 'verb', 620],
  ['наткнуться', 'наткну́ться', 'stumble, come upon', 'verb', 950],
  ['наткнулся', 'наткну́лся', 'stumbled, came upon', 'verb', 950],
  ['наткнулась', 'наткну́лась', 'stumbled, came upon', 'verb', 950],
  ['наткнулись', 'наткну́лись', 'stumbled, came upon', 'verb', 950],
  ['пробраться', 'пробра́ться', 'get through, pass', 'verb', 1100],
  ['пробрался', 'пробра́лся', 'got through', 'verb', 1100],
  ['пробралась', 'пробрала́сь', 'got through', 'verb', 1100],
  ['заглядывать', 'загля́дывать', 'peep, peek', 'verb', 750],
  ['заглядывал', 'загля́дывал', 'peeped, peeked', 'verb', 750],
  ['заглядывала', 'загля́дывала', 'peeped, peeked', 'verb', 750],
  ['заглянуть', 'загляну́ть', 'peep, peek', 'verb', 750],
  ['заглянул', 'загляну́л', 'peeped, peeked', 'verb', 750],
  ['заглянула', 'загляну́ла', 'peeped, peeked', 'verb', 750],
  ['погаснуть', 'пога́снуть', 'go out, die out, fade', 'verb', 1100],
  ['погас', 'пога́с', 'went out, faded', 'verb', 1100],
  ['погасла', 'пога́сла', 'went out, faded', 'verb', 1100],
  ['погасло', 'пога́сло', 'went out, faded', 'verb', 1100],
  ['погасли', 'пога́сли', 'went out, faded', 'verb', 1100],
  ['побриться', 'побри́ться', 'shave', 'verb', 1200],
  ['побрился', 'побри́лся', 'shaved', 'verb', 1200],
  ['бриться', 'бри́ться', 'shave', 'verb', 1200],
  ['брился', 'бри́лся', 'shaved', 'verb', 1200],
  // Common gerunds / adverbial participles
  ['глядя', 'гля́дя', 'looking', 'verb', 350],
  ['включая', 'включа́я', 'including', 'prep', 360],
  ['смотря', 'смотря́', 'looking, depending', 'verb', 360],
  ['стоя', 'сто́я', 'standing', 'verb', 320],
  ['сидя', 'си́дя', 'sitting', 'verb', 320],
  ['увидев', 'уви́дев', 'seeing', 'verb', 320],
  ['сказав', 'сказа́в', 'saying', 'verb', 280],
  ['услышав', 'услы́шав', 'hearing', 'verb', 360],
  ['зная', 'зна́я', 'knowing', 'verb', 280],
  ['думая', 'ду́мая', 'thinking', 'verb', 280],
  ['должна', 'должна́', 'must, should', 'adj', 116],
  ['должно', 'должно́', 'must, should', 'adj', 116],
  ['должны', 'должны́', 'must, should', 'adj', 116],
  // Everyday nouns & adjectives absent from forward-deduplicated pack
  ['потолок', 'потоло́к', 'ceiling', 'noun', 850],
  ['потолка', 'потолка́', 'ceiling', 'noun', 850],
  ['потолку', 'потолку́', 'ceiling', 'noun', 850],
  ['потолком', 'потолко́м', 'ceiling', 'noun', 850],
  ['потолке', 'потолке́', 'ceiling', 'noun', 850],
  ['дым', 'дым', 'smoke', 'noun', 620],
  ['дыма', 'ды́ма', 'smoke', 'noun', 620],
  ['дымом', 'ды́мом', 'smoke', 'noun', 620],
  ['дыму', 'дыму́', 'smoke', 'noun', 620],
  ['коробка', 'коро́бка', 'box', 'noun', 540],
  ['коробки', 'коро́бки', 'box, boxes', 'noun', 540],
  ['коробку', 'коро́бку', 'box', 'noun', 540],
  ['коробке', 'коро́бке', 'box', 'noun', 540],
  ['коробок', 'коро́бок', 'boxes', 'noun', 540],
  ['коробках', 'коро́бках', 'boxes', 'noun', 540],
  ['волна', 'волна́', 'wave', 'noun', 680],
  ['волны', 'во́лны', 'wave, waves', 'noun', 680],
  ['волну', 'волну́', 'wave', 'noun', 680],
  ['волной', 'волно́й', 'wave', 'noun', 680],
  ['волн', 'волн', 'waves', 'noun', 680],
  ['число', 'число́', 'number', 'noun', 320],
  ['числа', 'числа́', 'number', 'noun', 320],
  ['числе', 'числе́', 'number, including', 'noun', 320],
  ['чисел', 'чи́сел', 'numbers', 'noun', 320],
  ['минутка', 'мину́тка', 'minute, moment', 'noun', 450],
  ['минутку', 'мину́тку', 'minute, moment', 'noun', 450],
  ['кусочек', 'кусо́чек', 'piece, bit', 'noun', 680],
  ['кусочки', 'кусо́чки', 'pieces, bits', 'noun', 680],
  ['кусочков', 'кусо́чков', 'pieces, bits', 'noun', 680],
  ['колодец', 'коло́дец', 'well', 'noun', 1600],
  ['колодца', 'коло́дца', 'well', 'noun', 1600],
  ['колодце', 'коло́дце', 'well', 'noun', 1600],
  ['колодцы', 'коло́дцы', 'wells', 'noun', 1600],
  ['падение', 'паде́ние', 'fall, drop', 'noun', 820],
  ['падения', 'паде́ния', 'fall, drop', 'noun', 820],
  ['падении', 'паде́нии', 'fall, drop', 'noun', 820],
  ['падением', 'паде́нием', 'fall, drop', 'noun', 820],
  ['картинка', 'карти́нка', 'picture, image', 'noun', 640],
  ['картинки', 'карти́нки', 'picture, pictures', 'noun', 640],
  ['картинку', 'карти́нку', 'picture', 'noun', 640],
  ['картинок', 'карти́нок', 'pictures', 'noun', 640],
  ['картинке', 'карти́нке', 'picture', 'noun', 640],
  ['картинками', 'карти́нками', 'pictures', 'noun', 640],
  ['помещение', 'помеще́ние', 'room, indoors, space', 'noun', 720],
  ['помещения', 'помеще́ния', 'room, rooms', 'noun', 720],
  ['помещении', 'помеще́нии', 'room, indoors', 'noun', 720],
  ['помещений', 'помеще́ний', 'rooms', 'noun', 720],
  ['преобразование', 'преобразова́ние', 'transformation, conversion', 'noun', 1800],
  ['преобразования', 'преобразова́ния', 'transformation', 'noun', 1800],
  ['преобразовании', 'преобразова́нии', 'transformation', 'noun', 1800],
  ['фут', 'фут', 'foot', 'noun', 900],
  ['фута', 'фу́та', 'foot, feet', 'noun', 900],
  ['футов', 'фу́тов', 'feet', 'noun', 900],
  ['футах', 'фу́тах', 'feet', 'noun', 900],
  ['кабинка', 'каби́нка', 'stall, booth, cabin', 'noun', 1600],
  ['кабинки', 'каби́нки', 'stalls, booths', 'noun', 1600],
  ['кабинок', 'каби́нок', 'stalls, booths', 'noun', 1600],
  ['свиток', 'сви́ток', 'scroll', 'noun', 2200],
  ['свитка', 'сви́тка', 'scroll', 'noun', 2200],
  ['свитки', 'сви́тки', 'scrolls', 'noun', 2200],
  ['темница', 'темни́ца', 'dungeon, prison', 'noun', 1900],
  ['темницы', 'темни́цы', 'dungeon, prison', 'noun', 1900],
  ['темнице', 'темни́це', 'dungeon, prison', 'noun', 1900],
  ['мэм', 'мэм', "ma'am", 'noun', 780],
  ['жаркий', 'жа́ркий', 'hot', 'adj', 520],
  ['жаркая', 'жа́ркая', 'hot', 'adj', 520],
  ['жаркое', 'жа́ркое', 'hot', 'adj', 520],
  ['жаркие', 'жа́ркие', 'hot', 'adj', 520],
  ['жарко', 'жа́рко', 'hot', 'adv', 520],
  ['долгий', 'до́лгий', 'long', 'adj', 360],
  ['долгая', 'до́лгая', 'long', 'adj', 360],
  ['долгое', 'до́лгое', 'long', 'adj', 360],
  ['долгие', 'до́лгие', 'long', 'adj', 360],
  ['долгого', 'до́лгого', 'long', 'adj', 360],
  ['долгих', 'до́лгих', 'long', 'adj', 360],
  ['твёрдый', 'твёрдый', 'solid, hard', 'adj', 720],
  ['твердый', 'твёрдый', 'solid, hard', 'adj', 720],
  ['твёрдая', 'твёрдая', 'solid, hard', 'adj', 720],
  ['твердая', 'твёрдая', 'solid, hard', 'adj', 720],
  ['твёрдое', 'твёрдое', 'solid, hard', 'adj', 720],
  ['твердое', 'твёрдое', 'solid, hard', 'adj', 720],
  ['твёрдого', 'твёрдого', 'solid, hard', 'adj', 720],
  ['твердого', 'твёрдого', 'solid, hard', 'adj', 720],
  ['данный', 'да́нный', 'given, present, this', 'adj', 480],
  ['данная', 'да́нная', 'given, present', 'adj', 480],
  ['данное', 'да́нное', 'given, present', 'adj', 480],
  ['данные', 'да́нные', 'data, given', 'adj', 480],
  ['данного', 'да́нного', 'given, present', 'adj', 480],
  ['данном', 'да́нном', 'given, present', 'adj', 480],
  ['стандартный', 'станда́ртный', 'standard', 'adj', 1200],
  ['стандартная', 'станда́ртная', 'standard', 'adj', 1200],
  ['стандартное', 'станда́ртное', 'standard', 'adj', 1200],
  ['стандартные', 'станда́ртные', 'standard', 'adj', 1200],
  ['стандартному', 'станда́ртному', 'standard', 'adj', 1200],
  ['стандартного', 'станда́ртного', 'standard', 'adj', 1200],
  ['бритвенный', 'бри́твенный', 'shaving', 'adj', 2400],
  ['бритвенные', 'бри́твенные', 'shaving', 'adj', 2400],
  ['небольшой', 'небольшо́й', 'small, little', 'adj', 260],
  ['небольшая', 'небольша́я', 'small, little', 'adj', 260],
  ['небольшое', 'небольшо́е', 'small, little', 'adj', 260],
  ['небольшие', 'небольши́е', 'small, little', 'adj', 260],
  ['небольшого', 'небольшо́го', 'small, little', 'adj', 260],
  ['небольшому', 'небольшо́му', 'small, little', 'adj', 260],
  ['небольшом', 'небольшо́м', 'small, little', 'adj', 260],
  ['небольших', 'небольши́х', 'small, little', 'adj', 260],
  ['прохладный', 'прохла́дный', 'cool, chilly', 'adj', 680],
  ['прохладная', 'прохла́дная', 'cool, chilly', 'adj', 680],
  ['прохладное', 'прохла́дное', 'cool, chilly', 'adj', 680],
  ['прохладной', 'прохла́дной', 'cool, chilly', 'adj', 680],
  ['прохладно', 'прохла́дно', 'cool, chilly', 'adv', 680],
  ['комфортный', 'комфо́ртный', 'comfortable', 'adj', 780],
  ['комфортная', 'комфо́ртная', 'comfortable', 'adj', 780],
  ['комфортной', 'комфо́ртной', 'comfortable', 'adj', 780],
  ['комфортно', 'комфо́ртно', 'comfortable', 'adv', 780],
  ['очаровательно', 'очарова́тельно', 'charming, lovely', 'adv', 980],
  ['необычайно', 'необыча́йно', 'unusually, extraordinarily', 'adv', 960],
  ['ограда', 'огра́да', 'fence, hedge', 'noun', 1100],
  ['ограды', 'огра́ды', 'fence, hedge', 'noun', 1100],
  ['оградой', 'огра́дой', 'fence, hedge', 'noun', 1100],
  ['ограде', 'огра́де', 'fence, hedge', 'noun', 1100],
  ['ожог', 'ожо́г', 'burn', 'noun', 1400],
  ['ожога', 'ожо́га', 'burn', 'noun', 1400],
  ['ожоги', 'ожо́ги', 'burns', 'noun', 1400],
  ['катер', 'ка́тер', 'boat, launch', 'noun', 1500],
  ['катера', 'ка́тера', 'boat, boats', 'noun', 1500],
  ['катеров', 'катеро́в', 'boats', 'noun', 1500],
  ['счастливчик', 'счастли́вчик', 'lucky', 'noun', 1400],
  ['счастливчики', 'счастли́вчики', 'lucky', 'noun', 1400],
  ['наклониться', 'наклони́ться', 'lean, bend, stoop', 'verb', 680],
  ['наклонился', 'наклони́лся', 'leaned, bent', 'verb', 680],
  ['наклонилась', 'наклони́лась', 'leaned, bent', 'verb', 680],
  ['наклонились', 'наклони́лись', 'leaned, bent', 'verb', 680],
  ['достигать', 'достига́ть', 'reach, achieve', 'verb', 520],
  ['достигает', 'достига́ет', 'reaches, achieves', 'verb', 520],
  ['достигал', 'достига́л', 'reached', 'verb', 520],
  ['достигала', 'достига́ла', 'reached', 'verb', 520],
  ['достигая', 'достига́я', 'reaching', 'verb', 520],
  ['достичь', 'дости́чь', 'reach, achieve', 'verb', 520],
  ['достиг', 'дости́г', 'reached', 'verb', 520],
  ['достигла', 'дости́гла', 'reached', 'verb', 520],
  ['достигли', 'дости́гли', 'reached', 'verb', 520],
  ['достигнуты', 'дости́гнуты', 'reached, achieved', 'verb', 520],
  ['отдыхать', 'отдыха́ть', 'rest, relax', 'verb', 420],
  ['отдыхаю', 'отдыха́ю', 'rest', 'verb', 420],
  ['отдыхаешь', 'отдыха́ешь', 'rest', 'verb', 420],
  ['отдыхает', 'отдыха́ет', 'rests, resting', 'verb', 420],
  ['отдыхаем', 'отдыха́ем', 'rest', 'verb', 420],
  ['отдыхают', 'отдыха́ют', 'rest', 'verb', 420],
  ['отдыхал', 'отдыха́л', 'rested', 'verb', 420],
  ['отдыхала', 'отдыха́ла', 'rested', 'verb', 420],
  ['отдыхали', 'отдыха́ли', 'rested', 'verb', 420],
  ['преследовать', 'пресле́довать', 'chase, pursue, haunt', 'verb', 780],
  ['преследует', 'пресле́дует', 'chases, pursues', 'verb', 780],
  ['преследуют', 'пресле́дуют', 'chase, pursue', 'verb', 780],
  ['преследовал', 'пресле́довал', 'chased, pursued', 'verb', 780],
  ['преследовала', 'пресле́довала', 'chased, pursued', 'verb', 780],
  ['преследовали', 'пресле́довали', 'chased, pursued', 'verb', 780],
  ['осмелиться', 'осме́литься', 'dare', 'verb', 960],
  ['осмелился', 'осме́лился', 'dared', 'verb', 960],
  ['осмелилась', 'осме́лилась', 'dared', 'verb', 960],
  ['осмелились', 'осме́лились', 'dared', 'verb', 960],
  ['бормотать', 'бормота́ть', 'mutter, mumble', 'verb', 1100],
  ['бормочет', 'бормо́чет', 'mutters, mumbles', 'verb', 1100],
  ['бормотал', 'бормота́л', 'muttered, mumbled', 'verb', 1100],
  ['бормотала', 'бормота́ла', 'muttered, mumbled', 'verb', 1100],
  ['бормотали', 'бормота́ли', 'muttered, mumbled', 'verb', 1100],
  ['высушить', 'вы́сушить', 'dry', 'verb', 1150],
  ['высушил', 'вы́сушил', 'dried', 'verb', 1150],
  ['высушила', 'вы́сушила', 'dried', 'verb', 1150],
  ['высушили', 'вы́сушили', 'dried', 'verb', 1150],
  ['сушить', 'суши́ть', 'dry', 'verb', 1150],
  ['ослабеть', 'ослабе́ть', 'weaken, subside, relent', 'verb', 1200],
  ['ослабел', 'ослабе́л', 'weakened, subsided, relented', 'verb', 1200],
  ['ослабела', 'ослабе́ла', 'weakened, subsided', 'verb', 1200],
  ['ослабели', 'ослабе́ли', 'weakened, subsided', 'verb', 1200],
  ['зевать', 'зева́ть', 'yawn', 'verb', 1350],
  ['зевает', 'зева́ет', 'yawns', 'verb', 1350],
  ['зевал', 'зева́л', 'yawned', 'verb', 1350],
  ['зевала', 'зева́ла', 'yawned', 'verb', 1350],
  ['зевали', 'зева́ли', 'yawned', 'verb', 1350],
  ['царапать', 'цара́пать', 'scratch', 'verb', 1450],
  ['царапает', 'цара́пает', 'scratches', 'verb', 1450],
  ['царапал', 'цара́пал', 'scratched', 'verb', 1450],
  ['наскучить', 'наску́чить', 'bore, tire', 'verb', 1600],
  ['наскучило', 'наску́чило', 'bored', 'verb', 1600],
  ['наскучивать', 'наску́чивать', 'bore', 'verb', 1600],
  ['разводить', 'разводи́ть', 'breed, raise, spread', 'verb', 1400],
  ['разводит', 'разво́дит', 'breeds, raises', 'verb', 1400],
  ['разводил', 'разводи́л', 'bred, raised', 'verb', 1400],
  ['любопытствовать', 'любопы́тствовать', 'wonder, pry', 'verb', 1800],
  ['темнота', 'темнота́', 'darkness, dark', 'noun', 540],
  ['темноты', 'темноты́', 'darkness', 'noun', 540],
  ['темноту', 'темноту́', 'darkness', 'noun', 540],
  ['темноте', 'темноте́', 'darkness', 'noun', 540],
  ['темнотой', 'темното́й', 'darkness', 'noun', 540],
  ['постель', 'посте́ль', 'bed, bedding', 'noun', 560],
  ['постели', 'посте́ли', 'bed', 'noun', 560],
  ['постелью', 'посте́лью', 'bed', 'noun', 560],
  ['уведомление', 'уведомле́ние', 'notification, notice', 'noun', 1300],
  ['уведомления', 'уведомле́ния', 'notifications, notices', 'noun', 1300],
  ['уведомлений', 'уведомле́ний', 'notifications, notices', 'noun', 1300],
  ['уведомлении', 'уведомле́нии', 'notification', 'noun', 1300],
  ['отсчёт', 'отсчёт', 'countdown, count', 'noun', 1500],
  ['отсчёта', 'отсчёта', 'countdown, count', 'noun', 1500],
  ['отсчёте', 'отсчёте', 'countdown, count', 'noun', 1500],
  ['отсчет', 'отсчёт', 'countdown, count', 'noun', 1500],
  ['отсчета', 'отсчёта', 'countdown, count', 'noun', 1500],
  ['подряд', 'подря́д', 'straight, row', 'adv', 580],
  ['настолько', 'насто́лько', 'so, much', 'adv', 440],
  ['столько', 'сто́лько', 'much, many', 'adv', 280],
  ['вдали', 'вдали́', 'far, distance', 'adv', 640],
  ['поспешно', 'поспе́шно', 'hastily, hurriedly', 'adv', 920],
  ['полностью', 'по́лностью', 'completely, fully', 'adv', 380],
  ['просить', 'проси́ть', 'ask, beg', 'verb', 240],
  ['прошу', 'прошу́', 'ask, please', 'verb', 240],
  ['просит', 'про́сит', 'asks', 'verb', 240],
  ['просят', 'про́сят', 'ask', 'verb', 240],
  ['просил', 'проси́л', 'asked', 'verb', 240],
  ['просила', 'проси́ла', 'asked', 'verb', 240],
  ['просили', 'проси́ли', 'asked', 'verb', 240],
  ['искать', 'иска́ть', 'search, look', 'verb', 260],
  ['ищу', 'ищу́', 'search, look', 'verb', 260],
  ['ищет', 'и́щет', 'searches, looks', 'verb', 260],
  ['ищут', 'и́щут', 'search, look', 'verb', 260],
  ['искал', 'иска́л', 'searched, looked', 'verb', 260],
  ['искала', 'иска́ла', 'searched, looked', 'verb', 260],
  ['искали', 'иска́ли', 'searched, looked', 'verb', 260],
  ['выглядеть', 'вы́глядеть', 'look, appear, seem', 'verb', 310],
  ['выглядит', 'вы́глядит', 'looks, appears', 'verb', 310],
  ['выглядят', 'вы́глядят', 'look, appear', 'verb', 310],
  ['выглядел', 'вы́глядел', 'looked, appeared', 'verb', 310],
  ['выглядела', 'вы́глядела', 'looked, appeared', 'verb', 310],
  ['выглядело', 'вы́глядело', 'looked, appeared', 'verb', 310],
  ['выглядели', 'вы́глядели', 'looked, appeared', 'verb', 310],
  ['вытащить', 'вы́тащить', 'pull, extract', 'verb', 520],
  ['вытащил', 'вы́тащил', 'pulled, extracted', 'verb', 520],
  ['вытащила', 'вы́тащила', 'pulled, extracted', 'verb', 520],
  ['вытащили', 'вы́тащили', 'pulled, extracted', 'verb', 520],
  ['выключить', 'вы́ключить', 'disable, shut', 'verb', 580],
  ['выключил', 'вы́ключил', 'disabled, shut', 'verb', 580],
  ['выключен', 'вы́ключен', 'off, disabled', 'verb', 580],
  ['выключена', 'вы́ключена', 'off, disabled', 'verb', 580],
  ['выключено', 'вы́ключено', 'off, disabled', 'verb', 580],
  ['выключены', 'вы́ключены', 'off, disabled', 'verb', 580],
  ['вздыхать', 'вздыха́ть', 'sigh', 'verb', 960],
  ['вздыхает', 'вздыха́ет', 'sighs', 'verb', 960],
  ['вздыхал', 'вздыха́л', 'sighed', 'verb', 960],
  ['вздыхала', 'вздыха́ла', 'sighed', 'verb', 960],
  ['пиджак', 'пиджа́к', 'jacket, coat', 'noun', 740],
  ['пиджака', 'пиджака́', 'jacket', 'noun', 740],
  ['пиджаке', 'пиджаке́', 'jacket', 'noun', 740],
  ['пиджаки', 'пиджаки́', 'jackets', 'noun', 740],
  ['пиджаках', 'пиджака́х', 'jackets', 'noun', 740],
  ['картофель', 'карто́фель', 'potato, potatoes', 'noun', 820],
  ['картофеля', 'карто́феля', 'potato, potatoes', 'noun', 820],
  ['поставить', 'поста́вить', 'put, place, set', 'verb', 230],
  ['поставил', 'поста́вил', 'put, placed, set', 'verb', 230],
  ['поставила', 'поста́вила', 'put, placed, set', 'verb', 230],
  ['поставили', 'поста́вили', 'put, placed, set', 'verb', 230],
];

const ES_CLOSED_FORMS: ClosedFormRow[] = [
  // Articles, contractions, prepositions & conjunctions
  ['a', 'a', 'to, at', 'prep', 3],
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
  ['por', 'por', 'for, by, through', 'prep', 15],
  ['para', 'para', 'for, to', 'prep', 16],
  ['con', 'con', 'with', 'prep', 14],
  ['sin', 'sin', 'without', 'prep', 42],
  ['sobre', 'sobre', 'on, about, over', 'prep', 38],
  ['entre', 'entre', 'between, among', 'prep', 58],
  ['desde', 'desde', 'from, since', 'prep', 52],
  ['hacia', 'hacia', 'toward, towards', 'prep', 72],
  ['hasta', 'hasta', 'until, to', 'prep', 44],
  ['bajo', 'bajo', 'under', 'prep', 95],
  ['contra', 'contra', 'against', 'prep', 88],
  ['durante', 'durante', 'during', 'prep', 92],
  ['según', 'según', 'according to', 'prep', 110],
  ['excepto', 'excepto', 'except', 'prep', 320],
  ['detrás', 'detrás', 'behind', 'adv', 130],
  ['delante', 'delante', 'in front, ahead', 'adv', 145],
  ['encima', 'encima', 'above, on top', 'adv', 160],
  ['debajo', 'debajo', 'under, below', 'adv', 165],
  ['dentro', 'dentro', 'inside, within', 'adv', 115],
  ['fuera', 'fuera', 'outside, out', 'adv', 115],
  ['cerca', 'cerca', 'near, close', 'adv', 120],
  ['lejos', 'lejos', 'far', 'adv', 150],
  ['pero', 'pero', 'but', 'conj', 17],
  ['sino', 'sino', 'but, rather', 'conj', 95],
  ['pues', 'pues', 'well, since', 'conj', 75],
  ['ni', 'ni', 'nor, neither', 'conj', 55],
  ['o', 'o', 'or', 'conj', 19],
  ['u', 'u', 'or', 'conj', 19],
  ['e', 'e', 'and', 'conj', 1],
  // Pronouns, possessives, demonstratives, quantifiers & adverbs
  ['se', 'se', 'oneself', 'pron', 10],
  ['me', 'me', 'me', 'pron', 12],
  ['te', 'te', 'you', 'pron', 14],
  ['lo', 'lo', 'it, him', 'pron', 11],
  ['le', 'le', 'him, her', 'pron', 15],
  ['les', 'les', 'them', 'pron', 18],
  ['nos', 'nos', 'us', 'pron', 20],
  ['os', 'os', 'you', 'pron', 35],
  ['mí', 'mí', 'me', 'pron', 25],
  ['ti', 'ti', 'you', 'pron', 30],
  ['conmigo', 'conmigo', 'with me', 'pron', 140],
  ['contigo', 'contigo', 'with you', 'pron', 160],
  ['consigo', 'consigo', 'with oneself', 'pron', 260],
  ['mi', 'mi', 'my', 'det', 22],
  ['mis', 'mis', 'my', 'det', 22],
  ['tu', 'tu', 'your', 'det', 24],
  ['tus', 'tus', 'your', 'det', 24],
  ['su', 'su', 'his, her, their', 'det', 16],
  ['sus', 'sus', 'his, her, their', 'det', 16],
  ['nuestro', 'nuestro', 'our', 'det', 56],
  ['nuestra', 'nuestra', 'our', 'det', 56],
  ['nuestros', 'nuestros', 'our', 'det', 56],
  ['nuestras', 'nuestras', 'our', 'det', 56],
  ['él', 'él', 'he', 'pron', 8],
  ['sí', 'sí', 'yes', 'part', 28],
  ['tan', 'tan', 'so, as', 'adv', 45],
  ['muy', 'muy', 'very', 'adv', 29],
  ['más', 'más', 'more, most', 'adv', 23],
  ['menos', 'menos', 'less', 'adv', 62],
  ['ya', 'ya', 'already, now', 'adv', 31],
  ['aún', 'aún', 'still, yet', 'adv', 98],
  ['aun', 'aún', 'even, still', 'adv', 98],
  ['jamás', 'jamás', 'never, ever', 'adv', 240],
  ['así', 'así', 'so, thus', 'adv', 48],
  ['ahí', 'ahí', 'there', 'adv', 86],
  ['allá', 'allá', 'there', 'adv', 110],
  ['acá', 'acá', 'here', 'adv', 140],
  ['apenas', 'apenas', 'barely, hardly', 'adv', 210],
  ['gran', 'gran', 'great, big, large', 'adj', 54],
  ['algún', 'algún', 'some, any', 'det', 74],
  ['alguna', 'alguna', 'some, any', 'det', 74],
  ['algunos', 'algunos', 'some', 'det', 74],
  ['algunas', 'algunas', 'some', 'det', 74],
  ['ningún', 'ningún', 'no, none, any', 'det', 110],
  ['ninguna', 'ninguna', 'no, none, any', 'det', 110],
  ['otro', 'otro', 'other, another', 'det', 32],
  ['otra', 'otra', 'other, another', 'det', 32],
  ['otros', 'otros', 'others, other', 'det', 32],
  ['otras', 'otras', 'others, other', 'det', 32],
  ['mismo', 'mismo', 'same, self', 'det', 46],
  ['misma', 'misma', 'same, self', 'det', 46],
  ['mismos', 'mismos', 'same', 'det', 46],
  ['mismas', 'mismas', 'same', 'det', 46],
  ['esto', 'esto', 'this', 'pron', 27],
  ['eso', 'eso', 'that', 'pron', 26],
  ['aquel', 'aquel', 'that', 'det', 120],
  ['aquella', 'aquella', 'that', 'det', 120],
  ['aquellos', 'aquellos', 'those', 'det', 120],
  ['aquellas', 'aquellas', 'those', 'det', 120],
  ['esta', 'esta', 'this', 'det', 19],
  ['este', 'este', 'this', 'det', 19],
  ['estos', 'estos', 'these', 'det', 19],
  ['estas', 'estas', 'these', 'det', 19],
  ['esa', 'esa', 'that', 'det', 21],
  ['ese', 'ese', 'that', 'det', 21],
  ['esos', 'esos', 'those', 'det', 21],
  ['esas', 'esas', 'those', 'det', 21],
  ['toda', 'toda', 'all, whole', 'det', 25],
  ['todas', 'todas', 'all', 'det', 25],
  ['todos', 'todos', 'all, everyone', 'det', 25],
  ['ambos', 'ambos', 'both', 'det', 220],
  ['ambas', 'ambas', 'both', 'det', 220],
  ['tal', 'tal', 'such', 'det', 110],
  ['tales', 'tales', 'such', 'det', 110],
  ['quién', 'quién', 'who', 'pron', 60],
  ['quiénes', 'quiénes', 'who', 'pron', 60],
  ['quienes', 'quienes', 'who', 'pron', 60],
  ['cuál', 'cuál', 'which, what', 'pron', 85],
  ['cuáles', 'cuáles', 'which', 'pron', 85],
  ['cual', 'cual', 'which', 'pron', 85],
  ['cuales', 'cuales', 'which', 'pron', 85],
  ['cuándo', 'cuándo', 'when', 'adv', 50],
  ['dónde', 'dónde', 'where', 'adv', 52],
  ['cuánto', 'cuánto', 'much', 'adv', 110],
  ['cuánta', 'cuánta', 'much', 'adv', 110],
  ['cuántos', 'cuántos', 'many', 'adv', 110],
  ['cuántas', 'cuántas', 'many', 'adv', 110],
  ['cualquier', 'cualquier', 'any', 'det', 135],
  ['cualquiera', 'cualquiera', 'anyone, any', 'pron', 165],
  ['siquiera', 'siquiera', 'even', 'adv', 240],
  ['repente', 'repente', 'suddenly, sudden', 'adv', 180],
  // Core verb forms (ser, estar, haber, irregular participles & conditionals/futures)
  ['estar', 'estar', 'be', 'verb', 9],
  ['haber', 'haber', 'have', 'verb', 13],
  ['es', 'es', 'is', 'verb', 7],
  ['son', 'son', 'are', 'verb', 7],
  ['soy', 'soy', 'am', 'verb', 7],
  ['era', 'era', 'was', 'verb', 7],
  ['eran', 'eran', 'were', 'verb', 7],
  ['fue', 'fue', 'was, went', 'verb', 7],
  ['fueron', 'fueron', 'were, went', 'verb', 7],
  ['será', 'será', 'will be', 'verb', 7],
  ['serán', 'serán', 'will be', 'verb', 7],
  ['sería', 'sería', 'would be', 'verb', 7],
  ['serían', 'serían', 'would be', 'verb', 7],
  ['está', 'está', 'is', 'verb', 9],
  ['están', 'están', 'are', 'verb', 9],
  ['estoy', 'estoy', 'am', 'verb', 9],
  ['estaba', 'estaba', 'was', 'verb', 9],
  ['estaban', 'estaban', 'were', 'verb', 9],
  ['estuvo', 'estuvo', 'was', 'verb', 9],
  ['estaría', 'estaría', 'would be', 'verb', 9],
  ['ha', 'ha', 'has', 'verb', 13],
  ['han', 'han', 'have', 'verb', 13],
  ['he', 'he', 'have', 'verb', 13],
  ['hemos', 'hemos', 'have', 'verb', 13],
  ['había', 'había', 'had', 'verb', 13],
  ['habían', 'habían', 'had', 'verb', 13],
  ['habría', 'habría', 'would have', 'verb', 13],
  ['hubo', 'hubo', 'was, had', 'verb', 13],
  ['hay', 'hay', 'there is', 'verb', 13],
  ['podría', 'podría', 'could, might', 'verb', 35],
  ['podrías', 'podrías', 'could, might', 'verb', 35],
  ['podríamos', 'podríamos', 'could, might', 'verb', 35],
  ['podrían', 'podrían', 'could, might', 'verb', 35],
  ['podré', 'podré', 'can, will', 'verb', 35],
  ['podrá', 'podrá', 'can, will', 'verb', 35],
  ['debería', 'debería', 'should, ought', 'verb', 65],
  ['deberías', 'deberías', 'should, ought', 'verb', 65],
  ['deberían', 'deberían', 'should, ought', 'verb', 65],
  ['tendría', 'tendría', 'would have', 'verb', 18],
  ['tendrá', 'tendrá', 'will have', 'verb', 18],
  ['haría', 'haría', 'would do, would make', 'verb', 28],
  ['hará', 'hará', 'will do, will make', 'verb', 28],
  ['diría', 'diría', 'would say', 'verb', 34],
  ['querría', 'querría', 'would want', 'verb', 40],
  ['sabría', 'sabría', 'would know', 'verb', 42],
  ['vendría', 'vendría', 'would come', 'verb', 52],
  ['pondría', 'pondría', 'would put', 'verb', 58],
  ['saldría', 'saldría', 'would leave', 'verb', 68],
  ['valdría', 'valdría', 'worth', 'verb', 240],
  ['iría', 'iría', 'go', 'verb', 24],
  ['bajar', 'bajar', 'go down, lower, descend', 'verb', 260],
  ['sacar', 'sacar', 'take, pull', 'verb', 220],
  ['gustar', 'gustar', 'like', 'verb', 190],
  ['tirar', 'tirar', 'drop, throw, pull', 'verb', 320],
  ['acabar', 'acabar', 'end, finish', 'verb', 280],
  ['desear', 'desear', 'wish, want', 'verb', 340],
  ['regresar', 'regresar', 'return', 'verb', 310],
  ['pedir', 'pedir', 'ask, request', 'verb', 210],
  ['sorprender', 'sorprender', 'surprise', 'verb', 420],
  ['arrodillar', 'arrodillar', 'kneel', 'verb', 1200],
  ['recostar', 'recostar', 'lie, lean', 'verb', 1400],
  ['trotar', 'trotar', 'trot', 'verb', 1800],
  ['desplomar', 'desplomar', 'tumble, collapse', 'verb', 1700],
  ['etiquetar', 'etiquetar', 'label', 'verb', 1900],
  ['hecha', 'hecha', 'made, done', 'verb', 28],
  ['hechos', 'hechos', 'made, done, facts', 'verb', 28],
  ['hechas', 'hechas', 'made, done', 'verb', 28],
  ['dicha', 'dicha', 'said', 'verb', 34],
  ['dichos', 'dichos', 'said', 'verb', 34],
  ['vista', 'vista', 'seen, sight', 'verb', 36],
  ['vistos', 'vistos', 'seen', 'verb', 36],
  ['puesta', 'puesta', 'put, set', 'verb', 58],
  ['puestos', 'puestos', 'put, set', 'verb', 58],
  ['abierta', 'abierta', 'open, opened', 'verb', 140],
  ['abiertos', 'abiertos', 'open, opened', 'verb', 140],
  ['escrita', 'escrita', 'written', 'verb', 170],
  ['escritos', 'escritos', 'written', 'verb', 170],
  ['vuelta', 'vuelta', 'returned, turn', 'verb', 110],
  ['muerta', 'muerta', 'dead', 'adj', 150],
  ['muertos', 'muertos', 'dead', 'adj', 150],
  ['rota', 'rota', 'broken', 'adj', 280],
  ['rotos', 'rotos', 'broken', 'adj', 280],
  ['cubierta', 'cubierta', 'covered', 'verb', 260],
  // Interjections & common missing nouns/adjectives
  ['oh', 'oh', 'oh', 'intj', 120],
  ['ay', 'ay', 'oh, alas', 'intj', 240],
  ['ah', 'ah', 'ah', 'intj', 180],
  ['eh', 'eh', 'eh', 'intj', 260],
  ['adiós', 'adiós', 'goodbye', 'intj', 240],
  ['hola', 'hola', 'hello', 'intj', 140],
  ['manera', 'manera', 'way, manner', 'noun', 165],
  ['maneras', 'maneras', 'ways, manners', 'noun', 165],
  ['pozo', 'pozo', 'well', 'noun', 1250],
  ['frasco', 'frasco', 'jar, bottle', 'noun', 1650],
  ['milla', 'milla', 'mile', 'noun', 1150],
  ['millas', 'millas', 'miles', 'noun', 1150],
  ['pulgada', 'pulgada', 'inch', 'noun', 1450],
  ['pulgadas', 'pulgadas', 'inches', 'noun', 1450],
  ['somnoliento', 'somnoliento', 'sleepy', 'adj', 2200],
  ['somnolienta', 'somnolienta', 'sleepy', 'adj', 2200],
  ['caluroso', 'caluroso', 'hot, warm', 'adj', 1500],
  ['calurosa', 'calurosa', 'hot, warm', 'adj', 1500],
  ['rosado', 'rosado', 'pink', 'adj', 1450],
  ['rosados', 'rosados', 'pink', 'adj', 1450],
  ['oído', 'oído', 'ear, heard', 'noun', 480],
  ['oídos', 'oídos', 'ears', 'noun', 480],
  ['instante', 'instante', 'moment, instant', 'noun', 460],
  ['mitad', 'mitad', 'half, middle', 'noun', 390],
  ['abanico', 'abanico', 'fan', 'noun', 1600],
  ['estantería', 'estantería', 'shelf, shelves', 'noun', 1500],
  ['estanterías', 'estanterías', 'shelves', 'noun', 1500],
  ['clavija', 'clavija', 'peg', 'noun', 2100],
  ['clavijas', 'clavijas', 'pegs', 'noun', 2100],
  ['usted', 'usted', 'you', 'pron', 45],
  ['ustedes', 'ustedes', 'you', 'pron', 48],
  ['acercar', 'acercar', 'approach, bring', 'verb', 340],
  ['acercarse', 'acercarse', 'approach, come', 'verb', 340],
  ['demasiado', 'demasiado', 'too, excessive', 'adv', 420],
  ['demasiada', 'demasiada', 'too, excessive', 'adv', 420],
  ['demasiados', 'demasiados', 'too, excessive', 'adv', 420],
  ['demasiadas', 'demasiadas', 'too, excessive', 'adv', 420],
  ['tratar', 'tratar', 'try, treat', 'verb', 800],
  ['trató', 'trató', 'tried, treated', 'verb', 800],
  ['trataba', 'trataba', 'tried, treated', 'verb', 800],
  ['tratando', 'tratando', 'trying, treating', 'verb', 800],
  ['tratado', 'tratado', 'tried, treated', 'verb', 800],
];

/** Russian full adjective oblique endings -> candidate nominative masculine endings */
const RU_ADJ_SUFFIX_RULES: [string, string[]][] = [
  ['ого', ['ый', 'ой', 'ий']],
  ['его', ['ий', 'ый', 'ой']],
  ['ому', ['ый', 'ой', 'ий']],
  ['ему', ['ий', 'ый', 'ой']],
  ['ыми', ['ый', 'ой', 'ий']],
  ['ими', ['ий', 'ый', 'ой']],
  ['ым', ['ый', 'ой', 'ий']],
  ['им', ['ий', 'ый', 'ой']],
  ['ом', ['ый', 'ой']],
  ['ем', ['ий', 'ый', 'ой']],
  ['ой', ['ый', 'ой', 'ий']],
  ['ей', ['ий', 'ый', 'ой']],
  ['ую', ['ый', 'ой', 'ий']],
  ['юю', ['ий']],
  ['ые', ['ый', 'ой']],
  ['ие', ['ий', 'ый', 'ой']],
  ['ых', ['ый', 'ой']],
  ['их', ['ий', 'ый', 'ой']],
  ['ая', ['ый', 'ой', 'ий']],
  ['яя', ['ий']],
  ['ое', ['ый', 'ой']],
  ['ее', ['ий', 'ый', 'ой']],
];

/** Short-form adjectives, derived -о/-е adverbs & superlatives (checked after noun/adj oblique rules) */
const RU_SHORT_ADJ_RULES: [string, string[]][] = [
  ['ейший', ['ый', 'ий', 'ой']],
  ['айший', ['ий', 'ый', 'ой']],
  ['ейшего', ['ый', 'ий', 'ой']],
  ['ейших', ['ый', 'ий', 'ой']],
  ['ейшие', ['ый', 'ий', 'ой']],
  ['ейшая', ['ый', 'ий', 'ой']],
  ['ейшее', ['ый', 'ий', 'ой']],
  ['ен', ['ный', 'ной', 'ний']],
  ['на', ['ный', 'ной', 'ний']],
  ['но', ['ный', 'ной', 'ний']],
  ['ны', ['ный', 'ной', 'ний']],
  ['а', ['ый', 'ой', 'ий']],
  ['о', ['ый', 'ой', 'ий']],
  ['ы', ['ый', 'ой']],
  ['и', ['ий', 'ый', 'ой']],
  ['е', ['ий']],
];

/** Russian noun oblique endings -> candidate nominative endings */
const RU_NOUN_SUFFIX_RULES: [string, string[]][] = [
  ['иями', ['ие', 'ия']],
  ['иях', ['ие', 'ия']],
  ['иям', ['ие', 'ия']],
  ['ием', ['ие']],
  ['ами', ['а', '', 'ь', 'о']],
  ['ями', ['я', 'ь', 'й', 'е']],
  ['ах', ['а', '', 'ь', 'о']],
  ['ях', ['я', 'ь', 'й', 'е']],
  ['ам', ['а', '', 'ь', 'о']],
  ['ям', ['я', 'ь', 'й', 'е']],
  ['ов', ['', 'о']],
  ['ев', ['й', 'ь', 'е', '']],
  ['ей', ['ь', 'я', '', 'е']],
  ['ом', ['', 'о']],
  ['ем', ['ь', 'й', 'е', '']],
  ['ой', ['а', '']],
  ['ою', ['а']],
  ['ую', ['а']],
  ['юю', ['я']],
  ['ии', ['ия', 'ие', 'ий']],
  ['ию', ['ия', 'ие']],
  ['ий', ['ие', 'ия']],
  ['ия', ['ие', 'ия']],
  ['ок', ['ка']],
  ['ек', ['ка']],
  ['е', ['', 'а', 'о', 'е', 'я']],
  ['у', ['', 'а', 'о']],
  ['ю', ['я', 'ь', 'й', 'е']],
  ['а', ['', 'о', 'а']],
  ['я', ['ь', 'й', 'е', 'я']],
  ['ы', ['а', '']],
  ['и', ['я', 'ь', '', 'а']],
];

interface ReverseIndex {
  lang: LanguageId;
  dictLength: number;
  dictRef: VocabEntry[];
  exact: Map<string, ReverseEntryRef>;
  folded: Map<string, ReverseEntryRef>;
  exactAlts: Map<string, ReverseEntryRef[]>;
  foldedAlts: Map<string, ReverseEntryRef[]>;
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

function addCandidate(
  primary: Map<string, ReverseEntryRef>,
  alts: Map<string, ReverseEntryRef[]>,
  key: string,
  ref: ReverseEntryRef
): void {
  const prev = primary.get(key);
  if (!prev) {
    primary.set(key, ref);
    return;
  }
  if (prev.lemma === ref.lemma) {
    if (ref.entry.rank < prev.entry.rank) {
      primary.set(key, ref);
    }
    return;
  }

  // Track up to 3 distinct homograph lemmas (e.g. Russian душ "shower" vs душа "soul", Spanish vino "wine" vs venir "came")
  let list = alts.get(key);
  if (!list) {
    list = [prev];
    alts.set(key, list);
  }
  const existingIdx = list.findIndex((r) => r.lemma === ref.lemma);
  if (existingIdx >= 0) {
    if (ref.entry.rank < list[existingIdx].entry.rank) {
      list[existingIdx] = ref;
    }
  } else if (list.length < 3) {
    list.push(ref);
  } else {
    let worstIdx = 0;
    for (let i = 1; i < list.length; i++) {
      if (list[i].entry.rank > list[worstIdx].entry.rank) worstIdx = i;
    }
    if (ref.entry.rank < list[worstIdx].entry.rank) {
      list[worstIdx] = ref;
    }
  }
  list.sort((a, b) => a.entry.rank - b.entry.rank);
  primary.set(key, list[0]);
}

function registerReverse(
  exact: Map<string, ReverseEntryRef>,
  folded: Map<string, ReverseEntryRef>,
  exactAlts: Map<string, ReverseEntryRef[]>,
  foldedAlts: Map<string, ReverseEntryRef[]>,
  lang: LanguageId,
  stressedForm: string,
  entry: VocabEntry,
  inflected: boolean
): void {
  if (!stressedForm) return;
  const exKey = normalizeExact(stressedForm);
  if (!exKey) return;
  const ref: ReverseEntryRef = { entry, stressedSurface: stressedForm, lemma: entry.target, inflected };
  addCandidate(exact, exactAlts, exKey, ref);

  const fKey = normalizeFolded(lang, stressedForm);
  if (!fKey) return;
  addCandidate(folded, foldedAlts, fKey, ref);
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
  const exactAlts = new Map<string, ReverseEntryRef[]>();
  const foldedAlts = new Map<string, ReverseEntryRef[]>();

  // 1. Register every lemma and every inflected cell from ACTIVE_DICT (lowest rank wins ties, homographs tracked)
  for (const entry of ACTIVE_DICT) {
    registerReverse(exact, folded, exactAlts, foldedAlts, lang, entry.targetStress, entry, false);

    if (entry.verb) {
      if (entry.verb.kind === 'ru') {
        const v = entry.verb;
        for (const form of [
          v.pastM, v.pastF, v.pastN, v.pastPl,
          v.sg1, v.sg2, v.sg3, v.pl1, v.pl2, v.pl3, v.impSg,
        ]) {
          if (form) registerReverse(exact, folded, exactAlts, foldedAlts, lang, form, entry, true);
        }
      } else {
        const v = entry.verb;
        for (const form of [
          v.pretSg1, v.pretSg2, v.pretSg3, v.pretPl1, v.pretPl2, v.pretPl3,
          v.presSg1, v.presSg2, v.presSg3, v.presPl1, v.presPl2, v.presPl3,
          v.impSg, v.gerund, v.pp, v.impfSg3,
        ]) {
          if (form) registerReverse(exact, folded, exactAlts, foldedAlts, lang, form, entry, true);
        }
      }
    }

    if (entry.noun) {
      const n = entry.noun;
      for (const form of [
        n.plNom, n.sgGen, n.sgDat, n.sgAcc, n.sgInst, n.sgPrep,
        n.plGen, n.plDat, n.plInst, n.plPrep,
      ]) {
        if (form) registerReverse(exact, folded, exactAlts, foldedAlts, lang, form, entry, true);
      }
    }

    if (entry.adj) {
      const a = entry.adj;
      for (const form of [
        a.fNom, a.nNom, a.plNom, a.fPl, a.shortM, a.shortF, a.shortN, a.shortPl, a.comp,
      ]) {
        if (form) registerReverse(exact, folded, exactAlts, foldedAlts, lang, form, entry, true);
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
    const ref: ReverseEntryRef = { entry: syn, stressedSurface: stressed, lemma: syn.target, inflected: true };
    const exKey = normalizeExact(surface);
    addCandidate(exact, exactAlts, exKey, ref);
    const fKey = normalizeFolded(lang, surface);
    addCandidate(folded, foldedAlts, fKey, ref);
  }

  cachedIndex = {
    lang,
    dictLength: ACTIVE_DICT.length,
    dictRef: ACTIVE_DICT,
    exact,
    folded,
    exactAlts,
    foldedAlts,
  };
  return cachedIndex;
}

const RU_VOWELS = new Set(['а', 'е', 'ё', 'и', 'о', 'у', 'ы', 'э', 'ю', 'я']);

const RU_INDEFINITE_BASES: Record<string, [string, PartOfSpeech, number]> = {
  кто: ['someone, somebody', 'pron', 180],
  кого: ['someone, somebody', 'pron', 180],
  кому: ['someone, somebody', 'pron', 180],
  кем: ['someone, somebody', 'pron', 180],
  ком: ['someone, somebody', 'pron', 180],
  что: ['something, anything', 'pron', 140],
  чего: ['something, anything', 'pron', 140],
  чему: ['something, anything', 'pron', 140],
  чем: ['something, anything', 'pron', 140],
  где: ['somewhere, anywhere', 'adv', 260],
  куда: ['somewhere, anywhere', 'adv', 320],
  откуда: ['from somewhere', 'adv', 450],
  когда: ['once, ever, sometime', 'adv', 280],
  как: ['somehow', 'adv', 280],
  почему: ['for some reason', 'adv', 350],
  зачем: ['for some reason', 'adv', 450],
  сколько: ['some', 'adv', 450],
  чей: ["someone's", 'det', 500],
  чья: ["someone's", 'det', 500],
  чье: ["someone's", 'det', 500],
  чьи: ["someone's", 'det', 500],
  чьего: ["someone's", 'det', 500],
  чьей: ["someone's", 'det', 500],
  чьих: ["someone's", 'det', 500],
  чьему: ["someone's", 'det', 500],
  чьим: ["someone's", 'det', 500],
  чью: ["someone's", 'det', 500],
  чьем: ["someone's", 'det', 500],
  чьими: ["someone's", 'det', 500],
};

const RU_COMPOUND_PREFIXES = new Set([
  'экс', 'мини', 'супер', 'анти', 'полу', 'псевдо', 'мега', 'гипер',
  'ультра', 'микро', 'макро', 'авто', 'теле', 'видео', 'аудио', 'радио',
  'кино', 'фото', 'био', 'эко', 'кибер', 'само', 'много', 'мало', 'пол',
  'темно', 'светло', 'ярко', 'бледно', 'серо', 'сине', 'красно', 'бело', 'черно',
  'трех', 'двух', 'четырех',
]);

function lookupRuIndefiniteOrCompound(
  index: ReverseIndex,
  fKey: string,
  word: string
): ReverseEntryRef | null {
  if (!fKey.includes('-')) return null;

  // 1. Indefinite suffixes: -то, -нибудь, -либо (кто-то, какая-то, кого-нибудь, куда-то...)
  for (const suf of ['-то', '-нибудь', '-либо']) {
    if (fKey.endsWith(suf) && fKey.length > suf.length + 1) {
      const base = fKey.slice(0, -suf.length);
      const baseHit = index.exact.get(base) || index.folded.get(base);
      const stressedBase = baseHit ? baseHit.stressedSurface : base;
      const stressedFull = `${stressedBase}${suf}`;
      const mapped = RU_INDEFINITE_BASES[base];
      if (mapped) {
        const [gloss, pos, rank] = mapped;
        const syn = makeSyntheticVocab(stressedFull, gloss, pos, rank, 'ru');
        return { entry: syn, stressedSurface: stressedFull, lemma: syn.target, inflected: true };
      }
      if (base.startsWith('как') && base.length >= 5) {
        const syn = makeSyntheticVocab(stressedFull, 'some, any, certain', 'det', 220, 'ru');
        return { entry: syn, stressedSurface: stressedFull, lemma: syn.target, inflected: true };
      }
      if (suf === '-то' && baseHit) {
        return { entry: baseHit.entry, stressedSurface: stressedFull, lemma: baseHit.lemma, inflected: true };
      }
    }
  }

  // 2. Indefinite prefix кое-
  if (fKey.startsWith('кое-') && fKey.length > 5) {
    const rest = fKey.slice(4);
    const mapped = RU_INDEFINITE_BASES[rest];
    if (mapped) {
      const [gloss, pos, rank] = mapped;
      const syn = makeSyntheticVocab(word, gloss, pos, rank + 40, 'ru');
      return { entry: syn, stressedSurface: word, lemma: syn.target, inflected: true };
    }
    if (rest.startsWith('как') && rest.length >= 5) {
      const syn = makeSyntheticVocab(word, 'some, a few', 'det', 320, 'ru');
      return { entry: syn, stressedSurface: word, lemma: syn.target, inflected: true };
    }
  }

  // 3. Adverbial по- + -ски / -ому / -ему (по-английски, по-русски, по-настоящему, по-другому)
  if (fKey.startsWith('по-') && fKey.length > 6) {
    const rest = fKey.slice(3);
    const origRest = word.slice(3);
    if (rest.endsWith('ски')) {
      const hit = index.exact.get(rest + 'й') || index.folded.get(rest + 'й');
      if (hit) {
        const stressed = word.slice(0, 3) + transferStemStress(origRest, hit.entry.targetStress, true);
        return { entry: hit.entry, stressedSurface: stressed, lemma: hit.lemma, inflected: true };
      }
    }
    for (const [suf, reps] of [
      ['ому', ['ый', 'ой', 'ий']],
      ['ему', ['ий', 'ый', 'ой']],
    ] as [string, string[]][]) {
      if (rest.endsWith(suf) && rest.length - suf.length >= 2) {
        const stem = rest.slice(0, -suf.length);
        for (const rep of reps) {
          const hit = index.exact.get(stem + rep) || index.folded.get(stem + rep);
          if (hit) {
            const stressed = word.slice(0, 3) + transferStemStress(origRest, hit.entry.targetStress, true);
            return { entry: hit.entry, stressedSurface: stressed, lemma: hit.lemma, inflected: true };
          }
        }
      }
    }
  }

  // 4. Emphatic -таки / -ка (всё-таки, дай-ка, ну-ка)
  for (const suf of ['-таки', '-ка']) {
    if (fKey.endsWith(suf) && fKey.length > suf.length + 1) {
      const base = fKey.slice(0, -suf.length);
      const hit = index.exact.get(base) || index.folded.get(base);
      if (hit) {
        return { entry: hit.entry, stressedSurface: `${hit.stressedSurface}${suf}`, lemma: hit.lemma, inflected: true };
      }
    }
  }

  // 5. Productive compound hyphenated words where prefix and right stem both resolve
  const dashIdx = fKey.indexOf('-');
  if (dashIdx >= 2 && dashIdx < fKey.length - 3) {
    const left = fKey.slice(0, dashIdx);
    const right = fKey.slice(dashIdx + 1);
    if (!right.includes('-')) {
      const rightHit = lookupReverseSimple(index, right, word.slice(dashIdx + 1));
      if (rightHit) {
        const leftHit = RU_COMPOUND_PREFIXES.has(left) ? null : (index.exact.get(left) || index.folded.get(left));
        if (RU_COMPOUND_PREFIXES.has(left) || leftHit) {
          const stressedRight =
            normalizeFolded('ru', rightHit.stressedSurface) === right
              ? rightHit.stressedSurface.toLowerCase()
              : word.slice(dashIdx + 1);
          return {
            entry: rightHit.entry,
            stressedSurface: `${word.slice(0, dashIdx + 1)}${stressedRight}`,
            lemma: rightHit.lemma,
            inflected: true,
          };
        }
      }
    }
  }

  return null;
}

/**
 * Transfer a stem stress mark (U+0301) or ё from a known Russian lemma onto an inflected
 * surface form when the stressed vowel sits inside their shared prefix.
 */
function transferStemStress(word: string, lemmaStress: string, isDerivation = false): string {
  if (!word || !lemmaStress || word.includes('\u0301') || /[ёЁ]/.test(word)) return word;
  const plainLemma = stripCombiningStress(lemmaStress).toLowerCase();
  const wLower = foldYo(stripCombiningStress(word).toLowerCase());
  const lLower = foldYo(plainLemma);
  let shared = 0;
  const lim = Math.min(wLower.length, lLower.length);
  while (shared < lim && wLower[shared] === lLower[shared]) shared++;
  if (shared < 3) return word;

  // Restore ё when an inflection shares the ё-bearing stem (e.g. зеленую <- зелёный, черную <- чёрный)
  if (!isDerivation) {
    const yoIdx = plainLemma.indexOf('ё');
    if (yoIdx >= 0 && yoIdx < shared && (word[yoIdx] === 'е' || word[yoIdx] === 'Е')) {
      const rep = word[yoIdx] === 'Е' ? 'Ё' : 'ё';
      return word.slice(0, yoIdx) + rep + word.slice(yoIdx + 1);
    }
  }

  const acuteIdx = lemmaStress.indexOf('\u0301');
  if (acuteIdx <= 0) return word;
  const stressCharIdx = stripCombiningStress(lemmaStress.slice(0, acuteIdx)).length - 1;
  if (stressCharIdx < 0 || stressCharIdx >= word.length) return word;
  if (stressCharIdx < shared && RU_VOWELS.has(word[stressCharIdx].toLowerCase())) {
    return word.slice(0, stressCharIdx + 1) + '\u0301' + word.slice(stressCharIdx + 1);
  }
  return word;
}

/** Generate Russian consonant-mutation candidates when reversing passive/present verb stems. */
function ruUnmutateStem(stem: string): string[] {
  const out = [stem];
  const last = stem.slice(-1);
  const last2 = stem.slice(-2);
  if (last2 === 'бл' || last2 === 'пл' || last2 === 'вл' || last2 === 'мл' || last2 === 'фл') {
    out.push(stem.slice(0, -1));
  } else if (last === 'ж') {
    out.push(stem.slice(0, -1) + 'д', stem.slice(0, -1) + 'з', stem.slice(0, -1) + 'г');
  } else if (last === 'ч') {
    out.push(stem.slice(0, -1) + 'т', stem.slice(0, -1) + 'к');
  } else if (last === 'ш') {
    out.push(stem.slice(0, -1) + 'с', stem.slice(0, -1) + 'х');
  } else if (last === 'щ') {
    out.push(stem.slice(0, -1) + 'т', stem.slice(0, -1) + 'ст', stem.slice(0, -1) + 'ск');
  } else if (last2 === 'жд') {
    out.push(stem.slice(0, -2) + 'д');
  }
  return out;
}

/** Pick the lowest-rank matching verb across all candidate stems & endings (prevents #580 стоить beating #100 стоять). */
function findVerbInfinitive(
  index: ReverseIndex,
  stem: string,
  endings: readonly string[],
  word: string,
  tryUnmutate = false
): ReverseEntryRef | null {
  const stems = tryUnmutate ? ruUnmutateStem(stem) : [stem];
  let best: ReverseEntryRef | null = null;
  for (const s of stems) {
    if (s.length < 2) continue;
    for (const end of endings) {
      const cand = s + end;
      const hit = index.exact.get(cand) || index.folded.get(cand);
      if (hit && hit.entry.pos === 'verb') {
        if (!best || hit.entry.rank < best.entry.rank) {
          best = {
            entry: hit.entry,
            stressedSurface: transferStemStress(word, hit.entry.targetStress),
            lemma: hit.lemma,
            inflected: true,
          };
        }
      }
    }
  }
  return best;
}

/** Map secondary Russian imperfective stems (-ыва-/-ива-/-а-) to their perfective partner in ru.json. */
function findRuImperfectivePartner(
  index: ReverseIndex,
  stem: string,
  word: string,
  isRefl: boolean
): ReverseEntryRef | null {
  const tEnd = isRefl ? ['ться', 'ть'] : ['ть', 'ться'];
  if ((stem.endsWith('ыва') || stem.endsWith('ива')) && stem.length >= 6) {
    const base = stem.slice(0, -3);
    const ends = isRefl
      ? ['аться', 'иться', 'еться', 'нуться', 'ться', 'ать', 'ить', 'еть', 'нуть', 'ть']
      : ['ать', 'ить', 'еть', 'нуть', 'ть', 'аться', 'иться'];
    const hit =
      findVerbInfinitive(index, base, ends, word, true) ||
      findVerbInfinitive(index, stem.slice(0, -2), tEnd, word, false);
    if (hit) return hit;
    // Productive Russian о <-> а alternation in secondary imperfectives (зарабатывать -> заработать, спрашивать -> спросить)
    const lastA = base.lastIndexOf('а');
    if (lastA >= 1) {
      const oBase = base.slice(0, lastA) + 'о' + base.slice(lastA + 1);
      const oHit = findVerbInfinitive(index, oBase, ends, word, true);
      if (oHit) return oHit;
    }
  }
  if (stem.endsWith('ва') && stem.length >= 5) {
    const hit = findVerbInfinitive(index, stem.slice(0, -2), tEnd, word, false);
    if (hit) return hit;
  }
  if ((stem.endsWith('а') || stem.endsWith('я')) && stem.length >= 4) {
    const base = stem.slice(0, -1);
    const hit = findVerbInfinitive(index, base, isRefl ? ['иться', 'ить'] : ['ить', 'иться'], word, true);
    if (hit) return hit;
  }
  return null;
}

function lookupRuVerbBase(index: ReverseIndex, key: string, word: string): ReverseEntryRef | null {
  const direct = index.exact.get(key) || index.folded.get(key);
  if (direct && direct.entry.pos === 'verb') {
    return { entry: direct.entry, stressedSurface: transferStemStress(word, direct.entry.targetStress), lemma: direct.lemma, inflected: true };
  }

  let core = key;
  let isRefl = false;
  if ((core.endsWith('ся') || core.endsWith('сь')) && core.length >= 5) {
    core = core.slice(0, -2);
    isRefl = true;
    const innerExact = index.exact.get(core) || index.folded.get(core);
    if (innerExact && innerExact.entry.pos === 'verb') {
      return { entry: innerExact.entry, stressedSurface: transferStemStress(word, innerExact.entry.targetStress), lemma: innerExact.lemma, inflected: true };
    }
  }

  const infT = isRefl ? ['ться', 'ть'] : ['ть', 'ться'];

  // 1. Past tense (-л/-ла/-ло/-ли) + consonant-stem pasts (-ти / -чь / -нуть) + imperfective partner stems
  for (const suf of ['ли', 'ла', 'ло', 'л']) {
    if (core.endsWith(suf) && core.length - suf.length >= 3) {
      const stem = core.slice(0, -suf.length);
      const hit = findVerbInfinitive(index, stem, infT, word);
      if (hit) return hit;
      const impHit = findRuImperfectivePartner(index, stem, word, isRefl);
      if (impHit) return impHit;
      if (suf !== 'л' && !RU_VOWELS.has(stem.slice(-1))) {
        const consHit = findVerbInfinitive(index, stem, ['ти', 'тись', 'нуть', 'нуться'], word);
        if (consHit) return consHit;
        if (stem.endsWith('г') || stem.endsWith('к')) {
          const chHit = findVerbInfinitive(index, stem.slice(0, -1), ['чь', 'чься'], word);
          if (chHit) return chHit;
        }
      }
    }
  }

  // 2. Present / future tense endings (including -овать -> -ует, imperfective -ыва-/-ива-, and plural imperatives)
  const presRules: [string, string[], boolean][] = [
    ['аете', ['ать', 'аться'], false],
    ['аешь', ['ать', 'аться'], false],
    ['ает', ['ать', 'аться'], false],
    ['аем', ['ать', 'аться'], false],
    ['ают', ['ать', 'аться'], false],
    ['аю', ['ать', 'аться'], false],
    ['яете', ['ять', 'яться'], false],
    ['яешь', ['ять', 'яться'], false],
    ['яет', ['ять', 'яться'], false],
    ['яем', ['ять', 'яться'], false],
    ['яют', ['ять', 'яться'], false],
    ['яю', ['ять', 'яться'], false],
    ['еете', ['еть', 'еться'], false],
    ['еешь', ['еть', 'еться'], false],
    ['еет', ['еть', 'еться'], false],
    ['еем', ['еть', 'еться'], false],
    ['еют', ['еть', 'еться'], false],
    ['ею', ['еть', 'еться'], false],
    ['уете', ['овать', 'оваться', 'уть'], false],
    ['уешь', ['овать', 'оваться', 'уть'], false],
    ['ует', ['овать', 'оваться', 'уть'], false],
    ['уем', ['овать', 'оваться', 'уть'], false],
    ['уют', ['овать', 'оваться', 'уть'], false],
    ['ую', ['овать', 'оваться', 'уть'], false],
    ['юете', ['евать', 'еваться'], false],
    ['юешь', ['евать', 'еваться'], false],
    ['юет', ['евать', 'еваться'], false],
    ['юем', ['евать', 'еваться'], false],
    ['юют', ['евать', 'еваться'], false],
    ['юю', ['евать', 'еваться'], false],
    ['йте', ['ть', 'ться'], false],
    ['ите', ['ить', 'иться', 'еть', 'ать', 'ти'], false],
    ['ишь', ['ить', 'иться', 'еть', 'ать'], false],
    ['ит', ['ить', 'иться', 'еть', 'ать'], false],
    ['им', ['ить', 'иться', 'еть', 'ать'], false],
    ['ят', ['ить', 'иться', 'еть'], false],
    ['ат', ['ить', 'иться', 'еть', 'ать'], false],
    ['ете', ['ть', 'ать', 'еть', 'ить', 'нуть', 'ти'], true],
    ['ешь', ['ть', 'ать', 'еть', 'ить', 'нуть', 'ти'], true],
    ['ет', ['ть', 'ать', 'еть', 'ить', 'нуть', 'ти'], true],
    ['ем', ['ть', 'ать', 'еть', 'ить', 'нуть', 'ти'], true],
    ['ут', ['ть', 'ать', 'нуть', 'ти', 'чь'], true],
    ['ют', ['ть', 'ять', 'ить', 'еть'], true],
    ['ю', ['ить', 'иться', 'еть', 'ать', 'ять'], true],
    ['у', ['ить', 'иться', 'ать', 'нуть', 'ти'], true],
  ];

  for (const [suf, reps, unmut] of presRules) {
    if (core.endsWith(suf) && core.length - suf.length >= 3) {
      const stem = core.slice(0, -suf.length);
      const hit = findVerbInfinitive(index, stem, reps, word, unmut);
      if (hit) return hit;
      if (suf.startsWith('а')) {
        const impHit = findRuImperfectivePartner(index, stem + 'а', word, isRefl);
        if (impHit) return impHit;
      }
    }
  }

  // 3. Short passive participles (-ен/-ена/-ено/-ены, -т/-та/-то/-ты incl. -ереть, -н/-на/-но/-ны)
  if (!isRefl) {
    for (const suf of ['ены', 'ена', 'ено', 'ен']) {
      if (core.endsWith(suf) && core.length - suf.length >= 3) {
        const stem = core.slice(0, -suf.length);
        const hit = findVerbInfinitive(index, stem, ['ить', 'еть', 'ти', 'ть'], word, true);
        if (hit) return hit;
      }
    }
    for (const suf of ['ты', 'та', 'то', 'т', 'ны', 'на', 'но', 'н']) {
      const rem = core.length - suf.length;
      if (core.endsWith(suf) && (rem >= 3 || (rem === 2 && suf.startsWith('т') && RU_VOWELS.has(core[1])))) {
        const stem = core.slice(0, -suf.length);
        const hit = findVerbInfinitive(index, stem, ['ть', 'ться', 'еть'], word, false);
        if (hit) return hit;
      }
    }
  }

  return null;
}

const RU_PARTICIPLE_ADJ_ENDINGS = [
  'ими', 'ыми', 'ого', 'его', 'ому', 'ему',
  'ая', 'яя', 'ое', 'ее', 'ые', 'ие',
  'ый', 'ий', 'ой', 'ым', 'им', 'ом', 'ем', 'ей', 'ую', 'юю', 'ых', 'их',
];

/**
 * Resolve Russian long active & passive participles:
 * - Present active: -ющ-/-ущ-/-ящ-/-ащ- (стоящего -> стоять, спящие -> спать)
 * - Past active: -вш-/-ш- (читавшие -> читать, оставшийся -> остаться)
 * - Past passive: -нн-/-енн-/-т- (сделанный -> сделать, закрытая -> закрыть)
 * - Present passive: -ем-/-им- (называемый -> называть, видимый -> видеть)
 */
function lookupRuParticiple(index: ReverseIndex, key: string, word: string): ReverseEntryRef | null {
  let core = key;
  let isRefl = false;
  if ((core.endsWith('ся') || core.endsWith('сь')) && core.length >= 7) {
    core = core.slice(0, -2);
    isRefl = true;
  }

  for (const adjEnd of RU_PARTICIPLE_ADJ_ENDINGS) {
    if (!core.endsWith(adjEnd) || core.length - adjEnd.length < 4) continue;
    const pStem = core.slice(0, -adjEnd.length);
    const tEnd = isRefl ? ['ться', 'ть'] : ['ть', 'ться'];

    // Present active
    if (pStem.endsWith('ающ') || pStem.endsWith('яющ') || pStem.endsWith('еющ')) {
      const base = pStem.slice(0, -2);
      const hit =
        findVerbInfinitive(index, base, tEnd, word) ||
        findRuImperfectivePartner(index, base, word, isRefl);
      if (hit) return hit;
    }
    if (pStem.endsWith('ующ')) {
      const hit =
        findVerbInfinitive(index, pStem.slice(0, -3), isRefl ? ['оваться', 'овать', 'уться', 'уть'] : ['овать', 'оваться', 'уть'], word) ||
        findVerbInfinitive(index, pStem.slice(0, -2), tEnd, word);
      if (hit) return hit;
    }
    if (pStem.endsWith('ящ') || pStem.endsWith('ащ') || pStem.endsWith('ющ') || pStem.endsWith('ущ')) {
      const base = pStem.slice(0, -2);
      if (base.length >= 2) {
        const hit = findVerbInfinitive(
          index,
          base,
          isRefl
            ? ['иться', 'еться', 'аться', 'яться', 'уться', 'ться', 'ить', 'еть', 'ать', 'ять', 'уть', 'ти']
            : ['ить', 'еть', 'ать', 'ять', 'уть', 'ть', 'ти', 'иться', 'еться', 'аться'],
          word,
          true
        );
        if (hit) return hit;
      }
    }

    // Past active
    if (pStem.endsWith('вш') && pStem.length >= 5) {
      const base = pStem.slice(0, -2);
      const hit = findVerbInfinitive(index, base, tEnd, word);
      if (hit) return hit;
      if (base.endsWith('а') && base.length >= 4) {
        const alt = findVerbInfinitive(index, base.slice(0, -1), ['ить', 'иться'], word);
        if (alt) return alt;
      }
    } else if (pStem.endsWith('ш') && pStem.length >= 5) {
      const hit = findVerbInfinitive(index, pStem.slice(0, -1), ['ть', 'ти', 'чь', 'ться', 'тись'], word);
      if (hit) return hit;
    }

    // Past passive & present passive
    if (!isRefl) {
      if (pStem.endsWith('енн') && pStem.length >= 5) {
        const hit = findVerbInfinitive(index, pStem.slice(0, -3), ['ить', 'еть', 'ти', 'ть'], word, true);
        if (hit) return hit;
      }
      if ((pStem.endsWith('анн') || pStem.endsWith('янн')) && pStem.length >= 5) {
        const hit = findVerbInfinitive(index, pStem.slice(0, -2), ['ть', 'ться'], word);
        if (hit) return hit;
      }
      if (pStem.endsWith('нн') && pStem.length >= 5) {
        const hit = findVerbInfinitive(index, pStem.slice(0, -2), ['ть', 'ать', 'ять', 'ить'], word);
        if (hit) return hit;
      }
      if (pStem.endsWith('т') && pStem.length >= 4 && RU_VOWELS.has(pStem.slice(-2, -1))) {
        const hit = findVerbInfinitive(index, pStem.slice(0, -1), ['ть'], word);
        if (hit) return hit;
      }
      if ((pStem.endsWith('аем') || pStem.endsWith('яем')) && pStem.length >= 6) {
        const hit = findVerbInfinitive(index, pStem.slice(0, -2), ['ть'], word);
        if (hit) return hit;
      }
      if (pStem.endsWith('уем') && pStem.length >= 6) {
        const hit = findVerbInfinitive(index, pStem.slice(0, -3), ['овать'], word);
        if (hit) return hit;
      }
      if (pStem.endsWith('им') && pStem.length >= 5) {
        const hit = findVerbInfinitive(index, pStem.slice(0, -2), ['ить', 'еть'], word);
        if (hit) return hit;
      }
    }
  }
  return null;
}

/** Resolve Russian adverbial participles / gerunds (деепричастия). */
function lookupRuGerund(index: ReverseIndex, key: string, word: string): ReverseEntryRef | null {
  if (key.length < 5) return null;
  if (key.endsWith('вшись') && key.length >= 8) {
    return findVerbInfinitive(index, key.slice(0, -5), ['ться', 'ть'], word);
  }
  if (key.endsWith('вши') && key.length >= 6) {
    return findVerbInfinitive(index, key.slice(0, -3), ['ть', 'ться'], word);
  }
  if (key.endsWith('в') && key.length >= 5 && RU_VOWELS.has(key.slice(-2, -1))) {
    const hit = findVerbInfinitive(index, key.slice(0, -1), ['ть', 'ться'], word);
    if (hit) return hit;
  }
  if (key.endsWith('аясь') || key.endsWith('яясь')) {
    const stem = key.slice(0, -3);
    const hit =
      findVerbInfinitive(index, stem, ['ться', 'ть'], word) ||
      findRuImperfectivePartner(index, stem, word, true);
    if (hit) return hit;
  }
  if (key.endsWith('уясь') && key.length >= 7) {
    const hit = findVerbInfinitive(index, key.slice(0, -4), ['оваться', 'овать'], word);
    if (hit) return hit;
  }
  if (key.endsWith('ясь') || key.endsWith('ась')) {
    const hit = findVerbInfinitive(index, key.slice(0, -3), ['иться', 'еться', 'аться', 'ять', 'ить'], word, true);
    if (hit) return hit;
  }
  if (key.endsWith('уя') && key.length >= 5) {
    const hit = findVerbInfinitive(index, key.slice(0, -2), ['овать', 'оваться'], word);
    if (hit) return hit;
  }
  if ((key.endsWith('ая') || key.endsWith('яя')) && key.length >= 5) {
    const stem = key.slice(0, -1);
    const hit =
      findVerbInfinitive(index, stem, ['ть', 'ться'], word) ||
      findRuImperfectivePartner(index, stem, word, false);
    if (hit) return hit;
  }
  if ((key.endsWith('я') || key.endsWith('а')) && key.length >= 5) {
    const hit = findVerbInfinitive(index, key.slice(0, -1), ['ить', 'еть', 'ать'], word, false);
    if (hit) return hit;
  }
  return null;
}

/** Stems where stripping по- changes verb meaning and must be avoided. */
const PO_UNSAFE_PREFIXES = [
  'да', 'ня', 'ним', 'лож', 'став', 'вед', 'вес', 'нес', 'пад', 'пал', 'пас',
  'мог', 'мож', 'сла', 'шл', 'кры', 'луч', 'яв', 'гиб', 'бед', 'звол', 'ступ',
  'кин', 'сет', 'втор', 'верн', 'йм', 'им', 'додр', 'дозре', 'дтвер', 'раж', 'раз',
];

/** Safe pure-perfectivizer prefix fallback for verbs missing their perfective twin in ru.json. */
function lookupRuPrefixedVerb(index: ReverseIndex, key: string, word: string): ReverseEntryRef | null {
  const tryInner = (prefLen: number, pref: string, rest: string, minRest = 4): ReverseEntryRef | null => {
    if (rest.length < minRest) return null;
    const origRest = word.slice(prefLen);
    const directEx = index.exact.get(rest);
    const directFold = index.folded.get(rest);
    const directVerb =
      (directEx && directEx.entry.pos === 'verb' ? directEx : null) ||
      (directFold && directFold.entry.pos === 'verb' ? directFold : null);
    const hit =
      directVerb ||
      lookupRuVerbBase(index, rest, origRest) ||
      lookupRuParticiple(index, rest, origRest) ||
      lookupRuGerund(index, rest, origRest);
    if (hit && hit.entry.pos === 'verb') {
      let stressed = word;
      if (pref === 'вы') {
        stressed = `${word.slice(0, 2)}\u0301${word.slice(2)}`;
      } else if (
        (hit.stressedSurface.includes('\u0301') || /[ёЁ]/.test(hit.stressedSurface)) &&
        normalizeFolded('ru', hit.stressedSurface) === rest
      ) {
        stressed = word.slice(0, prefLen) + hit.stressedSurface.toLowerCase();
      }
      return { entry: hit.entry, stressedSurface: stressed, lemma: hit.lemma, inflected: true };
    }
    return null;
  };

  if (key.startsWith('по') && key.length >= 6) {
    const rest = key.slice(2);
    if (!PO_UNSAFE_PREFIXES.some((p) => rest.startsWith(p))) {
      const hit = tryInner(2, 'по', rest);
      if (hit) return hit;
    }
  }

  // Hard sign ъ after consonant prefixes (съел -> ел -> есть, подъехал -> ехал -> ехать)
  for (const pref of ['под', 'раз', 'об', 'от', 'с', 'в']) {
    if (key.startsWith(pref + 'ъ') && key.length >= pref.length + 3) {
      const rest = key.slice(pref.length + 1);
      const hit = tryInner(pref.length + 1, pref, rest, 2);
      if (hit) return hit;
    }
  }

  const safePrefixRules: [string, string[]][] = [
    ['у', ['вид', 'слыш', 'зна', 'лыб']],
    ['с', ['дел', 'мог', 'мож', 'ум', 'прят', 'хват', 'лом', 'планир', 'фотограф', 'эконом', 'гор', 'кат', 'би']],
    ['про', ['чит', 'шепт', 'крич', 'бормот', 'гул', 'чувств']],
    ['за', ['крич', 'смея', 'плак', 'молч', 'помн', 'плат', 'конч', 'хот', 'стрел', 'дрож']],
    ['на', ['пис', 'рис', 'пуг', 'корм', 'уч', 'гре', 'стан']],
    ['вы', ['пи', 'уч', 'мы', 'раст', 'рос', 'стрел', 'жи']],
    ['рас', ['смея', 'плак', 'серд', 'сказ', 'сматр', 'смотр']],
    ['раз', ['буд', 'руш', 'би', 'дел']],
  ];

  for (const [pref, roots] of safePrefixRules) {
    if (key.startsWith(pref) && key.length >= pref.length + 4) {
      const rest = key.slice(pref.length);
      if (roots.some((r) => rest.startsWith(r))) {
        const hit = tryInner(pref.length, pref, rest);
        if (hit) return hit;
      }
    }
  }
  return null;
}

/**
 * Resolve derived Russian words missing their own headword in ru.json:
 * - Short adjectives & derived -о / -е adverbs (медленно -> медленный)
 * - Soft-stem ordinal & possessive adjectives (третью -> третий, кроличью -> кролик)
 * - Relational noun-derived adjectives & compound adjectives (книжный -> книга, трехногый -> нога, хлопчатобумажные -> бумага)
 * - Deadjectival -ота abstract nouns (высота -> высокий, темнота -> тёмный) & diminutive nouns (книжка -> книга)
 */
function lookupRuDerived(
  index: ReverseIndex,
  fKey: string,
  word: string,
  allowCompound = true
): ReverseEntryRef | null {
  if (fKey.length < 5) return null;

  // 1. Short adjectives, superlatives & -о / -е derived adverbs
  for (const [suf, reps] of RU_SHORT_ADJ_RULES) {
    if (fKey.endsWith(suf) && fKey.length - suf.length >= 3) {
      const stem = fKey.slice(0, -suf.length);
      for (const rep of reps) {
        const hit = index.exact.get(stem + rep) || index.folded.get(stem + rep);
        if (hit && hit.entry.pos === 'adj') {
          return {
            entry: hit.entry,
            stressedSurface: transferStemStress(word, hit.entry.targetStress, true),
            lemma: hit.lemma,
            inflected: true,
          };
        }
      }
    }
  }

  // 2. Relational, soft-stem ordinal & possessive adjectives (третью -> третий, кроличью -> кролик)
  for (const adjEnd of [
    ...RU_PARTICIPLE_ADJ_ENDINGS,
    'ьими', 'ьего', 'ьему', 'ьей', 'ьих', 'ьим', 'ьем', 'ья', 'ье', 'ьи', 'ью',
  ]) {
    if (!fKey.endsWith(adjEnd) || fKey.length - adjEnd.length < 3) continue;
    const adjStem = fKey.slice(0, -adjEnd.length);
    if (adjEnd.startsWith('ь')) {
      const softAdj = index.exact.get(adjStem + 'ий') || index.folded.get(adjStem + 'ий');
      if (softAdj && softAdj.entry.pos === 'adj') {
        return {
          entry: softAdj.entry,
          stressedSurface: transferStemStress(word, softAdj.entry.targetStress),
          lemma: softAdj.lemma,
          inflected: true,
        };
      }
      const possCands = [adjStem];
      if (adjStem.endsWith('ч')) possCands.push(adjStem.slice(0, -1) + 'к', adjStem.slice(0, -1) + 'ц');
      if (adjStem.endsWith('ж')) possCands.push(adjStem.slice(0, -1) + 'г');
      for (const b of possCands) {
        for (const nEnd of ['', 'а', 'я', 'ь']) {
          const hit = index.exact.get(b + nEnd) || index.folded.get(b + nEnd);
          if (hit && hit.entry.pos === 'noun') {
            return { entry: hit.entry, stressedSurface: transferStemStress(word, hit.entry.targetStress, true), lemma: hit.lemma, inflected: true };
          }
        }
      }
      continue;
    }

    const relRules: [string, string[]][] = [
      ['ическ', ['ия', 'ика', '', 'а', 'о']],
      ['ческ', ['ия', 'ика', '', 'а', 'о']],
      ['еск', ['', 'а', 'о', 'я', 'е']],
      ['ск', ['', 'а', 'о', 'я', 'е', 'ь']],
      ['альн', ['', 'а', 'ия']],
      ['тельн', ['', 'а']],
      ['ивн', ['', 'а', 'ия']],
      ['озн', ['', 'а']],
      ['янн', ['', 'а', 'о']],
      ['енн', ['', 'а', 'о', 'ь']],
      ['нн', ['', 'а', 'о', 'ь']],
      ['ов', ['', 'а', 'я', 'о', 'ь', 'й']],
      ['ев', ['', 'а', 'я', 'о', 'е', 'ь', 'й']],
      ['ин', ['', 'а', 'я']],
      ['н', ['', 'а', 'я', 'о', 'е', 'ь']],
    ];
    for (const [rSuf, nEnds] of relRules) {
      if (!adjStem.endsWith(rSuf) || adjStem.length - rSuf.length < 3) continue;
      const rawBase = adjStem.slice(0, -rSuf.length);
      const baseCands = [rawBase];
      if (rawBase.endsWith('ь') && rawBase.length >= 4) baseCands.push(rawBase.slice(0, -1));
      if (rawBase.endsWith('ч')) baseCands.push(rawBase.slice(0, -1) + 'к', rawBase.slice(0, -1) + 'ц');
      if (rawBase.endsWith('ж')) baseCands.push(rawBase.slice(0, -1) + 'г');
      if (rawBase.endsWith('ш')) baseCands.push(rawBase.slice(0, -1) + 'х');
      for (const b of baseCands) {
        for (const nEnd of nEnds) {
          const hit = index.exact.get(b + nEnd) || index.folded.get(b + nEnd);
          if (hit && hit.entry.pos === 'noun') {
            return { entry: hit.entry, stressedSurface: transferStemStress(word, hit.entry.targetStress, true), lemma: hit.lemma, inflected: true };
          }
        }
      }
    }
  }

  // 2b. Compound adjectives & OPUS-MT spelling-rule fixes (трехногый -> нога, хлопчатобумажные -> бумага)
  if (allowCompound) {
    const normSpelling = fKey
      .replace(/гый$/, 'гий')
      .replace(/кый$/, 'кий')
      .replace(/хый$/, 'хий');
    for (const pref of ['двух', 'трех', 'четырех', 'пяти', 'много', 'мало', 'само', 'полу', 'высоко', 'низко', 'хлопчато']) {
      if (normSpelling.startsWith(pref) && normSpelling.length - pref.length >= 4) {
        const tail = normSpelling.slice(pref.length);
        const tailHit = index.exact.get(tail) || index.folded.get(tail);
        if (tailHit) {
          return { entry: tailHit.entry, stressedSurface: word, lemma: tailHit.lemma, inflected: true };
        }
        for (const suf of RU_PARTICIPLE_ADJ_ENDINGS) {
          if (tail.endsWith(suf) && tail.length - suf.length >= 3) {
            const tStem = tail.slice(0, -suf.length);
            for (const rep of ['ый', 'ий', 'ой']) {
              const adjH = index.exact.get(tStem + rep) || index.folded.get(tStem + rep);
              if (adjH && adjH.entry.pos === 'adj') {
                return { entry: adjH.entry, stressedSurface: word, lemma: adjH.lemma, inflected: true };
              }
            }
            for (const nRep of ['', 'а', 'я', 'о']) {
              const nH = index.exact.get(tStem + nRep) || index.folded.get(tStem + nRep);
              if (nH && nH.entry.pos === 'noun') {
                return { entry: nH.entry, stressedSurface: word, lemma: nH.lemma, inflected: true };
              }
            }
          }
        }
        if (tail.length >= 5) {
          const derivedTail = lookupRuDerived(index, tail, tail, false);
          if (derivedTail) {
            return { entry: derivedTail.entry, stressedSurface: word, lemma: derivedTail.lemma, inflected: true };
          }
        }
      }
    }
  }

  // 3. Deadjectival -ота abstract nouns (высота -> высокий, чистота -> чистый, темнота -> тёмный)
  const nounEndings = ['', 'ами', 'ями', 'ах', 'ях', 'ам', 'ям', 'ов', 'ев', 'ей', 'ом', 'ем', 'ой', 'ую', 'юю', 'а', 'я', 'у', 'ю', 'е', 'ы', 'и'];
  for (const nEnd of ['ами', 'ах', 'ам', 'ой', 'а', 'ы', 'е', 'у', '']) {
    if (nEnd && (!fKey.endsWith(nEnd) || fKey.length - nEnd.length < 5)) continue;
    const nStem = nEnd ? fKey.slice(0, -nEnd.length) : fKey;
    if (nStem.endsWith('от') && nStem.length >= 5) {
      const aBase = nStem.slice(0, -2);
      for (const rep of ['ый', 'ой', 'ий']) {
        const hit = index.exact.get(aBase + rep) || index.folded.get(aBase + rep);
        if (hit && hit.entry.pos === 'adj') {
          return { entry: hit.entry, stressedSurface: word, lemma: hit.lemma, inflected: true };
        }
      }
    }
  }

  // 4. Diminutive nouns (-очк-/-ечк-/-ушк-/-юшк-/-еньк-/-чик/-ик/-ок/-ек/-к-)
  for (const nEnd of nounEndings) {
    if (nEnd && (!fKey.endsWith(nEnd) || fKey.length - nEnd.length < 4)) continue;
    const nStem = nEnd ? fKey.slice(0, -nEnd.length) : fKey;
    for (const dimSuf of ['очк', 'ечк', 'ушк', 'юшк', 'еньк', 'оньк', 'чик', 'ик', 'ок', 'ек', 'к']) {
      if (!nStem.endsWith(dimSuf) || nStem.length - dimSuf.length < 3) continue;
      const rawBase = nStem.slice(0, -dimSuf.length);
      const baseCands = [rawBase];
      if (rawBase.endsWith('ж')) baseCands.push(rawBase.slice(0, -1) + 'г');
      if (rawBase.endsWith('ч')) baseCands.push(rawBase.slice(0, -1) + 'к', rawBase.slice(0, -1) + 'ц');
      if (rawBase.endsWith('ш')) baseCands.push(rawBase.slice(0, -1) + 'х');
      for (const b of baseCands) {
        for (const rep of ['', 'а', 'я', 'о', 'ь', 'ка', 'ок']) {
          const hit = index.exact.get(b + rep) || index.folded.get(b + rep);
          if (hit && hit.entry.pos === 'noun') {
            return { entry: hit.entry, stressedSurface: transferStemStress(word, hit.entry.targetStress, true), lemma: hit.lemma, inflected: true };
          }
        }
      }
    }
  }

  return null;
}

/**
 * Spanish morphological analyzer:
 * - Enclitic pronouns (-se/-me/-te/-lo/-la/-le/-nos/-los/-las/-les on infinitives/gerunds/imperatives)
 * - Derived -mente adverbs (lentamente -> lento)
 * - Verb tenses missing from compact EsVerbForms (imperfect, conditional, future, gerund, past participle, preterite)
 * - Noun/adjective plurals & feminine endings (-ces -> -z, -es, -s, -as -> -o, -os -> -o, -a -> -o)
 */
function lookupEsInflected(index: ReverseIndex, fKey: string, word: string): ReverseEntryRef | null {
  if (fKey.length < 4) return null;

  const findEsVerb = (cand: string): ReverseEntryRef | null => {
    const hit = index.folded.get(cand);
    if (hit && hit.entry.pos === 'verb') {
      return { entry: hit.entry, stressedSurface: word, lemma: hit.lemma, inflected: true };
    }
    return null;
  };

  // 1. Enclitic pronouns attached to infinitives, gerunds, or imperatives (cansarse, preguntarse, haberse, déjame)
  for (const clitic of ['nos', 'los', 'las', 'les', 'se', 'me', 'te', 'lo', 'la', 'le']) {
    if (fKey.endsWith(clitic) && fKey.length - clitic.length >= 4) {
      const base = fKey.slice(0, -clitic.length);
      const direct = index.folded.get(base);
      if (direct && direct.entry.pos === 'verb') {
        return { entry: direct.entry, stressedSurface: word, lemma: direct.lemma, inflected: true };
      }
      // Imperative + clitic (e.g. déjame -> deja -> dejar, dime -> decir)
      if (base.endsWith('a')) {
        const hit = findEsVerb(base + 'r');
        if (hit) return hit;
      } else if (base.endsWith('e')) {
        const hit = findEsVerb(base + 'r') || findEsVerb(base.slice(0, -1) + 'ir');
        if (hit) return hit;
      }
      // Gerund + clitic (e.g. diciéndole -> diciendo -> decir, mirándome -> mirar)
      if (base.endsWith('ando') && base.length >= 6) {
        const hit = findEsVerb(base.slice(0, -4) + 'ar');
        if (hit) return hit;
      } else if (base.endsWith('iendo') && base.length >= 7) {
        const stem = base.slice(0, -5);
        const hit = findEsVerb(stem + 'er') || findEsVerb(stem + 'ir');
        if (hit) return hit;
      }
    }
  }

  // 2. Derived -mente adverbs (lentamente -> lento, rápidamente -> rápido, fácilmente -> fácil)
  if (fKey.endsWith('mente') && fKey.length >= 8) {
    const adjBase = fKey.slice(0, -5);
    const direct = index.folded.get(adjBase);
    if (direct && direct.entry.pos === 'adj') {
      return { entry: direct.entry, stressedSurface: word, lemma: direct.lemma, inflected: true };
    }
    if (adjBase.endsWith('a')) {
      const masc = index.folded.get(adjBase.slice(0, -1) + 'o');
      if (masc && masc.entry.pos === 'adj') {
        return { entry: masc.entry, stressedSurface: word, lemma: masc.lemma, inflected: true };
      }
    }
  }

  // 3. Regular Spanish verb tenses (conditional, future, imperfect, subjunctive, gerund, past participle, preterite)
  const exLower = normalizeExact(word);
  if (exLower.endsWith('ió') && exLower.length >= 5) {
    const stem = fKey.slice(0, -2);
    const hit = findEsVerb(stem + 'er') || findEsVerb(stem + 'ir');
    if (hit) return hit;
  } else if (exLower.endsWith('ó') && exLower.length >= 4) {
    const stem = fKey.slice(0, -1);
    const hit = findEsVerb(stem + 'ar');
    if (hit) return hit;
  }
  const verbRules: [string, string[]][] = [
    ['riamos', ['r']],
    ['abamos', ['ar']],
    ['iamos', ['er', 'ir']],
    ['remos', ['r']],
    ['arian', ['ar']],
    ['arias', ['ar']],
    ['erian', ['er']],
    ['erias', ['er']],
    ['irian', ['ir']],
    ['irias', ['ir']],
    ['aria', ['ar']],
    ['eria', ['er']],
    ['iria', ['ir']],
    ['aran', ['ar']],
    ['aras', ['ar']],
    ['eran', ['er']],
    ['eras', ['er']],
    ['iran', ['ir']],
    ['iras', ['ir']],
    ['yeran', ['er', 'ir']],
    ['yeras', ['er', 'ir']],
    ['yera', ['er', 'ir']],
    ['ieran', ['er', 'ir']],
    ['ieras', ['er', 'ir']],
    ['iera', ['er', 'ir']],
    ['aron', ['ar']],
    ['ieron', ['er', 'ir']],
    ['ando', ['ar']],
    ['iendo', ['er', 'ir']],
    ['yendo', ['er', 'ir']],
    ['aban', ['ar']],
    ['abas', ['ar']],
    ['aba', ['ar']],
    ['ian', ['er', 'ir']],
    ['ias', ['er', 'ir']],
    ['ia', ['er', 'ir']],
    ['ados', ['ar']],
    ['adas', ['ar']],
    ['ado', ['ar']],
    ['ada', ['ar']],
    ['idos', ['er', 'ir']],
    ['idas', ['er', 'ir']],
    ['ido', ['er', 'ir']],
    ['ida', ['er', 'ir']],
    ['aste', ['ar']],
    ['iste', ['er', 'ir']],
    ['are', ['ar']],
    ['ara', ['ar']],
    ['ere', ['er']],
    ['era', ['er']],
    ['ire', ['ir']],
    ['ira', ['ir']],
  ];
  for (const [suf, reps] of verbRules) {
    if (fKey.endsWith(suf) && fKey.length - suf.length >= 2) {
      const stem = fKey.slice(0, -suf.length);
      for (const rep of reps) {
        const hit = findEsVerb(stem + rep);
        if (hit) return hit;
      }
    }
  }

  // 4. Noun & adjective plurals and gender agreement
  if (fKey.endsWith('ces') && fKey.length >= 5) {
    const hit = index.folded.get(fKey.slice(0, -3) + 'z');
    if (hit && (hit.entry.pos === 'noun' || hit.entry.pos === 'adj')) {
      return { entry: hit.entry, stressedSurface: word, lemma: hit.lemma, inflected: true };
    }
  }
  if (fKey.endsWith('es') && fKey.length > 5) {
    const hit = index.folded.get(fKey.slice(0, -2));
    if (hit && (hit.entry.pos === 'noun' || hit.entry.pos === 'adj')) {
      return { entry: hit.entry, stressedSurface: word, lemma: hit.lemma, inflected: true };
    }
  }
  if (fKey.endsWith('as') && fKey.length >= 5) {
    const hit = index.folded.get(fKey.slice(0, -2) + 'o') || index.folded.get(fKey.slice(0, -1));
    if (hit && (hit.entry.pos === 'noun' || hit.entry.pos === 'adj')) {
      return { entry: hit.entry, stressedSurface: word, lemma: hit.lemma, inflected: true };
    }
  }
  if (fKey.endsWith('s') && fKey.length >= 5) {
    const hit = index.folded.get(fKey.slice(0, -1));
    if (hit && (hit.entry.pos === 'noun' || hit.entry.pos === 'adj')) {
      return { entry: hit.entry, stressedSurface: word, lemma: hit.lemma, inflected: true };
    }
  }
  if (fKey.endsWith('a') && fKey.length >= 5) {
    const hit = index.folded.get(fKey.slice(0, -1) + 'o');
    if (hit && hit.entry.pos === 'adj') {
      return { entry: hit.entry, stressedSurface: word, lemma: hit.lemma, inflected: true };
    }
  }

  return null;
}

/** Core single-word reverse lookup without compound recursion. */
function lookupReverseSimple(
  index: ReverseIndex,
  fKey: string,
  word: string,
  sourceWords?: readonly { lower: string; orig: string }[],
  relPos = 0.5
): ReverseEntryRef | null {
  const exKey = normalizeExact(word);
  const exAlts = index.exactAlts.get(exKey);
  if (exAlts && exAlts.length > 1 && sourceWords && sourceWords.length > 0) {
    const picked = disambiguateHomograph(exAlts, sourceWords, relPos);
    if (index.lang === 'ru' && picked.entry.pos === 'adj' && picked.entry.rank > 1500) {
      const partHit = lookupRuParticiple(index, fKey, word);
      if (partHit && partHit.entry.rank < picked.entry.rank * 0.4) return partHit;
    }
    return picked;
  }

  const exHit = index.exact.get(exKey);
  if (exHit) {
    if (index.lang === 'ru' && exHit.entry.pos === 'adj' && exHit.entry.rank > 1500) {
      const partHit = lookupRuParticiple(index, fKey, word);
      if (partHit && partHit.entry.rank < exHit.entry.rank * 0.4) return partHit;
    }
    return exHit;
  }

  const fAlts = index.foldedAlts.get(fKey);
  if (fAlts && fAlts.length > 1 && sourceWords && sourceWords.length > 0) {
    const picked = disambiguateHomograph(fAlts, sourceWords, relPos);
    if (index.lang === 'ru' && picked.entry.pos === 'adj' && picked.entry.rank > 1500) {
      const partHit = lookupRuParticiple(index, fKey, word);
      if (partHit && partHit.entry.rank < picked.entry.rank * 0.4) return partHit;
    }
    return picked;
  }

  const foldedHit = index.folded.get(fKey);
  if (foldedHit) {
    if (index.lang === 'ru' && foldedHit.entry.pos === 'adj' && foldedHit.entry.rank > 1500) {
      const partHit = lookupRuParticiple(index, fKey, word);
      if (partHit && partHit.entry.rank < foldedHit.entry.rank * 0.4) return partHit;
    }
    return foldedHit;
  }

  if (index.lang === 'ru' && fKey.length >= 4) {
    // 1. Verb inflections (past, present, future, imperative, reflexive, short passive)
    const verbHit = lookupRuVerbBase(index, fKey, word);
    if (verbHit) return verbHit;

    // 2. Russian full adjective oblique endings (disambiguate participle if adj rank > 1000)
    for (const [suf, replacements] of RU_ADJ_SUFFIX_RULES) {
      if (fKey.endsWith(suf) && fKey.length - suf.length >= 2) {
        const stem = fKey.slice(0, -suf.length);
        for (const rep of replacements) {
          const hit = index.exact.get(stem + rep) || index.folded.get(stem + rep);
          if (hit && hit.entry.pos === 'adj') {
            if (hit.entry.rank > 1000) {
              const partHit = lookupRuParticiple(index, fKey, word);
              if (partHit && partHit.entry.rank < hit.entry.rank * 0.5) return partHit;
            }
            return { entry: hit.entry, stressedSurface: transferStemStress(word, hit.entry.targetStress), lemma: hit.lemma, inflected: true };
          }
        }
      }
    }

    // 3. Long active & passive participles
    const partHit = lookupRuParticiple(index, fKey, word);
    if (partHit) return partHit;

    // 4. Russian noun oblique endings fallback (including -ий genitive plural of -ие/-ия)
    for (const [suf, replacements] of RU_NOUN_SUFFIX_RULES) {
      if (fKey.endsWith(suf) && fKey.length - suf.length >= 3) {
        const stem = fKey.slice(0, -suf.length);
        for (const rep of replacements) {
          const hit = index.exact.get(stem + rep) || index.folded.get(stem + rep);
          if (hit && hit.entry.pos === 'noun') {
            return { entry: hit.entry, stressedSurface: transferStemStress(word, hit.entry.targetStress), lemma: hit.lemma, inflected: true };
          }
        }
      }
    }

    // 5. Gerunds (деепричастия)
    const gerundHit = lookupRuGerund(index, fKey, word);
    if (gerundHit) return gerundHit;

    // 6. Safe aspectual prefix fallback (посмотрела -> смотреть, увидеть -> видеть, услышала -> слышать)
    const prefHit = lookupRuPrefixedVerb(index, fKey, word);
    if (prefHit) return prefHit;

    // 7. Derived adverbs, short adjectives, relational adjectives, diminutive nouns
    const derivedHit = lookupRuDerived(index, fKey, word);
    if (derivedHit) return derivedHit;
  } else if (index.lang === 'es') {
    return lookupEsInflected(index, fKey, word);
  }

  return null;
}

function lookupReverseToken(
  index: ReverseIndex,
  word: string,
  sourceWords: readonly { lower: string; orig: string }[],
  relPos: number
): ReverseEntryRef | null {
  const fKey = normalizeFolded(index.lang, word);
  if (index.lang === 'ru' && fKey.includes('-')) {
    const exact = index.exact.get(normalizeExact(word)) || index.folded.get(fKey);
    if (exact) return exact;
    const indep = lookupRuIndefiniteOrCompound(index, fKey, word);
    if (indep) return indep;
  }
  return lookupReverseSimple(index, fKey, word, sourceWords, relPos);
}

const EN_WORD_RE = /U\.S\.(?:A\.)?|[A-Za-z]+(?:['’][A-Za-z]+)?/g;

function extractSourceEnglishWords(sourceEnglish: string): { lower: string; orig: string }[] {
  const out: { lower: string; orig: string }[] = [];
  const matches = sourceEnglish.match(EN_WORD_RE) || [];
  for (const w of matches) {
    out.push({ lower: w.toLowerCase(), orig: w });
  }
  return out;
}

/** High-frequency English irregular inflections for contextual gloss matching. */
const EN_IRREGULAR_MAP: Record<string, readonly string[]> = {
  be: ['am', 'is', 'are', 'was', 'were', 'been', 'being'],
  have: ['has', 'had', 'having'],
  do: ['does', 'did', 'done', 'doing'],
  go: ['went', 'gone', 'goes', 'going'],
  come: ['came', 'comes', 'coming'],
  say: ['said', 'says', 'saying'],
  tell: ['told', 'tells', 'telling'],
  see: ['saw', 'seen', 'sees', 'seeing'],
  get: ['got', 'gotten', 'gets', 'getting'],
  make: ['made', 'makes', 'making'],
  take: ['took', 'taken', 'takes', 'taking'],
  give: ['gave', 'given', 'gives', 'giving'],
  find: ['found', 'finds', 'finding'],
  know: ['knew', 'known', 'knows', 'knowing'],
  think: ['thought', 'thinks', 'thinking'],
  feel: ['felt', 'feels', 'feeling'],
  hear: ['heard', 'hears', 'hearing'],
  leave: ['left', 'leaves', 'leaving'],
  keep: ['kept', 'keeps', 'keeping'],
  hold: ['held', 'holds', 'holding'],
  bring: ['brought', 'brings', 'bringing'],
  buy: ['bought', 'buys', 'buying'],
  catch: ['caught', 'catches', 'catching'],
  teach: ['taught', 'teaches', 'teaching'],
  fight: ['fought', 'fights', 'fighting'],
  stand: ['stood', 'stands', 'standing'],
  sit: ['sat', 'sits', 'sitting'],
  sleep: ['slept', 'sleeps', 'sleeping'],
  run: ['ran', 'runs', 'running'],
  begin: ['began', 'begun', 'begins', 'beginning'],
  break: ['broke', 'broken', 'breaks', 'breaking'],
  speak: ['spoke', 'spoken', 'speaks', 'speaking'],
  write: ['wrote', 'written', 'writes', 'writing'],
  drive: ['drove', 'driven', 'drives', 'driving'],
  fall: ['fell', 'fallen', 'falls', 'falling'],
  eat: ['ate', 'eaten', 'eats', 'eating'],
  drink: ['drank', 'drunk', 'drinks', 'drinking'],
  fly: ['flew', 'flown', 'flies', 'flying'],
  grow: ['grew', 'grown', 'grows', 'growing'],
  throw: ['threw', 'thrown', 'throws', 'throwing'],
  blow: ['blew', 'blown', 'blows', 'blowing'],
  draw: ['drew', 'drawn', 'draws', 'drawing'],
  wear: ['wore', 'worn', 'wears', 'wearing'],
  tear: ['tore', 'torn', 'tears', 'tearing'],
  wake: ['woke', 'woken', 'wakes', 'waking'],
  hide: ['hid', 'hidden', 'hides', 'hiding'],
  bite: ['bit', 'bitten', 'bites', 'biting'],
  lose: ['lost', 'loses', 'losing'],
  shoot: ['shot', 'shoots', 'shooting'],
  meet: ['met', 'meets', 'meeting'],
  lead: ['led', 'leads', 'leading'],
  send: ['sent', 'sends', 'sending'],
  spend: ['spent', 'spends', 'spending'],
  build: ['built', 'builds', 'building'],
  burn: ['burnt', 'burned', 'burns', 'burning'],
  mean: ['meant', 'means', 'meaning'],
  dream: ['dreamt', 'dreamed', 'dreams', 'dreaming'],
  deal: ['dealt', 'deals', 'dealing'],
  lie: ['lay', 'lain', 'lies', 'lying'],
  lay: ['laid', 'lays', 'laying'],
  pay: ['paid', 'pays', 'paying'],
  win: ['won', 'wins', 'winning'],
  hang: ['hung', 'hangs', 'hanging'],
  dig: ['dug', 'digs', 'digging'],
  stick: ['stuck', 'sticks', 'sticking'],
  strike: ['struck', 'strikes', 'striking'],
  swing: ['swung', 'swings', 'swinging'],
  freeze: ['froze', 'frozen', 'freezes', 'freezing'],
  choose: ['chose', 'chosen', 'chooses', 'choosing'],
  steal: ['stole', 'stolen', 'steals', 'stealing'],
  forget: ['forgot', 'forgotten', 'forgets', 'forgetting'],
  become: ['became', 'becomes', 'becoming'],
  understand: ['understood', 'understands', 'understanding'],
  rise: ['rose', 'risen', 'rises', 'rising'],
  ride: ['rode', 'ridden', 'rides', 'riding'],
  shake: ['shook', 'shaken', 'shakes', 'shaking'],
  sell: ['sold', 'sells', 'selling'],
  can: ['could'],
  will: ['would'],
  may: ['might'],
  child: ['children'],
  man: ['men'],
  woman: ['women'],
  person: ['people'],
  foot: ['feet'],
  tooth: ['teeth'],
  mouse: ['mice'],
  life: ['lives'],
  knife: ['knives'],
  wife: ['wives'],
  wolf: ['wolves'],
  leaf: ['leaves'],
  half: ['halves'],
  good: ['better', 'best'],
  bad: ['worse', 'worst'],
  far: ['farther', 'further'],
  much: ['more', 'most'],
  many: ['more', 'most'],
  little: ['less', 'least'],
};

const EN_VOWEL_RE = /[aeiou]/;

function isRegularEnInflection(base: string, form: string): boolean {
  if (form === base) return true;
  if (base.length < 3 || form.length < 3) return false;
  if (
    form === base + 's' ||
    form === base + 'es' ||
    form === base + 'ed' ||
    form === base + 'd' ||
    form === base + 'ing' ||
    form === base + 'er' ||
    form === base + 'est' ||
    form === base + 'ly' ||
    form === base + "'s" ||
    form === base + '’s'
  ) {
    return true;
  }
  // Silent-e drop: arrive -> arrived / arriving, large -> larger
  if (base.endsWith('e') && base.length >= 4) {
    const stem = base.slice(0, -1);
    if (
      form === stem + 'ing' ||
      form === stem + 'ed' ||
      form === stem + 'er' ||
      form === stem + 'est' ||
      form === stem + 'y'
    ) {
      return true;
    }
  }
  // Final -y -> -i: story -> stories, try -> tried, happy -> happily
  if (base.endsWith('y') && base.length >= 3 && !EN_VOWEL_RE.test(base[base.length - 2])) {
    const stem = base.slice(0, -1);
    if (
      form === stem + 'ies' ||
      form === stem + 'ied' ||
      form === stem + 'ier' ||
      form === stem + 'iest' ||
      form === stem + 'ily'
    ) {
      return true;
    }
  }
  // Final consonant doubling: plan -> planned, stop -> stopping, big -> bigger
  const last = base[base.length - 1];
  const prev = base[base.length - 2];
  if (
    base.length >= 3 &&
    !EN_VOWEL_RE.test(last) &&
    last !== 'w' &&
    last !== 'x' &&
    last !== 'y' &&
    EN_VOWEL_RE.test(prev)
  ) {
    const dbl = base + last;
    if (form === dbl + 'ed' || form === dbl + 'ing' || form === dbl + 'er' || form === dbl + 'est') {
      return true;
    }
  }
  // Tight derivational pair for longer roots (e.g. magic <-> magical, cautious <-> cautiously)
  if (base.length >= 5) {
    const stem = base.endsWith('e') ? base.slice(0, -1) : base;
    for (const suf of ['al', 'ic', 'ical', 'ive', 'ous', 'ful', 'less', 'ness', 'ment', 'tion', 'ation', 'ally']) {
      if (form === base + suf || form === stem + suf) return true;
    }
  }
  return false;
}

function matchesEnglishForm(cand: string, swLower: string): 'exact' | 'inflected' | null {
  if (swLower === cand) return 'exact';
  const irregs = EN_IRREGULAR_MAP[cand];
  if (irregs && irregs.includes(swLower)) return 'inflected';
  if (isRegularEnInflection(cand, swLower) || isRegularEnInflection(swLower, cand)) {
    return 'inflected';
  }
  return null;
}

function scoreEntryAgainstSource(
  entry: VocabEntry,
  sourceWords: readonly { lower: string; orig: string }[],
  relPos: number
): { word: string; orig: string; score: number } | null {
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

  for (const part of entry.gloss.split(/[;,/]/)) addCand(part);
  for (const w of entry.en) addCand(w);

  let best: { word: string; orig: string; score: number } | null = null;
  const swLen = sourceWords.length;

  for (let cIdx = 0; cIdx < candidates.length; cIdx++) {
    const c = candidates[cIdx];
    if (c.includes(' ') || c.includes('...')) continue;
    for (let sIdx = 0; sIdx < swLen; sIdx++) {
      const sw = sourceWords[sIdx];
      const kind = matchesEnglishForm(c, sw.lower);
      if (!kind) continue;
      const swRelPos = swLen > 1 ? sIdx / (swLen - 1) : 0.5;
      const dist = Math.abs(swRelPos - relPos);
      const baseScore = kind === 'exact' ? 100 : 86;
      const score = baseScore - cIdx * 2 - dist * 45;
      if (!best || score > best.score) {
        best = { word: sw.lower, orig: sw.orig, score };
      }
    }
  }
  return best;
}

/** Disambiguate homographs (e.g., Russian душ "shower" vs душа "soul", Spanish vino "wine" vs venir "came") using source English context. */
function disambiguateHomograph(
  candidates: readonly ReverseEntryRef[],
  sourceWords: readonly { lower: string; orig: string }[],
  relPos: number
): ReverseEntryRef {
  let bestRef = candidates[0];
  const primaryHit = scoreEntryAgainstSource(bestRef.entry, sourceWords, relPos);
  let bestScore = primaryHit ? primaryHit.score : -1;

  for (let i = 1; i < candidates.length; i++) {
    const ref = candidates[i];
    const hit = scoreEntryAgainstSource(ref.entry, sourceWords, relPos);
    if (!hit) continue;
    if (bestScore < 0 || hit.score > bestScore + 15) {
      bestScore = hit.score;
      bestRef = ref;
    }
  }
  return bestRef;
}

function formatEnglishFallbackCase(surface: string, enBase: string): string {
  const clean = enBase.trim();
  if (clean.toLowerCase() === 'i') return 'I';
  return matchCase(surface, clean);
}

/**
 * Pick the most context-appropriate English gloss for a rare target word by checking
 * which candidate gloss/synonym overlaps the original English paragraph near `relPos`.
 */
export function pickContextualEnglishGloss(
  entry: VocabEntry,
  sourceWords: readonly { lower: string; orig: string }[],
  relPos = 0.5
): string {
  const matched = scoreEntryAgainstSource(entry, sourceWords, relPos);
  if (matched) return matched.word;

  // Prefer the first clean single-word gloss from `entry.gloss` before `entry.en[0]`:
  // forward-deduplicated packs often keep only a secondary synonym in `en[0]`
  // (e.g. Spanish vez: gloss "time, instance" vs en ["instance"], Russian тёмный: gloss "dark, obscure" vs en ["obscure"]).
  const glossParts = entry.gloss.split(/[;,/]/);
  for (const part of glossParts) {
    const clean = part
      .replace(/\([^)]*\)/g, '')
      .replace(/^\s*(to|a|an|the)\s+/i, '')
      .trim()
      .toLowerCase();
    if (clean && !clean.includes(' ') && !clean.includes('...') && /^[a-z][a-z'’-]*$/.test(clean)) {
      return clean;
    }
  }

  const en0 = entry.en[0]?.trim().toLowerCase() || '';
  if (en0) return en0;
  const firstGloss = glossParts[0]?.replace(/\([^)]*\)/g, '').trim();
  return firstGloss || entry.target;
}

/** Well-known Cyrillic abbreviations / acronyms mapped to English source tokens. */
const RU_SOURCE_ABBREV: Record<string, readonly string[]> = {
  сша: ['us', 'usa', 'u.s.', 'u.s.a.'],
  ии: ['ai', 'ais'],
  аи: ['ai', 'ais'],
  тв: ['tv'],
  фбр: ['fbi'],
  цру: ['cia'],
  мр: ['mr'],
  мистер: ['mr', 'mister'],
  миссис: ['mrs'],
  мисс: ['miss', 'ms'],
  доктор: ['dr', 'doctor'],
};

const EN_STOPWORDS_NO_COGNATE = new Set([
  'the', 'and', 'for', 'are', 'was', 'were', 'that', 'this', 'with', 'from',
  'have', 'has', 'had', 'not', 'but', 'you', 'your', 'his', 'her', 'its',
  'our', 'out', 'all', 'can', 'one', 'two', 'she', 'him', 'who', 'what',
  'when', 'where', 'why', 'how', 'too', 'very', 'just', 'now', 'then',
]);

/** Normalize Latin/transliterated text into a shared phonetic skeleton for proper-noun & cognate matching. */
function toPhoneticSkeleton(raw: string): string {
  let s = raw.toLowerCase().replace(/['’`.]/g, '');
  s = s
    .replace(/shch/g, 'sh')
    .replace(/dzh/g, 'j')
    .replace(/g(?=[eiy])/g, 'j')
    .replace(/zh/g, 'z')
    .replace(/kh/g, 'h')
    .replace(/ts/g, 's')
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/qu/g, 'kv')
    .replace(/x/g, 'ks')
    .replace(/th/g, 't')
    .replace(/gh/g, 'g')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/w/g, 'v')
    .replace(/ye/g, 'e')
    .replace(/yo/g, 'o')
    .replace(/yu/g, 'u')
    .replace(/ya/g, 'a')
    .replace(/ee|ea|ie|ei/g, 'i')
    .replace(/oo|ou/g, 'u')
    .replace(/ai|ay|ey/g, 'ai')
    .replace(/au|aw/g, 'a')
    .replace(/y/g, 'i')
    .replace(/o/g, 'a')
    .replace(/e(?=$)/g, '') // silent final -e in English (Alice -> alis, London -> landan, Charlotte -> sharlat)
    .replace(/e/g, 'i');
  return s.replace(/(.)\1+/g, '$1');
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j++) prev[j] = curr[j];
  }
  return prev[n];
}

function generateRuPhoneticStems(foldedRu: string): string[] {
  const stems = new Set<string>([foldedRu]);
  const stripEndings = [
    'ическими', 'ического', 'ическому', 'ической', 'ические', 'ических', 'ический', 'ическая', 'ическое',
    'ировался', 'ировалась', 'ировалось', 'ировались', 'ировал', 'ировала', 'ировало', 'ировали', 'ировать', 'ирует', 'ируют',
    'овать', 'овал', 'овала', 'овали', 'ует', 'уют',
    'ными', 'ного', 'ному', 'ных', 'ным', 'ном', 'ной', 'ная', 'ное', 'ные', 'ный',
    'ами', 'ями', 'ыми', 'ими', 'ого', 'его', 'ому', 'ему',
    'ов', 'ев', 'ей', 'ом', 'ем', 'ой', 'ах', 'ях', 'ам', 'ям', 'ую', 'юю', 'ые', 'ие', 'ых', 'их', 'ый', 'ий', 'ая', 'ое', 'ее',
    'а', 'я', 'у', 'ю', 'е', 'ы', 'и', 'о',
  ];
  for (const end of stripEndings) {
    if (foldedRu.endsWith(end) && foldedRu.length - end.length >= 3) {
      stems.add(foldedRu.slice(0, -end.length));
    }
  }
  return Array.from(stems);
}

function generateEnPhoneticStems(enLower: string): string[] {
  const stems = new Set<string>([enLower]);
  const stripEndings = [
    'ically', 'ical', 'ic', 'ing', 'ied', 'ies', 'ed', 'es', 'er', 'ly', 's', "'s", '’s',
  ];
  for (const end of stripEndings) {
    if (enLower.endsWith(end) && enLower.length - end.length >= 3) {
      stems.add(enLower.slice(0, -end.length));
    }
  }
  return Array.from(stems);
}

/**
 * Align an unmatched target token (proper noun, untranslated English loanword, or transparent cognate)
 * back to the original English paragraph (e.g., Элис/Алисы/Alicia <-> Alice, Шерлок <-> Sherlock,
 * Оксфорд <-> Oxford, Орандж <-> ORANGE, Мармаладе <-> MARMALADE, США <-> US).
 */
function alignUnmatchedToSourceEnglish(
  surface: string,
  lang: LanguageId,
  sourceWords: readonly { lower: string; orig: string }[],
  relPos: number,
  isProperCandidate: boolean
): { orig: string; isProperMatch: boolean } | null {
  if (sourceWords.length === 0) return null;

  const folded = normalizeFolded(lang, surface);
  const swLen = sourceWords.length;

  // 1. Exact Latin pass-through (e.g., OPUS-MT leaves "Alice", "ORANGE", "daisy" verbatim in Spanish output)
  if (lang === 'es') {
    let bestExact: { orig: string; dist: number; isCap: boolean } | null = null;
    for (let i = 0; i < swLen; i++) {
      const sw = sourceWords[i];
      if (sw.lower === folded || normalizeFolded('es', sw.lower) === folded) {
        const dist = Math.abs((swLen > 1 ? i / (swLen - 1) : 0.5) - relPos);
        const swIsCap = sw.orig[0] !== sw.orig[0].toLowerCase() && sw.orig[0] === sw.orig[0].toUpperCase();
        if (!bestExact || dist < bestExact.dist) {
          bestExact = { orig: sw.orig, dist, isCap: swIsCap };
        }
      }
    }
    if (bestExact) return { orig: bestExact.orig, isProperMatch: bestExact.isCap };
  }

  // 2. Direct Cyrillic abbreviation lookup (США <-> US/U.S., АИ/ИИ <-> AI, ТВ <-> TV)
  if (lang === 'ru') {
    const abbrevTargets = RU_SOURCE_ABBREV[folded];
    if (abbrevTargets) {
      let best: { orig: string; dist: number } | null = null;
      for (let i = 0; i < swLen; i++) {
        const sw = sourceWords[i];
        if (abbrevTargets.includes(sw.lower)) {
          const dist = Math.abs((swLen > 1 ? i / (swLen - 1) : 0.5) - relPos);
          if (!best || dist < best.dist) best = { orig: sw.orig, dist };
        }
      }
      if (best) return { orig: best.orig, isProperMatch: true };
    }
  }

  if (folded.length < 3) return null;

  const esStems = [folded];
  if (lang === 'es') {
    for (const end of ['ia', 'es', 'as', 'os', 'a', 'o', 's']) {
      if (folded.endsWith(end) && folded.length - end.length >= 3) {
        esStems.push(folded.slice(0, -end.length));
      }
    }
  }
  const targetSkels =
    lang === 'ru'
      ? generateRuPhoneticStems(folded)
          .map((st) => toPhoneticSkeleton(transliterateRussian(st, false)))
          .filter((sk) => sk.length >= 3)
      : esStems.map(toPhoneticSkeleton).filter((sk) => sk.length >= 3);
  if (targetSkels.length === 0) return null;

  let bestMatch: { orig: string; score: number; isProperMatch: boolean } | null = null;

  for (let i = 0; i < swLen; i++) {
    const sw = sourceWords[i];
    const swIsCap = sw.orig[0] !== sw.orig[0].toLowerCase() && sw.orig[0] === sw.orig[0].toUpperCase();
    if (!isProperCandidate && !swIsCap && EN_STOPWORDS_NO_COGNATE.has(sw.lower)) continue;
    if (sw.lower.length < 3) continue;

    const enSkels = generateEnPhoneticStems(sw.lower)
      .map(toPhoneticSkeleton)
      .filter((sk) => sk.length >= 3);
    if (enSkels.length === 0) continue;

    let maxSim = 0;
    for (const tSk of targetSkels) {
      for (const eSk of enSkels) {
        const maxLen = Math.max(tSk.length, eSk.length);
        if (Math.abs(tSk.length - eSk.length) > Math.max(2, Math.floor(maxLen * 0.35))) continue;
        // Require same starting phoneme for very short words unless both are vowel-initial (e.g. Элис/Alice)
        const bothVowelStart = /^[aeiou]/.test(tSk) && /^[aeiou]/.test(eSk);
        if (maxLen <= 4 && tSk[0] !== eSk[0] && !bothVowelStart) continue;
        const dist = levenshtein(tSk, eSk);
        const sim = 1 - dist / maxLen;
        if (sim > maxSim) maxSim = sim;
      }
    }

    const bothCap = isProperCandidate && swIsCap;
    const minSim = bothCap ? 0.68 : swIsCap || isProperCandidate ? 0.74 : 0.78;
    if (maxSim < minSim) continue;

    const swRelPos = swLen > 1 ? i / (swLen - 1) : 0.5;
    const posDist = Math.abs(swRelPos - relPos);
    const cleanOrig = sw.orig.replace(/['’]s$/i, '');
    const score = maxSim * 100 + (bothCap ? 15 : 0) - posDist * 20;
    if (!bestMatch || score > bestMatch.score) {
      bestMatch = { orig: cleanOrig || sw.orig, score, isProperMatch: swIsCap };
    }
  }

  return bestMatch ? { orig: bestMatch.orig, isProperMatch: bestMatch.isProperMatch } : null;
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
      ch === '—' || ch === '–' || ch === '-' ||
      ch === '¡' || ch === '¿'
    ) {
      j--;
      continue;
    }
    return ch === '.' || ch === '!' || ch === '?' || ch === ':' || ch === ';' || ch === '…';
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
  const allMatches = Array.from(translatedText.matchAll(re));
  const totalMatches = allMatches.length;

  const tokens: ReverseToken[] = [];
  let cursor = 0;

  for (let mIdx = 0; mIdx < totalMatches; mIdx++) {
    const match = allMatches[mIdx];
    const surface = match[0];
    const start = match.index ?? 0;
    const relPos = totalMatches > 1 ? mIdx / (totalMatches - 1) : 0.5;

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
          englishDisplay: formatEnglishFallbackCase(surface, customHit.en),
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

    const isCap =
      surface[0] !== surface[0].toLowerCase() && surface[0] === surface[0].toUpperCase();
    const isAllCaps = surface.length > 1 && surface === surface.toUpperCase();
    const isMidSentenceCap = isCap && !isAllCaps && !isSentenceStartBefore(translatedText, start);

    // 2. Look up word in the reverse index (exact -> ё/accent folded -> morphology & derivation)
    const ref = lookupReverseToken(index, surface, sourceWords, relPos);

    // 3. Mid-sentence capitalized proper nouns & titles (e.g. Белый Кролик -> White Rabbit, Шерлок -> Sherlock)
    if (isMidSentenceCap && opts.skipProperNouns !== false) {
      const isProperPos = !ref || ref.entry.pos === 'noun' || ref.entry.pos === 'adj';
      if (isProperPos) {
        const aligned = alignUnmatchedToSourceEnglish(surface, lang, sourceWords, relPos, true);
        if (aligned && aligned.isProperMatch) {
          const plainDisplay = stripCombiningStress(surface);
          const syn = makeSyntheticVocab(surface, aligned.orig, 'noun', 0, lang);
          tokens.push({
            kind: 'fallback-en',
            surface,
            targetStressDisplay: surface,
            targetDisplay: plainDisplay,
            translitDisplay: lang === 'ru' ? transliterateRussian(surface, true) : '',
            translitPlainDisplay: lang === 'ru' ? transliterateRussian(surface, false) : '',
            englishDisplay: aligned.orig,
            englishGloss: aligned.orig,
            entry: syn,
            inflected: false,
            reason: 'above-level',
          });
          continue;
        }
        if (ref) {
          const srcHit = scoreEntryAgainstSource(ref.entry, sourceWords, relPos);
          const srcHitIsCap =
            Boolean(srcHit) &&
            srcHit!.orig[0] !== srcHit!.orig[0].toLowerCase() &&
            srcHit!.orig[0] === srcHit!.orig[0].toUpperCase();
          if (srcHitIsCap) {
            const stressedDisplay = lang === 'ru' ? applySurfaceCase(surface, ref.stressedSurface) : surface;
            const plainDisplay = stripCombiningStress(stressedDisplay);
            tokens.push({
              kind: 'fallback-en',
              surface,
              targetStressDisplay: stressedDisplay,
              targetDisplay: plainDisplay,
              translitDisplay: lang === 'ru' ? transliterateRussian(stressedDisplay, true) : '',
              translitPlainDisplay: lang === 'ru' ? transliterateRussian(stressedDisplay, false) : '',
              englishDisplay: srcHit!.orig,
              englishGloss: ref.entry.gloss,
              entry: ref.entry,
              inflected: ref.inflected,
              reason: 'above-level',
            });
            continue;
          }
        } else {
          tokens.push({ kind: 'unmatched', value: surface });
          continue;
        }
      }
    }

    // 4. Unmatched words: try phonetic proper-noun, untranslated English loanword & cognate alignment
    if (!ref) {
      const aligned = alignUnmatchedToSourceEnglish(surface, lang, sourceWords, relPos, isCap || isAllCaps);
      if (aligned) {
        const plainDisplay = stripCombiningStress(surface);
        const syn = makeSyntheticVocab(surface, aligned.orig, 'noun', 0, lang);
        const enDisp = aligned.isProperMatch
          ? aligned.orig
          : formatEnglishFallbackCase(surface, aligned.orig.toLowerCase());
        tokens.push({
          kind: 'fallback-en',
          surface,
          targetStressDisplay: surface,
          targetDisplay: plainDisplay,
          translitDisplay: lang === 'ru' ? transliterateRussian(surface, true) : '',
          translitPlainDisplay: lang === 'ru' ? transliterateRussian(surface, false) : '',
          englishDisplay: enDisp,
          englishGloss: aligned.orig,
          entry: syn,
          inflected: false,
          reason: 'above-level',
        });
        continue;
      }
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
        englishGloss: pickContextualEnglishGloss(entry, sourceWords, relPos),
        entry,
        isCustom: false,
        inflected,
      });
    } else {
      const enBase = pickContextualEnglishGloss(entry, sourceWords, relPos);
      tokens.push({
        kind: 'fallback-en',
        surface,
        targetStressDisplay: stressedDisplay,
        targetDisplay: plainDisplay,
        translitDisplay: trStress,
        translitPlainDisplay: trPlain,
        englishDisplay: formatEnglishFallbackCase(surface, enBase),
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
