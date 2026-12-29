defmodule FolioWeb.E2E.DictionaryTest do
  @moduledoc "Words looked up in a dictionary that lies beside the book, or alone."
  # Not async: the files of the dictionary are shared, and jobs run in the test's own process.
  use FolioWeb.E2ECase, async: false
  use Oban.Testing, repo: Folio.Repo

  import Folio.Fixtures

  alias Folio.Dictionaries.Fetch
  alias PlaywrightEx.Page

  @id "w-aig"
  @line "Di bakra put bush pan im haan wen di faiya bun, an di pikni nyam."

  setup %{conn: conn} do
    on_exit(fn ->
      File.rm_rf!(Path.join([Folio.Storage.Service.root(), "dictionaries", @id]))
    end)

    user = user()
    book(user, %{pdf: book_in_creole(), pages: 4, aspect: 360 / 540, cut: 1})
    %{user: user, conn: conn}
  end

  describe "with the dictionary on the server" do
    setup %{user: user} do
      Folio.Dictionaries.add_dictionary!(@id, actor: user)
      :ok = perform_job(Fetch, %{id: @id})
    end

    test "a word is looked up beside the book, by someone signed out", %{conn: conn} do
      conn
      |> open()
      |> pick("bakra")
      |> assert_has("#picked [data-act=look-up]", text: "Look up")
      |> click("#picked [data-act=look-up]")
      |> assert_open_at("bakra")
      |> refute_there("#picked")
      |> assert_has("#dictionary-bar")
      # The book made room, and still lies at the same page.
      |> evaluate("[folio.reader.aside.k, folio.reader.s]", &assert(&1 == [1, 0]))
      # The next word of the book opens at once.
      |> pick("haan")
      |> evaluate("void folio.reader.offerPicked()")
      |> assert_open_at("haan")
      |> click("#dictionary-bar [data-act=back]")
      |> assert_open_at("bakra")
      # A word in the dictionary itself.
      |> evaluate("void folio.lexicon.follow('pikni')")
      |> assert_open_at("pikni")
      # A tap on the book puts it away, and turns no page.
      |> click_book()
      |> let_it_play()
      |> refute_there("#dictionary-bar")
      |> evaluate(
        "[folio.lexicon.on, folio.reader.aside, folio.reader.isOpen, folio.reader.s]",
        &assert(&1 == [false, nil, true, 0])
      )
    end

    test "the window can change, and the book can close, while it is open", %{conn: conn} do
      conn
      |> open()
      |> pick("bakra")
      |> press("body", "d")
      |> assert_open_at("bakra")
      |> resize(500, 900)
      |> let_it_play()
      |> evaluate(
        """
        (() => {
          const { part } = folio.lexicon.desk;
          return [part.w, part.h < 460, folio.lexicon.on];
        })()
        """,
        &assert(&1 == [500, true, true])
      )
      |> evaluate("void (folio.lexicon.drop(), folio.reader.close())")
      |> let_it_play()
      |> assert_has("body[data-mode=shelf]")
      |> evaluate(
        "[folio.lexicon.on, !!folio.camera.view?.enabled]",
        &assert(&1 == [false, false])
      )
    end

    test "a word is typed, and all of the dictionary searched", %{conn: conn} do
      conn
      |> visit(~p"/")
      |> assert_has("#dict-btn:not([disabled])")
      |> stop_drawing()
      |> click("#dict-btn")
      |> assert_has("[data-dictionary=w-aig]", text: "536 words")
      |> type("#f-dictionary", "bak")
      |> assert_has(".entries", text: "bakra")
      |> click(".entries button", "bakra")
      |> assert_open_at("bakra")
      |> refute_there(".panel")
      |> assert_has("#bar-name", text: "Antigua and Barbuda Creole English–English")
      |> refute_there("#tray")
      # (the bar has faded)
      |> press("body", "/")
      |> type("#f-q", "white person")
      |> assert_has(".finds button")
      |> press("#f-q", "Enter")
      |> assert_has("#finder", text: "white person")
      # Escape ends the search first, and then puts it away.
      |> press("body", "Escape")
      |> refute_there("#finder")
      |> press("body", "Escape")
      |> let_it_play()
      |> assert_has("body[data-mode=shelf]")
      |> evaluate("folio.lexicon.on", &refute/1)
    end
  end

  describe "without it on the server" do
    test "someone signed in adds it for everyone, and it opens at the word", %{
      conn: conn,
      user: user
    } do
      conn =
        conn
        |> sign_in(user)
        |> open()
        |> pick("bakra")
        |> click("#picked [data-act=look-up]")
        |> assert_has("#dictionary-choice [data-state=none]", text: "Add for everyone")
        |> refute_there("#picked")
        |> click("#dictionary-choice [data-dictionary=w-aig]")
        |> assert_has("#dictionary-choice [data-state=coming]")

      :ok = perform_job(Fetch, %{id: @id})

      conn
      |> assert_open_at("bakra")
      |> refute_there("#dictionary-choice")
    end

    test "someone signed out is told to sign in", %{conn: conn} do
      conn
      |> open()
      |> pick("bakra")
      |> click("#picked [data-act=look-up]")
      |> assert_has("#dictionary-choice", text: "Sign in to add")
      |> click("#dictionary-choice [data-dictionary=w-aig]")
      |> assert_has("#toast", text: "Sign in to add a dictionary")
      # Escape goes back to the word.
      |> press("#dictionary-choice", "Escape")
      |> refute_there("#dictionary-choice")
      |> assert_has("#picked")
    end
  end

  defp open(conn) do
    conn
    |> visit(~p"/")
    # Before the book opens: drawing that takes a slow machine all of its time.
    |> stop_drawing()
    |> open_book()
    |> wait_until("folio.reader.text.words(1)")
    |> let_it_play()
  end

  # Picks a word up on page 1, as a drag over it would.
  defp pick(conn, word) do
    evaluate(conn, """
    void (() => {
      const t = folio.reader.text.words(1);
      const a = t.str.indexOf(#{Jason.encode!(word)});
      folio.reader.pick(1, t, a, a + #{String.length(word)});
      if (!folio.reader.aside) folio.reader.offerPicked();
    })()
    """)
  end

  defp assert_open_at(conn, word) do
    conn
    |> wait_until("folio.lexicon.here?.word === #{Jason.encode!(word)}")
    |> let_it_play()
    |> wait_until("folio.lexicon.reader.phase === 'reading' && folio.lexicon.own")
  end

  defp click_book(conn) do
    unwrap(conn, fn %{page_id: page_id} ->
      {:ok, _} = Page.mouse_move(page_id, x: 200, y: 400, timeout: 10_000)
      {:ok, _} = Page.mouse_down(page_id, timeout: 10_000)
      {:ok, _} = Page.mouse_up(page_id, timeout: 10_000)
    end)
  end

  defp resize(conn, width, height) do
    unwrap(conn, fn %{page_id: page_id} ->
      answer =
        PlaywrightEx.Connection.send(
          PlaywrightEx.Supervisor.Connection,
          %{
            guid: page_id,
            method: :set_viewport_size,
            params: %{viewport_size: %{width: width, height: height}}
          },
          5_000
        )

      refute Map.has_key?(answer, :error)
    end)
  end

  # Four pages of the same line, set in Helvetica.
  defp book_in_creole do
    lines = for y <- 470..60//-24, do: "1 0 0 1 36 #{y} Tm (#{@line}) Tj\n"
    text = "BT /F1 9 Tf\n#{lines}ET"
    kids = Enum.map_join(3..6, " ", &"#{&1} 0 R")

    page =
      "<</Type/Page/Parent 2 0 R/MediaBox[0 0 360 540]/Contents 8 0 R/Resources<</Font<</F1 7 0 R>>>>>>"

    objects =
      ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Count 4/Kids[#{kids}]>>"] ++
        List.duplicate(page, 4) ++
        [
          "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
          "<</Length #{byte_size(text)}>>stream\n#{text}\nendstream"
        ]

    # (without a table of its objects: pdf.js then looks for them itself)
    body =
      objects
      |> Enum.with_index(1)
      |> Enum.map_join(fn {object, n} -> "#{n} 0 obj\n#{object}\nendobj\n" end)

    file(
      "%PDF-1.4\n#{body}trailer\n<</Root 1 0 R/Size 9>>\n%%EOF\n% #{System.unique_integer([:positive])}\n"
    )
  end
end
