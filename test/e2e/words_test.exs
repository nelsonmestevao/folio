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

  describe "with Select in hand" do
    test "a tap on the first and the last word picks up all between them", %{conn: conn} do
      conn = conn |> open() |> click("#rb-select") |> assert_has("#rb-select[aria-pressed=true]")
      {from, to} = ends(conn)

      conn
      |> mouse(from, from)
      |> assert_has("#picked", text: "Tap the last word")
      |> mouse(to, to)
      |> assert_has("#picked", text: "Highlight")
      |> assert_whole_line()
      # A tap beside them lets go of them, and picks up nothing else.
      |> mouse({0.95, 0.5}, {0.95, 0.5})
      |> refute_there("#picked")
      # The same word twice is one word.
      |> mouse(from, from)
      |> mouse(from, from)
      |> assert_has("#picked", text: "Highlight")
      |> evaluate("/\\s/.test(folio.reader.pickedText())", &refute/1)
      |> click("#picked [data-mark=yellow]")
      |> assert_strokes(1)
      |> assert_has("#rb-select[aria-pressed=true]")
      |> click("#rb-read")
      |> assert_has("#rb-read[aria-pressed=true]")
      |> assert_has("#rb-select[aria-pressed=false]")
    end

    test "a finger drags over words, and turns no page", %{conn: conn} do
      conn = conn |> open() |> click("#rb-select")
      {from, to} = ends(conn)

      conn
      |> finger(from, to, let_go: false)
      |> assert_has("#covered")
      |> finger_up()
      |> refute_there("#covered")
      |> assert_has("#picked", text: "Add Post-it")
      |> assert_whole_line()
      # From blank paper too, where it would turn the page without a tool.
      |> finger({0.97, 0.5}, {0.3, 0.02})
      |> let_it_play()
      |> refute_there("#picked")
      |> evaluate("folio.reader.s", &assert(&1 == 0))
    end

    test "words can be copied by someone signed out", %{conn: conn} do
      conn =
        conn
        |> clear_cookies()
        |> visit(~p"/")
        |> stop_drawing()
        |> open_book()
        |> wait_until("folio.reader.text.words(1)?.lines.length > 0")
        |> click("#rb-select")
        |> assert_has("#rb-select[aria-pressed=true]")

      {from, to} = ends(conn)

      conn
      |> mouse(from, to)
      |> assert_has("#picked [data-act=copy]")
      |> assert_whole_line()
    end
  end

  test "a finger holds the first word, and taps the last", %{conn: conn} do
    conn = open(conn)
    {from, to} = ends(conn)

    conn
    |> finger(from, from, let_go: false)
    |> assert_has("#covered")
    |> finger_up()
    |> assert_has("#picked", text: "Highlight")
    |> finger(to, to)
    |> assert_has("#picked")
    |> assert_whole_line()
    # The next tap only lets go of them.
    |> finger({0.95, 0.5}, {0.95, 0.5})
    |> refute_there("#picked")
    |> assert_has("#rb-left", text: "1", exact: true)
  end

  test "a second tap on a tool opens its settings", %{conn: conn} do
    conn
    |> open()
    |> click("#rb-pen")
    |> assert_has("#rb-pen[aria-pressed=true]")
    |> refute_there("#ink-pop")
    |> click("#rb-pen")
    |> assert_has("#ink-pop")
    |> click("#rb-pen")
    |> refute_there("#ink-pop")
    |> assert_has("#rb-pen[aria-pressed=true]")
  end

  test "a line under words stands alone until it gets a Post-it", context do
    %{conn: conn, user: user, book: book} = context
    conn = conn |> open() |> press("body", "u") |> assert_has("#rb-under[aria-pressed=true]")
    {next, _} = ends(conn, 2)
    {from, to} = ends(conn)

    conn
    # Beside the words it does nothing.
    |> mouse({0.95, 0.5}, {0.95, 0.6})
    |> assert_strokes(0)
    |> mouse(from, to)
    |> assert_strokes(1)
    |> assert_has("#line-bar", text: "Add Post-it")
    # The bar waits, and the next line goes on at once.
    |> mouse(next, next)
    |> assert_strokes(2)
    |> click("#line-bar [data-act=remove]")
    |> assert_strokes(1)
    |> click("#toast button", "Undo")
    |> assert_strokes(2)
    |> press("body", "Control+z")
    |> assert_strokes(1)
    # Without a tool, a tap on the line opens its bar, and one beside it only closes that.
    |> press("body", "Escape")
    |> assert_has("#rb-read[aria-pressed=true]")
    |> mouse(from, from)
    |> assert_has("#line-bar")
    |> mouse({0.95, 0.5}, {0.95, 0.5})
    |> refute_there("#line-bar")
    |> let_it_play()
    |> assert_has("#rb-left", text: "1", exact: true)
    |> mouse(from, from)
    |> click("#line-bar [data-turn=dyes]")
    |> click("#line-bar [data-value=green]")
    |> assert_has("#line-bar", text: "Add Post-it")

    eventually(fn ->
      assert [%{"tool" => "under", "c" => [176, 238, 142]}] = saved(user, book)
    end)

    conn
    |> click("#line-bar [data-act=post]")
    |> type("#typed-note textarea", "Why?")
    |> press("#typed-note textarea", "Escape")
    |> refute_there("#typed-note")
    |> assert_strokes(1)

    eventually(fn ->
      assert [%{"t" => "Why?", "paper" => [176, 238, 142], "anchor" => [_]}] = saved(user, book)
    end)

    conn
    |> evaluate("void folio.ui.openBook('notes')")
    |> assert_has("#panel .typed.paper", text: "Why?")
  end

  test "U underlines the picked words, and the notes list shows them", context do
    %{conn: conn, user: user, book: book} = context
    conn = open(conn)
    {from, to} = ends(conn)

    conn
    |> mouse(from, to)
    |> assert_has("#picked [data-mark=under]")
    |> press("body", "u")
    |> refute_there("#picked")
    |> assert_has("#line-bar")
    |> assert_strokes(1)
    |> evaluate("void folio.ui.openBook('notes')")
    |> refute_there("#line-bar")
    |> assert_has("#panel .lined mark", text: "keeper counted the lamps")

    eventually(fn -> assert [%{"tool" => "under"}] = saved(user, book) end)
  end

  test "a screen reader finds the words of the open pages", %{conn: conn} do
    conn
    |> open()
    |> assert_has("canvas[aria-label='The open book: The Lamps']")
    |> assert_has("#page-text [role=status]", text: "Page 1", exact: true)
    |> assert_has("#page-text article[aria-label='Page 1'] p", text: "The Lamp Keeper")
    |> press("body", "ArrowRight")
    |> assert_has("#page-text [role=status]", text: "Pages 2 and 3", exact: true)
    |> assert_has("#page-text article[aria-label='Page 3'] p")
    |> press("body", "Escape")
    |> refute_there("#page-text")
    |> assert_has("canvas[aria-label=Bookshelf]")
  end

  describe "on a phone" do
    @describetag browser_context_opts: [
                   viewport: %{width: 390, height: 844},
                   has_touch: true,
                   is_mobile: true
                 ]

    test "the tool used last has a place in the tray, and the bar has More", %{conn: conn} do
      conn =
        conn
        |> open()
        |> evaluate("void (folio.ui.restChrome = () => {})")
        |> click("#rb-tools")
        |> click("#tools-menu button", "Eraser")
        |> assert_has("#rb-eraser[aria-pressed=true]")
        |> refute_there("#tools-menu")
        |> refute_there("#rb-pen")
        |> click("#rb-select")

      {from, to} = ends(conn)

      conn
      |> finger(from, to)
      |> assert_has("#picked", text: "Highlight")
      |> evaluate(
        "document.querySelector('#picked').getBoundingClientRect().top > innerHeight / 2",
        &assert/1
      )
      |> click("#picked [data-turn=more]")
      |> assert_has("#picked", text: "Copy")
      |> click("#picked [data-turn=back]")
      |> click("#picked [data-act=post]")
      |> assert_has("#typed-note")
    end
  end

  describe "on the smallest phone" do
    @describetag browser_context_opts: [
                   viewport: %{width: 320, height: 568},
                   has_touch: true,
                   is_mobile: true
                 ]

    test "all of the bar is in view", %{conn: conn} do
      conn = conn |> open() |> click("#rb-select")
      {from, to} = ends(conn)

      conn
      |> finger(from, to)
      |> assert_has("#picked [data-turn=more]")
      |> wait_until("""
      [...document.querySelectorAll("#picked button")]
        .map((b) => b.getBoundingClientRect())
        .every((r) => r.left >= 0 && r.right <= innerWidth && r.width >= 44 && r.height >= 44)
      """)
    end
  end

  defp saved(user, book) do
    assert [%{strokes: strokes}] = Folio.Annotations.list_marks!(book.id, actor: user)
    strokes |> Jason.encode!() |> Jason.decode!()
  end

  defp assert_whole_line(conn) do
    evaluate(
      conn,
      """
      (() => {
        const { picked: p } = folio.reader;
        const line = p.t.lines[window.at];
        return p.a === line.a && p.b >= line.b - 2;
      })()
      """,
      &assert/1
    )
  end

  # Down at one spot of page 1 and on to another. From a spot to the same one it is a tap, or
  # it holds still there.
  defp finger(conn, from, to, opts \\ []) do
    {x, y} = spot(conn, from)
    {to_x, to_y} = spot(conn, to)

    conn =
      evaluate(conn, """
      (() => {
        const stage = document.querySelector("#stage");
        window.finger = (type, x, y) => stage.dispatchEvent(new PointerEvent(type, {
          bubbles: true, cancelable: true, pointerId: 9, pointerType: "touch", isPrimary: true,
          button: type === "pointermove" ? -1 : 0, buttons: type === "pointerup" ? 0 : 1,
          clientX: x, clientY: y,
        }));
        const [x, y, toX, toY] = [#{x}, #{y}, #{to_x}, #{to_y}];
        finger("pointerdown", x, y);
        if (x !== toX || y !== toY)
          for (let k = 1; k <= 6; k++)
            finger("pointermove", x + ((toX - x) * k) / 6, y + ((toY - y) * k) / 6);
        window.lift = () => finger("pointerup", toX, toY);
      })()
      """)

    if Keyword.get(opts, :let_go, true), do: finger_up(conn), else: conn
  end

  defp finger_up(conn), do: evaluate(conn, "void window.lift()")

  # Where the first and the last word of a full line stand: in the middle of page 1, or so many below.
  defp ends(conn, below \\ 0) do
    evaluate(
      conn,
      """
      (() => {
        const { lines } = folio.reader.text.words(1);
        const wide = Math.max(...lines.map((l) => l.x1 - l.x0));
        const full = lines.filter((l) => l.x1 - l.x0 > 0.9 * wide);
        const line = full[Math.floor(full.length / 2) + #{below}];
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

      steps = if from == to, do: [], else: 1..4
      for k <- steps, do: move.(x + (to_x - x) * k / 4, y + (to_y - y) * k / 4)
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
