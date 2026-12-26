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

  test "a drag with the mouse picks words up at once, and turns nothing", %{conn: conn} do
    conn = open(conn)
    {from, to} = ends(conn)

    conn
    |> mouse(from, to)
    |> assert_has("#picked")
    |> evaluate(
      """
      (() => {
        const { picked: p, s, flights } = folio.reader;
        const line = p.t.lines[window.at];
        return [p.a === line.a, p.b >= line.b - 2, flights.length];
      })()
      """,
      &assert(&1 == [true, true, 0])
    )
    # A click beside them only lets go of them.
    |> mouse({0.95, 0.5}, {0.95, 0.5})
    |> refute_there("#picked")
    |> let_it_play()
    |> assert_has("#rb-left", text: "1", exact: true)
    # The next one turns the page.
    |> mouse({0.95, 0.5}, {0.95, 0.5})
    |> let_it_play()
    |> assert_has("#rb-left", text: "2", exact: true)
  end

  # Where the first and the last word of a full line in the middle of page 1 stand.
  defp ends(conn) do
    evaluate(
      conn,
      """
      (() => {
        const { lines } = folio.reader.text.words(1);
        const wide = Math.max(...lines.map((l) => l.x1 - l.x0));
        const full = lines.filter((l) => l.x1 - l.x0 > 0.9 * wide);
        const line = full[Math.floor(full.length / 2)];
        window.at = lines.indexOf(line);
        const v = (line.y0 + line.y1) / 2;
        return [line.x0 + 0.005, v, line.x1 - 0.005, v];
      })()
      """,
      &send(self(), {:ends, &1})
    )

    assert_received {:ends, [u, v, to_u, to_v]}
    {{u, v}, {to_u, to_v}}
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
    # (a mouse at rest on the outer edge lifts the page a little)
    conn =
      conn
      |> unwrap(&({:ok, _} = Page.mouse_move(&1.page_id, x: 4, y: 400, timeout: 10_000)))
      |> let_it_play()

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
