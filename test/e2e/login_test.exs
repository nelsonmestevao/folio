defmodule FolioWeb.E2E.LoginTest do
  @moduledoc "Signing in with Google, played by `FolioWeb.FakeGoogle`, and signing out."
  use FolioWeb.E2ECase, async: true

  import Folio.Fixtures

  @sign_in "nav[aria-label=Account] a"
  @account "nav[aria-label=Account] button"

  test "a reader signs in, comes back to their page, and signs out", %{conn: conn} do
    conn
    |> visit("/?from=here")
    |> assert_has("#{@sign_in}[aria-label='Sign in with Google']", text: "Sign in")
    |> click(@sign_in)
    |> assert_has("h1", text: "Fake Google")
    |> click_link("Inês Duarte")
    |> assert_has("canvas#stage")
    |> assert_path("/", query_params: %{"from" => "here"})
    # (whoever keeps the picture is not told which page shows it)
    |> assert_has(
      "#{@account}[aria-label='Account: Inês Duarte'] img[referrerpolicy=no-referrer]"
    )
    |> refute_has(@sign_in)
    |> click(@account)
    |> assert_has("#account-menu", text: "Inês Duarte")
    |> click_button("Sign out")
    |> assert_has(@sign_in)
    |> refute_has(@account)
    |> visit(~p"/")
    |> assert_has(@sign_in)
  end

  test "a picture that does not come leaves the initials", %{conn: conn} do
    conn
    |> sign_in(user(name: "Ada Lovelace", picture: "/icons/none.png"))
    |> visit(~p"/")
    |> assert_has(@account, text: "AL")
    |> refute_there("#{@account} img")
  end

  test "when the server won't say who you are, the page says so and asks again", %{conn: conn} do
    conn
    |> before_each_page("""
    window.loggedErrors = "";
    const realError = console.error;
    console.error = (...args) => {
      window.loggedErrors += args.join(" ");
      realError(...args);
    };
    """)
    |> before_each_page(cut_rpc(["current_user"], true))
    |> sign_in(user(name: "Ada"))
    |> visit(~p"/")
    |> assert_has("#{@account}[aria-label='Account: not known']")
    |> refute_has(@sign_in)
    |> evaluate("window.loggedErrors", &assert(&1 =~ "Could not ask who is signed in."))
    |> click(@account)
    |> assert_has("#account-menu", text: "can’t find out who is signed in")
    |> click_button("Ask again")
    |> assert_has("#account-menu", text: "can’t find out who is signed in")
    |> evaluate("void (window.cut = false)")
    # (as when the network is back)
    |> evaluate("void window.dispatchEvent(new Event('focus'))")
    |> evaluate("void document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))")
    |> assert_has("#{@account}[aria-label='Account: Ada']")
  end

  test "the menu closes when it turns out that nobody is signed in", %{conn: conn} do
    conn
    |> before_each_page(cut_rpc(["current_user"], true))
    |> visit(~p"/")
    |> click(@account)
    |> assert_has("#account-menu", text: "can’t find out who is signed in")
    # Asking again can fail for good, as when the session is gone: a new page helps then.
    |> assert_has("#account-menu a[href^='/auth/user/google']", text: "Sign in")
    |> evaluate("void (window.cut = false)")
    |> evaluate("void window.dispatchEvent(new Event('focus'))")
    |> evaluate("void document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))")
    |> assert_has(@sign_in)
    |> wait_until("document.activeElement === document.querySelector('#{@sign_in}')")
    |> refute_there("#account-menu")
    |> evaluate("folio.ui.popped", &assert(&1 == nil))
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
    |> assert_has("#{@account}[aria-label='Account: Ada']")
  end
end
