defmodule FolioWeb.E2ECase do
  @moduledoc """
  Case template for browser tests.

  They run against a real HTTP server (`server: true`, set from
  `config/runtime.exs` when `E2E` is set) driven by Playwright, so unlike
  `FolioWeb.ConnCase` they run the frontend for real.

  Run them with `mix test.e2e`; `mix test` skips them via the `:e2e` tag.

      defmodule FolioWeb.E2E.ShelfTest do
        use FolioWeb.E2ECase, async: true
      end

  `async: true` is safe when all database work is done in the request process:
  the `Phoenix.Ecto.SQL.Sandbox` plug in the endpoint gives that process the
  test's own connection. Use `async: false` when another process does it: a
  LiveView, an Oban job run inline, or a `Task`.
  """

  use ExUnit.CaseTemplate

  import PhoenixTest
  import PhoenixTest.Playwright, only: [click: 3, evaluate: 2, evaluate: 4, press: 3]

  using opts do
    quote do
      use PhoenixTest.Playwright.Case, unquote(opts)
      use FolioWeb, :verified_routes

      import FolioWeb.E2ECase

      @moduletag :e2e

      setup :fail_on_csp_violations
    end
  end

  @doc """
  Signs `user` in, without going through the fake Google. Call it before the
  first `visit`:

      conn |> sign_in(Folio.Fixtures.user()) |> visit(~p"/")
  """
  def sign_in(conn, user) do
    {:ok, token, _claims} = AshAuthentication.Jwt.token_for_user(user)

    PhoenixTest.Playwright.add_session_cookie(
      conn,
      [value: %{"user_token" => token}],
      FolioWeb.Endpoint.session_options()
    )
  end

  @doc """
  Opens a second browser, with cookies and storage of its own, in a test that
  got `context`. Signed out, like the first.
  """
  def second_browser(context) do
    config =
      context
      |> Map.take(PhoenixTest.Playwright.Config.setup_keys())
      |> PhoenixTest.Playwright.Config.validate!()

    conn = PhoenixTest.Playwright.Case.new_session(config, context)
    fail_on_csp_violations(%{conn: conn})
    conn
  end

  @doc """
  Adds a file from `test/support/fixtures`, or at a path, to the shelf. Or a list
  of them. Someone has to be signed in. The dialog closes by itself once all of
  them are added, and stays open when it has more to say.
  """
  def add_file(conn, names) do
    conn
    |> choose_file("#file-input", names)
    |> start_upload()
  end

  @doc "Presses the button of the upload dialog that sends the chosen files."
  def start_upload(conn), do: click(conn, "#uploads .main", "Add")

  @doc "Chooses files for one of the page's hidden inputs."
  def choose_file(conn, input, names) do
    paths =
      for name <- List.wrap(names), do: Path.expand(name, Path.join(__DIR__, "fixtures"))

    conn
    # The engine listens for the file once it has asked for its books.
    |> wait_until("window.folio?.metas && window.folio.renderer?.info.render.frame > 0")
    # The button opens the system's file window, which a test can't use.
    |> unwrap(fn %{frame_id: frame_id} ->
      {:ok, _} =
        PlaywrightEx.Frame.set_input_files(frame_id,
          selector: input,
          local_paths: paths,
          timeout: 10_000
        )
    end)
  end

  @doc """
  A text to add with `add_file/2`, like no other: the same file is on the shelf
  only once, so tests that add the same one wait for each other.
  """
  def own_text do
    n = System.unique_integer([:positive])
    path = Path.join(System.tmp_dir!(), "harbour-#{n}.txt")
    text = File.read!(Path.expand("fixtures/harbour.txt", __DIR__))
    File.write!(path, "#{text}\n\nThis is copy #{n}.\n")
    on_exit(fn -> File.rm(path) end)
    path
  end

  @doc """
  Waits until your marks and your bookmarks in the open book are read. Before that it takes no new ones.
  """
  def wait_for_notes(conn),
    do: wait_until(conn, "folio.reader.ink.ready && folio.reader.meta.bookmarks")

  @doc """
  Puts books on your own shelves, which only this browser knows: a list of
  `{book, name}`. You then stand at the first.
  """
  def on_shelves(conn, books) do
    list = for {book, name} <- books, do: %{id: name, name: name, book: book.id}

    evaluate(conn, """
    void (() => {
      const { shelves, metas } = folio;
      for (const { id, name, book } of #{Jason.encode!(list)}) {
        shelves.push({ id, name });
        Object.assign(metas.find((m) => m.id === book), { shelf: id, shelfName: name });
      }
      folio.setArrangement({ group: "shelves" });
      folio.goToShelf(shelves[0]);
    })()
    """)
  end

  @doc "Opens the book that stands in front."
  def open_book(conn) do
    conn
    |> assert_has("#details-btn:not([disabled])")
    # The button is on until the books are counted. Enter at an empty shelf does nothing.
    |> wait_until("window.folio?.shelf?.entries.length > 0")
    # While a book still turns, Enter only asks for it to open later.
    |> let_it_play()
    # (a menu gives the focus back to its button, and Enter would press that)
    |> evaluate("document.activeElement.matches('header *') && document.activeElement.blur()")
    |> press("body", "Enter")
    |> assert_has("body[data-mode=reading]")
    |> let_it_play()
  end

  @doc """
  From here on the canvas stays as it is. Without a graphics chip, drawing it
  takes most of the time that the page has for anything else.
  """
  def stop_drawing(conn) do
    conn
    |> wait_until("window.folio?.renderer?.info.render.frame > 0")
    |> evaluate("void (window.folio.draw = () => {})")
  end

  @doc """
  Steps the animations. Without a graphics chip a frame takes long to draw, and
  an animation moves a little each frame. This takes the steps without drawing them.
  """
  def let_it_play(conn), do: evaluate(conn, "window.folio.advance(5)")

  @doc """
  Cuts the browser off from the server (`true`), or connects it again. The page
  hears of it as it would from a real network.
  """
  def offline(conn, offline?) do
    unwrap(conn, fn %{context_id: context_id} ->
      answer =
        PlaywrightEx.Connection.send(
          PlaywrightEx.Supervisor.Connection,
          %{guid: context_id, method: :set_offline, params: %{offline: offline?}},
          5_000
        )

      refute Map.has_key?(answer, :error)
    end)
  end

  @doc """
  Takes up the pen, and draws a line across the right page of the open book.
  `at` is its height in the window, from 0 to 1. The pen is in hand once your
  notes have come.
  """
  def draw(conn, at) do
    conn
    |> take_pen()
    |> unwrap(fn %{page_id: page_id} ->
      alias PlaywrightEx.Page

      {:ok, _} = Page.mouse_move(page_id, x: 760, y: 720 * at, timeout: 10_000)
      {:ok, _} = Page.mouse_down(page_id, timeout: 10_000)
      {:ok, _} = Page.mouse_move(page_id, x: 800, y: 720 * at, timeout: 10_000)
      {:ok, _} = Page.mouse_move(page_id, x: 840, y: 720 * at, timeout: 10_000)
      {:ok, _} = Page.mouse_up(page_id, timeout: 10_000)
    end)
  end

  defp take_pen(conn) do
    conn
    |> wait_until("window.folio.reader.ink.ready")
    # Not a click: the tray fades while you read.
    |> evaluate("void (folio.reader.tool || document.querySelector('#rb-pen').click())")
    |> assert_has("#rb-pen[aria-pressed=true]")
    # Where the page lies is worked out with each picture, and there may be none
    # (`stop_drawing/1`).
    |> evaluate("void (folio.scene.updateMatrixWorld(true), folio.camera.updateMatrixWorld())")
  end

  @doc "Waits until this many strokes are in the open book, as the page shows it."
  def assert_strokes(conn, count), do: wait_until(conn, "folio.reader.ink.count() === #{count}")

  @doc "Waits until a JavaScript expression is true, for at most ten seconds."
  def wait_until(conn, expression) do
    # (Playwright's own way calls eval in the page, which the
    # Content-Security-Policy forbids.)
    evaluate(
      conn,
      """
      new Promise((resolve) => {
        const end = Date.now() + 10000;
        const look = () => {
          let yes = false;
          try { yes = !!(#{expression}); } catch {}
          if (yes || Date.now() > end) resolve(yes);
          else setTimeout(look, 30);
        };
        look();
      })
      """,
      [timeout: 12_000],
      &assert(&1, "never true in the page: #{expression}")
    )
  end

  @doc "Runs `check` until it passes, for at most ten seconds."
  def eventually(check, tries \\ 200) do
    check.()
  rescue
    error in [ExUnit.AssertionError, MatchError] ->
      if tries == 0, do: reraise(error, __STACKTRACE__)
      Process.sleep(50)
      eventually(check, tries - 1)
  end

  @doc "Nothing in the page matches. `refute_has/2` passes over what can't be seen, like a picture without a size."
  def refute_there(conn, selector) do
    PhoenixTest.Playwright.evaluate(
      conn,
      "document.querySelectorAll(#{Jason.encode!(selector)}).length",
      fn found ->
        assert found == 0, "#{selector} is in the page"
      end
    )
  end

  @doc """
  Runs `script` in each page that is opened from here on, before the page's own.
  """
  def before_each_page(conn, script) do
    unwrap(conn, fn %{context_id: context_id} ->
      {:ok, _} =
        PlaywrightEx.BrowserContext.add_init_script(context_id, source: script, timeout: 5_000)
    end)
  end

  @doc """
  From here on, the calls of the RPC actions `names` don't get through while
  `window.cut` is true. It is for `before_each_page/2`, and begins with `cut?`.
  """
  def cut_rpc(names, cut?) do
    """
    window.cut = #{cut?};
    const realFetch = window.fetch;
    window.fetch = (input, init) =>
      window.cut && #{Jason.encode!(names)}.includes(JSON.parse(init?.body || "{}").action)
        ? Promise.reject(new TypeError("cut off"))
        : realFetch(input, init);
    """
  end

  # Each page writes down what the Content-Security-Policy blocks. The list is
  # in sessionStorage, so it outlives the test moving from page to page.
  @record_violations """
  document.addEventListener("securitypolicyviolation", (event) => {
    try {
      const seen = JSON.parse(sessionStorage.getItem("folio:csp-violations") || "[]");
      seen.push(`${event.effectiveDirective} blocked ${event.blockedURI || "inline code"} on ${location.pathname}`);
      sessionStorage.setItem("folio:csp-violations", JSON.stringify(seen));
    } catch {}
  });
  """

  @read_violations """
  (() => {
    try {
      return JSON.parse(sessionStorage.getItem("folio:csp-violations") || "[]");
    } catch {
      return [];
    }
  })()
  """

  @doc """
  Fails the test when the Content-Security-Policy blocked anything on a page
  it opened. A blocked style or image may leave the page looking broken while
  every assertion still passes.
  """
  def fail_on_csp_violations(%{conn: conn}) do
    {:ok, _} =
      PlaywrightEx.BrowserContext.add_init_script(conn.context_id,
        source: @record_violations,
        timeout: 30_000
      )

    # Runs before the browser closes: on_exit callbacks run last-registered first.
    on_exit(fn -> assert csp_violations(conn) == [] end)
  end

  @doc "What the Content-Security-Policy has blocked so far."
  def csp_violations(conn) do
    {:ok, violations} =
      PlaywrightEx.Frame.evaluate(conn.frame_id, expression: @read_violations, timeout: 30_000)

    Enum.uniq(violations)
  end
end
