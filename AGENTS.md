# Mixlingual Verification Rules

After every code or UI change in this repository, run both automated checks and interactive in-browser verification before declaring the task complete.

## 1. Automated Checks
- Run `npm run check:licensing && npm test && npm run build` and confirm the licensing check, all Vitest suites, `tsc --noEmit`, and the Vite production bundle succeed with zero errors.

## Content Licensing Hygiene
- Follow `.agents/skills/content-licensing-guard/SKILL.md` whenever adding or editing live previews, sample books, test fixtures, screenshots, documentation examples, or third-party data packs.
- Never commit user-uploaded ebooks, excerpts, character names, or translated sentences from private books into the repo, tests, comments, or commit messages. Use only approved public-domain samples (`src/samples/books.ts`) or original synthetic sentences.

## 2. In-Browser Verification (Required)
- Delegate visual and interactive verification to the `browser` subagent (never skip silently and never claim verification passed without host-verified evidence).
- Prefer verifying against a local preview (`npm run preview -- --port 4173 --strictPort`, started before delegating and killed afterward) prior to or alongside pushing, **and** verify the deployed site at https://samzapo.github.io/lingua-franca/ once GitHub Pages finishes building the pushed commit.
- If a private book (for example, a user-uploaded EPUB) or specific chapter is already stored in that browser session, reload it and inspect the affected chapter directly. Otherwise, open a built-in sample book (e.g., *Alice's Adventures in Wonderland*) and explicitly report which book/chapter was tested.

### Reader Invariants to Check
At `< 100%` (e.g., `71%` or `70%`) with the active language pack (especially Russian) in **Reverse Diglot** mode—and re-checked in **Diglot** mode when weaving or styling changes:
1. **Unhighlighted words are strictly English** — no stray unhighlighted Russian/target-language words appear.
2. **English fallback words (`.fallback-en-word`)** render as plain, unhighlighted English prose (no persistent teal/colored box or dashed underline; soft highlight only on hover/tap).
3. **Target-language words (`.ru-word`)** are highlighted according to the active highlight style.
4. **Custom dictionary entries (non-blacklisted)** appear highlighted in the target language (`.ru-word.custom-word`) in both modes; **blacklisted** entries stay unhighlighted in English.
5. **Paragraph peek pills (`EN` / `RU` / `ES`)** and **any UI surface touched by the change** (e.g., `Books` dropdown library + samples, `Diglot` / `Reverse Diglot` toggle, `Blacklist` / `Custom` tabs, `Options → Flashcards`, Translate Selection card) work without console errors or layout clipping on mobile-width viewports.

## 3. Cleanup & Reporting
- Always stop any background preview server started for verification.
- In the final response, state clearly what was verified (local preview vs. live GitHub Pages URL, commit hash, book/chapter, slider level, mode, and observed screenshot result), or report explicitly if the browser or target URL was blocked/unreachable.
