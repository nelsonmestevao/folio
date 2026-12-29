defmodule FolioWeb.E2E.SmoothTest do
  @moduledoc """
  What moves with each frame doesn't wait for React: drawing a stroke, turning a page and dragging
  a page about. `RENDERS=1` prints how often React wrote to the page in each.
  """
  use FolioWeb.E2ECase, async: true

  import Folio.Fixtures

  # React tells the developer tools of each commit. Nothing else listens here.
  @count_commits """
  window.commits = 0;
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    isDisabled: false,
    supportsFiber: true,
    renderers: new Map(),
    inject: () => 1,
    onCommitFiberRoot: () => window.commits++,
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    onScheduleFiberRoot() {},
    checkDCE() {},
  };
  """

  setup %{conn: conn} do
    user = user()
    real_book(user)

    conn =
      conn
      |> sign_in(user)
      |> before_each_page(@count_commits)
      |> visit(~p"/")
      |> stop_drawing()
      |> open_book()
      |> wait_for_notes()
      |> evaluate("void (folio.ui.restChrome = () => {}, folio.ui.setChrome(true))")

    %{conn: conn}
  end

  test "a stroke, a page that turns, and a page that is dragged", %{conn: conn} do
    conn
    |> evaluate("folio.reader.setTool('pen')")
    |> assert_has("#rb-pen[aria-pressed=true]")
    # 120 moves of the pen in one stroke.
    |> commits("a stroke of 120 moves", 4, """
      const stage = document.querySelector("#stage");
      const at = (type, x, y) => stage.dispatchEvent(new PointerEvent(type, {
        pointerId: 7, pointerType: "pen", isPrimary: true, bubbles: true, cancelable: true,
        button: type === "pointermove" ? -1 : 0, buttons: type === "pointerup" ? 0 : 1, pressure: 0.5, clientX: x, clientY: y,
      }));
      const { l, r, t, b } = (() => {
        const page = folio.reader.pageHere();
        const [x0, y0] = folio.reader.pagePx(page, 0.2, 0.3);
        const [x1, y1] = folio.reader.pagePx(page, 0.8, 0.7);
        return { l: Math.min(x0, x1), r: Math.max(x0, x1), t: Math.min(y0, y1), b: Math.max(y0, y1) };
      })();
      at("pointerdown", l, t);
      for (let i = 1; i <= 120; i++) {
        at("pointermove", l + ((r - l) * i) / 120, t + ((b - t) * i) / 120);
        if (i % 4 === 0) await frame();
      }
      at("pointerup", r, b);
    """)
    |> assert_strokes(1)
    |> evaluate("folio.reader.setTool(null)")
    |> commits("a page that turns, 60 frames", 6, """
      folio.reader.next();
      for (let i = 0; i < 60; i++) {
        folio.advance(1 / 30);
        await frame();
      }
    """)
    # Words are picked up, and the page moves under them.
    |> wait_until("folio.reader.text.words(folio.reader.pageHere())")
    |> evaluate("""
    void (() => {
      const { reader } = folio;
      reader.pick(reader.pageHere(), reader.text.words(reader.pageHere()), 0, 4);
      reader.offerPicked();
    })()
    """)
    |> assert_has("#picked")
    |> commits("picked words that move, 60 frames", 0, """
      const tools = document.querySelector("#picked");
      const places = new Set();
      const box = folio.reader.pickedBox();
      let by = 0;
      folio.reader.pickedBox = () => ({ l: box.l + 200 + by, r: box.r + 200 + by, t: box.t + 200, b: box.b + 200 });
      for (let i = 0; i < 60; i++) {
        by = i;
        folio.ui.placePicked();
        places.add(tools.style.left);
        await frame();
      }
      delete folio.reader.pickedBox;
      if (places.size < 50) throw new Error("they stayed behind: " + places.size);
    """)
    |> evaluate("void folio.reader.dropPicked()")
  end

  test "a slider renders its own panel only, once a move", %{conn: conn} do
    conn
    |> evaluate("void folio.ui.tools.hold('pen')")
    |> assert_has("#ink-pop input[type=range]")
    |> commits("a slider moved 60 times", 65, """
      const slider = document.querySelector("#ink-pop input[type=range]");
      const put = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      const [min, max] = [+slider.min, +slider.max];
      for (let i = 1; i <= 60; i++) {
        put.call(slider, min + ((max - min) * i) / 60);
        slider.dispatchEvent(new Event("input", { bubbles: true }));
        await frame();
      }
      slider.dispatchEvent(new Event("change", { bubbles: true }));
    """)
  end

  defp commits(conn, what, most, code) do
    evaluate(
      conn,
      """
      (async () => {
        const frame = () => new Promise(requestAnimationFrame);
        await frame();
        await frame();
        const before = window.commits;
        #{code}
        await frame();
        await frame();
        return [before, window.commits - before];
      })()
      """,
      fn [before, n] ->
        if System.get_env("RENDERS"), do: IO.puts("RENDERS #{what}: #{n}")
        assert before > 0, "nothing was counted"
        assert n <= most, "#{what}: React wrote #{n} times"
      end
    )
  end
end
