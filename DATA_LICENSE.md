# Data License — CC BY-SA 4.0

This notice governs the **adapted lexical and frequency datasets** distributed with **lingua-franca**. It is intentionally separated from the proprietary application source code license in [`LICENSE`](./LICENSE).

## Scope

The **Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)** license applies **strictly** to the following adapted data files (and any future language-pack data files derived from ShareAlike sources):

- `src/vocab/russian-core.json` — Top 1,000 core Russian entries for instant initial boot (~205 KB raw, ~48 KB gzip).
- `public/data/russian-dict.json` — Full 21,028-entry Russian lexicon (~5.55 MB raw, ~1.09 MB gzip; 19,451 entries with packed inflection tables).

**Not covered by CC BY-SA 4.0:** The lingua-franca application source code, parsing/weaving/agreement algorithms, UI components, styles, documentation, brand assets, and the standalone generator script `scripts/build_dictionary.py` are original works owned by `samzapo` and licensed exclusively under [`LICENSE`](./LICENSE). Loading, parsing, or displaying CC BY-SA 4.0 JSON datasets at runtime does not place the application code under ShareAlike terms.

## License Text

The datasets listed above are licensed under:

- **Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)**
- Legal code and summary: https://creativecommons.org/licenses/by-sa/4.0/

You are free to share and adapt these **dataset files** for any purpose, including commercially, provided you give appropriate attribution, provide a link to the license, indicate if changes were made, and distribute your contributions to those datasets under the same CC BY-SA 4.0 license.

## Upstream Data Sources & Attribution

### 1. OpenRussian Dictionary

- **Project:** OpenRussian — https://en.openrussian.org
- **Source Repository:** `Badestrand/russian-dictionary` — https://github.com/Badestrand/russian-dictionary
- **Source Files Used:** `verbs.csv`, `nouns.csv`, `adjectives.csv`, `others.csv`
- **Upstream License:** CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/)
- **Contribution:** Russian lemmas, vowel stress positions, part-of-speech labels, English glosses, and morphological inflection tables (verb past/present-future/imperative conjugations, noun gender and case declensions, adjective gender/number/short/comparative forms).

### 2. FrequencyWords (OpenSubtitles 2018)

- **Source Repository:** `hermitdave/FrequencyWords` — https://github.com/hermitdave/FrequencyWords
- **Source Files Used:** `ru_50k.txt` and `en_50k.txt` (OpenSubtitles 2018 corpus frequency lists)
- **Upstream Licenses:**
  - **Data / frequency lists:** CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/)
  - **Repository scripts / generator code:** MIT License (https://opensource.org/licenses/MIT)
- **Contribution:** Corpus frequency counts used to blend Russian and English word-importance rankings.

## Summary of Modifications

The following transformations were performed on the upstream datasets by `scripts/build_dictionary.py` to produce `src/vocab/russian-core.json` and `public/data/russian-dict.json`:

1. **Stress mark normalization (`U+0301`):** Converted OpenRussian apostrophe stress markers (`'` / `’` after vowels) and any accidental Latin accented lookalikes into Unicode combining acute accent characters (`U+0301`), retaining the first listed variant when multiple alternatives existed and deriving both stressed (`ruStress`) and unstressed (`ru`) forms.
2. **Russian + English corpus frequency blending:** Ranked mapped entries using a blended score combining OpenSubtitles Russian and English word counts (`ruFreq**0.55 * 2.2 + bestEnFreq**0.55 * 1.4`, with a small source-order tie-breaker when both counts are zero), while placing curated high-frequency function words and core overrides in the top rank band.
3. **Gloss cleanup & trigger filtering:** Stripped parenthetical/bracketed annotations and leading English prefixes (`to `, `be `, `a `, `an `, `the `) from `translations_en`; truncated display glosses to concise short forms (up to two primary terms, max 60 characters); excluded multi-word glosses, noisy tokens, ambiguous auto-claimed words, and conflicting pluralized/gerund/participle triggers so the highest-scoring Russian lemma claims each unclaimed English word.
4. **Inflection-table packing:** Filtered to single-word entries and packed morphological forms into compact positional arrays—verbs (11 forms: past m/f/n/pl, present-future 1sg–3pl, imperative sg), nouns (gender + 10 case/number forms), and adjectives (8 forms: f/n/pl nominative, short m/f/n/pl, comparative), reclassifying non-declining adjective CSV rows as adverbs/other (`d`).
5. **Core/full JSON split & capping:** Deduplicated entries by `(lemma, pos)`, capped the output at up to 26,000 ranked entries (currently 21,028 entries, 19,451 with inflection tables), serialized compact positional JSON rows, and split them into:
   - `src/vocab/russian-core.json` (top 1,000 entries, bundled for instant initial boot)
   - `public/data/russian-dict.json` (full lexicon, lazy-loaded at runtime)

## Rebuilding the Datasets

To regenerate the CC BY-SA 4.0 datasets from upstream sources:

```bash
python3 scripts/build_dictionary.py <path_to_openrussian_dir>
```

Place `verbs.csv`, `nouns.csv`, `adjectives.csv`, `others.csv`, `ru_50k.txt`, and `en_50k.txt` inside `<path_to_openrussian_dir>`.

## Compliance & Distribution Note

When redistributing **lingua-franca** (including web deployments and Android app packages), retain this `DATA_LICENSE.md` notice and expose accessible attribution inside the application (e.g., **About / Licenses**), along with a link to https://creativecommons.org/licenses/by-sa/4.0/.
