# pr-screenshots in Folio

What the shared skill needs to know about this app. `scripts/app.ts` holds the same facts as code.

## Before you start

- **Postgres must be up:** `bin/dockerw up -d`. The scripts look for it on 5435, or on `DB_PORT`, in the shell or in `.env.dev`.
- **`DATABASE_URL` must not be set,** in the shell or in a `.env` file. It would win over the scripts' own databases, so they stop when they see it.
- **The before side needs the Phoenix app.** `main` can't be a before side until it has one: name a commit that has it, `pr-screenshots stage up --base=<commit>`.
- Each side also gets the packages of `app/` and `assets/` (`mix bun.deps.get`) and the asset tools (`mix assets.setup`).

## What to look for

Folio has one page, `/`. A canvas fills it, and the engine in `app/engine/` draws the shelf and the open book there. React draws the bar, the menus and the panels over it, from `app/components/`. So the list in SKILL.md reads differently here. Look for: components, hooks and `app/lib/`, the engine, `assets/css/`, and what a book or a note gives the page. States worth a shot: the shelf, an open book, each panel and popover the change touches, a toast, an empty shelf, signed in and signed out, a phone. A change to a shared component (`panel.tsx`, `popover.tsx`, `icon.tsx`) gets at most 6 shots.

## Data

- The template is `mix ash.setup` and `mix ecto.seed`: two short books by Edgar Allan Poe, both added by Inês Duarte. Need more books, or notes? Write a `setup.exs`, like `setup.example.exs`.
- Each side has its own copy of the books' files, in the run's `.stage/storage`. `stage down` deletes them.
- Made-up data only, never `folio_dev`.
- The light, the wall, the shelves and the place in a book stay in the browser, and each shot starts with a new one: set them in the steps.

## Who the pages are seen as

The pages sign in through the fake Google. This app adds one key to `plan.json`:

| Key | Meaning |
| --- | --- |
| `sign_in_as` | `ines@example.com` (the default), who added the seeded books, `tomas@example.com`, who added none, or `nobody` for signed out |

It holds for the whole plan. For shots of two people, shoot one plan after the other.

## Steps

- **Wait for the shelf first:** `{"wait_for": "#details-btn:not([disabled])"}`. The button is off until the books are there.
- **Finish what moves on the canvas** with `{"js": "folio.advance(5)"}`, which plays five seconds at once. The runner only waits for the page's own animations.
- **Open a book with the drawing paused.** Without a graphics chip the canvas draws slowly, and a book that opens keeps the runner waiting for too long:

  ```json
  {"wait_for": "#details-btn:not([disabled])"},
  {"js": "void (folio.draw = () => {})"},
  {"press": "Enter"},
  {"wait_for": "body[data-mode=reading]"},
  {"js": "folio.advance(5)"},
  {"pause": 1000},
  {"js": "void (folio.constructor.prototype.draw.call(folio), folio.ui.pokeChrome(60000))"}
  ```

  The pause lets the pages come in. The last step draws once, and keeps the bar and the tray on the screen, which fade after three seconds. More steps in the book, such as `{"press": "ArrowRight"}`, go before the pause, each with an `advance` after it.
- **Selectors:** the buttons have ids (`#now-btn`, `#light-btn`, `#rb-pen`), a panel is `#panel`, the list of all books is `#book-list`, and the popovers have ids such as `#light-pop`.
- A light that burns flickers, so its two sides always differ. Shoot its popover with `element`, not the room.

## Common mistakes

- **A pair differs only in the bar or the tray:** it was fading. End the steps with `pokeChrome`, as above.
- **A pair differs only in the page numbers:** a book's own numbers, such as "ii", come a moment after it opens. Wait for the one you expect: `{"wait_for": "#rb-left:text-is('ii')"}`.
- **An open book always counts as changed:** its pages settle a hair differently each time. When you see no change in the pair, leave the shot out of the plan.
- **`stage up` can't reach the database:** start Postgres with `bin/dockerw up -d`.
- **A video looks jerky:** the canvas is drawn on the CPU. When the change is not about motion, leave `video` out of the plan.
