defmodule FolioWeb.E2E.MenusTest do
  @moduledoc "The bar, its menus and the list of books, with the mouse and with the keyboard."
  use FolioWeb.E2ECase, async: true

  import Folio.Fixtures

  @focused "document.activeElement.id || document.activeElement.dataset.value"

  setup %{conn: conn} do
    user = user()
    %{user: user, conn: sign_in(conn, user)}
  end

  test "search finds a book by its author, and Enter goes to it", %{conn: conn, user: user} do
    real_book(user, title: "The Lamp Keeper", author: "Ada Lind")
    hugo = real_book(user, title: "Les Misérables", author: "Victor Hugo")

    conn
    |> open_shelf(2)
    |> press("body", "/")
    |> assert_focus("f-books")
    |> type("#f-books", "miserables hugo")
    |> assert_has("#book-list li", count: 1)
    |> assert_has("#book-list li", text: "Les Misérables")
    |> press("#f-books", "Enter")
    |> refute_there("#book-list")
    |> wait_until("folio.currentMeta().id === '#{hugo.id}'")
    |> let_it_play()
    |> assert_has("body[data-mode=reading]")
  end

  test "arrows choose a result without moving the shelf and Enter opens it", %{
    conn: conn,
    user: user
  } do
    real_book(user, title: "Lamp One")
    real_book(user, title: "Lamp Two")

    conn
    |> open_shelf(2)
    |> click("#now-btn")
    |> assert_focus("f-books")
    |> type("#f-books", "lamp")
    |> assert_has("li:first-child.active .open-result")
    |> evaluate("void (window.initial = folio.currentMeta().id)")
    |> press("#f-books", "ArrowDown")
    |> assert_has("li:last-child.active .open-result")
    |> evaluate("folio.currentMeta().id === window.initial", &assert(&1))
    |> press("#f-books", "ArrowUp")
    |> assert_has("li:first-child.active .open-result")
    |> press("#f-books", "ArrowDown")
    |> evaluate("void (window.chosen = document.querySelector('li.active [data-id]').dataset.id)")
    |> press("#f-books", "Enter")
    |> let_it_play()
    |> wait_until("folio.reader.isOpen && folio.reader.meta.id === window.chosen")
  end

  test "a title shows its cover and Open reads it", %{conn: conn, user: user} do
    real_book(user, title: "Lamp One")
    real_book(user, title: "Lamp Two")

    conn
    |> open_shelf(2)
    |> click("#now-btn")
    |> evaluate(
      "void (window.other = document.querySelector('.books li:not(.active) [data-id]').dataset.id)"
    )
    |> click(".books li:not(.active) [data-id]")
    |> let_it_play()
    |> wait_until("folio.currentMeta().id === window.other")
    |> assert_has("body[data-mode=shelf]")
    |> click("#now-btn")
    |> click(".open-result")
    |> assert_has("body[data-mode=reading]")
    |> wait_until("folio.reader.meta.id === window.other")
  end

  test "the order survives a reload, and a second tap turns it round", %{conn: conn, user: user} do
    for title <- ["Middle", "Zebra", "Alpha"], do: real_book(user, title: title)
    titles = "folio.sortedMetas().map((m) => m.title).join()"

    conn
    |> open_shelf(3)
    |> click("#sort-btn")
    |> click("#ap-order [role=radio]", "Title")
    |> assert_has("#ap-order [aria-checked=true]", text: "Title")
    |> wait_until("#{titles} === 'Alpha,Middle,Zebra'")
    |> click("#ap-order [role=radio]", "Title")
    |> wait_until("#{titles} === 'Zebra,Middle,Alpha'")
    |> open_shelf(3)
    |> wait_until("#{titles} === 'Zebra,Middle,Alpha'")
    |> click("#sort-btn")
    |> assert_has("#ap-order [aria-checked=true][aria-label^='Title, reversed']")
  end

  test "HTML in a title is text", %{conn: conn, user: user} do
    evil = "<img src=x onerror=alert(1) class=evil>"
    real_book(user, title: evil, author: evil)

    conn
    |> open_shelf(1)
    |> click("#now-btn")
    |> assert_has("#book-list b", text: evil)
    |> assert_has("#book-list small", text: evil)
    |> press("body", "Escape")
    |> open_book()
    |> assert_has("#bar-name", text: evil)
    |> refute_there(".evil")
  end

  test "the buttons are off until the books are counted", %{conn: conn, user: user} do
    real_book(user)

    conn
    |> before_each_page(cut_rpc(["list_books"], true))
    |> visit(~p"/")
    |> assert_has("#add-btn:not([disabled])")
    |> assert_has("#now-btn[disabled]")
    |> assert_has("#sort-btn[disabled]")
    # (nobody knows that the shelf is empty)
    |> refute_there("#empty")
    |> evaluate("void (window.cut = false)")
    |> evaluate("void window.dispatchEvent(new Event('focus'))")
    |> assert_has("#now-btn:not([disabled])")
  end

  test "a menu works with the keyboard, and gives the focus back", %{conn: conn, user: user} do
    real_book(user)

    conn
    |> open_shelf(1)
    |> press("#add-btn", "Enter")
    |> assert_has("#add-btn[aria-expanded=true]")
    |> assert_focus("add-files")
    |> press("#add-files", "ArrowDown")
    |> assert_focus("add-folder-btn")
    |> press("#add-folder-btn", "Escape")
    |> refute_there("#add-menu")
    |> assert_focus("add-btn")
    # Arrows choose in the menu, and don't move along the shelf.
    |> press("#sort-btn", "Enter")
    |> assert_has("#ap-group [aria-checked=true]")
    |> assert_focus("none")
    |> press("#ap-group [aria-checked=true]", "ArrowDown")
    |> assert_focus("author")
    |> assert_has("#ap-group [aria-checked=true][data-value=author]")
    |> press("#ap-group [aria-checked=true]", "Escape")
    |> assert_focus("sort-btn")
    # Enter did what the control does, and opened no book.
    |> assert_has("body[data-mode=shelf]")
  end

  test "after a click on a button, the keys are the shelf's again", %{conn: conn, user: user} do
    real_book(user)

    conn
    |> open_shelf(1)
    |> let_it_play()
    |> click("#now-btn")
    |> assert_has("#book-list")
    |> click("#book-list button[aria-label=Close]")
    |> refute_there("#book-list")
    # (the focus is on the button that it came from)
    |> assert_focus("now-btn")
    |> press("#now-btn", "Enter")
    |> assert_has("body[data-mode=reading]")
  end

  test "the upload dialog keeps its keys, and gives the focus back", %{conn: conn, user: user} do
    real_book(user)

    conn
    |> open_shelf(1)
    |> evaluate("document.querySelector('#settings-btn').focus()")
    |> choose_file("#file-input", own_text())
    |> assert_focus("uploads-title")
    |> press("#uploads-title", "Enter")
    |> press("#uploads-title", "/")
    |> refute_there("#book-list")
    |> assert_has("body[data-mode=shelf]")
    |> press("#uploads-title", "Escape")
    |> click("#uploads .btn", "Leave it out")
    |> refute_there("#uploads")
    |> assert_focus("settings-btn")
  end

  test "ticked books are deleted once you say so, and only your own can be ticked", context do
    %{conn: conn, user: user} = context
    real_book(user, title: "Mine")
    real_book(user(), title: "Theirs")

    conn
    |> open_shelf(2)
    |> click("#now-btn")
    |> click("#book-list button[aria-label='Tick several']")
    |> assert_has("#book-list li button[aria-disabled=true]", text: "Theirs")
    |> click("#book-list .filter button", "Select 1 book")
    |> assert_has("#book-list li.picked", count: 1)
    |> click("#book-list [data-act=delete]")
    |> click("#book-list .ask button", "Delete 1 book")
    |> let_it_play()
    |> wait_until("folio.metas.length === 1")

    assert [%{title: "Theirs"}] = Folio.Library.list_books!()
  end

  test "a tap on one of your shelves goes to it, and opens its panel", context do
    %{conn: conn, user: user} = context
    books = for _ <- 1..3, do: real_book(user)

    conn
    |> open_shelf(3)
    |> on_shelves(Enum.zip(books, ~w(One Two Three)))
    |> wait_until("folio.shelf.row.label === 'One'")
    |> click("#sort-btn")
    |> click("#ap-shelves button", "Three")
    |> wait_until("folio.shelf.row.label === 'Three'")
    |> assert_has("#panel-name", text: "Three")
    |> assert_has("#bar-name", text: "Three")
    |> refute_there("#arrange-pop")
  end

  test "Escape leaves a field first, and then closes what it is in", context do
    %{conn: conn, user: user} = context
    book = real_book(user)

    conn
    |> open_shelf(1)
    |> on_shelves([{book, "One"}])
    |> press("#sort-btn", "Enter")
    |> press("#ap-new-shelf", "Escape")
    |> assert_has("#arrange-pop")
    |> assert_focus("arrange-pop")
    |> press("#arrange-pop", "Escape")
    |> refute_there("#arrange-pop")
    |> assert_focus("sort-btn")
    |> press("body", "/")
    |> press("#f-books", "Escape")
    |> assert_focus("book-list")
    |> press("#book-list", "Escape")
    |> refute_there("#book-list")
  end

  test "Enter leaves a search that found nothing", %{conn: conn, user: user} do
    real_book(user)

    conn
    |> open_shelf(1)
    |> press("body", "/")
    |> type("#f-books", "nothing like it")
    |> assert_has("#book-list [role=status]", text: "No books match “nothing like it”")
    |> press("#f-books", "Enter")
    |> assert_focus("book-list")
    |> click("#book-list button", "Show all books")
    |> assert_focus("f-books")
    |> assert_has("#book-list li", count: 1)
    |> type("#f-books", "zzz")
    |> click("#book-list [aria-label='Clear search']")
    |> assert_focus("f-books")
    |> assert_has("#book-list li", count: 1)
  end

  test "selecting matches keeps the filter and clearing it keeps the selection", context do
    %{conn: conn, user: user} = context
    for title <- ["Harbour", "The harbour at dusk", "The tide"], do: real_book(user, title: title)

    conn
    |> open_shelf(3)
    |> press("body", "/")
    |> type("#f-books", "harbour")
    |> click("#book-list [aria-label='Tick several']")
    |> assert_has("#book-list .filter", text: "2 of 3 books")
    |> refute_there("#book-list .open-result")
    |> click("#book-list .filter button", "Select 2 books")
    |> assert_has("#panel-name", text: "2 selected")
    |> click("#book-list [data-act=delete]")
    |> assert_has("#book-list .ask button:focus", text: "Keep books")
    |> assert_has("#book-list .ask button", text: "Delete 2 books")
    |> click("#book-list .ask button", "Keep books")
    |> click("#book-list .filter button", "harbour")
    |> assert_has("#book-list li", count: 3)
    |> assert_has("#book-list li.picked", count: 2)
    |> click("#book-list .filter button", "Select 3 books")
    |> assert_has("#book-list li.picked", count: 3)
  end

  test "keys in an open menu don't reach the shelf behind it", %{conn: conn, user: user} do
    for title <- ["A", "B", "C"], do: real_book(user, title: title)

    conn
    |> open_shelf(3)
    |> evaluate("void (window.at = folio.shelf.pTarget)")
    |> press("#account-btn", "Enter")
    |> press("#account-menu button", "ArrowRight")
    |> press("#account-menu button", "d")
    |> press("#account-menu button", "/")
    |> assert_has("#account-menu")
    |> evaluate("[folio.shelf.pTarget === window.at, folio.ui.panelMode]", fn found ->
      assert found == [true, nil]
    end)
    |> press("#account-menu button", "Escape")
    |> press("#light-btn", "Enter")
    |> press("#light-pop button >> nth=0", "ArrowRight")
    |> evaluate("folio.shelf.pTarget === window.at", &assert(&1))
  end

  test "a shelf that reaches the top or the bottom keeps the focus", context do
    %{conn: conn, user: user} = context
    books = for _ <- 1..2, do: real_book(user)
    down = "#ap-shelves [aria-label='One: down']"

    conn
    |> open_shelf(2)
    |> on_shelves(Enum.zip(books, ~w(One Two)))
    |> press("#sort-btn", "Enter")
    |> press(down, "Enter")
    |> assert_has("#ap-shelves li:last-child", text: "One")
    |> assert_has("#{down}[aria-disabled=true]")
    |> wait_until("document.activeElement === document.querySelector(\"#{down}\")")
    |> press(down, "Enter")
    |> assert_has("#ap-shelves li:last-child", text: "One")
    |> press("#ap-shelves [aria-label='One: up']", "Enter")
    |> assert_has("#ap-shelves li:first-child", text: "One")
    |> wait_until("document.activeElement.ariaLabel === 'One: up'")
  end

  defp open_shelf(conn, count) do
    conn
    |> visit(~p"/")
    |> stop_drawing()
    |> wait_until("folio.shelf.entries.length === #{count}")
    |> assert_has("#now-btn:not([disabled])")
  end

  defp assert_focus(conn, id), do: wait_until(conn, "(#{@focused}) === '#{id}'")
end
