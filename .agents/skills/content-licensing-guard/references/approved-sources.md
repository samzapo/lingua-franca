# Approved Content Sources & Attribution Rules

This reference lists the currently approved literary works, open datasets, and
verification checklist for Mixlingual. Keep it synchronized with
`THIRD_PARTY_NOTICES.md` and `DATA_LICENSE.md`.

## Approved Public-Domain Sample Books (`src/samples/books.ts`)

| Title | Author | First Published | Chapters Bundled |
| :--- | :--- | :--- | :--- |
| *Alice's Adventures in Wonderland* | Lewis Carroll | 1865 | Chapters I–II excerpt |
| *The Call of the Wild* | Jack London | 1903 | Chapter I excerpt |
| *Pride and Prejudice* | Jane Austen | 1813 | Chapters I–II excerpt |

### Checklist for Adding a New Public-Domain Sample
- Confirm U.S. public-domain status (published prior to the current U.S. cutoff,
  e.g., pre-1930) **and** author life + 70 years where practical.
- Use a verified public-domain edition without modern copyrighted introductions,
  annotations, footnotes, or translations.
- Add the title, author, publication year, and excerpt scope to both this table
  and `THIRD_PARTY_NOTICES.md` in the same commit.

## Approved Open-Data Language Packs (`public/packs/`)

| Pack File | Upstream Sources | License | Scope Isolation |
| :--- | :--- | :--- | :--- |
| `public/packs/es.json` | Kaikki.org / English Wiktionary (Spanish) & FrequencyWords (OpenSubtitles 2018) | **CC BY-SA 4.0** | Dataset file only; attribution and build notes in `DATA_LICENSE.md` |
| `public/packs/ru.json` | OpenRussian (`Badestrand/russian-dictionary`) & FrequencyWords (OpenSubtitles 2018) | **CC BY-SA 4.0** | Dataset file only; attribution and build notes in `DATA_LICENSE.md` |

### Checklist for Adding or Rebuilding a Language Pack
- Confirm the upstream license permits commercial redistribution and derivative
  datasets, and record exact upstream URLs and license versions in both
  `DATA_LICENSE.md` and `THIRD_PARTY_NOTICES.md`.
- Record all automated filtering, normalization, and cleanup steps under
  "Summary of Modifications Made" in `DATA_LICENSE.md`.
- Keep all generated data strictly under `public/packs/` (never embedded inside
  proprietary `src/` TypeScript modules).

## Original Synthetic Test & Preview Prose Guidelines
- Write short, standalone sentences focused on a single grammatical or UI behavior
  (e.g., `"She said she had seen the book in the city."`).
- Use ordinary, non-distinctive names or names already present in approved
  public-domain samples (e.g., `Alice`, `Buck`, `Elizabeth`, `Arthur`).
- Avoid multi-sentence quoted passages in `tests/` or `src/` outside
  `src/samples/books.ts`. If a test needs multi-sentence prose, load it directly
  from `loadSampleBook('sample_alice')` (or another approved sample).
