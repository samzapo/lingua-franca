# lingua-franca

A **progressive diglot ebook reader** that smoothly weaves target-language vocabulary into English ebooks — with **opt-in downloadable language packs** (**Spanish** and **Russian** currently available; starts with none installed so initial download stays minimal).

Open a DRM-free `.epub`, `.mobi`, `.prc`, `.azw`, `.html`, or `.txt` file locally, download the language pack(s) you want, and adjust a single slider from **0% to 100%** target-language coverage. Zero backend, zero ads, zero tracking.

## Highlights

- **Opt-in language packs (starts empty, cached offline):**
  - **Spanish (`es`, ~0.3 MB gzip):** **11,580 entries** (**10,950 with conjugations, gender & plurals**), derived from Kaikki / English Wiktionary (`CC BY-SA 4.0`).
  - **Russian (`ru`, ~1.1 MB gzip):** **21,028 entries** (**19,451 with conjugations, noun cases, adjectives & `U+0301` stress marks**), derived from OpenRussian (`CC BY-SA 4.0`).
  - Download only what you need; packs are cached in **IndexedDB** for full offline use and can be removed anytime.
- **Pure client-side ebook reader:** Parses EPUB 2 & EPUB 3 ZIP archives (`container.xml`, `.opf`, `toc.ncx` & `nav.xhtml` chapter titles, Store/Deflate via native `DecompressionStream`), DRM-free PalmDOC LZ77 and uncompressed MOBI ebooks (UTF-8 and Windows-1252, EXTH metadata, chapter detection, inline emphasis), plus `.html` and `.txt` files.
- **0% → 100% book coverage slider:** Dynamically computes the exact frequency rank cutoff for the active book so `25%`, `50%`, `70%`, `85%`, and `100%` translate smoothly across the full active dictionary.
- **Whole-phrase, contraction & grammar agreement engine:**
  - Spanish & Russian multi-word phrases/idioms, contractions (`I'm`, `I've`, `don't`, `didn't`, `can't`, `won't`, etc.), clock times, prepositional contractions/cases (`al`, `del`, `en la ciudad`, `в го́роде`, `с друзья́ми`), verb conjugations, and gender/number agreement.
- **Interactive gloss cards & vocabulary drawer:** Hover or tap any translated word or phrase for gloss, grammar badge, rank, occurrence count, **Listen** (`es-ES` / `ru-RU` via native Android TTS or Web Speech API), **Peek EN**, and **Skip**.
- **Select-to-translate & personal custom dictionary:** Highlight any word or phrase in the reader (including mixed-language selections — original English is recovered automatically) for an instant draft or one-tap Neural AI translation, saved per language.
- **Comfortable reading modes:** Continuous Scroll or Page Turn spread, 4 themes (Ivory / White / Sepia / Dark Night), highlight styles (Tint / Underline / Plain), inline `<ruby>` transliteration (for Cyrillic packs), inline English glosses, and typography controls.
- **Full on-device persistence:** Imported books and samples are stored in **IndexedDB** with progress bars; settings, skipped/pinned words, and custom dictionaries are persisted independently per language.

## On-Device Neural AI & Reverse Diglot

An opt-in **Neural AI** toggle provides fluent full-sentence translation with **Reverse Diglot** level filtering:

- Uses `@huggingface/transformers` with quantized Helsinki-NLP OPUS-MT conversions (`Xenova/opus-mt-en-es` for Spanish, `Xenova/opus-mt-en-ru` for Russian).
- **Reverse Diglot (0%–100% slider):** Annotates every word in the fluent Neural translation using the installed language pack in memory (zero extra download), restoring Russian stress marks, transliteration, frequency rank, and word-level gloss cards. At `< 100%`, rare words above the slider cutoff swap back to English inside the target-language grammar (tap a fallback word to **Show** target or **Learn**/pin it; tap **EN** on any paragraph to peek at the original English). Dragging the slider re-weaves cached Neural pages instantaneously.
- **One-time ~110 MB download:** Model weights are downloaded directly from the Hugging Face CDN **only when you turn Neural AI on** and cached locally on your device.
- **Non-blocking Web Worker:** Runs ONNX Runtime WASM compilation and greedy decoding (`num_beams: 1`) off the main thread, translating only the visible page on demand.

## On-Device Privacy

lingua-franca has **no developer backend or user accounts**:

- Your ebooks, reading progress, settings, skipped/pinned words, and custom dictionary remain **100% on your device** (`localStorage` + `IndexedDB`).
- When Neural AI is enabled, sentence text is translated locally on your device — never sent to a developer server.
- **No ads, no analytics trackers, and no Advertising ID access.**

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

lingua-franca packages as a native Android app via **Capacitor** (targeting Android 16 / API 36) with native Android text-to-speech (`@capacitor-community/text-to-speech`) and hardware back-button handling (`@capacitor/app`):

```bash
npm run android:sync   # builds dist/, syncs Capacitor, omits packs/ so Android stays opt-in & tiny
npx cap open android
```

Each release is tagged in Git (e.g., `v0.2.0`) so GitHub Pages always ships the exact same UI build as the Android release bundle. For signing, SDK setup, Google Play Console submission, and update workflows, see [`docs/PLAY_STORE_LAUNCH.md`](./docs/PLAY_STORE_LAUNCH.md).

## GitHub Pages Deployment

Pushes to `main` run `.github/workflows/deploy-pages.yml` (Node 22, `npm ci`, `npm test`, `npm run build`) and publish `dist/` via GitHub Pages Actions. Enable **Settings → Pages → Build and deployment → Source: GitHub Actions** once in the repository settings.

## Attribution & Licensing

Application source code and adapted open-data dictionary files are **strictly separated** so open-data ShareAlike obligations apply only to the dataset files and never to the application codebase:

- **Application Source Code (`LICENSE`):** Proprietary — All Rights Reserved (`Copyright (c) 2027 samzapo`). Covers source code, algorithms, UI design, brand assets, tooling scripts, and original documentation. See [`LICENSE`](./LICENSE).
- **Adapted Dictionary Datasets (`DATA_LICENSE.md`):** Licensed under **Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)**, scoped strictly to `public/packs/es.json` and `public/packs/ru.json`. Derived from:
  - [Kaikki.org / English Wiktionary](https://kaikki.org/dictionary/Spanish/) (**CC BY-SA 4.0**) for Spanish.
  - [OpenRussian](https://en.openrussian.org) (`Badestrand/russian-dictionary`, **CC BY-SA 4.0**) for Russian.
  - [FrequencyWords](https://github.com/hermitdave/FrequencyWords) (OpenSubtitles 2018 frequency lists under **CC BY-SA 4.0**; repository generator scripts under **MIT**).
  - See [`DATA_LICENSE.md`](./DATA_LICENSE.md) for the exact modification log.
- **Third-Party Libraries, Models & Public-Domain Texts (`THIRD_PARTY_NOTICES.md`):** Includes `@huggingface/transformers` (Apache-2.0), `Helsinki-NLP/opus-mt-en-ru` / `Xenova/opus-mt-en-ru` (CC-BY 4.0), Capacitor core/plugins (MIT), Vite/Vitest (MIT), TypeScript (Apache-2.0), and three public-domain sample excerpts. See [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md).
- **Privacy Policy:** [`public/privacy.html`](./public/privacy.html).
