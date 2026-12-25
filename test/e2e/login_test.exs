defmodule FolioWeb.E2E.LoginTest do
  @moduledoc "Signing in with Google, played by `FolioWeb.FakeGoogle`, and signing out."
  use FolioWeb.E2ECase, async: true

  import Folio.Fixtures

  @sign_in "nav[aria-label=Account] a"
  @sign_out "nav[aria-label=Account] button"

  test "a reader signs in, comes back to their page, and signs out", %{conn: conn} do
    conn
    |> visit("/?from=here")
    |> assert_has(@sign_in, text: "Sign in with Google")
    # The control shows only while the keyboard is on it.
    |> press(@sign_in, "Enter")
    |> assert_has("h1", text: "Fake Google")
    |> click_link("Inês Duarte")
    |> assert_has("canvas#stage")
    |> assert_path("/", query_params: %{"from" => "here"})
    |> assert_has("nav[aria-label=Account]", text: "Inês Duarte")
    |> refute_has(@sign_in)
    |> press(@sign_out, "Enter")
    |> assert_has(@sign_in)
    |> refute_has(@sign_out)
    |> visit(~p"/")
    |> assert_has(@sign_in)
  end

  test "the link shows while the keyboard is on it", %{conn: conn} do
    size = "document.querySelector('nav[aria-label=Account]').getBoundingClientRect().width"

    conn
    |> visit(~p"/")
    |> assert_has(@sign_in)
    |> evaluate(size, &assert(&1 <= 1))
    |> evaluate("document.querySelector('#{@sign_in}').focus()")
    |> evaluate(size, &assert(&1 > 100))
    |> evaluate(
      "getComputedStyle(document.querySelector('nav[aria-label=Account]')).position",
      &assert(&1 == "fixed")
    )
  end

  test "a reader can sign in when the server won't say who they are", %{conn: conn} do
    conn
    |> refuse_rpc()
    |> visit(~p"/")
    |> assert_has(@sign_in, text: "Sign in with Google")
    |> evaluate("window.loggedErrors", &assert(&1 =~ "Could not ask who is signed in."))
    |> evaluate("window.loggedErrors", &assert(&1 =~ "403"))
  end

  test "a reader who cancels at Google is still signed out", %{conn: conn} do
    conn
    |> visit(~p"/")
    |> press(@sign_in, "Enter")
    |> click_link("Cancel")
    |> assert_has("canvas#stage")
    |> assert_has(@sign_in)
  end

  test "sign_in/2 signs a test's own user in", %{conn: conn} do
    conn
    |> sign_in(user(name: "Ada"))
    |> visit(~p"/")
    |> assert_has("nav[aria-label=Account]", text: "Ada")
  end

  # Answers every RPC call with a 403, and keeps what the page logs as errors.
  defp refuse_rpc(conn) do
    unwrap(conn, fn %{context_id: context_id} ->
      {:ok, _} =
        PlaywrightEx.BrowserContext.add_init_script(context_id,
          source: """
          const realFetch = window.fetch;
          window.fetch = (input, init) =>
            String(input).startsWith("/rpc/")
              ? Promise.resolve(new Response("", { status: 403 }))
              : realFetch(input, init);

          window.loggedErrors = "";
          const realError = console.error;
          console.error = (...args) => {
            window.loggedErrors += JSON.stringify(args);
            realError(...args);
          };
          """,
          timeout: 5_000
        )
    end)
  end
end
