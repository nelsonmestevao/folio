Folio is a Phoenix and Ash app. Phoenix serves one page, and React draws it from `app/`.

## Layout

- `lib/folio/`: the domains. `Library` has the books, `Annotations` the notes, `Accounts` the people, `Storage` the files. `docs/data-model.md` says who may do what, and what is kept where.
- `lib/folio_web/`: the router with its security headers, the calls from the page, uploads and the files of books, the login.
- `app/engine/`: the scene, the shelf, the open book and the typesetter (`type/`). No React.
- `app/components/` and `app/hooks/`: the menus and panels, in React.
- `app/lib/`: what both of them use. Server data, notes on their way to the server, and what the browser keeps.
- `assets/`: the CSS, and the packages for Tailwind and Playwright.
- `test/`: the Elixir tests. `test/e2e/` has the browser tests.

## Design

- **Follow [DESIGN.md](DESIGN.md) for every change to the interface.** It holds the look, the words and how things behave. Use the colours named in `assets/css/engine.css`, never new ones.

## Project guidelines

- While you edit, run only the tests you affect: `mix test test/folio/library_test.exs:42`, `mix bun.test lib/marks.test.ts` or `mix test.e2e test/e2e/shelf_test.exs:42`. Use `mix test --failed` to run failed Elixir tests again.
- Run `mix precommit` after the last edit and fix what it finds. It formats files in place. A Stop hook in `.claude/settings.json` runs it when files changed since the prompt or the last `mix precommit` that passed. Use `mix ci` to check without changing files.
- `mix ci` runs the commands of the backend and frontend jobs in `.github/workflows/ci.yml`; the third job is `mix test.e2e`. When you add or change a CI step, change it in `ci.yml` and in the alias in `mix.exs`: `test/mix/ci_alias_test.exs` fails when the two differ.
- Browser tests live in `test/e2e/` and run only with `mix test.e2e`. Start each with `use FolioWeb.E2ECase`, which fails a test when the Content-Security-Policy blocks something.
- `mix credo` lints the Elixir code with the settings in `.credo.exs`. Fix what it finds; don't turn a check off to get a change through.
- `mix sobelow --config` looks for security problems. When a finding is a false alarm, put `# sobelow_skip ["Check.Name"]` above the function, with a comment that says why it's safe.
- Use `Req` for HTTP requests, not `:httpoison`, `:tesla` or `:httpc`.
- **Never** run `bun` directly. Use `mix bun app` for `app/` and `mix bun assets` for `assets/`, or the `bun.*` aliases in `mix.exs`.
- Skills in `.claude/skills/` are kept in git. `mix usage_rules.sync` writes `ash-framework`, `phoenix-framework` and `e2e-tests`, and the usage rules at the end of this file, from our dependencies. Run it with `--yes` after you update dependencies. To add to a generated skill, write between its front matter and the `<!-- usage-rules-skill-start -->` line; in this file, write above `<!-- usage-rules-start -->`.
- The `playwright` npm package in `assets/` is pinned to the version of `playwright-driver` in the nixpkgs that `flake.lock` holds, so the driver and the Nix browser match. Move it only together with nixpkgs. The dev shell shows the version in `PLAYWRIGHT_VERSION`.

## Backend

- Data goes through Ash. Web code calls the code interfaces of a domain, never `Folio.Repo`.
- Enforce who may read or change something with Ash policies, never only in the UI.
- A book's files go through `Folio.Library.upload_book/2` and `Folio.Library.book_file/2`. Never read one into memory: a PDF can be 200 MB.
- The endpoint does not parse `multipart/form-data`. A route that takes files checks who sent them first, and then reads them itself, like `FolioWeb.BookUpload`.
- Notes belong to one person. Don't give another resource a relationship to `Folio.Annotations`: AshAdmin shows every relationship, and can turn the policies off. Keep strokes out of the logs.
- Calls with strokes in them go to `POST /rpc/notes` (`FolioWeb.NotesController`), which reads a large body only for someone who is signed in. Everything else goes to `/rpc/run`, with strict limits.
- `mix ash.codegen` writes the migrations, `app/lib/rpc.ts` and `app/lib/types.ts`. Never edit those two files by hand.
- `/sysadmin` has LiveDashboard, Oban Web and AshAdmin behind the username and password in `AUTH_USERNAME` and `AUTH_PASSWORD`. It answers 404 while either is missing.
- The Content-Security-Policy at the top of `FolioWeb.Router` allows only our own server, no inline scripts and no `<style>` elements. When a page needs more, add it there with a comment that says why.

## Frontend

- Text from a book (its title, author, outline, file name or look) comes from a stranger. Never build HTML or CSS from it.
- Tailwind reads its setup from `assets/css/app.css`. Keep the `source(none)` and the `@source` lines, and add one when you put classes in a new folder.
- `app/engine/` draws the scene. React mounts it once, with `mount` from `app/engine/mount.ts`, and leaves its elements alone.
- `app/engine/events.ts` is the only way between the two. Components read `EngineState` with `useEngine` and ask for things with `act()`.
- The engine never imports React, and neither does anything in `app/lib/` that it reads: take the query client from `@tanstack/query-core` there. `app/engine/imports.test.ts` checks it.
- When a page was drawn on both here and on the server, `reconcile` in `app/lib/marks.ts` joins the strokes. A stroke of ours goes only when it is sure that someone erased it. Read the rule above that function before you change how notes are saved.
- What moves with each frame, like the tools beside picked words, goes through `spots` in `events.ts` and `useSpot`, not through React.
- The Content-Security-Policy refuses `style` attributes in HTML. React's `style` prop and `element.style` are fine.
- The engine listens to keys on the whole window. `app/engine/keys.ts` says which ones a control or a dialog keeps for itself.
- `assets/css/engine.css` holds the look of the shelf and the reader. Tailwind's preflight is left out, because it would change that look.
- esbuild builds four files, set in `config/config.exs`: the app, the typesetting worker, the worker that searches dictionaries and the pdf.js worker. Code finds files in `priv/static/` by a path from the root, like `/media/oak.webp`, so it works after `mix phx.digest` too.
- `priv/static/pdfjs/` comes from the `pdfjs-dist` package. Copy its `cmaps` and `standard_fonts` again when you update the package.
- Load code and styles through `app/app.tsx` and `app.css`, never with a `<script>` or `<link>` tag in a template.
- Tests sit next to the code, as `*.test.ts` or `*.test.tsx`.

## Writing

- Write docs, comments, commits and UI text in plain, short English.
- Give a commit or a pull request a title that is one plain sentence in the imperative, such as "Keep the session cookie for as long as the token in it". No `feat:` or `fix:` in front. Make one commit for each topic

<!-- usage-rules-start -->
<!-- ash-start -->
## ash usage
_A declarative, extensible framework for building Elixir applications._

[ash usage rules](deps/ash/usage-rules.md)
<!-- ash-end -->
<!-- ash:actions-start -->
## ash:actions usage
[ash:actions usage rules](deps/ash/usage-rules/actions.md)
<!-- ash:actions-end -->
<!-- ash:aggregates-start -->
## ash:aggregates usage
[ash:aggregates usage rules](deps/ash/usage-rules/aggregates.md)
<!-- ash:aggregates-end -->
<!-- ash:authorization-start -->
## ash:authorization usage
[ash:authorization usage rules](deps/ash/usage-rules/authorization.md)
<!-- ash:authorization-end -->
<!-- ash:calculations-start -->
## ash:calculations usage
[ash:calculations usage rules](deps/ash/usage-rules/calculations.md)
<!-- ash:calculations-end -->
<!-- ash:code_interfaces-start -->
## ash:code_interfaces usage
[ash:code_interfaces usage rules](deps/ash/usage-rules/code_interfaces.md)
<!-- ash:code_interfaces-end -->
<!-- ash:code_structure-start -->
## ash:code_structure usage
[ash:code_structure usage rules](deps/ash/usage-rules/code_structure.md)
<!-- ash:code_structure-end -->
<!-- ash:data_layers-start -->
## ash:data_layers usage
[ash:data_layers usage rules](deps/ash/usage-rules/data_layers.md)
<!-- ash:data_layers-end -->
<!-- ash:exist_expressions-start -->
## ash:exist_expressions usage
[ash:exist_expressions usage rules](deps/ash/usage-rules/exist_expressions.md)
<!-- ash:exist_expressions-end -->
<!-- ash:generating_code-start -->
## ash:generating_code usage
[ash:generating_code usage rules](deps/ash/usage-rules/generating_code.md)
<!-- ash:generating_code-end -->
<!-- ash:migrations-start -->
## ash:migrations usage
[ash:migrations usage rules](deps/ash/usage-rules/migrations.md)
<!-- ash:migrations-end -->
<!-- ash:query_filter-start -->
## ash:query_filter usage
[ash:query_filter usage rules](deps/ash/usage-rules/query_filter.md)
<!-- ash:query_filter-end -->
<!-- ash:querying_data-start -->
## ash:querying_data usage
[ash:querying_data usage rules](deps/ash/usage-rules/querying_data.md)
<!-- ash:querying_data-end -->
<!-- ash:relationships-start -->
## ash:relationships usage
[ash:relationships usage rules](deps/ash/usage-rules/relationships.md)
<!-- ash:relationships-end -->
<!-- ash:signals-start -->
## ash:signals usage
[ash:signals usage rules](deps/ash/usage-rules/signals.md)
<!-- ash:signals-end -->
<!-- ash:temporal-start -->
## ash:temporal usage
[ash:temporal usage rules](deps/ash/usage-rules/temporal.md)
<!-- ash:temporal-end -->
<!-- ash:testing-start -->
## ash:testing usage
[ash:testing usage rules](deps/ash/usage-rules/testing.md)
<!-- ash:testing-end -->
<!-- ash_ai-start -->
## ash_ai usage
_Integrated LLM features for your Ash application._

[ash_ai usage rules](deps/ash_ai/usage-rules.md)
<!-- ash_ai-end -->
<!-- ash_authentication-start -->
## ash_authentication usage
_Authentication extension for the Ash Framework._

[ash_authentication usage rules](deps/ash_authentication/usage-rules.md)
<!-- ash_authentication-end -->
<!-- ash_money-start -->
## ash_money usage
_The extension for working with money types in Ash._

[ash_money usage rules](deps/ash_money/usage-rules.md)
<!-- ash_money-end -->
<!-- ash_oban-start -->
## ash_oban usage
_The extension for integrating Ash resources with Oban._

[ash_oban usage rules](deps/ash_oban/usage-rules.md)
<!-- ash_oban-end -->
<!-- ash_oban:best_practices-start -->
## ash_oban:best_practices usage
[ash_oban:best_practices usage rules](deps/ash_oban/usage-rules/best_practices.md)
<!-- ash_oban:best_practices-end -->
<!-- ash_oban:debugging_and_error_handling-start -->
## ash_oban:debugging_and_error_handling usage
[ash_oban:debugging_and_error_handling usage rules](deps/ash_oban/usage-rules/debugging_and_error_handling.md)
<!-- ash_oban:debugging_and_error_handling-end -->
<!-- ash_oban:defining_triggers-start -->
## ash_oban:defining_triggers usage
[ash_oban:defining_triggers usage rules](deps/ash_oban/usage-rules/defining_triggers.md)
<!-- ash_oban:defining_triggers-end -->
<!-- ash_oban:multi_tenancy_support-start -->
## ash_oban:multi_tenancy_support usage
[ash_oban:multi_tenancy_support usage rules](deps/ash_oban/usage-rules/multi_tenancy_support.md)
<!-- ash_oban:multi_tenancy_support-end -->
<!-- ash_oban:scheduled_actions-start -->
## ash_oban:scheduled_actions usage
[ash_oban:scheduled_actions usage rules](deps/ash_oban/usage-rules/scheduled_actions.md)
<!-- ash_oban:scheduled_actions-end -->
<!-- ash_oban:setting_up_ash_oban-start -->
## ash_oban:setting_up_ash_oban usage
[ash_oban:setting_up_ash_oban usage rules](deps/ash_oban/usage-rules/setting_up_ash_oban.md)
<!-- ash_oban:setting_up_ash_oban-end -->
<!-- ash_oban:triggering_jobs_programmatically-start -->
## ash_oban:triggering_jobs_programmatically usage
[ash_oban:triggering_jobs_programmatically usage rules](deps/ash_oban/usage-rules/triggering_jobs_programmatically.md)
<!-- ash_oban:triggering_jobs_programmatically-end -->
<!-- ash_oban:working_with_actors-start -->
## ash_oban:working_with_actors usage
[ash_oban:working_with_actors usage rules](deps/ash_oban/usage-rules/working_with_actors.md)
<!-- ash_oban:working_with_actors-end -->
<!-- ash_phoenix-start -->
## ash_phoenix usage
_Utilities for integrating Ash and Phoenix_

[ash_phoenix usage rules](deps/ash_phoenix/usage-rules.md)
<!-- ash_phoenix-end -->
<!-- ash_phoenix:best_practices-start -->
## ash_phoenix:best_practices usage
[ash_phoenix:best_practices usage rules](deps/ash_phoenix/usage-rules/best_practices.md)
<!-- ash_phoenix:best_practices-end -->
<!-- ash_phoenix:debugging_form_submissions-start -->
## ash_phoenix:debugging_form_submissions usage
[ash_phoenix:debugging_form_submissions usage rules](deps/ash_phoenix/usage-rules/debugging_form_submissions.md)
<!-- ash_phoenix:debugging_form_submissions-end -->
<!-- ash_phoenix:error_handling-start -->
## ash_phoenix:error_handling usage
[ash_phoenix:error_handling usage rules](deps/ash_phoenix/usage-rules/error_handling.md)
<!-- ash_phoenix:error_handling-end -->
<!-- ash_phoenix:form_integration-start -->
## ash_phoenix:form_integration usage
[ash_phoenix:form_integration usage rules](deps/ash_phoenix/usage-rules/form_integration.md)
<!-- ash_phoenix:form_integration-end -->
<!-- ash_phoenix:nested_forms-start -->
## ash_phoenix:nested_forms usage
[ash_phoenix:nested_forms usage rules](deps/ash_phoenix/usage-rules/nested_forms.md)
<!-- ash_phoenix:nested_forms-end -->
<!-- ash_phoenix:union_forms-start -->
## ash_phoenix:union_forms usage
[ash_phoenix:union_forms usage rules](deps/ash_phoenix/usage-rules/union_forms.md)
<!-- ash_phoenix:union_forms-end -->
<!-- ash_postgres-start -->
## ash_postgres usage
_The PostgreSQL data layer for Ash Framework_

[ash_postgres usage rules](deps/ash_postgres/usage-rules.md)
<!-- ash_postgres-end -->
<!-- ash_postgres:advanced_features-start -->
## ash_postgres:advanced_features usage
[ash_postgres:advanced_features usage rules](deps/ash_postgres/usage-rules/advanced_features.md)
<!-- ash_postgres:advanced_features-end -->
<!-- ash_postgres:best_practices-start -->
## ash_postgres:best_practices usage
[ash_postgres:best_practices usage rules](deps/ash_postgres/usage-rules/best_practices.md)
<!-- ash_postgres:best_practices-end -->
<!-- ash_postgres:check_constraints-start -->
## ash_postgres:check_constraints usage
[ash_postgres:check_constraints usage rules](deps/ash_postgres/usage-rules/check_constraints.md)
<!-- ash_postgres:check_constraints-end -->
<!-- ash_postgres:configuration-start -->
## ash_postgres:configuration usage
[ash_postgres:configuration usage rules](deps/ash_postgres/usage-rules/configuration.md)
<!-- ash_postgres:configuration-end -->
<!-- ash_postgres:custom_indexes-start -->
## ash_postgres:custom_indexes usage
[ash_postgres:custom_indexes usage rules](deps/ash_postgres/usage-rules/custom_indexes.md)
<!-- ash_postgres:custom_indexes-end -->
<!-- ash_postgres:custom_sql_statements-start -->
## ash_postgres:custom_sql_statements usage
[ash_postgres:custom_sql_statements usage rules](deps/ash_postgres/usage-rules/custom_sql_statements.md)
<!-- ash_postgres:custom_sql_statements-end -->
<!-- ash_postgres:foreign_keys-start -->
## ash_postgres:foreign_keys usage
[ash_postgres:foreign_keys usage rules](deps/ash_postgres/usage-rules/foreign_keys.md)
<!-- ash_postgres:foreign_keys-end -->
<!-- ash_postgres:migrations-start -->
## ash_postgres:migrations usage
[ash_postgres:migrations usage rules](deps/ash_postgres/usage-rules/migrations.md)
<!-- ash_postgres:migrations-end -->
<!-- ash_postgres:multitenancy-start -->
## ash_postgres:multitenancy usage
[ash_postgres:multitenancy usage rules](deps/ash_postgres/usage-rules/multitenancy.md)
<!-- ash_postgres:multitenancy-end -->
<!-- ash_typescript-start -->
## ash_typescript usage
_Generate type-safe TypeScript clients directly from your Ash resources and actions, ensuring end-to-end type safety between your backend and frontend._

[ash_typescript usage rules](deps/ash_typescript/usage-rules.md)
<!-- ash_typescript-end -->
<!-- igniter-start -->
## igniter usage
_A code generation and project patching framework_

[igniter usage rules](deps/igniter/usage-rules.md)
<!-- igniter-end -->
<!-- phoenix:ecto-start -->
## phoenix:ecto usage
[phoenix:ecto usage rules](deps/phoenix/usage-rules/ecto.md)
<!-- phoenix:ecto-end -->
<!-- phoenix:elixir-start -->
## phoenix:elixir usage
[phoenix:elixir usage rules](deps/phoenix/usage-rules/elixir.md)
<!-- phoenix:elixir-end -->
<!-- phoenix:html-start -->
## phoenix:html usage
[phoenix:html usage rules](deps/phoenix/usage-rules/html.md)
<!-- phoenix:html-end -->
<!-- phoenix:liveview-start -->
## phoenix:liveview usage
[phoenix:liveview usage rules](deps/phoenix/usage-rules/liveview.md)
<!-- phoenix:liveview-end -->
<!-- phoenix:phoenix-start -->
## phoenix:phoenix usage
[phoenix:phoenix usage rules](deps/phoenix/usage-rules/phoenix.md)
<!-- phoenix:phoenix-end -->
<!-- phoenix_test_playwright-start -->
## phoenix_test_playwright usage
_Execute PhoenixTest cases in an actual browser via Playwright._

[phoenix_test_playwright usage rules](deps/phoenix_test_playwright/usage-rules.md)
<!-- phoenix_test_playwright-end -->
<!-- sobelow-start -->
## sobelow usage
_Security-focused static analysis for Elixir & the Phoenix framework_

[sobelow usage rules](deps/sobelow/usage-rules.md)
<!-- sobelow-end -->
<!-- usage_rules-start -->
## usage_rules usage
_A config-driven dev tool for Elixir projects to manage AGENTS.md files and agent skills from dependencies_

[usage_rules usage rules](deps/usage_rules/usage-rules.md)
<!-- usage_rules-end -->
<!-- usage_rules:elixir-start -->
## usage_rules:elixir usage
[usage_rules:elixir usage rules](deps/usage_rules/usage-rules/elixir.md)
<!-- usage_rules:elixir-end -->
<!-- usage_rules:otp-start -->
## usage_rules:otp usage
[usage_rules:otp usage rules](deps/usage_rules/usage-rules/otp.md)
<!-- usage_rules:otp-end -->
<!-- usage-rules-end -->
