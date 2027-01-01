# Audit Mix Levels, Metrics & Linguistic Review Rubric

## 1. Mode-Specific Mix Levels

Why forward and reverse modes use different default percentages:

- **Forward Diglot (`25%, 50%, 70%, 85%`)** starts from English prose and weaves
  in target-language words up to the rank cutoff. Lower-to-mid levels (`25%–50%`)
  are where learners spend most of their early reading time and where function-word
  collisions (articles, `am`/`is`/`are`, `like`, `to`, Roman numeral `I`,
  contractions) stand out immediately. `70%` is the active-reading sweet spot, and
  `85%` catches noisy mid/low-frequency dictionary triggers.
- **Reverse Diglot (`50%, 70%, 85%, 95%`)** starts from a fluent neural
  target-language sentence and swaps rare words *above* the rank cutoff back to
  English. At `50%`, heavy English fallback stresses `pickContextualEnglishGloss`,
  English irregular inflection matching, and closed-class coverage. `70%` and `85%`
  are the primary reading bands where TRUE Reverse retention and proper-noun
  alignment decide whether paragraphs stay fluent. `95%` exposes deep dictionary
  gaps and missing stress marks right before `100%`.

## 2. Quantitative Metrics Reported

### Forward Diglot Counters
- **Woven % / Total Words / Switch Density (`avg switches/para`):** Measures how
  closely actual woven coverage tracks the target slider percentage and whether
  sentences chop awkwardly between languages.
- **Dangling Articles before Target Nouns (`ru` only):** English `a`/`an`/`the`
  remaining immediately before a translated Russian noun/adj+noun span.
- **Bare Present Copula / Stray Auxiliaries (`ru` only):** Unwanted `есть`/`быть`
  or untranslated auxiliary bleed in Russian present-tense / passive constructions.
- **All-Caps / Roman Numeral / Clock-Time Guards:** Acronyms (`AM`, `PM`, `US`,
  `AI`, `TV`), headings (`Chapter I`, `Part II`), or `3:15 AM` mistakenly woven
  as ordinary words (e.g., `AM` → `есть` or `I` → pronoun in a heading).
- **Missing Stress Marks (`ru` only):** Multisyllabic Cyrillic target tokens
  (`>= 2` vowels, no `ё`) missing combining acute `U+0301`.
- **Single-Word vs. Phrase Ratio:** Tracks whether multi-word phrase rules are
  firing as expected rather than fragmenting into word-by-word calques.

### Reverse Diglot Counters
- **TRUE Reverse Diglot Retention (`trueReverse / totalParas`):** Percentage of
  paragraphs with **zero** `unmatched` target tokens. Any paragraph with even one
  `unmatched` token falls back to forward Diglot in `src/main.ts` to protect the
  invariant that unhighlighted words are strictly English.
- **Kept L2 % / Swapped EN % / Unmatched L2 %:** Shows whether the actual L2
  density aligns smoothly across `50% → 70% → 85% → 95%` and tracks unmatched
  tokens split by lowercase vs. capitalized (proper nouns / sentence openers).
- **Lowercase `"i"` Fallbacks:** Should always be `0` (`"i"` → `"I"`).
- **Target-Script Leak in EN Fallbacks:** Any target-script characters appearing
  inside `englishDisplay` (should always be `0`).
- **Multi-Word EN Fallbacks:** Flags verbose gloss leaks like `"went out"` or
  `"be able"` swapped inline where a single English word should appear.
- **Missing Stress Marks on Kept L2 (`ru` only):** Multisyllabic kept Russian
  words lacking `U+0301` (excluding words containing `ё`).
- **OPUS-MT Quality Flags (cached source check):**
  - *Possible truncation:* `targetWords / sourceWords < 0.45` (on sentences with
    `>= 12` source words).
  - *Repetition loop:* Any repeated 3-gram occurring `>= 2` times in one
    paragraph.

## 3. Manual / Self-Supervised Qualitative Rubric

Always read at least **8–12 concrete rendered paragraphs** across the sampled
chapters and levels, asking:

1. **Would a learner stay in flow?** Flag jarring calques, wrong word order, or
   literal word-by-word splits where a phrase entry exists.
2. **Are grammatical forms correct?** Check verb tense/person/gender, noun case
   after prepositions, adjective/possessive agreement, reflexive endings, and
   Spanish `al`/`del` contractions.
3. **Are dictionary meanings contextually right?** Look for secondary/obscure
   `en` triggers hijacking common words (forward) or obscure `en[0]` definitions
   replacing common meanings (reverse).
4. **Are proper nouns and acronyms protected?** Check mid-sentence capitalized
   names, titles, abbreviations, Roman numerals, and dialogue openers after
   hyphens or em-dashes (`- ...`, `— ...`).
5. **Are Mixlingual reader invariants preserved?**
   - Unhighlighted words are strictly English.
   - `.fallback-en-word` swaps are natural English words in context.
   - Stress marks (`U+0301`) and transliterations remain clean for Cyrillic packs.
   - No `0%`–`100%` regressions when fixing an edge case at a single level.
