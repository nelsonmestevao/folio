# Folio

Folio is a 3D bookshelf and reader for PDF, EPUB and plain text. It is moving
from an app that lives in one browser to one with a shared library: everyone
sees the same books, and your notes stay yours.

- **Backend:** [Phoenix](https://www.phoenixframework.org) and
  [Ash](https://ash-hq.org), on PostgreSQL.
- **Frontend:** React and TypeScript in `app/`, built with Bun and esbuild.
  Phoenix serves one page, and React starts the engine in `app/engine/`, which
  draws the shelf and the books with three.js and reads PDFs with pdf.js.
- **Styling:** Tailwind CSS, in `assets/css/app.css`.

Books are on the server, on one shelf for everyone. Strokes and bookmarks belong
to one person. They wait in the browser until the server has them, so a lost
connection or an ended session loses nothing. Where you are in a book, your
shelves and how things look stay in the browser, in `localStorage`. The
pictures, fonts and typefaces that the engine loads are in `priv/static/`.

## Getting started

You need:

- Elixir and Erlang, at the versions in `.tool-versions`. The Nix flake and
  direnv set them up for you: run `direnv allow` once.
- Docker, for the database.

```sh
bin/dockerw up -d   # start Postgres 19
mix setup           # install dependencies, set up the database, build assets
iex -S mix phx.server
```

Then open [localhost:4000](http://localhost:4000).

`bin/dockerw` runs `docker compose` with this project's compose file, so
`bin/dockerw logs -f db` and `bin/dockerw down` work as usual.

### Settings

Every setting has a default in development. To change one, set it in your shell
or in a file called `.env.dev`, which git ignores.

| Variable        | Default     | What it is                                  |
| --------------- | ----------- | ------------------------------------------- |
| `DB_HOST`       | `localhost` | Where Postgres runs                         |
| `DB_PORT`       | `5435`      | Its port, in the app and in the container   |
| `DB_NAME`       | `folio_dev` | The database                                |
| `DB_USERNAME`   | `postgres`  | Its user                                    |
| `DB_PASSWORD`   | `postgres`  | Its password                                |
| `PORT`          | `4000`      | The web server's port                       |
| `LOG_LEVEL`     | `all`       | The least serious messages to print         |
| `AUTH_USERNAME` | `sysadmin`  | The username for `/sysadmin`                |
| `AUTH_PASSWORD` | `sysadmin`  | The password for `/sysadmin`                |
| `GOOGLE_CLIENT_ID` | none     | The Google client. Without it, you sign in through a fake Google |
| `GOOGLE_CLIENT_SECRET` | none | Its secret. Needed once you set the ID      |
| `GOOGLE_REDIRECT_URI` | `http://localhost:4000/auth/user/google/callback` | Where Google sends people back to. The default follows `PORT` |
| `STORAGE_PATH`  | `priv/storage` | The folder for the books' files          |
| `PLUG_TMPDIR`   | the system's | Where an upload is kept until it is checked |

Production has no default for these, and does not start without the first eight:
`DATABASE_URL`, `SECRET_KEY_BASE`, `TOKEN_SIGNING_SECRET`, `CLOAK_KEY`, `STORAGE_PATH`,
`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`,
`AUTH_USERNAME` and `AUTH_PASSWORD`. `/sysadmin` answers 404 until the last two
are set.

### The files of books

`STORAGE_PATH` holds each book's PDF, cover, source text and line map, under
random names. In production it has to outlive a deploy. Back it up together with
the database: either is useless without the other. Deleting a book keeps its
files.

An upload can take up to 276 MB in `PLUG_TMPDIR`, or in the system's temporary
folder without it. If that folder is kept in memory, as `/tmp` is on some
systems, set `PLUG_TMPDIR` to one on disk. A proxy in front of Folio has to let
through uploads of that size.

`mix setup` puts two short books on the shelf. To add them again, run
`mix ecto.seed`.

### Sign in with Google

Google is the only way to sign in: `/auth/user/google`. "Sign in" at the end of
the bar leads there. Once you are signed in, your picture stands in its place, and
opens a menu with your name and "Sign out".

In development you need no Google account. Without `GOOGLE_CLIENT_ID`, a fake
Google at `/fake-google` offers two people to sign in as. Production builds leave
it out.

To use the real Google, make a client:

1. Open the [Google Cloud console](https://console.cloud.google.com/), and pick
   or make a project.
2. Under **Google Auth Platform**, fill in the app's name and a contact address.
   Choose **External** as the audience, so any Google account can sign in. Folio
   asks only for `openid`, `email` and `profile`.
3. Under **Clients**, create a client of the type **Web application**.
4. Add this as an authorized redirect URI. It has to match letter for letter:
   - in development: `http://localhost:4000/auth/user/google/callback`
   - in production: `https://<your host>/auth/user/google/callback`
5. Put the client's ID and secret in `GOOGLE_CLIENT_ID` and
   `GOOGLE_CLIENT_SECRET`, and the same redirect URI in `GOOGLE_REDIRECT_URI`.
6. While the app is in testing, only the test users you list can sign in.
   Publish it to let everyone in.

In development, open Folio at `localhost`, not `127.0.0.1`: the sign-in's cookie
belongs to one host name.

## Development

```sh
mix precommit   # format files and run the checks
mix ci          # run CI's backend and frontend jobs, without changing files
mix test        # Elixir tests, against a Postgres container started for the run
mix bun.test    # frontend tests
mix test.e2e    # browser tests, in test/e2e/
```

Run `mix precommit` after your last edit. `mix ci` shows what CI will say before
you push: it also checks `mix hex.audit`, the 70% coverage limit and the
lockfiles. `mix ci.backend` and `mix ci.frontend` run one job each. CI's third job is
`mix test.e2e`.

The Elixir tests need Docker, but never touch your development database. For
Docker's startup logs, use `LOG_LEVEL=debug mix test`.

### Browser tests

`mix test.e2e` builds the assets, starts a server on port 4002 and drives
Chromium. Arguments go on to `mix test`, so `mix test.e2e
test/e2e/shelf_test.exs` runs one file. To look into a failure, `--headed` shows
the browser, and `--trace` and `--screenshot` write to `tmp/playwright/`.

The Nix shell brings a browser on Linux. Elsewhere, get one once with
`mix bun assets x playwright install chromium`.

### Bun

Don't run `bun` directly. `mix bun app <command>` and `mix bun assets <command>`
run the pinned version in the right folder.

### Generated files

Run the task after you change its source, and commit the result. CI fails when
one is out of date.

| Task                     | Run it after you change | It writes                                           |
| ------------------------ | ----------------------- | --------------------------------------------------- |
| `mix ash.codegen <name>` | An Ash resource         | A migration, `app/lib/rpc.ts` and `app/lib/types.ts` |
| `mix usage_rules.sync`   | The dependencies        | `.claude/skills/` and the end of `AGENTS.md`        |

Read each new migration, then apply it with `mix ash.migrate`.

## Admin tools

`/sysadmin` has the tools for running the app: LiveDashboard, Oban Web and
AshAdmin. In development, sign in with `sysadmin` and `sysadmin`.
