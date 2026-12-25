defmodule FolioWeb.E2ECase do
  @moduledoc """
  Case template for browser tests.

  They run against a real HTTP server (`server: true`, set from
  `config/runtime.exs` when `E2E` is set) driven by Playwright, so unlike
  `FolioWeb.ConnCase` they run the frontend for real.

  Run them with `mix test.e2e`; `mix test` skips them via the `:e2e` tag.

      defmodule FolioWeb.E2E.ShelfTest do
        use FolioWeb.E2ECase, async: true
      end

  `async: true` is safe when all database work is done in the request process:
  the `Phoenix.Ecto.SQL.Sandbox` plug in the endpoint gives that process the
  test's own connection. Use `async: false` when another process does it: a
  LiveView, an Oban job run inline, or a `Task`.
  """

  use ExUnit.CaseTemplate

  using opts do
    quote do
      use PhoenixTest.Playwright.Case, unquote(opts)
      use FolioWeb, :verified_routes

      import FolioWeb.E2ECase

      @moduletag :e2e

      setup :fail_on_csp_violations
    end
  end

  @doc """
  Signs `user` in, without going through the fake Google. Call it before the
  first `visit`:

      conn |> sign_in(Folio.Fixtures.user()) |> visit(~p"/")
  """
  def sign_in(conn, user) do
    {:ok, token, _claims} = AshAuthentication.Jwt.token_for_user(user)

    PhoenixTest.Playwright.add_session_cookie(
      conn,
      [value: %{"user_token" => token}],
      FolioWeb.Endpoint.session_options()
    )
  end

  # Each page writes down what the Content-Security-Policy blocks. The list is
  # in sessionStorage, so it outlives the test moving from page to page.
  @record_violations """
  document.addEventListener("securitypolicyviolation", (event) => {
    try {
      const seen = JSON.parse(sessionStorage.getItem("folio:csp-violations") || "[]");
      seen.push(`${event.effectiveDirective} blocked ${event.blockedURI || "inline code"} on ${location.pathname}`);
      sessionStorage.setItem("folio:csp-violations", JSON.stringify(seen));
    } catch {}
  });
  """

  @read_violations """
  (() => {
    try {
      return JSON.parse(sessionStorage.getItem("folio:csp-violations") || "[]");
    } catch {
      return [];
    }
  })()
  """

  @doc """
  Fails the test when the Content-Security-Policy blocked anything on a page
  it opened. A blocked style or image may leave the page looking broken while
  every assertion still passes.
  """
  def fail_on_csp_violations(%{conn: conn}) do
    {:ok, _} =
      PlaywrightEx.BrowserContext.add_init_script(conn.context_id,
        source: @record_violations,
        timeout: 5_000
      )

    # Runs before the browser closes: on_exit callbacks run last-registered first.
    on_exit(fn -> assert csp_violations(conn) == [] end)
  end

  @doc "What the Content-Security-Policy has blocked so far."
  def csp_violations(conn) do
    {:ok, violations} =
      PlaywrightEx.Frame.evaluate(conn.frame_id, expression: @read_violations, timeout: 5_000)

    Enum.uniq(violations)
  end
end
