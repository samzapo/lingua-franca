---
name: diglot-audit
description: >-
  Run multi-pass, self-supervised linguistic and structural audits of Mixlingual's
  forward Diglot and Reverse Diglot engines for a target book and language pack
  (`ru` or `es`) across mode-appropriate mix levels. Use whenever evaluating
  weaving quality, hunting inflection/agreement/article/gloss/unmatched-token
  defects, benchmarking a dictionary or grammar fix, or auditing a user-supplied
  or public-domain book.
---

# Diglot & Reverse Diglot Iterative Self-Audit

Systematically measure, inspect, fix, and re-verify Mixlingual's **forward Diglot**
and **Reverse Diglot** output on a target book and language pack across multiple
appropriate mix levels, without polluting the Git repository with private book
content or temporary artifacts.

> **Licensing Prerequisite:** Before auditing a private/user-uploaded ebook,
> activate and follow `.agents/skills/content-licensing-guard/SKILL.md`. Keep
> audit caches, reports, and book paths strictly outside the repository (the
> bundled runner defaults to `os.tmpdir()`). Any regression tests, code comments,
> or commit messages added during fixes must use only approved public-domain
> samples (`src/samples/books.ts`) or original synthetic prose.

## Default Mix Levels by Mode

Mix levels align with Mixlingual's UI presets (`25%`, `50%`, `70%`, `85%`, `100%`)
and exercise the transitions that matter most for each mode:

| Mode | Default Levels | What Each Band Tests |
| :--- | :--- | :--- |
| **Forward Diglot** (`--mode forward`) | **`25, 50, 70, 85`** | `25%`: ultra-common function words, pronouns, copula, contractions. `50%`: English↔L2 boundary, articles, prepositions, core verbs. `70%`: active-reading sweet spot (phrases, verb tense, adj+noun agreement, possessive agreement). `85%`: deep content triggers, rare dictionary noise, POS-mismatched stemming. *(Add `100` when auditing full-pack noise.)* |
| **Reverse Diglot** (`--mode reverse`) | **`50, 70, 85, 95`** | `50%`: heavy English fallback swapping, contextual gloss accuracy, irregular English inflections, keeping closed-class L2 grammar intact. `70%`: typical Reverse Diglot learner sweet spot, proper-noun/cognate handling, TRUE Reverse retention vs. forward fallback. `85%`: high-immersion inflection/participle/derived-word coverage & stress marks. `95%`: near-full L2 dictionary completeness right before `100%`. |
| **Both** (`--mode both`) | Forward `25,50,70,85` + Reverse `50,70,85,95` | Full side-by-side audit of both engines on the same sampled chapters. |

Pass `--levels <csv>` to override (for example, `--levels 50,60,70` for a focused
mid-range pass).

## Running the Automated Audit Harness

Use [run_audit.mjs](./scripts/run_audit.mjs) to parse the book, compute exact
book-relative rank cutoffs via `buildCumulativeCoverage` / `rankCutoffForPercent`,
cache on-device OPUS-MT translations outside the repo (for Reverse mode), and
emit a structured report with quantitative metrics and annotated sample passages.

### Quick Examples

```bash
# Forward Diglot audit on a built-in public-domain sample (Russian)
node .agents/skills/diglot-audit/scripts/run_audit.mjs \
  --lang ru --mode forward --book sample_alice

# Full Reverse Diglot audit on Spanish across custom levels
node .agents/skills/diglot-audit/scripts/run_audit.mjs \
  --lang es --mode reverse --book sample_alice --levels 50,70,85,95

# Audit both modes on an external local ebook (never copied into the repo)
node .agents/skills/diglot-audit/scripts/run_audit.mjs \
  --lang ru --mode both --book /path/to/local/book.epub \
  --chapters auto --paras 10 \
  --cache /tmp/mixlingual-audit/book_ru_cache.json \
  --out /tmp/mixlingual-audit/book_ru_report.txt
```

### Supported Flags

- `--lang <ru|es>`: Target language pack under `public/packs/<lang>.json` (default: `ru`).
- `--mode <forward|reverse|both>`: Engine(s) to audit (default: `both`).
- `--book <sampleId|absPath>`: Built-in sample ID (`sample_alice`, `sample_wild`, `sample_pride`) or path to an external `.epub`, `.mobi`, `.prc`, `.azw`, `.html`, or `.txt` file (default: `sample_alice`).
- `--levels <csv>`: Optional comma-separated percentages (overrides mode defaults).
- `--chapters <auto|csv>`: `auto` samples up to 5 evenly spaced content chapters, or pass 0-based indices like `0,1,4` (default: `auto`).
- `--paras <N>`: Paragraphs sampled per chapter with length `>= 35` chars (default: `10`).
- `--cache <path>`: JSON cache path for OPUS-MT Reverse mode translations (default: `<tmpdir>/mixlingual-audit/<book>-<lang>-neural.json`). Reuse the same cache across Pass 1 → Pass 2 → Pass 3 so re-audits complete in ~1–2 seconds.
- `--out <path>`: Output report path (default: `<tmpdir>/mixlingual-audit/<book>-<lang>-<mode>-report.txt`).
- `--no-neural`: Skip running OPUS-MT if no cache exists (useful for forward-only or cached-only runs).
- `--regen-cache`: Force regeneration of the neural translation cache (use after changing sentence splitting or decoding params in `src/vocab/neural.worker.ts`).

## Iterative Self-Audit Loop (2–3 Passes)

1. **Pass 0 — Baseline Capture**
   - Run `run_audit.mjs` and save the baseline metrics table (keep the baseline report path for before/after comparison).
   - Inspect **both** summary counts and actual rendered paragraphs at every sampled mix level. Do not rely on aggregate coverage alone.

2. **Diagnose Using the Rubric**
   - Read [metrics-and-rubric.md](./references/metrics-and-rubric.md) and evaluate every red flag:
     - **Forward mode:** stray copulas/auxiliaries, dangling English articles before translated nouns (for article-less languages like Russian), trigger hijacks, POS-mismatched stemming, missing inflections/agreements, lowercase/uppercase glitches, Roman-numeral/acronym/clock-time misfires, unnatural code-switching.
     - **Reverse mode:** low TRUE Reverse Diglot retention (paragraphs falling back to forward mode due to `unmatched` tokens), stray unhighlighted target words, poor English fallback glosses (obscure synonyms, wrong inflection, wrong word proximity, lowercase `"i"`), high-rank homographs beating common verbs/nouns, missing stress marks on kept multisyllabic words, proper nouns/cognates left unmatched, OPUS-MT truncation or repetition loops.

3. **Apply Root-Cause Fixes**
   - Use [remediation-map.md](./references/remediation-map.md) to fix the right layer (weaver, phrase table, reverse analyzer, neural worker, or dictionary build/clean script) rather than patching individual book sentences.
   - Add regression tests using **only** `src/samples/books.ts` passages or original synthetic sentences.

4. **Pass 2 / Pass 3 — Re-Audit & Self-Supervise**
   - Re-run `run_audit.mjs` with the **same `--cache`** for apples-to-apples comparison (use `--regen-cache` if you also changed `src/vocab/neural.worker.ts`).
   - Read the updated report critically for **newly introduced regressions** (e.g., over-eager stemming, wrong homograph chosen, lost stress marks, worsened readability at another mix level).
   - Stop once key defect counters plateau near zero and rendered samples read naturally across all mix levels (typically 2–3 passes).

5. **Final Verification & Cleanup**
   - Run `npm run check:licensing && npm test && npm run build`.
   - Complete browser verification per `AGENTS.md` if runtime behavior or UI changed.
   - Delete temporary private-book caches/reports from `<tmpdir>/mixlingual-audit/` when finished (unless the user asked to keep them).
   - Report a concise **before/after metrics table** across all audited mix levels, root-cause fixes made, synthetic/public-domain illustrative examples, and verification status.
