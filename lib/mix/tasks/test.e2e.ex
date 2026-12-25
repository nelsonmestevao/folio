defmodule Mix.Tasks.Test.E2e do
  use Mix.Task

  @shortdoc "Runs the browser end-to-end tests"

  @moduledoc """
  Boots a real HTTP server and drives it with Playwright.

  Exports `E2E=true` before any config is loaded, which is what flips the
  endpoint to `server: true` and enables the `:phoenix_test` Playwright config
  in `config/runtime.exs`. A Mix alias cannot do this, because aliases only run
  after `config/test.exs` has been evaluated.

      $ mix test.e2e
      $ mix test.e2e test/e2e/shelf_test.exs

  ## Debugging

    * `--headed` — run in a visible browser instead of headless
    * `--trace` — write a Playwright trace per test, replayable with
      `bun x playwright show-trace <file>`
    * `--screenshot` — write a screenshot per test

  Traces and screenshots land in `tmp/playwright/`. Any other argument is passed
  straight through to `mix test`.

      $ mix test.e2e --headed --trace test/e2e/shelf_test.exs
  """

  # Public interface is the flag; the env var is how it reaches
  # config/runtime.exs, which is evaluated long after this task starts. Every
  # var exported here — `E2E` included — is set to "true" or left unset.
  @flags %{
    "--headed" => "PW_HEADED",
    "--trace" => "PW_TRACE",
    "--screenshot" => "PW_SCREENSHOT"
  }

  @impl Mix.Task
  def run(args) do
    preflight!()

    {flags, args} = Enum.split_with(args, &is_map_key(@flags, &1))
    Enum.each(flags, &System.put_env(Map.fetch!(@flags, &1), "true"))
    System.put_env("E2E", "true")

    # The page loads /assets/app.js. Without a build, nothing is drawn and
    # every assertion times out on an empty page.
    Mix.Task.run("assets.build")

    # Delegates to the `test` alias, so the Postgres testcontainer and
    # `ash.setup` happen exactly as they do for `mix test`.
    Mix.Task.run("test", ["--only", "e2e"] ++ args)
  end

  # Both of these fail deep inside the Playwright port with an opaque message,
  # so check them up front.
  defp preflight! do
    cli = Path.join(~w(assets node_modules playwright cli.js))

    if not File.exists?(cli) do
      Mix.raise("""
      Playwright driver not found at #{cli}. Install it with:

          mix bun assets install
      """)
    end

    # cli.js is spawned through its `#!/usr/bin/env node` shebang.
    if System.find_executable("node") == nil do
      Mix.raise("""
      The Playwright driver is a node script, but `node` is not on PATH.

      In the nix devShell it is provided for you — run `direnv reload`, or
      `nix develop`. Otherwise install Node.js.
      """)
    end
  end
end
