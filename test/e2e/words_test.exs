defmodule FolioWeb.E2E.WordsTest do
  @moduledoc "Words picked up from a page, and what can be done with them."
  use FolioWeb.E2ECase, async: true

  import Folio.Fixtures

  alias PlaywrightEx.Page

  setup %{conn: conn} do
    user = user()
    %{user: user, book: real_book(user), conn: sign_in(conn, user)}
  end

  test "H highlights the picked words, and takes up no tool", %{conn: conn} do
    conn
    |> open()
    |> press("body", "s")
    |> assert_has("#picked")
    |> press("body", "h")
    |> refute_there("#picked")
    |> assert_strokes(1)
    |> evaluate(
      "[folio.reader.tool, folio.reader.ink.marks.get(1)[0].tool]",
      &assert(&1 == [nil, "yellow"])
    )
    # Without words it is still the highlighter's key.
    |> press("body", "h")
    |> assert_has("#rb-yellow[aria-pressed=true]")
  end

  test "the tap that closes the pen's settings leaves no dot", %{conn: conn} do
    conn
    |> open()
    |> evaluate("void folio.ui.tools.hold('pen')")
    |> assert_has("#ink-pop")
    |> mouse({0.5, 0.5}, {0.5, 0.5})
    |> refute_there("#ink-pop")
    |> assert_strokes(0)
    |> assert_has("#rb-pen[aria-pressed=true]")
    |> mouse({0.5, 0.5}, {0.5, 0.5})
    |> assert_strokes(1)
  end

  # A spot on page 1, on the screen.
  defp spot(conn, {u, v}) do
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

  # With the mouse. From a spot to the same one it is a click.
  defp mouse(conn, from, to) do
    {x, y} = spot(conn, from)
    {to_x, to_y} = spot(conn, to)

    unwrap(conn, fn %{page_id: page} ->
      move = &({:ok, _} = Page.mouse_move(page, x: &1, y: &2, timeout: 10_000))
      move.(x, y)
      {:ok, _} = Page.mouse_down(page, timeout: 10_000)

      if from != to,
        do: for(k <- 1..4, do: move.(x + (to_x - x) * k / 4, y + (to_y - y) * k / 4))

      {:ok, _} = Page.mouse_up(page, timeout: 10_000)
    end)
  end

  defp open(conn) do
    conn
    |> visit(~p"/")
    |> stop_drawing()
    |> open_book()
    |> wait_for_notes()
    |> wait_until("folio.reader.text.words(1)?.lines.length > 0")
  end
end
