defmodule FolioWeb.E2E.ShelfTest do
  @moduledoc """
  The shelf and the reader: books come in from files and stand on the shelf,
  and an open book turns its pages.
  """
  use FolioWeb.E2ECase, async: true

  import Folio.Fixtures

  test "the shelf is drawn, and offers to add books", %{conn: conn} do
    conn
    |> visit(~p"/")
    |> assert_has("canvas#stage[aria-label=Bookshelf]")
    |> assert_has("button[aria-label='Add books']")
    |> wait_until("window.folio?.renderer.info.render.frame > 0")
  end

  test "a PDF becomes a book", %{conn: conn} do
    conn
    |> sign_in(user())
    |> visit(~p"/")
    |> add_file("lamps.pdf")
    |> click("button[aria-label='Search books']")
    |> assert_has("#book-list li", text: "The Lamp Keeper")
  end

  test "a text is typeset into a book", %{conn: conn} do
    conn
    |> sign_in(user())
    |> visit(~p"/")
    |> add_file("harbour.txt")
    |> click("button[aria-label='Search books']")
    |> assert_has("#book-list li", text: "The Quiet Harbour")
    |> assert_everything_loaded()
  end

  test "an open book turns its pages", %{conn: conn} do
    conn
    |> sign_in(user())
    |> visit(~p"/")
    |> add_file("lamps.pdf")
    |> open_book()
    |> assert_has("#rb-left", text: "1", exact: true)
    |> press("body", "ArrowRight")
    |> let_it_play()
    |> assert_has("#rb-left", text: "2", exact: true)
    |> assert_has("#rb-right", text: "3", exact: true)
    |> assert_everything_loaded()
  end

  test "an open book shows small pictures of its pages", %{conn: conn} do
    conn
    |> sign_in(user())
    |> visit(~p"/")
    |> add_file("lamps.pdf")
    |> open_book()
    |> stop_drawing()
    # Not a click: the bars over an open book fade after three seconds, and then the
    # mouse goes through them. On a slow computer that is before the click.
    |> press("button[aria-label='Contents and notes']", "Enter")
    |> click("#panel button[aria-label=Pages]")
    |> assert_has("#panel button[aria-label='Page 2'] i[style*='blob:']")
  end

  test "the small pictures come too when the panel was open before the PDF", %{conn: conn} do
    user = user()
    real_book(user)

    conn
    |> sign_in(user)
    |> visit(~p"/")
    |> stop_drawing()
    # The PDF is held back until the panel is open.
    |> evaluate("""
    void (() => {
      const real = window.fetch;
      const later = new Promise((go) => (window.letItCome = go));
      window.fetch = async (input, init) => {
        if (/\\/books\\/.*pdf/.test(input.url ?? input)) await later;
        return real(input, init);
      };
    })()
    """)
    |> open_book()
    |> evaluate("void folio.ui.openBook('pages')")
    |> assert_has("#panel .thumbs button", count: 12)
    |> evaluate("folio.reader.doc", &assert(&1 == nil))
    |> evaluate("void window.letItCome()")
    |> assert_has("#panel button[aria-label='Page 2'] i[style*='blob:']")
  end

  test "nothing registers a service worker", %{conn: conn} do
    conn
    |> visit(~p"/")
    |> assert_has("canvas#stage")
    |> evaluate(
      "navigator.serviceWorker.getRegistrations().then((all) => all.length)",
      &assert(&1 == 0)
    )
  end

  # A picture that is missing leaves a plain colour, which no other test notices.
  defp assert_everything_loaded(conn) do
    evaluate(
      conn,
      "performance.getEntriesByType('resource').filter((r) => r.responseStatus >= 400).map((r) => r.name)",
      &assert(&1 == [])
    )
  end
end
