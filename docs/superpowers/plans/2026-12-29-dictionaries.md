# Dictionaries Implementation Plan

> **For agentic workers:** carried out in one session with superpowers:executing-plans. Steps use checkboxes.

**Goal:** Look a word up in a real dictionary that opens beside the book.

**Architecture:** The server keeps an added dictionary's files and downloads them in an Oban job from the original's fixed list. The engine gets the original's second reader (`app/engine/lexicon.ts`), which draws beside the first. React draws the panel, the bar button and the small bars.

**Tech Stack:** Ash, Oban, Req, three.js, pdf.js, React.

**Spec:** docs/superpowers/specs/2026-12-29-dictionaries-design.md

## Global Constraints

- The page loads only from our own server: the Content-Security-Policy stays as it is.
- Only a signed-in person adds a dictionary. Anyone may use one.
- A request names a dictionary by its id. Addresses come from the server's list only.
- Files are streamed, never read into memory. A file whose size differs from the list is refused.
- The engine never imports React. No HTML is built from text. Colours come from `engine.css`.

## Review Focus

- The source is down while somebody adds one: the row says it failed and can be tried again.
- Two people add the same one at once: one row, one download.
- A word no dictionary has: say so, and leave the book as it is.
- The book is closed, or the window resized, while the dictionary is out.
- An id or edition with `../` in it: 404, and nothing is read.

### Task 1: The server's dictionaries

**Files:** `lib/folio/dictionaries.ex`, `lib/folio/dictionaries/{dictionary,listing,source,fetch}.ex`, `lib/folio_web/controllers/dictionary_controller.ex`, router, config, migration; `test/folio/dictionaries_test.exs`, `test/folio_web/controllers/dictionary_controller_test.exs`.

**Produces:** RPC `list_dictionaries` (`id, edition, state, fetched, size`) and `add_dictionary(id)`; `GET /dictionaries` (the list), `GET /dictionaries/:id/:edition/:part` (`words` or a volume's number).

- [x] Tests for adding, policies, size check, failure and retry, bad ids. See them fail, build, see them pass, commit.

### Task 2: Reading a dictionary's files

**Files:** `app/engine/dict/{find,greek,spell,volume,entries,folded,library,search,search-worker}.ts`, `text.ts`; tests with the small `w-aig` dictionary.

**Produces:** `Finder.find(text)`, `Finder.begin(text, many)`, `library.index/usable/part/suited/likely`, `Searcher`.

- [x] Tests: a word, an inflected form, a word that isn't there, the text of a page. Port, pass, commit.

### Task 3: The dictionary on the desk

**Files:** `app/engine/lexicon.ts`; `main.ts`, `reader.ts`, `reader-fit.ts`, `openbook.ts`, `words.ts`, `gestures.ts`, `lighting.ts`, `store.ts`.

**Produces:** `Lexicon` with `lookUp`, `putAway`, `begins`, `suited`, and engine state for the page.

- [x] Port, type-check, look at it in a browser at desktop and phone size, commit.

### Task 4: The interface

**Files:** `app/components/{dictionaries-panel,dictionary-choice,dictionary-bar}.tsx`, `picked-words.tsx`, `top-bar.tsx`, `events.ts`, `actions.ts`, `engine.css`; `test/e2e/dictionary_test.exs`.

- [x] Browser tests: look up from the book, look up in the dictionary, put away, type a word, search, add as a signed-in person, be refused signed out. Build, pass, commit.

### Task 5: Docs and the last check

- [x] `README.md`, `DESIGN.md`, `docs/data-model.md`, licence notice. `mix precommit` and `mix test.e2e`.
