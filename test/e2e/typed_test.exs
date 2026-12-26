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
    |> let_it_play()
    |> wait_until("folio.reader.ink.typing.selection?.join() === '9,9'")
    |> wait_until("Math.abs(folio.camera.zoom - folio.reader.zoomTarget) < 0.001")
    |> evaluate("folio.reader.ink.typing.now.pts.slice(0, 2)", &send(self(), {:start, &1}))

    assert_received {:start, [u, v]}

    # Click between the first two letters of the note on the paper.
    conn
    |> tap(u + 0.01, v + 0.006)
    |> wait_until("folio.reader.ink.typing?.selection?.join() === '1,1'")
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

  test "a long line fills the blank margin until Shift+Enter", context do
    %{conn: conn, user: user, book: book} = context
    line = "one two three four five six seven eight nine ten eleven twelve thirteen"

    conn
    |> open()
    |> press("body", "t")
    |> tap(0.08, 0.05)
    |> type(@words, line)
    |> wait_until("""
    (() => {
      const {pts: [x,y,right,bottom], w} = folio.reader.ink.typing.now;
      return right - x > 0.65 && bottom - y < w;
    })()
    """)
    |> press(@words, "Shift+Enter")
    |> type(@words, "Next line")
    |> assert_clear("folio.reader.ink.typing.now")
    |> press(@words, "Escape")
    |> assert_strokes(1)

    assert [%{"t" => text, "pts" => [_, y, _, bottom], "w" => w}] = saved(user, book, 1)
    assert text == line <> "\nNext line"
    assert_in_delta bottom - y, 2 * 1.28 * w * book.aspect, 0.0001
  end

  test "a typewriter note keeps its ink, hand, size and formatting on the page", context do
    %{conn: conn, user: user, book: book} = context

    conn
    |> open()
    |> press("body", "t")
    |> tap(0.95, 0.4)
    |> type(@words, "See p. 12")
    |> evaluate("document.querySelector('#{@words}').setSelectionRange(0, 3)")
    |> press(@words, "Control+b")
    |> press(@words, "Control+i")
    |> press(@words, "Control+u")
    |> assert_formatted()
    |> click("#typed-note [aria-label=Letters]")
    |> click("#typed-note [aria-label=Italic]")
    |> wait_until("!folio.reader.ink.typing.now.italic")
    |> click("#typed-note [aria-label=Italic]")
    |> assert_formatted()
    |> click("#typed-note [data-value=hand]")
    |> click("#typed-note [aria-label='Larger letters']")
    |> click("#typed-note [data-value=green]")
    |> refute_there("#typed-note [data-act=resize]")
    |> press("#typed-note [data-act=move]", "ArrowDown")
    |> click("#typed-note [data-act=back]")
    |> click("#typed-note [data-act=done]")
    |> assert_strokes(1)

    assert [%{"pts" => [x, y, _, _], "w" => size}] = saved(user, book, 1)
    assert_in_delta size, 8 / 432, 0.00001

    conn
    |> open()
    |> press("body", "n")
    |> assert_formatted()
    |> assert_has("#typed-note[aria-label='Note in the margin']")
    |> click("#typed-note [data-act=done]")

    eventually(fn ->
      assert [
               %{
                 "t" => "See p. 12",
                 "w" => ^size,
                 "hand" => true,
                 "bold" => "111000000",
                 "italic" => "111000000",
                 "under" => "111000000",
                 "pts" => [^x, ^y, _, _],
                 "c" => [26, 104, 70]
               } = note
             ] = saved(user, book, 1)

      refute note["paper"]
      refute note["origin"]
    end)
  end

  test "the typewriter previews a caret on blank paper even when pointing at print", %{conn: conn} do
    conn = conn |> open() |> press("body", "t")
    {x, y} = spot(conn, 0.5, 0.5)
    {mx, my} = spot(conn, 0.95, 0.4)

    conn
    |> unwrap(fn %{page_id: page} ->
      {:ok, _} = PlaywrightEx.Page.mouse_move(page, x: x, y: y, timeout: 10_000)
    end)
    |> wait_until(
      "!!folio.reader.ink.over?.strokes?.length && folio.reader.ink.papers(1).length === 0"
    )
    |> assert_clear("folio.reader.ink.over.strokes[0]")
    |> unwrap(fn %{page_id: page} ->
      {:ok, _} = PlaywrightEx.Page.mouse_move(page, x: mx, y: my, timeout: 10_000)
    end)
    |> wait_until("folio.reader.aim?.u > 0.9 && folio.reader.ink.papers(1).length === 0")
    |> refute_there("#typed-note")
    |> assert_strokes(0)
  end

  test "a drag previews the final note as it crosses print and blank paper", context do
    %{conn: conn, user: user, book: book} = context

    conn =
      conn
      |> open()
      |> press("body", "t")
      |> tap(0.95, 0.4)
      |> type(@words, "See p. 12")
      |> press(@words, "Escape")
      |> let_it_play()
      |> wait_until("Math.abs(folio.camera.zoom - folio.reader.zoomTarget) < 0.001")

    assert [%{"pts" => [u, v, _, _]}] = saved(user, book, 1)
    {x, y} = spot(conn, u + 0.005, v + 0.005)
    {px, py} = spot(conn, 0.505, 0.505)
    {mx, my} = spot(conn, 0.95, 0.65)

    conn
    |> unwrap(fn %{page_id: page} ->
      alias PlaywrightEx.Page
      move = &({:ok, _} = Page.mouse_move(page, x: &1, y: &2, timeout: 10_000))
      move.(x, y)
      {:ok, _} = Page.mouse_down(page, timeout: 10_000)
      move.(px, py)
    end)
    |> wait_until("!!folio.reader.ink.typing?.preview")
    |> assert_clear("folio.reader.ink.typing.preview")
    |> evaluate("!folio.reader.ink.marks.get(1)[0].paper", &assert/1)
    |> unwrap(fn %{page_id: page} ->
      {:ok, _} = PlaywrightEx.Page.mouse_move(page, x: mx, y: my, timeout: 10_000)
    end)
    |> wait_until("!folio.reader.ink.typing.preview.paper")
    |> evaluate("folio.reader.ink.typing.preview.pts", &send(self(), {:preview, &1}))
    |> unwrap(fn %{page_id: page} ->
      {:ok, _} = PlaywrightEx.Page.mouse_up(page, timeout: 10_000)
    end)

    assert_received {:preview, pts}
    assert Enum.at(pts, 1) > v + 0.2

    eventually(fn ->
      assert [%{"pts" => ^pts, "t" => "See p. 12"} = note] = saved(user, book, 1)
      refute note["paper"]
    end)
  end

  test "book sounds are off until chosen, and the switch is remembered", %{conn: conn} do
    switch = "#panel [aria-label='Page turns, typing and post-its']"

    conn
    |> visit(~p"/")
    |> assert_has("#settings-btn")
    |> click("#settings-btn")
    |> assert_has(switch <> "[aria-checked=false]")
    |> click(switch)
    |> assert_has(switch <> "[aria-checked=true]")
    |> wait_until("folio.sounds.context?.state === 'running'")
    |> visit(~p"/")
    |> click("#settings-btn")
    |> assert_has(switch <> "[aria-checked=true]")
    |> evaluate("void folio.sounds.play('turn')")
    |> evaluate("void (window.audio = folio.sounds.context)")
    |> click(switch)
    |> assert_has(switch <> "[aria-checked=false]")
    |> wait_until("window.audio.state === 'closed'")
    |> evaluate("void folio.sounds.play('key')")
    |> evaluate("!folio.sounds.context", &assert/1)
  end

  test "a post-it is typed, dyed, moved, folded, opened and thrown away", context do
    %{conn: conn, user: user, book: book} = context

    conn
    |> open()
    |> wait_until("folio.reader.text.words(1)?.lines.length > 0")
    |> evaluate("""
    (() => {
      const r = folio.reader, t = r.text.words(1);
      const line = t.lines[Math.floor(t.lines.length / 2)];
      r.pick(1, t, line.a, Math.min(line.a + 6, line.b));
      r.offerPicked();
    })()
    """)
    |> click("#picked [data-act=post]")
    |> assert_has("#typed-note[aria-label='Post-it']")
    |> type(@words, "Who is this?")
    |> assert_has("#typed-note .line button", count: 6)
    |> click("#typed-note [aria-label=Colour]")
    |> click("#typed-note [aria-label=Post-it] [data-value=blue]")
    |> refute_there("#typed-note [data-act=back]")
    |> assert_underline()
    |> press("#typed-note [data-act=resize]", "ArrowRight")
    |> press("#typed-note [data-act=resize]", "ArrowDown")
    |> click("#typed-note [data-act=done]")
    |> refute_there("#typed-note")

    assert [
             %{
               "t" => "Who is this?",
               "paper" => [150, 208, 255],
               "pts" => [x, y, right, bottom] = before,
               "anchor" => [[0, left, top, end_x, end_y, false]] = anchor
             } = note
           ] = saved(user, book, 1)

    refute note["under"]
    assert right - x > 0.31
    assert bottom - y > 0.1

    conn
    |> open()
    |> assert_strokes(1)
    |> carry({x + 0.04, y + 0.04}, {0.39, 0.74})

    eventually(fn ->
      assert [%{"pts" => [u, v, _, _], "anchor" => ^anchor}] = saved(user, book, 1)
      assert_in_delta u, 0.35, 0.02
      assert_in_delta v, 0.7, 0.02
    end)

    conn
    |> press("body", "Control+z")
    |> wait_until("folio.reader.ink.marks.get(1)[0].pts[0] === #{hd(before)}")
    |> press("body", "Control+Shift+z")
    |> tap((left + end_x) / 2, (top + end_y) / 2)
    |> assert_has("#typed-note[aria-label='Post-it']")
    |> click("#typed-note [aria-label='Fold it away']")
    |> refute_there("#typed-note")

    eventually(fn -> assert [%{"fold" => true}] = saved(user, book, 1) end)

    conn
    |> assert_underline()
    |> evaluate(corner(), &send(self(), {:corner, &1}))

    assert_received {:corner, [u, v]}

    conn
    |> tap(u + 0.02, v + 0.01)
    |> wait_until("!folio.reader.ink.marks.get(1)[0].fold")
    |> refute_there("#typed-note")
    |> tap(u + 0.05, v + 0.05)
    |> click("#typed-note [aria-label='Delete this note']")
    |> assert_has("#typed-note h2", text: "The line stays.")
    |> click("#typed-note [data-act=delete]", "Delete note")
    |> assert_strokes(1)

    eventually(fn ->
      assert [%{"tool" => "under", "c" => [150, 208, 255], "anchor" => ^anchor}] =
               saved(user, book, 1)
    end)
  end

  test "with the pen in hand, a tap on a post-it opens it and a stroke writes on it", context do
    %{conn: conn, user: user, book: book} = context
    note = typed(%{"paper" => [255, 240, 130], "pts" => [0.4, 0.4, 0.7, 0.6]})
    {:ok, _} = Folio.Annotations.put_mark(book.id, 1, [note], "none", actor: user)

    conn
    |> open()
    |> assert_strokes(1)
    |> press("body", "p")
    |> assert_has("#rb-pen[aria-pressed=true]")
    |> tap(0.55, 0.5)
    |> assert_has("#typed-note[aria-label='Post-it']")
    |> press(@words, "Escape")
    |> refute_there("#typed-note")
    |> let_it_play()
    |> assert_strokes(1)
    |> carry({0.45, 0.5}, {0.65, 0.5})
    |> assert_strokes(2)
    |> refute_there("#typed-note")
    |> press("body", "Escape")
    |> assert_has("#rb-read[aria-pressed=true]")
  end

  test "the bin asks first, and Undo brings back the words just typed", context do
    %{conn: conn, user: user, book: book} = context
    focused = "document.activeElement.matches"

    conn =
      conn
      |> open()
      |> press("body", "t")
      |> tap(0.95, 0.4)
      |> type(@words, "See p. 12")
      |> press("#typed-note [aria-label='Delete this note']", "Enter")
      |> assert_has("#typed-note h2", text: "Delete this note?")
      |> assert_has("#note-words", text: "“See p. 12”")
      |> wait_until("#{focused}('#typed-note [data-act=keep]')")
      # Tab stays with the question.
      |> press("#typed-note [data-act=keep]", "Tab")
      |> wait_until("#{focused}('#typed-note [data-act=delete]')")
      |> press("#typed-note [data-act=delete]", "Tab")
      |> wait_until("#{focused}('#typed-note [data-act=keep]')")
      # Escape answers the question, and leaves the note open.
      |> press("#typed-note [data-act=keep]", "Escape")
      |> refute_there("#typed-note .ask")
      |> wait_until("#{focused}('#typed-note [aria-label=\"Delete this note\"]')")
      |> click("#typed-note [aria-label='Delete this note']")
      |> click("#typed-note [data-act=keep]", "Keep note")
      |> refute_there("#typed-note .ask")
      |> press(@words, "Escape")
      |> refute_there("#typed-note")
      |> assert_strokes(1)

    assert [%{"t" => "See p. 12"}] = saved(user, book, 1)

    conn
    |> press("body", "n")
    |> press(@words, "End")
    |> type(@words, " and 13")
    |> evaluate("document.querySelector('#{@words}').value", &send(self(), {:words, &1}))

    assert_received {:words, words}
    assert words =~ "and 13"

    conn
    |> click("#typed-note [aria-label='Delete this note']")
    |> click("#typed-note [data-act=delete]", "Delete note")
    |> refute_there("#typed-note")
    |> assert_strokes(0)
    |> assert_has("#toast.on", text: "Note deleted")

    eventually(fn -> assert [] = Folio.Annotations.list_marks!(book.id, actor: user) end)

    conn
    |> click("#toast button", "Undo")
    |> assert_strokes(1)
    |> refute_there("#toast button")

    eventually(fn -> assert [%{"t" => ^words}] = saved(user, book, 1) end)
  end

  test "the keyboard selects words for a Post-it and the mouse resizes it", %{conn: conn} do
    conn
    |> open()
    |> wait_until("folio.reader.text.words(1)?.lines.length > 0")
    |> press("body", "s")
    |> assert_has("#picked [data-act=post]")
    |> evaluate("void (window.firstWord = folio.reader.picked.b)")
    |> press("body", "Shift+ArrowRight")
    |> wait_until("folio.reader.picked.b > firstWord")
    |> press("body", "Enter")
    |> type(@words, "See here")
    |> let_it_play()
    |> wait_until("Math.abs(folio.camera.zoom - folio.reader.zoomTarget) < 0.001")
    |> unwrap(fn %{frame_id: frame} ->
      {:ok, _} =
        PlaywrightEx.Frame.hover(frame,
          selector: "#typed-note [data-act=resize]",
          timeout: 10_000
        )
    end)
    |> evaluate(
      """
      (() => {
        const {x,y,width,height} = document.querySelector('#typed-note [data-act=resize]').getBoundingClientRect();
        window.oldBox = folio.reader.ink.typing.now.pts;
        return [x+width/2,y+height/2];
      })()
      """,
      &send(self(), {:handle, &1})
    )

    assert_received {:handle, [x, y]}

    conn
    |> unwrap(fn %{page_id: page} ->
      alias PlaywrightEx.Page
      {:ok, _} = Page.mouse_down(page, timeout: 10_000)
      {:ok, _} = Page.mouse_move(page, x: x + 32, y: y + 32, timeout: 10_000)
      {:ok, _} = Page.mouse_up(page, timeout: 10_000)
    end)
    |> wait_until(
      "folio.reader.ink.typing.now.pts[2] > oldBox[2] && folio.reader.ink.typing.now.pts[3] > oldBox[3]"
    )
    |> click("#typed-note [data-act=done]")
    |> assert_strokes(1)
  end

  test "with the keys alone", %{conn: conn, user: user, book: book} do
    conn
    |> open()
    |> press("body", "t")
    |> evaluate("void (window.firstAim = folio.reader.aim)")
    |> press("body", "Tab")
    |> wait_until("folio.reader.aim.v !== firstAim.v || folio.reader.aim.u !== firstAim.u")
    |> press("body", "Shift+Tab")
    |> press("body", "ArrowDown")
    |> wait_until("folio.reader.aim.v > firstAim.v")
    |> press("body", "Enter")
    |> assert_has("#typed-note")
    |> press(@words, "Control+b")
    |> type(@words, "By key")
    |> press("#typed-note [aria-label=Letters]", "Enter")
    |> wait_until("document.activeElement.matches('#typed-note [data-act=back]')")
    |> assert_has("#typed-note [aria-label=Bold][aria-pressed=true]")
    |> press("#typed-note [data-act=move]", "ArrowDown")
    |> press("#typed-note [data-act=move]", "ArrowDown")
    # Escape goes back one step, and then puts the note away.
    |> press("#typed-note [data-act=move]", "Escape")
    |> wait_until("document.activeElement.matches('#typed-note [aria-label=Letters]')")
    |> press("#typed-note [aria-label=Letters]", "Escape")
    |> refute_there("#typed-note")
    |> assert_has("body[data-mode=reading]")

    assert [%{"t" => "By key", "bold" => true}] = saved(user, book, 1)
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

  defp assert_underline(conn) do
    evaluate(
      conn,
      """
      (() => {
        const ink = folio.reader.ink;
        ink.flush();
        const {ctx,canvas} = ink.layers.get(1);
        const {anchor:[[_,l,t,r,b]],paper} = ink.shown(1)[0];
        const pixel = (v) => ctx.getImageData((l+r)/2 * canvas.width, v * canvas.height, 1, 1).data;
        return pixel((t+b)/2)[3] === 0 && pixel(b - (b-t)*0.065).slice(0,3).join() === paper.join();
      })()
      """,
      &assert/1
    )
  end

  defp assert_clear(conn, source) do
    evaluate(
      conn,
      """
      (() => {
        const {paper,pts:[l,t,r,b]} = #{source};
        return !paper && !folio.reader.printOf(1).some(a => a.x0 < r && a.x1 > l && a.y0 < b && a.y1 > t);
      })()
      """,
      &assert/1
    )
  end

  defp assert_formatted(conn) do
    wait_until(conn, """
    ["bold", "italic", "under"].every(style => folio.reader.ink.typing?.now[style] === '111000000')
    """)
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
      # (a tap goes down and up at once: a press of half a second only lifts the page)
      steps = if {u, v} == {to_u, to_v}, do: [], else: 1..4
      for k <- steps, do: move.(x + (to_x - x) * k / 4, y + (to_y - y) * k / 4)
      {:ok, _} = Page.mouse_up(page_id, timeout: 10_000)
    end)
  end
end
