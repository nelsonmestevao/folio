defmodule FolioWeb.E2E.NotesTest do
  @moduledoc "Strokes and bookmarks: they reach the server, whatever happens on the way."
  use FolioWeb.E2ECase, async: true

  import Folio.Fixtures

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
