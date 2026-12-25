defmodule FolioWeb.E2E.NotesTest do
  @moduledoc "Strokes and bookmarks: they reach the server, whatever happens on the way."
  use FolioWeb.E2ECase, async: true

  import Folio.Fixtures

  # How much is drawn on each page of the open book's PDF.
  @operators """
  (async () => {
    while (!folio.reader.doc) await new Promise((done) => setTimeout(done, 30));
    const { doc } = folio.reader;
    const counts = [];
    for (let n = 1; n <= doc.numPages; n++)
      counts.push((await (await doc.getPage(n)).getOperatorList()).fnArray.length);
    return counts;
  })()
  """

  setup do
    user = user()
    %{user: user, book: real_book(user)}
  end

  test "strokes and bookmarks survive a reload, and nobody else sees them",
       %{conn: conn} = context do
    %{user: user, book: book} = context

    conn
    |> sign_in(user)
    |> visit(~p"/")
    |> stop_drawing()
    |> open_book()
    |> draw(0.4)
    |> evaluate("document.querySelector('#rb-bookmark').click()")
    |> assert_has("#rb-bookmark[aria-pressed=true]")

    assert_saved(user, book, 1)

    eventually(fn ->
      assert [%{page: _}] = Folio.Annotations.list_bookmarks!(book.id, actor: user)
    end)

    conn
    |> visit(~p"/")
    # The flag stands out of the book before it is opened.
    |> wait_until("folio.metas[0].bookmarks?.length === 1")
    |> stop_drawing()
    |> open_book()
    |> assert_strokes(1)
    |> assert_has("#rb-bookmark[aria-pressed=true]")

    context
    |> second_browser()
    |> sign_in(user())
    |> visit(~p"/")
    |> stop_drawing()
    |> open_book()
    |> wait_until("folio.reader.ink.ready")
    |> assert_strokes(0)
    |> assert_has("#rb-bookmark[aria-pressed=false]")
  end

  test "strokes drawn just before a reload survive", %{conn: conn, user: user, book: book} do
    conn
    |> sign_in(user)
    |> visit(~p"/")
    |> stop_drawing()
    |> open_book()
    |> draw(0.4)
    # (sooner than the pause after which a page is saved)
    |> visit(~p"/")
    |> stop_drawing()
    |> open_book()
    |> assert_strokes(1)

    assert_saved(user, book, 1)
  end

  test "strokes drawn offline arrive once the connection is back", context do
    %{conn: conn, user: user, book: book} = context

    conn
    |> sign_in(user)
    |> visit(~p"/")
    |> stop_drawing()
    |> open_book()
    |> draw(0.3)

    assert_saved(user, book, 1)

    conn
    |> offline(true)
    |> draw(0.4)
    |> draw(0.5)
    |> assert_strokes(3)
    |> offline(false)

    assert_saved(user, book, 3)
  end

  test "one person draws on the same page in two browsers, one of them offline", context do
    %{conn: conn, user: user, book: book} = context
    desk = conn |> sign_in(user) |> visit(~p"/") |> stop_drawing() |> open_book() |> draw(0.3)
    assert_saved(user, book, 1)

    tablet =
      context
      |> second_browser()
      |> sign_in(user)
      |> visit(~p"/")
      |> stop_drawing()
      |> open_book()

    tablet |> assert_strokes(1) |> offline(true) |> draw(0.4)
    draw(desk, 0.5)
    assert_saved(user, book, 2)

    offline(tablet, false)
    assert_saved(user, book, 3)
    # The page that is open there gets the other's stroke as well.
    assert_strokes(tablet, 3)
  end

  test "a page that is read again while it is open keeps the other browser's strokes", context do
    %{conn: conn, user: user, book: book} = context
    desk = conn |> sign_in(user) |> visit(~p"/") |> stop_drawing() |> open_book()
    wait_until(desk, "folio.reader.ink.ready")

    context
    |> second_browser()
    |> sign_in(user)
    |> visit(~p"/")
    |> stop_drawing()
    |> open_book()
    |> draw(0.3)

    assert_saved(user, book, 1)

    # An export asks for the marks anew.
    desk
    |> evaluate("void (folio.giveFile = async () => true)")
    |> evaluate("folio.exportBook(folio.reader.meta)")
    |> assert_strokes(1)
    |> draw(0.5)

    assert_saved(user, book, 2)
  end

  test "an ended session keeps the notes, and asks to sign in", context do
    %{conn: conn, user: user, book: book} = context

    conn
    |> sign_in(user)
    |> visit(~p"/")
    |> stop_drawing()
    |> open_book()
    |> draw(0.3)

    assert_saved(user, book, 1)

    conn
    |> clear_cookies()
    |> draw(0.4)
    |> assert_has("#toast.on", text: "Sign in again to save your notes")
    |> assert_has("#toast a[href='/auth/user/google?return_to=%2F%3Fbook%3D#{book.id}']")
    |> assert_strokes(2)
    # Reading goes on.
    |> press("body", "ArrowRight")
    |> let_it_play()
    |> assert_has("body[data-mode=reading]")

    assert_saved(user, book, 1)

    # Someone else signs in on this computer: the stroke is not theirs.
    other = user()

    conn
    |> sign_in(other)
    |> visit("/?book=#{book.id}")
    |> assert_has("body[data-mode=reading]")
    |> wait_until("folio.reader.ink.ready")
    |> assert_strokes(0)

    assert [] = Folio.Annotations.list_marks!(book.id, actor: other)

    conn
    |> clear_cookies()
    |> sign_in(user)
    |> visit("/?book=#{book.id}")
    |> assert_has("body[data-mode=reading]")
    |> assert_strokes(2)

    assert_saved(user, book, 2)
  end

  test "a session that ends before the notes of a book have loaded loses none of them", context do
    %{conn: conn, user: user, book: book} = context
    {:ok, _} = Folio.Annotations.put_mark(book.id, 1, [stroke()], "none", actor: user)

    {:ok, _} =
      Folio.Annotations.put_bookmark(%{book_id: book.id, page: 1, name: "Mine"}, actor: user)

    conn
    |> sign_in(user)
    |> visit(~p"/")
    |> wait_until("folio.metas[0].bookmarks?.length === 1")
    |> stop_drawing()
    |> clear_cookies()
    |> open_book()
    |> assert_has("#toast.on", text: "Sign in again to save your notes")
    |> evaluate("document.querySelector('#rb-pen').click()")
    |> assert_has("#toast.on", text: "Sign in to write in books")
    |> assert_has("#rb-pen[aria-pressed=false]")
    |> evaluate("document.querySelector('#rb-bookmark').click()")
    |> assert_has("#toast.on", text: "Sign in to keep bookmarks")

    conn
    |> sign_in(user)
    |> visit("/?book=#{book.id}")
    |> assert_has("body[data-mode=reading]")
    |> assert_strokes(1)

    assert_saved(user, book, 1)
    assert [%{name: "Mine"}] = Folio.Annotations.list_bookmarks!(book.id, actor: user)
  end

  test "while the server doesn't say who is signed in, the notes are not taken for none",
       context do
    %{conn: conn, user: user, book: book} = context
    {:ok, _} = Folio.Annotations.put_mark(book.id, 1, [stroke()], "none", actor: user)

    {:ok, _} =
      Folio.Annotations.put_bookmark(%{book_id: book.id, page: 1, name: "Mine"}, actor: user)

    conn
    |> before_each_page(cut_rpc(["current_user"], true))
    |> sign_in(user)
    |> visit(~p"/")
    |> stop_drawing()
    |> open_book()
    |> assert_has("#toast.on", text: "Your notes could not be loaded yet")
    |> evaluate("document.querySelector('#rb-bookmark').click()")
    |> assert_has("#toast.on", text: "Your notes are still on their way")
    |> evaluate("void (window.cut = false)")
    |> assert_strokes(1)
    |> assert_has("#rb-bookmark[aria-pressed=true]")

    assert [%{name: "Mine"}] = Folio.Annotations.list_bookmarks!(book.id, actor: user)
  end

  test "what waits, and what the server won't take, is in the account menu", context do
    %{conn: conn, user: user, book: book} = context

    conn
    |> before_each_page(cut_rpc(["put_mark"], false))
    |> sign_in(user)
    |> visit(~p"/")
    |> stop_drawing()
    |> open_book()
    |> evaluate("void (window.cut = true)")
    |> draw(0.4)
    |> assert_has("#account-btn .stuck")
    |> evaluate("document.querySelector('#account-btn').click()")
    |> assert_has("#notes-status", text: "1 change to your notes waits in this browser")
    |> evaluate("void (window.cut = false)")
    |> click_button("Try now")
    |> wait_until("!document.querySelector('#notes-status, #account-btn .stuck')")

    assert_saved(user, book, 1)

    # Someone takes the book away, and the page does not know it yet.
    Folio.Library.delete_book!(book, actor: user)

    conn
    |> evaluate("void folio.ui.closePopovers()")
    |> draw(0.5)
    |> assert_has("#account-btn .stuck")
    |> evaluate("document.querySelector('#account-btn').click()")
    |> assert_has("#notes-status li", text: "Your marks on page")
    |> click_button("Delete these marks")
    |> click_button("Delete for good")
    |> wait_until("!document.querySelector('#notes-status')")
  end

  test "after a reload with an ended session, the way to sign in says that notes wait", context do
    %{conn: conn, user: user, book: book} = context

    conn
    |> sign_in(user)
    |> visit(~p"/")
    |> stop_drawing()
    |> open_book()
    |> wait_for_notes()
    |> clear_cookies()
    |> draw(0.4)
    |> evaluate("document.querySelector('#rb-bookmark').click()")
    |> assert_has("#account-btn .stuck")
    |> visit(~p"/")
    |> assert_has("#account a", text: "2 changes not saved")
    # A number, and nothing of whose they are or in which book.
    |> evaluate("document.querySelector('#account').outerHTML", fn html ->
      refute html =~ user.name
      refute html =~ to_string(user.email)
      refute html =~ book.title
    end)

    # Someone else signs in here: nothing of it goes out, and they hear of none.
    other = user()

    conn
    |> sign_in(other)
    |> visit(~p"/")
    |> stop_drawing()
    |> open_book()
    |> wait_for_notes()
    |> evaluate("document.querySelector('#rb-bookmark').click()")
    |> refute_there("#account-btn .stuck")

    eventually(fn ->
      assert [_] = Folio.Annotations.list_bookmarks!(book.id, actor: other)
    end)

    assert [] = Folio.Annotations.list_marks!(book.id, actor: other)
    assert [] = Folio.Annotations.list_marks!(book.id, actor: user)
    assert [] = Folio.Annotations.list_bookmarks!(book.id, actor: user)

    conn
    # (until the page has heard that the server has theirs, that one waits too)
    |> evaluate("document.querySelector('#account-btn').click()")
    |> assert_has("#account-menu", text: other.name)
    |> wait_until("!document.querySelector('#notes-status')")
    |> clear_cookies()
    |> visit(~p"/")
    |> assert_has("#account a", text: "2 changes not saved")
    |> sign_in(user)
    |> visit(~p"/")
    |> assert_has("#account-btn")

    assert_saved(user, book, 1)
    eventually(fn -> assert [_] = Folio.Annotations.list_bookmarks!(book.id, actor: user) end)

    conn
    |> clear_cookies()
    |> visit(~p"/")
    |> assert_has("#account a[aria-label='Sign in with Google']")
    |> refute_has("#account a", text: "not saved")
  end

  test "“Export with notes” gives a PDF that opens and holds the notes", context do
    %{conn: conn, user: user, book: book} = context

    note =
      typed(%{
        "hand" => true,
        "bold" => "111000000",
        "italic" => true,
        "under" => "111000000",
        "paper" => [255, 240, 130],
        "anchor" => [[0, 0.1, 0.2, 0.3, 0.22, false], [1, 0.1, 0.1, 0.2, 0.12, false]],
        "c" => [26, 104, 70]
      })

    {:ok, _} = Folio.Annotations.put_mark(book.id, 2, [note], "none", actor: user)

    conn
    |> sign_in(user)
    |> visit(~p"/")
    |> stop_drawing()
    |> open_book()
    |> draw(0.4)

    assert_saved(user, book, 2)

    conn
    |> evaluate("void (folio.giveFile = async (file) => { window.kept = file; return true; })")
    |> evaluate("void folio.ui.openDetails(folio.reader.meta)")
    |> evaluate("document.querySelector('#panel [data-act=export]').click()")
    |> wait_until("window.kept?.size > 0")
    |> evaluate("window.kept.type", &assert(&1 == "application/pdf"))
    |> evaluate(@operators, &send(self(), {:before, &1}))
    # Folio opens the new file as any other book.
    |> evaluate("void (folio.ui.closePanel(), folio.addFiles([window.kept]))")
    |> start_upload()
    |> assert_has("#toast.on", text: "1 added")

    assert_received {:before, before}
    assert [copy] = Enum.reject(Folio.Library.list_books!(), &(&1.id == book.id))
    assert copy.pages == book.pages

    conn
    |> visit("/?book=#{copy.id}")
    # (the shelf turns to it first, which takes long to draw)
    |> stop_drawing()
    |> wait_until("folio.shelf.entries.length === 2")
    |> let_it_play()
    |> assert_has("body[data-mode=reading]")
    |> evaluate(@operators, fn now ->
      # The pen, the Post-it and the rest of its underline occupy three pages.
      assert length(now) == book.pages
      assert hd(now) > hd(before)
      assert Enum.at(now, 1) > Enum.at(before, 1)
      assert Enum.at(now, 2) > Enum.at(before, 2)
      assert Enum.drop(now, 3) == Enum.drop(before, 3)
    end)
  end

  test "a stroke that is still being drawn when the page closes is kept", context do
    %{conn: conn, user: user, book: book} = context

    conn
    |> sign_in(user)
    |> visit(~p"/")
    |> stop_drawing()
    |> open_book()
    |> draw(0.3)

    assert_saved(user, book, 1)

    conn
    |> evaluate("""
    void (() => {
      const { ink } = folio.reader;
      ink.begin(1, "pen", 0.2, 0.6);
      ink.extend(0.5, 0.6);
    })()
    """)
    |> visit(~p"/")

    assert_saved(user, book, 2)
  end

  defp assert_saved(user, book, count) do
    eventually(fn ->
      marks = Folio.Annotations.list_marks!(book.id, actor: user)
      assert count == marks |> Enum.map(&length(Jason.decode!(&1.strokes.json))) |> Enum.sum()
    end)
  end
end
