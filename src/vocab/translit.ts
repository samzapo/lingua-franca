const BASE_MAP: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'yo',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'shch',
  ъ: '',
  ы: 'y',
  ь: "'",
  э: 'e',
  ю: 'yu',
  я: 'ya',
};

const VOWELS_AND_SOFT = new Set(['а', 'е', 'ё', 'и', 'о', 'у', 'ы', 'э', 'ю', 'я', 'ь', 'ъ']);

/**
 * Readable learner-friendly Russian transliteration.
 * Uses 'ye' for word-initial or post-vowel 'е', and preserves U+0301 stress marks when requested.
 */
export function transliterateRussian(input: string, keepStress = true): string {
  const src = keepStress ? input : input.replace(/\u0301/g, '');
  let out = '';

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '\u0301') {
      if (keepStress) out += '\u0301';
      continue;
    }

    const lower = ch.toLowerCase();
    const isUpper = ch !== lower && ch.toLowerCase() !== ch.toUpperCase();

    let mapped = BASE_MAP[lower];
    if (mapped === undefined) {
      out += ch;
      continue;
    }

    // Use "ye" for initial / post-vowel / post-sign "е"
    if (lower === 'е') {
      const prev = i > 0 ? src[i - 1] : '';
      const prevBase = prev === '\u0301' && i > 1 ? src[i - 2].toLowerCase() : prev.toLowerCase();
      if (i === 0 || prevBase === '-' || prevBase === ' ' || VOWELS_AND_SOFT.has(prevBase)) {
        mapped = 'ye';
      }
    }

    if (isUpper && mapped.length > 0) {
      mapped = mapped[0].toUpperCase() + mapped.slice(1);
    }
    out += mapped;
  }

  return out;
}

/**
 * Apply capitalization pattern of `source` onto `target`.
 * - "WORD" (len > 1) -> "СЛОВО"
 * - "Word" -> "Слово"
 * - "I" (single letter) -> "Я"
 * - "word" -> "слово"
 */
export function matchCase(source: string, target: string): string {
  if (!source || !target) return target;
  const isAllUpper =
    source.length > 1 && source === source.toUpperCase() && source !== source.toLowerCase();
  if (isAllUpper) {
    return target.toUpperCase();
  }
  const first = source[0];
  if (first === first.toUpperCase() && first !== first.toLowerCase()) {
    // Handle single-letter Russian words or normal capitalized words
    return target[0].toUpperCase() + target.slice(1);
  }
  return target;
}
