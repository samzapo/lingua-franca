# lingua-franca

Open an English `.epub` or `.mobi` ebook directly in the browser and slide smoothly from **0% to 100% Russian** — powered by an expanded **21,000+ entry OpenRussian dictionary**, real Russian **verb conjugations / noun case declensions / gender-number agreement**, multi-word **phrases & contractions**, and optional on-device **Neural AI** translation for remaining sentences. Zero backend required.

## Highlights

- **Pure client-side `.epub`, `.mobi`, `.prc`, & `.azw` reader:** Parses EPUB 2 & EPUB 3 ZIP archives (`container.xml`, `.opf`, `toc.ncx` & `nav.xhtml` chapter titles, Store/Deflate via native `DecompressionStream`), DRM-free PalmDOC LZ77 and uncompressed MOBI ebooks (UTF-8 and Windows-1252, EXTH metadata, chapter detection, inline emphasis), plus `.html` and `.txt` files. Files never leave your browser.
- **21,000+ Russian entries with real inflections:** Instant-boot top 1,000 core (~48 KB gzip) silently upgrades to the full **21,028-entry OpenRussian lexicon** (~1.11 MB gzip, **19,451 entries with full conjugation/declension tables** and vowel stress marks).
- **0% → 100% book coverage slider:** Dynamically computes the exact frequency rank cutoff for your book so `25%`, `50%`, `70%`, `85%`, and `100%` translate smoothly across the entire dictionary — never capped at 1,000 words.
- **Whole-phrase, contraction & grammar agreement engine:**
  - Multi-word phrases & idioms (*"I've just"* → `я то́лько что`, *"What does that mean"* → `что э́то зна́чит`, *"a little different"* → `немно́го друго́й`, *"next to them"* → `ря́дом с ни́ми`, *"last night"* → `про́шлой но́чью`, etc.).
  - English contractions (`I'm`, `I've`, `don't`, `didn't`, `can't`, `won't`, `it's`, `he's`, `she's`, `we're`, `they're`, etc.) while keeping possessives (`Alice's`) and mid-sentence proper nouns intact.
  - Real Russian morphology: `Arthur said` → `сказа́л`, `she said` → `она́ сказа́ла`, `in the city` → `в го́роде`, `with friends` → `с друзья́ми`, `your hand` → `ва́ша рука́`, `new window` → `но́вое окно́`, `big eyes` → `больши́е глаза́`, `to open` → `откры́ть`.
- **Optional in-browser Neural AI (`100%` fluent mode):** Opt-in toggle runs `@huggingface/transformers` + `Xenova/opus-mt-en-ru` (`q8` ONNX, ~110 MB cached once in browser) inside a dedicated **Web Worker** with greedy decoding (`num_beams: 1`), translating **only the visible page** on demand so the UI never freezes, with tap-to-peek original English.
- **Interactive Gloss Cards & Vocabulary Drawer:** Hover or tap any Russian word/phrase for stress mark, transliteration, English gloss, grammar badge (`Past masculine`, `Prepositional case`, `Contraction + adverb`, etc.), rank, occurrence count, **Listen** (`ru-RU` Web Speech pronunciation), **Peek EN**, and **Skip**.
- **Select-to-translate & custom dictionary:** Highlight any word or phrase in the reader (including mixed Russian + English selections — original English is recovered automatically) to get an instant local draft or one-tap Neural AI translation, edit it if desired, and click **+ Add to Dictionary** to apply it everywhere immediately (saved in `localStorage`, manageable under the **Mine** tab in **Words**).
- **Comfortable reading modes:** Continuous Scroll or Page Turn spread, 4 themes (Ivory / White / Sepia / Dark Night), highlight styles (Tint / Underline / Plain), inline `<ruby>` transliteration, inline English glosses, and typography controls.
- **Full on-device persistence:** Loaded books (`.epub`, `.mobi`, `.prc`, `.azw`, `.html`, `.txt`, and samples) are saved in **IndexedDB** and show up in a **Saved on this device** library shelf with progress bars. Refreshing resumes the exact book, chapter, scroll/page position, settings, skipped/pinned words, and personal custom dictionary (mirrored across `localStorage` + IndexedDB backup).

## Data Attribution

- Russian lexicon, stress marks, English glosses, and inflection tables derived from [OpenRussian](https://en.openrussian.org) (`Badestrand/russian-dictionary`, **CC BY-SA 4.0**).
- Corpus frequency ordering blended with [FrequencyWords](https://github.com/hermitdave/FrequencyWords) (OpenSubtitles 2018, **MIT**).
- Rebuild dictionary JSON with: `python3 scripts/build_dictionary.py <path_to_openrussian_dir>`.

## Development

```bash
npm install
npm test
npm run build
npm run dev
```

## GitHub Pages Deployment

Pushes to `main` run `.github/workflows/deploy-pages.yml` (Node 22, `npm ci`, `npm test`, `npm run build`) and publish `dist/` via GitHub Pages Actions. Enable **Settings → Pages → Build and deployment → Source: GitHub Actions** once in the repository settings.
