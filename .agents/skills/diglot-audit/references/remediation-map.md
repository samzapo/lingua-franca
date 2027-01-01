# Defect → Source Remediation Map

Fix defects at their architectural root cause rather than adding sentence-specific
special cases. Always follow with targeted unit tests using approved public-domain
or original synthetic sentences.

## Forward Diglot Defects

| Defect Class | Primary File(s) | What to Check / Change |
| :--- | :--- | :--- |
| Awkward multi-word idiom, contraction, or clock-time phrasing | `src/vocab/phrases.ts` (Russian), `src/vocab/phrases-es.ts` (Spanish) | Add or reorder whole-phrase triggers, rank cutoffs, and grammar notes. |
| Verb conjugation, tense collapsing (`be + V-ing`, `had been`), modal negation, imperatives | `src/vocab/weaver.ts` | Check `pickVerbForm`, subject/tense cue tracking, and auxiliary-collapsing rules. |
| Dangling English articles (`a`/`an`/`the`) before translated Russian nouns | `src/vocab/weaver.ts` | Verify article-absorption window covers `article + [adj] + noun` and active custom entries, while leaving untranslated nouns untouched. |
| Noun case after prepositions or adjective/possessive agreement | `src/vocab/weaver.ts` | Check preposition-case mapping, noun-noun compound guards, and plural/gender agreement logic. |
| Proper nouns, Roman numerals, acronyms, or hyphenated tokens falsely woven | `src/vocab/weaver.ts` | Check `skipProperNouns`, Roman-numeral heading guard, all-caps/time guards, and hyphen tokenization. |
| Trigger hijacks, POS-mismatched stemming, noisy/typoed glosses, missing forms | `scripts/clean_russian_dictionary.py`, `scripts/build_dictionary.py`, `scripts/build_spanish_dictionary.py`, `public/packs/<lang>.json` | Prune hijacking `en` triggers, fix glosses/inflection tables, regenerate pack, and update `DATA_LICENSE.md` modification log. |

## Reverse Diglot Defects

| Defect Class | Primary File(s) | What to Check / Change |
| :--- | :--- | :--- |
| Common closed-class words, pronouns, comparatives, or core aspectual verbs unmatched | `src/vocab/reverseDiglot.ts` | Add missing forms to `RU_CLOSED_FORMS` / `ES_CLOSED_FORMS` with accurate stress marks and rank hints (lowest rank wins ties in both `exact` and `folded` maps). |
| Inflected verbs, reflexives, participles, gerunds, derived adverbs/adjectives, or hyphenated indefinites unmatched | `src/vocab/reverseDiglot.ts` | Extend `lookupRuVerbBase`, participle/gerund/derived analyzers, hyphenated `-то`/`-нибудь`/`-либо` handling, and Spanish plural/feminine rules. |
| High-rank adjective/homograph beating a common verb or noun | `src/vocab/reverseDiglot.ts` | Disambiguate homographs by comparing participle/verb base rank vs. high-rank lexicalized hits. |
| Wrong English fallback gloss (obscure synonym, wrong inflection, wrong proximity, lowercase `"i"`, multi-word gloss) | `src/vocab/reverseDiglot.ts` | Audit `pickContextualEnglishGloss` (`gloss` vs. `en` precedence, irregular English inflections, strict suffix matching, relative position weighting, standalone `"i"` → `"I"`). |
| Transliterated proper nouns or transparent cognates forcing paragraph fallback | `src/vocab/reverseDiglot.ts` | Check `isSentenceStartBefore` (including ASCII `-`, `—`, `–`), abbreviation mapping, and phonetic/cognate alignment against `sourceEnglish`. |
| Missing stress marks (`U+0301`) on kept Russian words | `src/vocab/reverseDiglot.ts`, `public/packs/ru.json` | Ensure `RU_CLOSED_FORMS` and stem-matched forms restore stressed forms whenever known; fix pack-level stress gaps in `scripts/clean_russian_dictionary.py`. |
| Dropped sentences or repetition loops from on-device OPUS-MT | `src/vocab/neural.worker.ts` | Split paragraphs into single sentences (abbreviation-safe), apply `repetition_penalty` / `no_repeat_ngram_size`, and tune `max_new_tokens`. Re-run audit with `--regen-cache` afterward. |
| Paragraph fallback gating or custom-entry priority bugs | `src/main.ts`, `src/vocab/reverseDiglot.ts` | Verify `hasUnmatchedTarget`, `hasMissingActiveCustom`, and `populateNeuralBlockContent` preserve all `AGENTS.md` reader invariants. |

## Verification After Fixing

```bash
npm run check:licensing && npm test && npm run build
```

Then re-run `node .agents/skills/diglot-audit/scripts/run_audit.mjs` with the same
flags and `--cache` to verify measurable improvements and check for regressions.
