defmodule FolioWeb.E2E.AwayTest do
  @moduledoc "What people see while the server is away, and after it is back. Nobody leaves the page meanwhile."
  use FolioWeb.E2ECase, async: true

  import Folio.Fixtures

  # While `window.away` is true, the files of books don't get through. While
  # `window.slow` is, they wait.
  @files """
  window.away = window.slow = false;
  const plainFetch = window.fetch;
  window.fetch = async (input, init) => {
    if (!/^\\/books\\/.*\\/pdf$/.test(input)) return plainFetch(input, init);
    while (window.slow) await new Promise((resolve) => setTimeout(resolve, 50));
    if (window.away) throw new TypeError("cut off");
    return plainFetch(input, init);
  };
  """

  test "the books come once the server is back", %{conn: conn} do
    book(user(), title: "The Tide Tables")

    conn
    |> before_each_page(cut_rpc(["list_books"], true))
    |> before_each_page("""
    window.tries = 0;
    const cutFetch = window.fetch;
    window.fetch = (input, init) => {
      if (init?.body?.includes?.("list_books")) window.tries++;
      return cutFetch(input, init);
    };
    """)
    |> visit(~p"/")
    |> stop_drawing()
    |> assert_has("#toast.on", text: "Your books could not be loaded", timeout: 15_000)
    # (it asks three times, and then three times more as it begins to watch the list)
    |> wait_until("window.tries >= 6")
    |> evaluate("void (window.cut = false)")
    |> wait_until("folio.shelf.entries.length === 1")
    |> assert_has("#details-btn:not([disabled])")
  end

  test "an open book comes once the server is back", %{conn: conn} do
    real_book(user(), title: "The Tide Tables")

    conn
    |> before_each_page(@files)
    |> visit(~p"/")
    |> stop_drawing()
    |> evaluate("void (window.away = true)")
    |> open_book()
    |> assert_has("#toast.on", text: "“The Tide Tables” could not be loaded", timeout: 15_000)
    |> evaluate("void (window.away = false)")
    |> wait_until("folio.reader.doc")
    |> refute_has("#toast.on", timeout: 5_000)
  end

  test "a slow book says that it is loading, until it is there or closed", %{conn: conn} do
    real_book(user(), title: "The Tide Tables")

    conn
    |> before_each_page(@files)
    |> visit(~p"/")
    |> stop_drawing()
    |> evaluate("void (window.slow = true)")
    |> open_book()
    |> assert_has("#toast.on", text: "Loading “The Tide Tables”", timeout: 5_000)
    |> evaluate("folio.reader.close()")
    |> let_it_play()
    |> refute_has("#toast.on", timeout: 5_000)
    |> open_book()
    |> assert_has("#toast.on", text: "Loading “The Tide Tables”", timeout: 5_000)
    |> evaluate("void (window.slow = false)")
    |> wait_until("folio.reader.doc")
    |> refute_has("#toast.on", timeout: 5_000)
  end

  test "a slow book doesn't talk over the question to sign in again", %{conn: conn} do
    user = user()
    real_book(user, title: "The Tide Tables")

    conn
    |> before_each_page(@files)
    |> sign_in(user)
    |> visit(~p"/")
    |> stop_drawing()
    |> evaluate("void (window.slow = true)")
    |> clear_cookies()
    |> open_book()
    |> assert_has("#toast.on", text: "Sign in again to save your notes")
    # ("Loading" would come after 2 seconds)
    |> evaluate("new Promise((done) => setTimeout(done, 3000))")
    |> assert_has("#toast.on", text: "Sign in again to save your notes", timeout: 100)
    # once the question has gone, it says so after all
    |> assert_has("#toast.on", text: "Loading “The Tide Tables”", timeout: 12_000)
    |> evaluate("void (window.slow = false)")
    |> wait_until("folio.reader.doc")
    |> refute_has("#toast.on", timeout: 5_000)
  end

  test "a page that could not be drawn is tried again", %{conn: conn} do
    real_book(user())

    conn
    |> visit(~p"/")
    |> stop_drawing()
    |> open_book()
    |> wait_until("folio.reader.doc")
    |> evaluate("folio.reader.jumpTo(folio.reader.spreadWith(2))")
    |> let_it_play()
    # (the pages beside it are there: when one of them comes, its leaf asks for both sides)
    |> wait_until("[1, 2, 3, 4, 5].every((n) => folio.reader.pages.get(n)?.tex)")
    |> evaluate("""
    void (() => {
      const { reader } = folio;
      const { getPage } = reader.doc;
      reader.doc.getPage = () => {
        reader.doc.getPage = getPage;
        return Promise.reject(new Error("no memory"));
      };
      reader.pages.delete(2);
      reader.requestPage(2, 0);
    })()
    """)
    |> wait_until("folio.reader.pages.get(2)?.tex")
  end
end
