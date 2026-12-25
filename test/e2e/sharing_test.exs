defmodule FolioWeb.E2E.SharingTest do
  @moduledoc "One shelf for everyone, and what each browser keeps for itself."
  use FolioWeb.E2ECase, async: true

  import Folio.Fixtures

  test "a book that one person adds is there for someone who is signed out", context do
    # B has the page open already, and comes back to it.
    b = context |> second_browser() |> visit(~p"/") |> assert_has("#details-btn[disabled]")

    context.conn
    |> sign_in(user())
    |> visit(~p"/")
    |> add_file(own_text())
    |> assert_has("#toast.on", text: "1 added")

    b
    |> evaluate("void window.dispatchEvent(new Event('focus'))")
    |> assert_has("#details-btn:not([disabled])")
    |> click("button[aria-label='All books']")
    |> assert_has("#book-list li", text: "The Quiet Harbour")
    |> stop_drawing()
    |> open_book()
    # B may read it, but not change it.
    |> evaluate("void folio.ui.openDetails(folio.reader.meta)")
    |> assert_has("#f-shelf")
    |> refute_has("#f-title")
    |> refute_has("#panel [data-act=remove]")
  end

  test "the one who added a book renames it for everyone, and takes it away", context do
    user = user()
    book = real_book(user, title: "Lamps")

    other =
      context
      |> second_browser()
      |> visit(~p"/")
      |> wait_until("folio.metas[0].title === 'Lamps'")

    conn = context.conn |> sign_in(user) |> visit(~p"/") |> wait_until("folio.metas.length === 1")

    conn
    |> evaluate("folio.ui.openDetails(folio.metas[0])")
    |> click("#panel [data-tab=book]")
    |> fill_in("#f-title", "Title", with: "The Lamp Keeper")

    eventually(fn -> assert Folio.Library.get_book!(book.id).title == "The Lamp Keeper" end)

    other
    |> evaluate("void window.dispatchEvent(new Event('focus'))")
    |> wait_until("folio.metas[0].title === 'The Lamp Keeper'")

    conn
    |> evaluate("folio.removeBook(folio.metas[0])")
    |> assert_has("#details-btn[disabled]")

    other
    |> evaluate("void window.dispatchEvent(new Event('focus'))")
    |> assert_has("#details-btn[disabled]")
  end

  test "the tools and bookmarks ask someone to sign in, and lead back to the book", %{conn: conn} do
    book = real_book(user())

    conn
    |> visit(~p"/")
    |> stop_drawing()
    |> open_book()
    |> evaluate("document.querySelector('#rb-pen').click()")
    |> assert_has("#toast.on", text: "Sign in to write in books")
    |> assert_has("#rb-pen[aria-pressed=false]")
    |> evaluate("document.querySelector('#rb-bookmark').click()")
    |> assert_has("#toast.on", text: "Sign in to keep bookmarks")
    |> press("#toast a", "Enter")
    |> click_link("Inês Duarte")
    |> assert_has("body[data-mode=reading]")
    |> wait_until("folio.reader.meta.id === '#{book.id}'")
    |> stop_drawing()
    |> let_it_play()
    |> draw(0.4)
    |> assert_strokes(1)
  end

  test "adding a book asks someone to sign in", %{conn: conn} do
    conn
    |> visit(~p"/")
    |> choose_file("#file-input", "lamps.pdf")
    |> assert_has("#toast.on", text: "Sign in to add books")
    |> refute_there("#uploads")
    |> assert_has("#toast a", text: "Sign in")
  end

  test "looking at the shelf fetches nobody's PDF", %{conn: conn} do
    real_book(user())

    conn
    |> visit(~p"/")
    # (the look for books to measure is over)
    |> wait_until("folio.shelf.entries.length === 1 && folio.toneBusy === false")
    |> evaluate(
      "performance.getEntriesByType('resource').filter((r) => /\\/books\\/.*pdf$/.test(r.name)).length",
      &assert(&1 == 0)
    )
  end

  test "what a book calls its pages, and colours that are none, are never HTML", %{conn: conn} do
    real_book(user())
    evil = "<img class=evil>"

    conn
    |> visit(~p"/")
    |> stop_drawing()
    |> wait_until("folio.metas.length === 1")
    |> evaluate("""
    void (() => {
      const [meta] = folio.metas;
      meta.nums = { v: 99, labels: Array(12).fill("#{evil}") };
      meta.spread = 2;
      meta.look.cloth = 'red">#{evil}';
      folio.ui.openDetails(meta);
    })()
    """)
    |> assert_has(".goon button", text: evil)
    |> refute_there(".evil")
    |> evaluate("void folio.ui.openIndex()")
    |> assert_has("#book-list li")
    |> refute_there(".evil")
    |> evaluate("void (folio.ui.closePanel(), folio.metas[0].look.cloth = '#7c1d25')")
    |> open_book()
    |> evaluate("""
    void (() => {
      const { reader, ui } = folio;
      reader.meta.nums = { v: 99, labels: Array(12).fill("#{evil}") };
      reader.outline = [{ title: "One", page: 1, depth: 0 }];
      ui.setFinger(reader.pageName(1));
      document.querySelector("#bar-name").click();
    })()
    """)
    |> assert_has("#rb-back", text: evil)
    |> assert_has("#panel .rows .n", text: evil)
    |> refute_there(".evil")
    |> evaluate("""
    void (() => {
      const { reader, ui } = folio;
      reader.outline = [{ title: '">#{evil}', page: 1, depth: 0 }];
      reader.meta.bookmarks = [1, 2];
      reader.meta.flagNames = { 2: '">#{evil}' };
      ui.openBook("notes");
    })()
    """)
    |> evaluate(
      "[...document.querySelectorAll('#panel [data-flag]')].map((f) => [f.placeholder, f.value])",
      &assert(&1 == [["\">#{evil}", ""], ["\">#{evil}", "\">#{evil}"]])
    )
    |> refute_there(".evil")
  end

  test "the wall and the lamp survive a reload, and no request says so", %{conn: conn} do
    real_book(user())

    requests =
      "performance.getEntriesByType('resource').filter((r) => /\\/(rpc|books)/.test(r.name)).length"

    conn
    |> visit(~p"/")
    |> wait_until("folio.metas.length === 1 && folio.shelf.entries.length === 1")
    |> click("#light-btn")
    |> evaluate("void (window.before = #{requests})")
    |> evaluate("document.querySelector('#lp-wall [data-value=dark]').click()")
    |> evaluate("document.querySelectorAll('#lp-lights [data-light]')[1].click()")
    |> assert_has("body[data-theme=dark]")
    |> evaluate("folio.lighting.room", &send(self(), {:lamp, &1}))
    |> evaluate("#{requests} - window.before", &assert(&1 == 0))

    assert_received {:lamp, lamp} when is_binary(lamp)

    conn
    |> visit(~p"/")
    |> assert_has("body[data-theme=dark]")
    |> wait_until("folio.lighting.room === '#{lamp}'")
  end
end
