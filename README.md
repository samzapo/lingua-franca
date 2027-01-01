# Mixlingual

A **progressive diglot ebook reader** (listed on Google Play as **Mixlingual Reader**) that smoothly weaves target-language vocabulary into English ebooks — with **opt-in downloadable language packs** (**Spanish** and **Russian** currently available; starts with none installed so initial download stays minimal).

Open a DRM-free `.epub`, `.mobi`, `.prc`, `.azw`, `.html`, or `.txt` file locally, download the language pack(s) you want, and adjust a single slider from **0% to 100%** target-language coverage. Zero backend, zero ads, zero tracking.

## Highlights

- **Opt-in language packs (starts empty, cached offline):**
  - **Spanish (`es`, ~110 MB total):** **11,580 entries** (**10,950 with conjugations, gender & plurals**), derived from Kaikki / English Wiktionary (`CC BY-SA 4.0`), plus the bundled offline translation model (`Xenova/opus-mt-en-es`).
  - **Russian (`ru`, ~111 MB total):** **21,028 entries** (**19,451 with conjugations, noun cases, adjectives & `U+0301` stress marks**), derived from OpenRussian (`CC BY-SA 4.0`), plus the bundled offline translation model (`Xenova/opus-mt-en-ru`).
  - Download only what you need; dictionaries and models are cached locally for full offline use and can be removed anytime.
- **Pure client-side ebook reader:** Parses EPUB 2 & EPUB 3 ZIP archives (`container.xml`, `.opf`, `toc.ncx` & `nav.xhtml` chapter titles, Store/Deflate via native `DecompressionStream`), DRM-free PalmDOC LZ77 and uncompressed MOBI ebooks (UTF-8 and Windows-1252, EXTH metadata, chapter detection, inline emphasis), plus `.html` and `.txt` files.
- **Simplified reading bar:** Adjust a single **0% → 100%** slider with one toggle button switching between **Diglot** (instant dictionary weaving into English) and **Reverse Diglot** (fluent target-language grammar with rare words kept in English). Reading aids (**Stress**, **Translit**, **Inline Gloss**) live neatly inside **Options (`Aa`)**.
- **Books dropdown with personal library:** Quickly switch between books saved on your device and public-domain samples directly from the top bar **Books** menu.
- **Interactive gloss cards, Blacklist & custom dictionary:** Tap any translated word or phrase for gloss, grammar badge, **Listen** (`es-ES` / `ru-RU`), **Peek EN**, or **Blacklist** (move it back to English until learned). Highlight any text in the reader to auto-translate it, add it to your custom dictionary, or blacklist it directly.
- **Flashcards (Blacklist + next 5%):** Open **Flashcards** from **Options (`Aa`)** or the **Blacklist** tab to drill words you've blacklisted alongside the next `+5%` difficulty band from the current book.
- **Comfortable reading modes:** Continuous Scroll or Page Turn spread, 4 themes (Ivory / White / Sepia / Dark Night), highlight styles (Tint / Underline / Plain), inline `<ruby>` transliteration (for Cyrillic packs), inline English glosses, and typography controls.
- **Full on-device persistence:** Imported books and samples are stored in **IndexedDB** with progress bars; settings, blacklisted/pinned words, and custom dictionaries are persisted independently per language.

## On-Device Translation & Reverse Diglot

Each language pack bundles an on-device Helsinki-NLP OPUS-MT quantized translation model (`Xenova/opus-mt-en-es` for Spanish, `Xenova/opus-mt-en-ru` for Russian) cached once on download:

- **Reverse Diglot (default when a pack is active):** Annotates every word in the fluent full-sentence translation using the installed language pack in memory, restoring Russian stress marks, transliteration, frequency rank, and word-level gloss cards. At `< 100%`, rare words above the slider cutoff (or in your Blacklist) swap back to English inside the target-language grammar (tap **EN** on any paragraph to peek at the original English). Dragging the slider re-weaves cached pages instantaneously.
- **Diglot mode:** Toggle the single **Diglot / Reverse Diglot** button anytime for instant dictionary weaving into English prose.
- **Non-blocking Web Worker:** Runs ONNX Runtime WASM compilation and greedy decoding (`num_beams: 1`) off the main thread, translating only the visible page on demand and falling back gracefully to dictionary weaving if offline.

## On-Device Privacy

Mixlingual has **no developer backend or user accounts**:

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

Mixlingual packages as a native Android app via **Capacitor** (targeting Android 16 / API 36, package ID `com.mixlingual.reader`) with native Android text-to-speech (`@capacitor-community/text-to-speech`) and hardware back-button handling (`@capacitor/app`):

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
