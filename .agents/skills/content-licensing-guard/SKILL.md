---
name: content-licensing-guard
description: >-
  Enforce content licensing hygiene across Mixlingual source code, live previews,
  bundled sample books, screenshots, unit tests, comments, and language packs.
  Use whenever adding or editing preview text, sample passages, test fixtures,
  screenshots, documentation examples, or third-party datasets, or whenever
  reproducing a bug reported against a user-uploaded private ebook.
---

# Content Licensing Guard

Prevent unlicensed or copyrighted third-party material from entering any tracked
file, build artifact, screenshot, or commit in this repository.

## Allowed Content Sources

Only four categories of text/data may be committed to this repository:

1. **Approved Public-Domain Works** — Literary excerpts verified to be in the
   public domain (U.S. pre-1930 publication and life + 70 years where applicable)
   and explicitly listed in `THIRD_PARTY_NOTICES.md`.
2. **Original Synthetic Prose** — Short, generic sentences authored from scratch
   to test grammar, morphology, or UI rendering, using generic names/places and
   never adapted, paraphrased, or derived from a user-uploaded or copyrighted book.
3. **Documented Open-Data Packs** — Lexical/frequency datasets stored strictly
   under `public/packs/` with upstream sources, license terms, and modification
   logs recorded in `DATA_LICENSE.md` and `THIRD_PARTY_NOTICES.md`.
4. **Original Project Copy & Assets** — UI copy, documentation, and brand graphics
   authored for Mixlingual under `LICENSE`.

See [approved-sources.md](./references/approved-sources.md) for verification
criteria, currently approved works, and attribution templates.

## Mandatory Workflow

### 1. Reproducing Bugs from User-Uploaded Books
When debugging an issue reported from a user's private ebook or screenshot:
- **Never copy** the ebook file, quotes, character names, fictional locations,
  chapter excerpts, or translated sentences from the private book into the
  workspace, `tests/`, `src/`, `docs/`, `AGENTS.md`, or commit messages.
- **Abstract the linguistic rule** (e.g., pluperfect auxiliary stripping, proper-noun
  alignment, article absorption, plural possessive agreement) and write a brand-new
  synthetic test sentence or pull a passage from `src/samples/books.ts` that
  triggers the exact same code path.
- Keep temporary audit files strictly outside the Git repository and delete any
  caches that are no longer needed.

### 2. Editing Live Previews, Sample Books, or Store Screenshots
- Every `previewText` in `src/vocab/languages.ts` and `DEFAULT_PREVIEW_TEXT` in
  `src/main.ts` **must** come verbatim from an approved public-domain work in
  `src/samples/books.ts` (or original product copy).
- Every screenshot committed under `store-assets/` or `docs/` **must** capture
  only bundled public-domain sample books or empty/onboarding UI states.
- Adding a new sample book requires:
  1. Verifying public-domain status (author death year + first publication year).
  2. Documenting title, author, publication year, and chapters in `THIRD_PARTY_NOTICES.md`.

### 3. Adding or Updating Third-Party Datasets / Dependencies
- Keep ShareAlike (`CC BY-SA 4.0`) data strictly isolated under `public/packs/`
  so ShareAlike obligations never bleed into proprietary `src/` code.
- Update both `DATA_LICENSE.md` (modification log) and `THIRD_PARTY_NOTICES.md`
  (inventory table) in the same commit.

### 4. Pre-Commit Verification (Required)
Before staging or committing, run:

```bash
npm run check:licensing
```

(Or directly: `node .agents/skills/content-licensing-guard/scripts/check_content_licensing.mjs`.)
Confirm exit code `0` with zero violations.

## Remediation Protocol (If Unlicensed Content Is Ever Committed)
If unlicensed content is discovered in tracked files or Git history:
1. Replace all affected occurrences with approved public-domain or original synthetic text.
2. Coordinate with the repository owner before rewriting history (`git filter-repo`
   or `git filter-branch` across all branches and tags, followed by reflog expiry,
   `git gc --prune=now --aggressive`, and force-pushing rewritten refs/tags).
3. Verify zero remaining matches across `git rev-list --all`, re-run
   `npm run check:licensing && npm test && npm run build`, and verify the
   redeployed live site.
