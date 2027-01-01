# lingua-franca

A **progressive diglot ebook reader** that smoothly weaves target-language vocabulary into English ebooks — **currently supporting Russian**, with an architecture designed to expand cleanly to additional language packs.

Open a DRM-free `.epub`, `.mobi`, `.prc`, `.azw`, `.html`, or `.txt` file locally and adjust a single slider from **0% to 100%** target-language coverage. Zero backend required.

## Highlights

- **Pure client-side ebook reader:** Parses EPUB 2 & EPUB 3 ZIP archives (`container.xml`, `.opf`, `toc.ncx` & `nav.xhtml` chapter titles, Store/Deflate via native `DecompressionStream`), DRM-free PalmDOC LZ77 and uncompressed MOBI ebooks (UTF-8 and Windows-1252, EXTH metadata, chapter detection, inline emphasis), plus `.html` and `.txt` files.
- **Instant-boot Russian lexicon (21,000+ entries):** Boots immediately with the top 1,000 core entries (~48 KB gzip) and silently upgrades to the full **21,028-entry lexicon** (~1.09 MB gzip, **19,451 entries with full conjugation/declension tables** and Unicode `U+0301` vowel stress marks).
- **0% → 100% book coverage slider:** Dynamically computes the exact frequency rank cutoff for the active book so `25%`, `50%`, `70%`, `85%`, and `100%` translate smoothly across the entire dictionary — never capped at 1,000 words.
- **Whole-phrase, contraction & grammar agreement engine:**
  - Multi-word phrases & idioms (*"I've just"* → `я то́лько что`, *"What does that mean"* → `что э́то зна́чит`, *"a little different"* → `немно́го друго́й`, *"next to them"* → `ря́дом с ни́ми`, *"last night"* → `про́шлой но́чью`, etc.).
  - English contractions (`I'm`, `I've`, `don't`, `didn't`, `can't`, `won't`, `it's`, `he's`, `she's`, `we're`, `they're`, etc.) while keeping possessives and mid-sentence proper nouns intact.
  - Morphological agreement in Russian: verb past/present-future/imperative conjugations, noun gender and case declensions, and adjective gender/number agreement (e.g., `she said` → `она́ сказа́ла`, `in the city` → `в го́роде`, `with friends` → `с друзья́ми`, `big eyes` → `больши́е глаза́`, `to open` → `откры́ть`).
- **Interactive gloss cards & vocabulary drawer:** Hover or tap any translated word or phrase for stress mark, transliteration, English gloss, grammar badge, rank, occurrence count, **Listen** (`ru-RU` pronunciation via native Android TTS or Web Speech API), **Peek EN**, and **Skip**.
- **Select-to-translate & personal custom dictionary:** Highlight any word or phrase in the reader (including mixed target-language + English selections — original English is recovered automatically) for an instant local draft or one-tap Neural AI translation, edit it, and click **+ Add to Dictionary** to apply it everywhere immediately.
- **Comfortable reading modes:** Continuous Scroll or Page Turn spread, 4 themes (Ivory / White / Sepia / Dark Night), highlight styles (Tint / Underline / Plain), inline `<ruby>` transliteration, inline English glosses, and typography controls.
- **Full on-device persistence:** Imported books and samples are stored in **IndexedDB** under a **Saved on this device** shelf with progress bars. Refreshing or reopening resumes the exact book, chapter, scroll/page position, settings, skipped/pinned words, and personal custom dictionary (`localStorage` + IndexedDB backup).

## On-Device Neural AI

An opt-in **Neural AI** toggle provides full-sentence translation for `100%` fluent reading mode and snippet translation:

- Uses `@huggingface/transformers` with the quantized `Xenova/opus-mt-en-ru` (`q8` ONNX) conversion of `Helsinki-NLP/opus-mt-en-ru`.
- **One-time ~110 MB download:** Model weights are downloaded directly from the Hugging Face CDN **only when you turn Neural AI on** and cached locally on your device.
- **Non-blocking Web Worker:** Runs ONNX Runtime WASM compilation and greedy decoding (`num_beams: 1`) off the main thread, translating only the visible page on demand with tap-to-peek original English.

## On-Device Privacy

lingua-franca has **no developer backend or user accounts**:

- Your ebooks, reading progress, settings, skipped/pinned words, and custom dictionary remain **100% on your device** (`localStorage` + `IndexedDB`).
- When Neural AI is enabled, sentence text is translated locally on your device — never sent to a developer server.
- Advertising is **disabled by default** in source builds. If enabled in a Google Play store build, consent choices are handled via Google UMP (**Settings → Privacy Options**).

See the standalone [`public/privacy.html`](./public/privacy.html) Privacy Policy for full details.

## Development

```bash
npm install
npm test
npm run build
npm run dev
```

Rebuild the Russian dictionary datasets from OpenRussian CSVs and FrequencyWords lists:

```bash
python3 scripts/build_dictionary.py <path_to_openrussian_dir>
```

## Android / Capacitor Build

lingua-franca packages as a native Android app via **Capacitor** (targeting Android 16 / API 36) with native Android text-to-speech (`@capacitor-community/text-to-speech`), hardware back-button handling (`@capacitor/app`), and optional AdMob/UMP support (`@capacitor-community/admob`, disabled by default):

```bash
npm run build
npx cap sync android
npx cap open android
```

For signing, SDK setup, Google Play Console submission, optional AdMob activation, `app-ads.txt`, and update workflows, see [`docs/PLAY_STORE_LAUNCH.md`](./docs/PLAY_STORE_LAUNCH.md).

## GitHub Pages Deployment

Pushes to `main` run `.github/workflows/deploy-pages.yml` (Node 22, `npm ci`, `npm test`, `npm run build`) and publish `dist/` via GitHub Pages Actions. Enable **Settings → Pages → Build and deployment → Source: GitHub Actions** once in the repository settings.

## Attribution & Licensing

Application source code and adapted open-data dictionary files are **strictly separated** so open-data ShareAlike obligations apply only to the dataset files and never to the application codebase:

- **Application Source Code (`LICENSE`):** Proprietary — All Rights Reserved (`Copyright (c) 2027 samzapo`). Covers source code, algorithms, UI design, brand assets, tooling scripts, and original documentation. See [`LICENSE`](./LICENSE).
- **Adapted Dictionary Datasets (`DATA_LICENSE.md`):** Licensed under **Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)**, scoped strictly to `src/vocab/russian-core.json` and `public/data/russian-dict.json`. Derived from:
  - [OpenRussian](https://en.openrussian.org) (`Badestrand/russian-dictionary`, **CC BY-SA 4.0**).
  - [FrequencyWords](https://github.com/hermitdave/FrequencyWords) (OpenSubtitles 2018 frequency lists under **CC BY-SA 4.0**; repository generator scripts under **MIT**).
  - See [`DATA_LICENSE.md`](./DATA_LICENSE.md) for the exact modification log.
- **Third-Party Libraries, Models & Public-Domain Texts (`THIRD_PARTY_NOTICES.md`):** Includes `@huggingface/transformers` (Apache-2.0), `Helsinki-NLP/opus-mt-en-ru` / `Xenova/opus-mt-en-ru` (CC-BY 4.0), Capacitor core/plugins (MIT), Vite/Vitest (MIT), TypeScript (Apache-2.0), and three public-domain sample excerpts. See [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md).
- **Privacy Policy:** [`public/privacy.html`](./public/privacy.html).
