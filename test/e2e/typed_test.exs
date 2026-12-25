defmodule FolioWeb.E2E.TypedTest do
  @moduledoc "Notes typed in the margin and on post-its."
  use FolioWeb.E2ECase, async: true

  import Folio.Fixtures

  @words "#typed-note textarea"

  setup %{conn: conn} do
    user = user()
    %{user: user, book: real_book(user), conn: sign_in(conn, user)}
  end

  test "a note in the margin is on the page as you type, and after a reload", context do
    %{conn: conn, user: user, book: book} = context

    conn
    |> open()
    |> press("body", "t")
    |> assert_has("#rb-type[aria-pressed=true]")
    |> tap(0.95, 0.4)
    |> assert_has("#typed-note[aria-label='Note in the margin']")
    |> evaluate("document.activeElement.matches('#{@words}')", &assert/1)
    |> type(@words, "See p. 12")
    |> wait_until("folio.reader.ink.typing.now.t === 'See p. 12'")
    |> press(@words, "Escape")
    |> refute_there("#typed-note")
    |> assert_strokes(1)

    assert [%{"tool" => "type", "t" => "See p. 12"} = note] = saved(user, book, 1)
    refute note["paper"]

    conn
    |> open()
    |> assert_strokes(1)
    # Without the typewriter, a tap in the margin still turns the page.
    |> tap(0.95, 0.4)
    |> let_it_play()
    |> refute_there("#typed-note")
    |> assert_has("#rb-left", text: "2", exact: true)

    context
    |> second_browser()
    |> sign_in(user())
    |> open()
    |> assert_strokes(0)
  end

  test "a post-it is typed, dyed, moved, folded, opened and thrown away", context do
    %{conn: conn, user: user, book: book} = context

    conn
    |> open()
    |> press("body", "t")
    |> tap(0.5, 0.5)
    |> assert_has("#typed-note[aria-label='Post-it']")
    |> type(@words, "Who is this?")
    |> click("#typed-note [aria-label=Post-it] [data-value=blue]")
    |> click("#typed-note [data-act=done]")
    |> refute_there("#typed-note")

    assert [%{"t" => "Who is this?", "paper" => [_, _, _], "pts" => before}] =
             saved(user, book, 1)

    # Dragged to the left, over the print and into the margin.
    carry(conn, {0.5, 0.5}, {0.35, 0.7})

    eventually(fn ->
      assert [%{"pts" => after_it}] = saved(user, book, 1)
      assert_in_delta hd(after_it), hd(before) - 0.15, 0.02
      assert_in_delta Enum.at(after_it, 1), Enum.at(before, 1) + 0.2, 0.02
    end)

    conn
    |> press("body", "Control+z")
    |> wait_until("folio.reader.ink.marks.get(1)[0].pts[0] === #{hd(before)}")
    |> press("body", "Control+Shift+z")
    # The typewriter goes back: a tap opens the post-it all the same.
    |> press("body", "t")
    |> tap(0.35, 0.7)
    |> click("#typed-note [aria-label='Fold it away']")
    |> refute_there("#typed-note")

    eventually(fn -> assert [%{"fold" => true}] = saved(user, book, 1) end)

    conn
    |> evaluate(corner(), &send(self(), {:corner, &1}))

    assert_received {:corner, [u, v]}

    conn
    |> tap(u + 0.02, v + 0.01)
    |> wait_until("!folio.reader.ink.marks.get(1)[0].fold")
    |> refute_there("#typed-note")
    |> tap(u + 0.05, v + 0.05)
    |> click("#typed-note [aria-label='Delete this note']")
    |> assert_strokes(0)

    eventually(fn -> assert [] = Folio.Annotations.list_marks!(book.id, actor: user) end)
  end

  test "with the keys alone", %{conn: conn, user: user, book: book} do
    conn
    |> open()
    |> press("body", "t")
    |> press("body", "Enter")
    |> assert_has("#typed-note")
    |> type(@words, "By key")
    |> press("#typed-note [data-act=move]", "ArrowDown")
    |> press("#typed-note [data-act=move]", "ArrowDown")
    |> press("#typed-note [data-act=move]", "Escape")
    |> refute_there("#typed-note")
    |> assert_has("body[data-mode=reading]")

    assert [%{"t" => "By key"}] = saved(user, book, 1)
  end

  test "the list of notes shows its words, and opens it", %{conn: conn, user: user, book: book} do
    {:ok, _} =
      Folio.Annotations.put_mark(book.id, 5, [typed(%{"paper" => [255, 240, 130]})], "none",
        actor: user
      )

    conn
    |> open()
    |> assert_strokes(1)
    |> evaluate("void folio.ui.openBook('notes')")
    |> assert_has("#panel .typed.paper", text: "See p. 12")
    |> evaluate("document.querySelector('#panel .notes button').click()")
    |> let_it_play()
    |> assert_has("#typed-note")
    |> evaluate("document.querySelector('#{@words}').value", &assert(&1 == "See p. 12"))
    |> press(@words, "Escape")

    assert [%{"t" => "See p. 12"}] = saved(user, book, 5)
  end

  test "it is saved when the page is left before the note is put away", context do
    %{conn: conn, user: user, book: book} = context

    conn
    |> open()
    |> press("body", "t")
    |> tap(0.5, 0.5)
    |> type(@words, "Half a th")
    |> wait_until("folio.reader.ink.typing.now.t === 'Half a th'")
    |> open()
    |> assert_strokes(1)

    eventually(fn -> assert [%{"t" => "Half a th"}] = saved(user, book, 1) end)
  end

  defp open(conn) do
    conn |> visit(~p"/") |> stop_drawing() |> open_book() |> wait_for_notes()
  end

  # What is saved on a page.
  defp saved(user, book, page) do
    eventually(fn ->
      marks = Folio.Annotations.list_marks!(book.id, actor: user)
      assert %{strokes: strokes} = Enum.find(marks, &(&1.page == page))
      strokes |> Jason.encode!() |> Jason.decode!()
    end)
  end

  defp corner, do: "folio.reader.ink.marks.get(1)[0].pts.slice(0, 2)"

  # A spot on page 1, on the screen.
  defp spot(conn, u, v) do
    evaluate(
      conn,
      """
      (() => {
        folio.scene.updateMatrixWorld(true);
        folio.camera.updateMatrixWorld();
        return folio.reader.pagePx(1, #{u}, #{v});
      })()
      """,
      &send(self(), {:spot, &1})
    )

    assert_received {:spot, [x, y]}
    {x, y}
  end

  defp tap(conn, u, v), do: carry(conn, {u, v}, {u, v})

  defp carry(conn, {u, v}, {to_u, to_v}) do
    {x, y} = spot(conn, u, v)
    {to_x, to_y} = spot(conn, to_u, to_v)

    unwrap(conn, fn %{page_id: page_id} ->
      alias PlaywrightEx.Page

      move = &({:ok, _} = Page.mouse_move(page_id, x: &1, y: &2, timeout: 10_000))

      move.(x, y)
      {:ok, _} = Page.mouse_down(page_id, timeout: 10_000)
      for k <- 1..4, do: move.(x + (to_x - x) * k / 4, y + (to_y - y) * k / 4)
      {:ok, _} = Page.mouse_up(page_id, timeout: 10_000)
    end)
  end
end
