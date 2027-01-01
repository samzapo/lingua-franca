# Data License (CC BY-SA 4.0)

This license applies **exclusively** to the adapted lexical and frequency dataset files distributed with **Mixlingual**:

- `public/packs/es.json` (English → Spanish opt-in pack, 11,580 entries, 10,950 with inflection tables)
- `public/packs/ru.json` (English → Russian opt-in pack, 21,028 entries, 19,451 with inflection tables)

> **Scope Separation:** This Creative Commons ShareAlike license does **not** apply to the proprietary **Mixlingual** application source code, UI design, translation-weaving algorithms, brand assets, tooling scripts (including `scripts/build_dictionary.py`, `scripts/build_spanish_dictionary.py`, and `scripts/clean_russian_dictionary.py`), or original documentation. Those remain licensed separately under [`LICENSE`](./LICENSE).

---

## License

The dataset files listed above are licensed under the **Creative Commons Attribution-ShareAlike 4.0 International License (CC BY-SA 4.0)**:

https://creativecommons.org/licenses/by-sa/4.0/

Under CC BY-SA 4.0, you are free to share and adapt these dataset files for any purpose, including commercial use, provided you give appropriate credit, link to the license, indicate changes made, and distribute any derivative datasets under the same CC BY-SA 4.0 license.

---

## Upstream Sources & Attribution

### Spanish Pack (`public/packs/es.json`)

- **Wiktionary / Kaikki.org:** Machine-readable English Wiktionary Spanish extract (`kaikki.org-dictionary-Spanish.jsonl.gz`) — https://kaikki.org/dictionary/Spanish/ — **CC BY-SA 4.0**.
- **FrequencyWords (OpenSubtitles 2018):** Spanish & English word frequency lists (`es_50k.txt`, `en_50k.txt`) from `hermitdave/FrequencyWords` — https://github.com/hermitdave/FrequencyWords — word lists under **CC BY-SA 4.0** (repository generator scripts under **MIT**).

### Russian Pack (`public/packs/ru.json`)

- **OpenRussian:** Russian dictionary CSV exports (`verbs.csv`, `nouns.csv`, `adjectives.csv`, `others.csv`) from `Badestrand/russian-dictionary` — https://en.openrussian.org · https://github.com/Badestrand/russian-dictionary — **CC BY-SA 4.0**.
- **FrequencyWords (OpenSubtitles 2018):** Russian & English word frequency lists (`ru_50k.txt`, `en_50k.txt`) from `hermitdave/FrequencyWords` — https://github.com/hermitdave/FrequencyWords — word lists under **CC BY-SA 4.0** (repository generator scripts under **MIT**).

---

## Summary of Modifications Made

### Spanish (`scripts/build_spanish_dictionary.py`)

1. Streamed Kaikki/Wiktionary Spanish entries and filtered out archaic, obsolete, rare, slang, non-standard, and form-of entries.
2. Applied curated `CORE_OVERRIDES` for ultra-high-frequency English → Spanish function words, pronouns, verbs, nouns, and adjectives.
3. Blended Spanish and English corpus frequencies (`(esFreq ** 0.55) * 2.2 + (enFreq ** 0.55) * 1.4`) to produce a smooth progressive rank ordering.
4. Extracted compact morphological tables (verb preterite/present/imperfect/imperative/gerund/participle, noun gender & plural, adjective gender/number agreement) and emitted `public/packs/es.json` (`{"version": 1, "lang": "es", "rows": [...]}`).

### Russian (`scripts/build_dictionary.py` + `scripts/clean_russian_dictionary.py`)

1. Normalized vowel stress marks to Unicode combining acute (`U+0301`) and stripped stray Latin lookalike characters.
2. Applied curated `CORE_OVERRIDES` and filtered noisy auto-extracted triggers and plural shadows.
3. Blended Russian and English corpus frequencies (`(ruFreq ** 0.55) * 2.2 + (enFreq ** 0.55) * 1.4`).
4. Cleaned 42 noisy/mistyped OpenRussian glosses (e.g., removing `"gapirish"`, fixing `"genetive"` → `"genitive"`, stripping `"Adjective of <lemma>, "` prefixes, clarifying `"голубой"`, `"замок"`, `"душ"`, `"пока"`, and pronoun glosses), pruned hijacking inflected/secondary English triggers (e.g., `"killed"` on `полечь`, `"minutes"` on `протокол`, `"welcome"` on `приём`, `"fine"` on `штраф`, `"fuck"` on `блядь`, `"safe"` on `сейф`, `"pick"` on `обглодать`, `"full"` on `наесться`, `"alone"` on `уединиться`, `"damn"` on `проклинать`, `"cool"` on `хладнокровный`), mapped `"appear"` → `появиться`, `"safe"` → `безопасный`, and `"clean"` → `чистый`, corrected noun/verb inflection tables (`оружие`, `родители`, `люди`, `год`, `спешить`), and packed into `public/packs/ru.json` (`{"version": 1, "lang": "ru", "rows": [...]}`).
