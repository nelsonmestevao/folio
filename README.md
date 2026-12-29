# Folio

Folio is a bookshelf and a reader in your browser. The books stand on a shelf in
3D. You pull one out, open it and turn its pages. It reads PDF files, and makes
books of EPUB and plain text files.

- **The books are shared.** Everyone sees the same shelf, signed in or not. To
  add a book you sign in with Google. Only the person who added a book can rename
  it or take it off the shelf, and doing so changes it for everyone.
- **Your notes are private.** What you draw, mark and bookmark is saved on the
  server for you alone. If the connection breaks or your session ends, your notes
  wait in the browser until the server has them.
- **Look words up in a dictionary.** Select a word and press **Look up**. The
  dictionary slides in beside the book, open at the word. There are more than 400,
  made from Wiktionary. Someone who is signed in adds one, and then everyone can use
  it. The **Dictionaries** button opens one without a book.
- **How things look is up to you.** The light, the paper, the bindings, your own
  shelves and your place in each book stay in your browser. They don't follow you
  to another one.

[docs/data-model.md](docs/data-model.md) says what is kept where, and who may do
what with it.

Folio is made with [Phoenix](https://www.phoenixframework.org) and
[Ash](https://ash-hq.org) on PostgreSQL, and with React, TypeScript, three.js and
pdf.js in the browser.

## Getting started

You need:

- **Docker**, running. The development database and the tests use it.
- **Elixir and Erlang**, at the versions in `.tool-versions`.
- **Node.js** and a browser, but only for the browser tests.

[Nix](https://nixos.org/download/) brings everything except Docker. With flakes
turned on, run `nix develop` in the project's folder and stay in that shell. If you
use direnv, run `direnv allow` once instead. Without Nix, you also need a C
compiler, since one of the packages has C code.

```sh
git clone https://github.com/nelsonmestevao/folio.git
cd folio
nix develop           # or your own Elixir and Erlang

bin/dockerw up -d          # start Postgres 19
mix setup                  # get the packages, make the database, build the page
iex -S mix phx.server      # start Folio
```

Then open [localhost:4000](http://localhost:4000). Two short books are on the
shelf. Press **Sign in** and pick one of the two people there: in development, a
fake Google stands in for the real one. Inês Duarte is the one who added the two
books.

The first `mix setup` takes a few minutes, since it compiles every package. If
Mix asks to install Hex or Rebar, say yes.

`bin/dockerw` runs `docker compose` with this project's file, so
`bin/dockerw logs -f db`, `bin/dockerw stop` and `bin/dockerw down` work as usual.

### A second copy on the same computer

Two copies need their own names and ports. Set these before `bin/dockerw`, and in
every shell where you run `mix`:

```sh
export COMPOSE_PROJECT_NAME=folio_two   # names the container and its volume
export DB_PORT=5436
export PORT=4001
```

The browser tests always use port 4002, so run them in one copy at a time.

### Settings in development

Every setting has a default. To change one, set it in your shell, or write it in a
file called `.env.dev` in the project's folder. Git ignores that file.

| Variable | Default | What it is |
| --- | --- | --- |
| `DB_HOST` | `localhost` | Where Postgres runs |
| `DB_PORT` | `5435` | Its port, for the app and for the container |
| `DB_NAME` | `folio_dev` | The database |
| `DB_USERNAME` | `postgres` | Its user |
| `DB_PASSWORD` | `postgres` | Its password |
| `DATABASE_URL` | none | All of the above in one address. It wins over them |
| `PORT` | `4000` | The web server's port |
| `LOG_LEVEL` | `all` | The least serious messages to print |
| `AUTH_USERNAME` | `sysadmin` | The username for `/sysadmin` |
| `AUTH_PASSWORD` | `sysadmin` | The password for `/sysadmin` |
| `GOOGLE_CLIENT_ID` | none | The Google client. Without it you get the fake Google |
| `GOOGLE_CLIENT_SECRET` | none | Its secret. Needed once you set the ID |
| `GOOGLE_REDIRECT_URI` | `http://localhost:4000/auth/user/google/callback` | Where Google sends people back to. The default follows `PORT` |
| `STORAGE_PATH` | `priv/storage` | The folder for the books' files |
| `PLUG_TMPDIR` | the system's | Where an upload is kept until it is checked |

`mix ecto.seed` puts the two short books on the shelf again.

## Sign in with Google

Google is the only way to sign in. In development you don't need this section: the
fake Google works without an account. Production has no fake Google, so it needs a
real client:

1. Open the [Google Cloud console](https://console.cloud.google.com/). Pick a
   project or make one.
2. Open **Google Auth Platform**. Fill in the app's name and a contact address,
   and choose **External** as the audience, so that any Google account can sign
   in. Folio asks only for `openid`, `email` and `profile`.
3. Under **Clients**, make a client of the type **Web application**.
4. Add this address under **Authorized redirect URIs**. It has to match letter for
   letter:
   - in production: `https://<your host>/auth/user/google/callback`
   - in development: `http://localhost:4000/auth/user/google/callback`
5. Google shows an ID and a secret. Set three variables:
   - `GOOGLE_CLIENT_ID`: the ID
   - `GOOGLE_CLIENT_SECRET`: the secret
   - `GOOGLE_REDIRECT_URI`: the address from step 4
6. While the app is in testing at Google, only the test users that you list there
   can sign in. Publish it to let everyone in.

In development, open Folio at `localhost` and not at `127.0.0.1`. The cookie for
signing in belongs to one host name.

## Tests

```sh
mix precommit   # format the files and run the checks. Run it before you commit
mix ci          # what CI's backend and frontend jobs run. Changes no files
mix test        # the Elixir tests
mix bun.test    # the frontend tests
mix test.e2e    # the browser tests, in test/e2e/
```

To run one file, or one test:

```sh
mix test test/folio/library_test.exs:42
mix bun.test lib/marks.test.ts
mix test.e2e test/e2e/shelf_test.exs
```

`mix test` and `mix test.e2e` start a Postgres of their own in Docker. They can't
reach your development database, whatever `DATABASE_URL` says: without a Postgres of
their own, they stop and say so.
`LOG_LEVEL=debug mix test` shows what Docker does.

`mix test.e2e` builds the page, starts a server on port 4002 and drives Chromium.
To look into a failure, add `--headed` to see the browser. `--trace` and
`--screenshot` write to `tmp/playwright/`. The Nix shell brings the browser on
Linux. Elsewhere, get it once with `mix bun assets x playwright install chromium`.

CI runs three jobs: the two of `mix ci`, and `mix test.e2e`, which it splits over
four machines.

## Working on the code

[AGENTS.md](AGENTS.md) says how the code is laid out, and which rules it follows.
[DESIGN.md](DESIGN.md) says how the app looks and behaves.

Don't run `bun` directly. `mix bun app <command>` and `mix bun assets <command>`
run the right version in the right folder.

Some files are written by a task. Run it after you change its source, and commit
what it writes. CI fails when one is out of date.

| Task | Run it after you change | It writes |
| --- | --- | --- |
| `mix ash.codegen <name>` | An Ash resource | A migration, `app/lib/rpc.ts` and `app/lib/types.ts` |
| `mix usage_rules.sync --yes` | The packages | The end of `AGENTS.md`, and the skills that it names |

Read each new migration, then run it with `mix ash.migrate`.

## Running it for real

### Build it

On a computer with the same system as the server:

```sh
export MIX_ENV=prod
mix deps.get --only prod
mix assets.setup
mix bun.deps.get
mix compile
mix assets.deploy
mix release
```

If you also develop in that folder, run `mix phx.digest.clean --all` afterwards. It
removes the copies that the build put beside the files in `priv/static/`.

The result is the folder `_build/prod/rel/folio`. It holds all that it needs,
Erlang too. Copy it to the server, set the variables below, and run:

```sh
bin/migrate   # make or update the tables. Run it before each new version starts
bin/server    # start Folio
```

The shelf starts empty. You need PostgreSQL 19 and an empty database for it.

Did you use Folio before it had a server? Those books are only in your browser.
Save a backup in the settings of the old Folio before you switch. In the new one,
sign in and bring it back in the settings. Folio asks before it adds the books,
because everyone sees them.

### Variables

Folio does not start without these, or when one is empty:

| Variable | What it is |
| --- | --- |
| `DATABASE_URL` | The database, like `ecto://user:password@host/folio`. When it is on another machine, end it with `?ssl=true`: the connection is then encrypted, and Folio checks the certificate against the authorities that the system trusts |
| `PHX_HOST` | The name that people open Folio at, like `folio.example.com`. Plain HTTP requests are sent on to it |
| `SECRET_KEY_BASE` | Signs the cookies. At least 64 characters. Make one with `mix phx.gen.secret` |
| `TOKEN_SIGNING_SECRET` | Signs the sessions. At least 64 characters. Make another one with `mix phx.gen.secret` |
| `CLOAK_KEY` | Encrypts secret fields in the database. 32 bytes in Base64. Make one with `head -c 32 /dev/urandom \| base64` |
| `STORAGE_PATH` | The folder for the books' files. Make it yourself: Folio has to be able to write to it |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | See [Sign in with Google](#sign-in-with-google) |

Keep the secrets somewhere safe, and the same from one version to the next. With
new signing secrets everyone has to sign in again. No field uses `CLOAK_KEY` yet,
but once one does, what it holds is lost without the key.

Folio starts without these:

| Variable | Without it |
| --- | --- |
| `PHX_SERVER` | Folio starts, but answers no requests. `bin/server` sets it for you |
| `PORT` | It listens on port 4000, on every network address |
| `AUTH_USERNAME`, `AUTH_PASSWORD` | `/sysadmin` answers 404. It needs both, and the password needs at least 16 characters |
| `PLUG_TMPDIR` | Uploads wait in the system's folder for temporary files |
| `LOG_LEVEL` | `info` |
| `POOL_SIZE` | 10 connections to the database |
| `ECTO_IPV6` | The database is reached over IPv4. `true` turns IPv6 on |
| `DNS_CLUSTER_QUERY` | Folio runs alone. With it, copies find each other under this DNS name |

### The files of the books

`STORAGE_PATH` holds the PDF, the cover, the text and the line map of each book,
under random names. It has to be on a disk that stays when you put up a new
version, and that is backed up. Folio does not start when the folder is not there,
so that no books go to the wrong disk. Back it up together with the database: neither is
of use without the other.

An upload can take up to 276 MB in `PLUG_TMPDIR` while it is checked. On some
systems the folder for temporary files is kept in memory. Set `PLUG_TMPDIR` to a
folder on disk there.

### The proxy

Folio speaks plain HTTP, so put a proxy with HTTPS in front of it. The proxy has to:

- send `X-Forwarded-Proto: https`. Without it, Folio sends the browser to the
  HTTPS address again and again
- pass on the `Host` header, and WebSockets for `/sysadmin`
- let uploads of 277 MB through: the files, and 1 MB for the form around them. In
  nginx that is `client_max_body_size 277m`
- keep the bodies of requests out of its logs. They hold people's notes

Keep port 4000 closed to the outside, so nobody gets around the proxy.

### Admin tools

`/sysadmin` has LiveDashboard, Oban Web and AshAdmin, behind `AUTH_USERNAME` and
`AUTH_PASSWORD`. In development both are `sysadmin`. The tools show the books and
the people with their email addresses, but no notes. Nothing slows down someone who
guesses the password, so make a long one: `head -c 24 /dev/urandom | base64`.

### Taking a book down

Anyone with a Google account can add a book, and everyone sees it. In the page only
the one who added it can remove it. On the server you can remove any book. Find its
id first:

```sh
bin/folio rpc 'for b <- Folio.Library.list_books!(), do: IO.puts("#{b.id}  #{b.title}")'
bin/folio rpc 'Folio.Library.delete_book!("the id", authorize?: false)'
```

From then on nobody can open the book or its files, or the notes in it. This helps
too when someone added a text with a useless PDF: the text can then be added again.

The files stay in `STORAGE_PATH`. To delete them as well, ask the database for their
names, and remove the files with those names from the folder:

```sql
SELECT storage_blobs.key FROM storage_blobs
JOIN storage_attachments ON storage_attachments.blob_id = storage_blobs.id
WHERE storage_attachments.book_id = 'the id';
```

Browsers and proxies that had the files may keep their copy for up to a year, and
your backups have them too.

## Known limits

- There is no upload quota and no limit on how often someone may ask for
  something. Anyone with a Google account can fill the disk.
- The files of removed books stay on the disk.
- Spanish text is not hyphenated.
- The login has only been tried with the fake Google, never with the real one.
- A backup, made in the settings, does not hold the whole shelf. It holds only the books that
  you added, opened or wrote in.

## Where the dictionaries come from

The dictionaries are made by the author of the
[first Folio](https://github.com/proclus381/folio) from Wiktionary, and may be
shared under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The
server downloads one from `proclus381.github.io` when someone adds it, and never
from another place. It keeps them under `STORAGE_PATH`, in `dictionaries/`.

The code in `app/engine/dict/` and `app/engine/lexicon*.ts` was carried over from
that Folio, which has the
[GNU General Public License, version 3](https://www.gnu.org/licenses/gpl-3.0.html).
Whoever shares a Folio with this code in it has to follow that licence too.
