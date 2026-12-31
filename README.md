# lingua-franca

Open an English `.epub` or `.mobi` ebook directly in the browser and read it with only the **top 1,000 most common Russian words** woven in — leaving rarer, more complex words in English so you stay in reading flow. Zero backend required.

## Highlights

- **Pure client-side `.epub`, `.mobi`, `.prc`, & `.azw` reader:** Parses EPUB 2 & EPUB 3 ZIP archives (`container.xml`, `.opf` metadata/manifest/spine, `toc.ncx` & `nav.xhtml` chapter titles, Store/Deflate via native `DecompressionStream`), DRM-free PalmDOC LZ77 and uncompressed MOBI ebooks (UTF-8 and Windows-1252, EXTH metadata, chapter detection, inline emphasis), plus `.html` and `.txt` files. Files never leave your browser.
- **Adjustable Russian vocabulary level (`50` – `1,000` words):** Drag the live slider or jump between `100`, `250`, `500`, and `1,000` words while watching coverage percentage and woven text update immediately.
- **Smart English → Russian weaving:** Preserves capitalization (with lowercase mid-sentence `я`), skips contractions (`don't`, `Alice's`) and mid-sentence proper nouns (`Mr. Bennet`, `Aunt May`), and optionally matches English plurals, past tense, `-ing`, and irregular forms (`went → идти`, `books → книга`, `children → дети`).
- **Interactive gloss cards:** Hover or tap any Russian word to see Cyrillic with stress mark, phonetic transliteration, English gloss, matched surface form, frequency rank, occurrence count in the book, **Listen** (`ru-RU` Web Speech pronunciation when supported), **Peek EN**, and **Skip** (persisted in `localStorage`).
- **Built-in vocabulary browser & chapter drawer:** Inspect chapters with per-chapter Russian coverage, search all 1,000 Russian words by Cyrillic/transliteration/English, filter by part of speech, sort by book frequency or rank, and enable or skip individual words.
- **Comfortable reading modes:**
  - **Continuous Scroll** or **Page Turn** (two-column desktop spread / single-column mobile)
  - **Themes:** Warm Ivory, Crisp White, Sepia, and Dark Night
  - **Highlight styles:** Tint, Underline, or Plain
  - **Inline options:** Stress marks, inline transliteration (`<ruby>`), and inline English glosses (`Hover`, `1st Seen`, or `Always`)
  - **Typography controls:** Serif / Book / Sans, font size, line spacing, and column width
  - **Progress persistence:** Automatically saves reading position, slider level, settings, and skipped/pinned words in `localStorage`.
- **Built-in public-domain samples:** Start reading immediately with excerpts from *Alice's Adventures in Wonderland*, *The Call of the Wild*, and *Pride and Prejudice*.

## Keyboard Shortcuts

- `←` / `→` — Previous / next page (or chapter in scroll mode)
- `S` — Toggle Russian vowel stress marks
- `T` — Cycle transliteration mode (`Hover` → `Inline` → `Off`)
- `G` — Cycle inline English gloss (`Hover` → `1st Seen` → `Always`)
- `F` — Toggle fullscreen reading mode
- `Esc` — Close open gloss card, drawer, or settings popover

## Development

```bash
npm install
npm test
npm run build
npm run dev
```

## GitHub Pages Deployment

Pushes to `main` run `.github/workflows/deploy-pages.yml` (Node 22, `npm ci`, `npm test`, `npm run build`) and publish `dist/` via GitHub Pages Actions. Enable **Settings → Pages → Build and deployment → Source: GitHub Actions** once in the repository settings.
