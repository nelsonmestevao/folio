defmodule FolioWeb.E2E.PanelsTest do
  @moduledoc "A book's panels: its details, its contents, the search and your notes."
  use FolioWeb.E2ECase, async: true

  import Folio.Fixtures

  setup %{conn: conn} do
    user = user()
    %{user: user, conn: sign_in(conn, user)}
  end

  test "Read and About both show where the book will reopen", %{conn: conn, user: user} do
    real_book(user, outline: [])

    conn
    |> open_shelf(1)
    |> assert_has("#read-btn", text: "Read", exact: true)
    |> press("#read-btn", "Enter")
    |> assert_has("body[data-mode=reading]")
    |> let_it_play()
    |> wait_for_notes()
    |> press("body", "ArrowRight")
    |> let_it_play()
    |> assert_has("#rb-left", text: "2", exact: true)
    |> press("#rb-close", "Enter")
    |> let_it_play()
    |> assert_has("#read-btn", text: "Continue on page 2")
    |> click("#details-btn")
    |> assert_has("#panel #f-shelf")
    |> refute_there("#panel [data-tab=reading]")
    |> assert_has(".this-book", text: "12 pages")
    |> assert_has(".goon", text: "17%")
    |> assert_has(".goon button", text: "Continue on page 2")
    |> click(".goon button")
    |> assert_has("body[data-mode=reading]")
    |> let_it_play()
    |> assert_has("#rb-left", text: "2", exact: true)
  end

  test "an empty notebook shows how to add a note", %{conn: conn, user: user} do
    real_book(user)

    conn
    |> open_shelf(1)
    |> open_book()
    |> wait_for_notes()
    |> press("#now-btn", "Enter")
    |> click("#panel [data-tab=notes]")
    |> assert_has(".empty-notes", text: "Select words and choose Add Post-it")
    |> refute_there(".empty-notes a")
  end

  describe "contents" do
    test "a page chosen in one book stays in it, after a look at another's details", context do
      %{conn: conn, user: user} = context
      first = real_book(user, title: "First")
      second = real_book(user, title: "Second")

      conn
      |> open_shelf(2)
      |> evaluate("void folio.ui.openDetails(folio.metas.find((m) => m.id === '#{first.id}'))")
      |> assert_has("#panel h1", text: "First")
      |> evaluate("void folio.ui.closePanel()")
      |> go_to_and_open(second)
      |> evaluate("document.querySelector('#now-btn').click()")
      |> click("#panel [data-tab=pages]")
      |> evaluate("document.querySelector(\"#panel [aria-label='Page 4']\").click()")
      |> let_it_play()
      |> evaluate("[folio.reader.meta.id, folio.reader.phase, folio.pending]", fn found ->
        assert found == [second.id, "reading", nil]
      end)
      |> assert_has("#rb-left", text: "4", exact: true)
    end
  end

  describe "bookmarks and notes" do
    test "a bookmark gets a name, and is found again", %{conn: conn, user: user} do
      book = real_book(user, title: "Lamps")

      conn
      |> open_shelf(1)
      |> open_book()
      |> evaluate("void folio.reader.goToPage(4)")
      |> let_it_play()
      |> evaluate("document.querySelector('#rb-bookmark').click()")
      |> assert_has("#rb-bookmark[aria-pressed=true]")
      |> evaluate("document.querySelector('#now-btn').click()")
      |> click("#panel [data-tab=notes]")
      |> fill_in("#panel [data-flag]", "bookmark", with: "The <b>lighthouse</b>", exact: false)
      |> press("#panel [data-flag]", "Enter")
      # Enter leaves the field, and the focus stays in the panel.
      |> evaluate("document.activeElement.id", &assert(&1 == "panel"))

      eventually(fn ->
        assert [%{name: "The <b>lighthouse</b>"}] =
                 Folio.Annotations.list_bookmarks!(book.id, actor: user)
      end)

      conn
      |> visit(~p"/")
      |> stop_drawing()
      |> wait_until("folio.metas[0]?.bookmarks?.length === 1")
      |> evaluate("void folio.ui.openDetails(folio.metas[0])")
      |> click("#panel [data-tab=reading]")
      |> assert_has("#panel .strip", text: "The <b>lighthouse</b>")
      |> refute_there("#panel .strip b")
      |> evaluate("document.querySelector('#panel .strip').click()")
      |> let_it_play()
      |> assert_has("#rb-left", text: "4", exact: true)
    end

    test "a bookmark has the colour of its book, also after another is picked", context do
      %{conn: conn, user: user} = context
      real_book(user)

      conn
      |> open_shelf(1)
      |> open_book()
      |> wait_for_notes()
      |> evaluate("document.querySelector('#rb-bookmark').click()")
      |> evaluate("void folio.setLook(folio.reader.meta, { cloth: '#2f5d8a' })")
      |> evaluate(
        "[...folio.reader.flagMeshes.values()].map((m) => m.userData.flag.tone)",
        &assert(&1 == ["#2f5d8a"])
      )
      # The boards of the open book follow, too.
      |> evaluate(
        "folio.reader.model.mats.cloth.uniforms.color.value.getHexString()",
        &assert(&1 == "2f5d8a")
      )
    end

    test "Escape in the field saves the name, and leaves the panel open", context do
      %{conn: conn, user: user} = context
      real_book(user)

      conn
      |> open_shelf(1)
      |> open_book()
      |> wait_for_notes()
      |> evaluate("document.querySelector('#rb-bookmark').click()")
      |> evaluate("void folio.ui.openBook('notes')")
      |> type("#panel [data-flag]", "Here")
      |> press("#panel [data-flag]", "Escape")
      |> assert_has("#panel [data-flag]")
      |> evaluate("Object.values(folio.reader.meta.flagNames)", &assert(&1 == ["Here"]))
      |> press("#panel", "Escape")
      |> refute_there(".panel")
      |> evaluate("document.activeElement.id", &assert(&1 == "now-btn"))
    end
  end

  describe "searching a book" do
    test "leads from a find to the next, and ends", %{conn: conn, user: user} do
      real_book(user)

      conn
      |> open_shelf(1)
      |> open_book()
      |> wait_until("folio.reader.text.ready")
      |> evaluate("void folio.ui.openSearch()")
      |> evaluate("document.activeElement.id", &assert(&1 == "f-q"))
      |> type("#f-q", "lamp")
      |> assert_has("#panel .finds li b", text: "lamp")
      |> press("#f-q", "Enter")
      |> refute_there(".panel")
      |> assert_has("#finder #find-what small", text: "1 /")
      |> evaluate("document.querySelector('#find-next').click()")
      |> assert_has("#finder #find-what small", text: "2 /")
      |> evaluate("document.querySelector('#find-end').click()")
      |> refute_there("#finder")
      |> evaluate("[document.activeElement.id, folio.reader.search]", fn now ->
        assert now == ["find-btn", nil]
      end)
    end
  end

  describe "a book's details" do
    test "are changed, and deleting asks first", %{conn: conn, user: user} do
      book = real_book(user, title: "Lamps")

      conn
      |> open_shelf(1)
      |> evaluate("document.querySelector('#details-btn').click()")
      |> assert_has("#panel h1", text: "Lamps")
      |> click("#panel [data-tab=book]")
      |> fill_in("#f-title", "Title", with: "The Lamp Keeper")
      |> press("#f-title", "Enter")
      |> assert_has("#panel h1", text: "The Lamp Keeper")

      eventually(fn -> assert Folio.Library.get_book!(book.id).title == "The Lamp Keeper" end)

      conn
      # What it is bound in, and printed on, is seen at once and is still there after a reload.
      |> click("#panel .cloths [role=radio] >> nth=3")
      |> click("#panel .kinds [data-value=leather]")
      |> click("#panel .papers [data-value=laid]")
      |> assert_has("#panel [data-act=paper-lib]")
      |> evaluate("[folio.metas[0].look.material, folio.metas[0].paper.type]", fn now ->
        assert now == ["leather", "laid"]
      end)
      |> visit(~p"/")
      |> wait_until("folio.metas.length === 1")
      |> evaluate("[folio.metas[0].look.material, folio.metas[0].paper.type]", fn now ->
        assert now == ["leather", "laid"]
      end)
      |> evaluate("void folio.ui.openDetails(folio.metas[0])")
      |> click("#panel [data-tab=book]")
      |> click("#panel [data-act=remove]")
      |> assert_has("#panel .ask", text: "Everyone loses this book")
      |> assert_has("#panel .ask", text: "Notes in it can no longer be reached")
      |> evaluate("document.activeElement.ariaLabel", &assert(&1 == "Keep it"))
      |> click("#panel [aria-label='Keep it']")
      |> refute_there("#panel .ask")
      |> evaluate("document.activeElement.dataset.act", &assert(&1 == "remove"))
      |> click("#panel [data-act=remove]")
      |> click("#panel [aria-label='Remove it, for everyone']")
      |> assert_has("#empty")

      assert Folio.Library.list_books!() == []
    end

    test "are only the uploader's to change, and the server says so too", context do
      book = real_book(user(), title: "Lamps")

      context.conn
      |> open_shelf(1)
      # The page believes that the book is yours: the server knows better.
      |> evaluate("void (folio.metas[0].canEdit = true, folio.ui.openDetails(folio.metas[0]))")
      |> click("#panel [data-tab=book]")
      |> fill_in("#f-title", "Title", with: "Mine now")
      |> assert_has("#toast.on", text: "The new name could not be saved.")
      |> assert_has("#panel h1", text: "Lamps")
      |> evaluate("void (folio.metas[0].canEdit = true, folio.ui.openDetails(folio.metas[0]))")
      |> click("#panel [data-tab=book]")
      |> click("#panel [data-act=remove]")
      |> click("#panel [aria-label='Remove it, for everyone']")
      |> assert_has("#toast.on", text: "“Lamps” could not be removed.")

      assert Folio.Library.get_book!(book.id).title == "Lamps"
    end
  end

  test "signed out, a book's paper, its shelf and your place are yours to change", context do
    real_book(context.user, title: "Lamps")

    context
    |> second_browser()
    |> open_shelf(1)
    |> evaluate("void folio.ui.openDetails(folio.metas[0])")
    |> click("#panel [data-tab=book]")
    |> assert_has("#f-shelf")
    |> refute_there("#f-title")
    |> refute_there("#panel [data-act=remove]")
    |> click("#panel .papers [data-value=laid]")
    |> wait_until("folio.metas[0].paper?.type === 'laid'")
    |> evaluate("void folio.ui.closePanel()")
    |> open_book()
    |> evaluate("void folio.reader.jumpTo(6)")
    |> let_it_play()
    |> evaluate("void folio.reader.close()")
    |> let_it_play()
    |> visit(~p"/")
    |> wait_until("folio.metas[0]?.paper?.type === 'laid' && folio.metas[0].spread > 0")
  end

  describe "words from a stranger's book" do
    @evil ~s|<img class="evil" src="x" onerror="alert(1)"><b style="color:red">bold</b>|

    test "are text in every panel, and the policy has nothing to block", context do
      %{conn: conn, user: user} = context

      real_book(user,
        title: "Title #{@evil}",
        author: "Author #{@evil}",
        outline: [%{title: "Chapter #{@evil}", page: 2, depth: 0}]
      )

      conn
      |> open_shelf(1)
      # On the shelf: the lists, the details, the room, the settings.
      |> show("folio.ui.openIndex()", "#book-list li", "Title <img")
      |> show("folio.ui.openDetails(folio.metas[0])", "#panel h1", "Title <img")
      |> assert_has("#panel .this-book p", text: "Author <img")
      |> click("#panel [data-tab=reading]")
      |> assert_has("#d-outline li", text: "Chapter <img")
      |> click("#panel [data-tab=book]")
      |> evaluate("document.querySelector('#f-title').value", &assert(&1 =~ "Title <img"))
      |> assert_has("#panel .covers canvas", count: 5)
      |> show("folio.ui.openSettings()", "#panel .papers")
      |> click("#panel [data-tab=help]")
      |> assert_has("#panel .how")
      |> evaluate("void folio.ui.closePanel()")
      |> lights()
      |> show("document.querySelector('#sort-btn').click()", "#arrange-pop")
      |> show("document.querySelector('#add-btn').click()", "#add-menu")
      |> show("document.querySelector('#account-btn').click()", "#account-menu")
      |> evaluate("void folio.ui.closePopovers()")
      # In the book: its panel, a bookmark with a name, the tools, words picked up.
      |> open_book()
      |> wait_for_notes()
      |> evaluate("""
      void (() => {
        const { reader } = folio;
        reader.meta.nums = { v: 99, labels: Array(12).fill(#{Jason.encode!("P" <> @evil)}) };
        reader.nums = new reader.nums.constructor(reader.meta);
        reader.updateBar();
        reader.toggleBookmark();
        // (a PDF is asked for its own contents when it opens, and this one has none)
        reader.outline = reader.meta.outline?.length
          ? reader.meta.outline
          : [{ title: #{Jason.encode!("Chapter " <> @evil)}, page: 2, depth: 0 }];
      })()
      """)
      |> assert_has("#rb-left", text: "P<img")
      |> show("folio.ui.openBook('contents')", "#panel .rows li", "Chapter <img")
      |> assert_has("#panel .rows .n", text: "P<img")
      |> click("#panel [data-tab=pages]")
      |> assert_has("#panel .thumbs button", text: "P<img", count: 12)
      |> click("#panel [data-tab=notes]")
      |> type("#panel [data-flag]", @evil)
      |> press("#panel [data-flag]", "Enter")
      |> evaluate("void folio.ui.closePanel()")
      |> show("folio.flagTap({ flag: folio.reader.flags[0] }, 'reader')", "#flag-tip.on", "<img")
      |> show("document.querySelector('#rb-pages').click()", "#goto-of", "P<img")
      |> each_tool()
      |> show("folio.reader.setTool(folio.reader.tool)", "#rb-eraser[aria-pressed=false]")
      |> pick_words()
      |> click("#picked [data-act=find]")
      |> assert_has("#panel .finds li")
      |> press("#f-q", "Enter")
      |> assert_has("#finder")
      |> refute_there(".evil")
      |> evaluate(
        "[...document.querySelectorAll('b')].filter((b) => b.style.color === 'red').length",
        fn found ->
          assert found == 0
        end
      )
      # The policy is there: a style in HTML does nothing.
      |> evaluate(
        """
        (() => {
          const p = document.createElement("p");
          p.innerHTML = '<i style="display:block">x</i>';
          document.body.append(p);
          const { display } = getComputedStyle(p.firstChild);
          p.remove();
          return display;
        })()
        """,
        &assert(&1 == "inline")
      )
      |> wait_until("sessionStorage.getItem('folio:csp-violations')?.includes('style-src-attr')")
      |> evaluate(
        """
        JSON.parse(sessionStorage.getItem("folio:csp-violations")).length
        """,
        &assert(&1 == 1)
      )
      |> evaluate("sessionStorage.removeItem('folio:csp-violations')")
    end
  end

  defp show(conn, code, selector, text \\ "") do
    conn
    |> evaluate("void (#{code})")
    |> assert_has(selector, text: text)
  end

  defp lights(conn) do
    conn = show(conn, "document.querySelector('#light-btn').click()", "#light-pop")

    for light <- ~w(candle oil desk fire sun rain), reduce: conn do
      conn ->
        conn
        |> evaluate("document.querySelector('[data-light=#{light}]').click()")
        |> assert_has("[data-light=#{light}][aria-pressed=true]")
    end
  end

  defp each_tool(conn) do
    for tool <- ~w(pen pencil yellow pink eraser), reduce: conn do
      conn ->
        show(conn, "folio.ui.tools.hold('#{tool}')", "#rb-#{tool}[aria-expanded=true]")
    end
  end

  defp pick_words(conn) do
    conn
    |> wait_until("folio.reader.text.words(folio.reader.pageHere())")
    |> show(
      """
      (() => {
        const { reader } = folio;
        const page = reader.pageHere();
        reader.pick(page, reader.text.words(page), 0, 4);
        reader.offerPicked();
      })()
      """,
      "#picked"
    )
    |> evaluate("document.querySelector('#picked').getBoundingClientRect().left >= 8", &assert/1)
  end

  defp open_shelf(conn, count) do
    conn
    |> visit(~p"/")
    |> stop_drawing()
    |> wait_until("folio.shelf.entries.length === #{count}")
    |> assert_has("#now-btn:not([disabled])")
  end

  defp go_to_and_open(conn, book) do
    conn
    |> evaluate("void folio.selectBook('#{book.id}')")
    |> open_book()
    |> wait_until("folio.reader.meta.id === '#{book.id}'")
  end
end
