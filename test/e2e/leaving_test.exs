defmodule FolioWeb.E2E.LeavingTest do
  @moduledoc "What is left of something when it goes: typed names, the focus, the mouse, and the keys of what was open."
  use FolioWeb.E2ECase, async: true

  import Folio.Fixtures

  # Where the book is, or is on its way to: a page in the air counts too.
  @page "`${folio.reader.s} ${folio.reader.flights.length}`"

  setup %{conn: conn} do
    user = user()
    %{user: user, conn: sign_in(conn, user)}
  end

  # `element.click()` leaves the focus where it is, as Safari may do when a button is tapped.
  describe "a name that is being typed is kept" do
    test "in a book's details", %{conn: conn, user: user} do
      a = real_book(user, title: "A")
      b = real_book(user, title: "B")

      conn
      |> open_shelf(2)
      |> details("A")
      |> retype("#f-title", "A one")
      |> evaluate("document.querySelector('#panel [data-tab=reading]').click()")
      |> assert_has("#panel h1", text: "A one")
      # Another book's details come in its place.
      |> evaluate("document.querySelector('#panel [data-tab=book]').click()")
      |> retype("#f-author", "Ada")
      |> details("B")
      |> assert_has("#panel h1", text: "B")
      |> wait_until("folio.metas.find((m) => m.title === 'A one')?.author === 'Ada'")
      |> retype("#f-title", "B two")
      |> evaluate("document.querySelector('#panel-close').click()")
      |> refute_there("#panel")

      eventually(fn ->
        assert %{title: "A one", author: "Ada"} = Folio.Library.get_book!(a.id)
        assert %{title: "B two"} = Folio.Library.get_book!(b.id)
      end)
    end

    test "in an open book", %{conn: conn, user: user} do
      real_book(user, title: "A")

      conn
      |> open_shelf(1)
      |> open_book()
      |> wait_for_notes()
      |> evaluate("void folio.reader.toggleBookmark()")
      |> evaluate("void folio.ui.openBook('notes')")
      |> type("#panel [data-flag]", "One")
      |> evaluate("document.querySelector('#panel [data-tab=pages]').click()")
      |> assert_has("#panel .thumbs button")
      |> wait_until("Object.values(folio.reader.meta.flagNames ?? {}).join() === 'One'")
      # The book closes under it.
      |> evaluate("document.querySelector('#panel [data-tab=notes]').click()")
      |> retype("#panel [data-flag]", "Two")
      |> evaluate("void folio.reader.close()")
      |> wait_until("Object.values(folio.reader.meta.flagNames ?? {}).join() === 'Two'")
      |> let_it_play()
      |> open_book()
      # The number that is printed on a page, in what opens from the tray.
      |> evaluate("document.querySelector('#rb-pages').click()")
      |> retype("#goto-own", "41")
      |> evaluate("document.querySelector('#rb-pages').click()")
      |> refute_there("#goto")
      |> wait_until("folio.reader.pageName(folio.reader.pageHere()) === '41'")
    end

    test "and so is a slider that was not let go yet", %{conn: conn, user: user} do
      real_book(user, title: "A")

      conn
      |> open_shelf(1)
      |> details("A")
      |> evaluate("""
      void (() => {
        const slider = document.querySelector("#panel input[aria-label=Shade]");
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(slider, 0.9);
        slider.dispatchEvent(new Event("input", { bubbles: true }));
        document.querySelector("#panel-close").click();
      })()
      """)
      |> refute_there("#panel")
      |> visit(~p"/")
      |> wait_until("folio.metas[0]?.paper?.shade === 0.9")
    end
  end

  test "the bars fade again after the mouse was on a button that went", context do
    %{conn: conn, user: user} = context
    real_book(user)

    conn
    |> open_shelf(1)
    |> open_book()
    |> mouse_on("#rb-next")
    |> wait_until("folio.ui.chromeHover === true")
    |> evaluate("void folio.reader.close()")
    |> let_it_play()
    |> mouse_at(640, 400)
    |> open_book()
    |> evaluate("folio.ui.chromeHeld()", &refute/1)
    # The way back goes with the click on it, and the tray moves away from under the mouse.
    |> evaluate("void folio.reader.next()")
    |> let_it_play()
    |> evaluate("void folio.reader.jumpTo(5)")
    |> let_it_play()
    |> evaluate("void folio.ui.pokeChrome()")
    |> mouse_on("#rb-back")
    |> wait_until("folio.ui.chromeHover === true")
    |> click("#rb-back")
    |> refute_there("#rb-back")
    |> let_it_play()
    |> mouse_at(640, 400)
    |> evaluate("folio.ui.chromeHeld()", &refute/1)
  end

  test "a tool that is held while the book closes opens nothing", %{conn: conn, user: user} do
    real_book(user)

    conn
    |> open_shelf(1)
    |> open_book()
    |> evaluate(
      """
      (async () => {
        const pen = document.querySelector("#rb-pen");
        pen.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
        folio.reader.close();
        await new Promise((done) => setTimeout(done, 600));
        return folio.ui.popped;
      })()
      """,
      &assert(&1 == nil)
    )
  end

  test "details stay as they are when their book closes, and know what is in it", context do
    %{conn: conn, user: user} = context
    real_book(user, title: "A", outline: [%{title: "One", page: 2, depth: 0}])

    conn
    |> open_shelf(1)
    |> open_book()
    |> draw(0.4)
    |> assert_strokes(1)
    |> evaluate("void folio.ui.openDetails(folio.reader.meta)")
    |> assert_has("#panel .cloths")
    |> refute_there("#panel [data-act=open]")
    |> evaluate("void folio.reader.close()")
    |> let_it_play()
    # The panel knows by itself that the book is closed.
    |> assert_has("#panel [data-act=open]")
    |> click("#panel .cloths [role=radio] >> nth=3")
    |> assert_has("#panel .cloths [role=radio] >> nth=3")
    |> assert_has("#panel [data-tab=book][aria-selected=true]")
    |> click("#panel [data-tab=reading]")
    |> assert_has("#d-outline li", text: "One")
    |> assert_has("#d-marks button", count: 1)
  end

  test "a colour of its own stays on offer while its details are open", context do
    %{conn: conn, user: user} = context
    real_book(user, title: "A")

    conn
    |> open_shelf(1)
    |> evaluate("void (folio.metas[0].look.cloth = '#123456')")
    |> details("A")
    |> assert_has("#panel .cloths [role=radio]", count: 17)
    |> click("#panel .cloths [role=radio] >> nth=5")
    |> click("#panel [data-tab=reading]")
    |> click("#panel [data-tab=book]")
    |> assert_has("#panel .cloths [role=radio]", count: 17)
  end

  test "the plate of the books on no shelf doesn't bring up the keyboard", context do
    %{conn: conn, user: user} = context
    real_book(user, title: "A")

    conn
    |> open_shelf(1)
    |> evaluate("void folio.ui.openShelfPanel({ shelfId: null, label: 'On no shelf' })")
    |> assert_has("#f-new")
    |> evaluate("document.activeElement.id", &assert(&1 == "panel"))
    # In a book's details someone has just asked for the field.
    |> details("A")
    |> evaluate("""
    void (() => {
      const shelf = document.querySelector("#f-shelf");
      shelf.value = "__new";
      shelf.dispatchEvent(new Event("change", { bubbles: true }));
    })()
    """)
    |> assert_has("#f-new-shelf")
    |> evaluate("document.activeElement.id", &assert(&1 == "f-new-shelf"))
  end

  test "an arrow key on a button beside the choices chooses nothing", context do
    %{conn: conn, user: user} = context
    real_book(user, title: "A")

    conn
    |> open_shelf(1)
    |> details("A")
    |> click("#panel .papers [data-value=bible]")
    |> click("#panel .kinds [data-value=leather]")
    |> press("#panel [data-act=pe-reset]", "ArrowRight")
    |> press("#panel [data-act=pe-reset]", "ArrowLeft")
    |> press("#panel [data-act=material-all]", "ArrowDown")
    |> evaluate("[folio.metas[0].paper.type, folio.metas[0].look.material]", fn now ->
      assert now == ["bible", "leather"]
    end)
    # On a choice they still go to the next one.
    |> press("#panel .kinds [data-value=leather]", "ArrowLeft")
    |> wait_until("folio.metas[0].look.material === 'cloth'")
  end

  describe "the keys that the help lists" do
    test "L opens the light and closes it, on the shelf and over a book", context do
      %{conn: conn, user: user} = context
      real_book(user)

      conn
      |> open_shelf(1)
      |> press("body", "l")
      |> assert_has("#light-pop")
      |> keyboard("l")
      |> refute_there("#light-pop")
      |> click("#light-btn")
      |> assert_has("#light-pop")
      |> press("#light-pop input[type=range]", "l")
      |> refute_there("#light-pop")
      # (c is for an open book only)
      |> keyboard("c")
      |> refute_there("#light-pop")
      |> open_book()
      |> keyboard("c")
      |> assert_has("#light-pop")
      |> keyboard("c")
      |> refute_there("#light-pop")
      # In a field they are letters.
      |> evaluate("void folio.ui.openSearch()")
      |> press("#f-q", "l")
      |> refute_there("#light-pop")
    end

    test "still work beside an open menu, and from a button in a panel", context do
      %{conn: conn, user: user} = context
      real_book(user)

      conn =
        conn
        |> open_shelf(1)
        |> open_book()
        |> wait_for_notes()
        |> wait_until("folio.reader.ink.ready")

      for open <- ["folio.ui.toggleLightPop(true)", "folio.ui.openDetails(folio.reader.meta)"],
          reduce: conn do
        conn ->
          conn =
            conn
            |> evaluate("void (folio.ui.closePopovers(), folio.ui.closePanel(), #{open})")
            |> assert_has(".pop, #panel")
            |> evaluate(
              "void document.querySelector('.pop button, #panel [role=radio][aria-checked=true]').focus()"
            )

          conn =
            for {key, tool} <- [{"h", "yellow"}, {"p", "pen"}, {"g", "pencil"}, {"e", "eraser"}],
                reduce: conn do
              conn ->
                conn |> keyboard(key) |> wait_until("folio.reader.tool === '#{tool}'")
            end

          conn
          |> keyboard("e")
          |> wait_until("folio.reader.tool === null")
          |> evaluate("void (window.had = (folio.reader.meta.bookmarks ?? []).length)")
          |> keyboard("b")
          |> wait_until("(folio.reader.meta.bookmarks ?? []).length !== window.had")
          |> keyboard("+")
          |> wait_until("folio.reader.zoomTarget > 1")
          |> keyboard("0")
          |> wait_until("folio.reader.zoomTarget === 1")
          |> keyboard("m")
          |> wait_until("folio.magnifier.enabled")
          |> keyboard("m")
          |> wait_until("!folio.magnifier.enabled")
          # An arrow or the space bar is for what has the focus.
          |> stays(@page, "ArrowRight")
          |> keyboard("Control+f")
          |> wait_until("document.activeElement.id === 'f-q'")
      end
    end
  end

  describe "after the light was opened with a key" do
    test "the shelf hears the arrows and Enter", %{conn: conn, user: user} do
      real_book(user, title: "A")
      real_book(user, title: "B")

      conn
      |> open_shelf(2)
      |> keyboard("l")
      |> assert_has("#light-pop")
      |> evaluate("document.activeElement.id", &assert(&1 == "light-pop"))
      |> evaluate("void folio.shelf.select(0)")
      |> changes("folio.shelf.pTarget", "ArrowRight")
      # (it takes one step at a time)
      |> wait_until("performance.now() - folio.shelf.lastStep > 150")
      |> changes("folio.shelf.pTarget", "ArrowLeft")
      |> assert_has("#light-pop")
      |> keyboard("l")
      |> refute_there("#light-pop")
      |> keyboard("Enter")
      |> wait_until("folio.reader.isOpen")
      |> refute_there("#light-pop")
    end

    test "the book hears the arrows, the space bar and Enter", %{conn: conn, user: user} do
      real_book(user)

      conn =
        conn
        |> open_shelf(1)
        |> open_book()
        |> keyboard("l")
        |> assert_has("#light-pop")
        |> changes(@page, "ArrowRight")
        |> let_it_play()
        |> changes(@page, " ")
        |> let_it_play()
        |> assert_has("#light-pop")
        # With Tab you go into the light, and there they are for what has the focus.
        |> keyboard("Tab")
        |> evaluate("document.activeElement.matches('#light-pop *')", &assert/1)
        |> stays(@page, "ArrowRight")
        |> stays(@page, " ")
        |> stays(@page, "Enter")
        |> keyboard("l")
        |> refute_there("#light-pop")
        |> evaluate("void folio.reader.jumpTo(1)")
        |> let_it_play()

      # Closed with the same key, or with Escape: the lamp was not pressed.
      conn =
        for {open, close} <- [{"l", "l"}, {"c", "c"}, {"l", "Escape"}], reduce: conn do
          conn ->
            conn
            |> keyboard(open)
            |> assert_has("#light-pop")
            |> keyboard(close)
            |> refute_there("#light-pop")
            |> stays(@page, "Enter")
            |> refute_there("#light-pop")
            |> changes(@page, " ")
            |> let_it_play()
            |> refute_there("#light-pop")
        end

      assert_has(conn, "#rb-pages")
    end

    test "a button that was reached with Tab still takes Enter", %{conn: conn, user: user} do
      real_book(user)

      conn
      |> open_shelf(1)
      |> tab_to("light-btn")
      |> keyboard("Enter")
      |> assert_has("#light-pop")
      |> evaluate("document.activeElement.matches('#light-pop *')", &assert/1)
      |> keyboard("Escape")
      |> refute_there("#light-pop")
      |> evaluate("document.activeElement.id", &assert(&1 == "light-btn"))
      |> keyboard("Enter")
      |> assert_has("#light-pop")
      |> keyboard("Escape")
      # The focus goes back to where it was, not to the lamp.
      |> tab_to("sort-btn")
      |> keyboard("l")
      |> assert_has("#light-pop")
      |> keyboard("l")
      |> refute_there("#light-pop")
      |> evaluate("document.activeElement.id", &assert(&1 == "sort-btn"))
      |> keyboard("Enter")
      |> assert_has("#arrange-pop")
    end

    test "a button that only got the focus back doesn't", %{conn: conn, user: user} do
      real_book(user)

      conn
      |> open_shelf(1)
      |> click("#light-btn")
      |> assert_has("#light-pop")
      |> keyboard("Escape")
      |> refute_there("#light-pop")
      |> evaluate("document.activeElement.id", &assert(&1 == "light-btn"))
      |> evaluate("void document.activeElement.blur()")
      |> keyboard("d")
      |> assert_has("#panel")
      |> keyboard("Escape")
      |> refute_there("#panel")
      |> keyboard("Enter")
      |> wait_until("folio.reader.isOpen")
      |> refute_there("#panel")
    end
  end

  describe "with the keyboard only" do
    # What a button opens gives the focus back to it, and the same key opens it again.
    test "every button of the bar over the shelf", %{conn: conn, user: user} do
      conn
      |> open_shelf_with_names(user)
      |> walk(
        ~w(now-btn dict-btn sort-btn bar-name read-btn details-btn light-btn add-btn settings-btn account-btn)
      )
      # The books on no shelf have a panel of their own.
      |> evaluate("void folio.shelf.goToRow(1)")
      |> let_it_play()
      |> wait_until("folio.shelf.row.shelfId === null")
      |> opens_again("bar-name", "Enter")
      |> opens_again("bar-name", " ")
    end

    test "every button of the bar over a book", %{conn: conn, user: user} do
      real_book(user)

      conn
      |> open_shelf(1)
      |> open_book()
      |> wait_for_notes()
      |> walk(
        ~w(rb-close now-btn find-btn dict-btn bar-name rb-bookmark details-btn light-btn settings-btn account-btn)
      )
      # The bookmark opens nothing, and keeps the focus.
      |> tab_to("rb-bookmark")
      |> keyboard("Enter")
      |> assert_has("#rb-bookmark[aria-pressed=true]")
      |> keyboard(" ")
      |> assert_has("#rb-bookmark[aria-pressed=false]")
      |> focus_is("rb-bookmark")
    end

    test "another button takes the keys when the one that was pressed is gone", context do
      %{conn: conn, user: user} = context
      real_book(user)

      conn
      |> open_shelf(1)
      |> open_book()
      |> wait_until("folio.reader.text.ready")
      # The finds take the place of the book's name.
      |> tab_to("bar-name")
      |> keyboard("Enter")
      |> assert_has("#panel")
      |> evaluate("void folio.ui.openSearch('lamp')")
      |> wait_until("folio.reader.search?.hits.length > 0")
      |> keyboard("Enter")
      |> refute_there("#panel")
      |> refute_there("#bar-name")
      |> focus_is("now-btn")
      |> keyboard("Enter")
      |> assert_has("#panel")
      |> keyboard("Escape")
      # And they are gone while you search.
      |> tab_to("find-what")
      |> keyboard("Enter")
      |> assert_has("#panel")
      |> close_all()
      |> focus_is("now-btn")
      |> keyboard("Enter")
      |> assert_has("#panel")
      |> close_all()
      # Back on the shelf nothing has the focus, so the keys are the shelf's.
      |> evaluate("void folio.reader.endSearch?.()")
      |> tab_to("rb-close")
      |> keyboard("Enter")
      |> let_it_play()
      |> wait_until("!folio.reader.isOpen")
      |> keyboard("l")
      |> assert_has("#light-pop")
      |> keyboard("l")
      |> refute_there("#light-pop")
      |> keyboard("Enter")
      |> wait_until("folio.reader.isOpen")
      |> refute_there("#light-pop")
    end

    test "coming back to the window changes nothing", %{conn: conn, user: user} do
      real_book(user)

      back =
        "void document.activeElement.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))"

      conn
      |> open_shelf(1)
      |> tab_to("light-btn")
      |> evaluate(back)
      |> keyboard("Enter")
      |> assert_has("#light-pop")
      |> close_all()
      |> evaluate("void document.activeElement.blur()")
      |> keyboard("l")
      |> assert_has("#light-pop")
      |> keyboard("Escape")
      |> focus_is("light-btn")
      |> evaluate(back)
      |> keyboard("Enter")
      |> wait_until("folio.reader.isOpen")
      |> refute_there("#light-pop")
    end

    test "the dialog for new books gives the focus back too", %{conn: conn, user: user} do
      real_book(user)

      conn
      |> open_shelf(1)
      |> tab_to("add-btn")
      |> choose_file("#file-input", "lamps.pdf")
      |> assert_has("#uploads")
      |> keyboard("Escape")
      |> press("#uploads [data-act=delete]", "Enter")
      |> refute_there("#uploads")
      |> focus_is("add-btn")
      |> keyboard("Enter")
      |> assert_has("#add-menu")
      |> close_all()
      # After a click it only got the focus back.
      |> click("#add-btn")
      |> assert_has("#add-menu")
      |> close_all()
      |> choose_file("#file-input", "lamps.pdf")
      |> assert_has("#uploads")
      |> keyboard("Escape")
      |> click("#uploads .btn", "Leave it out")
      |> refute_there("#uploads")
      |> focus_is("add-btn")
      |> keyboard("Enter")
      |> wait_until("folio.reader.isOpen")
      |> refute_there("#add-menu")
    end
  end

  test "an open panel hears that a book is no longer yours", %{conn: conn, user: user} do
    real_book(user, title: "A")

    conn
    |> open_shelf(1)
    |> details("A")
    |> assert_has("#f-title")
    |> evaluate("""
    void (() => {
      const real = window.fetch;
      window.fetch = async (...asked) => {
        const answer = await real(...asked);
        const text = (await answer.text()).replaceAll('"canEdit":true', '"canEdit":false');
        return new Response(text, { status: answer.status, headers: answer.headers });
      };
      window.dispatchEvent(new Event("focus"));
    })()
    """)
    |> wait_until("folio.metas[0].canEdit === false")
    |> refute_there("#f-title")
    |> refute_there("#panel [data-act=remove]")
  end

  test "after a right click on a tool, Enter takes it up", %{conn: conn, user: user} do
    real_book(user)

    conn
    |> open_shelf(1)
    |> open_book()
    # (before they come, no tool can be taken up)
    |> wait_for_notes()
    |> evaluate("""
    void document.querySelector("#rb-pen").dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 }))
    """)
    |> assert_has("#ink-pop")
    |> evaluate("void (folio.ui.closePopovers(), folio.reader.setTool(null))")
    |> tab_to("rb-pen")
    |> keyboard("Enter")
    |> assert_has("#rb-pen[aria-pressed=true]")
  end

  test "the focus stays in the search when its first finds have come", context do
    %{conn: conn, user: user} = context
    real_book(user)

    conn
    |> open_shelf(1)
    |> open_book()
    |> wait_until("folio.reader.text?.ready")
    |> evaluate("void folio.ui.openSearch('e')")
    |> wait_until("folio.reader.search?.hits.length > 200")
    |> evaluate("void (folio.reader.search.at = 100, folio.ui.openSearch('e'))")
    |> assert_has("#f-finds .more")
    |> press("#f-finds .more", "Enter")
    |> refute_there("#f-finds .more")
    |> evaluate("document.activeElement.id", &assert(&1 == "panel"))
  end

  defp details(conn, title) do
    conn
    |> evaluate(
      "void folio.ui.openDetails(folio.metas.find((m) => m.title.startsWith('#{title}')))"
    )
    |> evaluate("document.querySelector('#panel [data-tab=book]').click()")
    |> assert_has("#panel .cloths")
  end

  defp retype(conn, selector, text) do
    conn
    |> evaluate("document.querySelector('#{selector}').select()")
    |> type(selector, text)
  end

  defp changes(conn, what, key) do
    conn
    |> evaluate("void (window.was = #{what})")
    |> keyboard(key)
    |> wait_until("#{what} !== window.was")
  end

  defp stays(conn, what, key) do
    conn
    |> evaluate("void (window.was = #{what})")
    |> keyboard(key)
    |> evaluate("[window.was, #{what}]", fn [was, now] -> assert now == was end)
  end

  # With Tab from the one before it, or back from the one after the first.
  defp tab_to(conn, id) do
    conn =
      evaluate(
        conn,
        """
        (() => {
          const all = [...document.querySelectorAll("button:not(:disabled), input, a[href]")]
            .filter((el) => el.tabIndex >= 0 && el.checkVisibility());
          const at = all.findIndex((el) => el.id === "#{id}");
          all[at ? at - 1 : 1].focus();
          return at;
        })()
        """,
        &send(self(), {:place, &1})
      )

    assert_received {:place, place}

    conn
    |> keyboard(if(place == 0, do: "Shift+Tab", else: "Tab"))
    |> focus_is(id)
  end

  defp open_shelf_with_names(conn, user) do
    [one, _] = for title <- ["One", "Two"], do: real_book(user, title: title)

    conn
    |> open_shelf(2)
    |> on_shelves([{one, "Shelf"}])
    |> assert_has("#bar-name", text: "Shelf")
  end

  # Every button that is there has to be in the list, so that a new one is walked to as well.
  defp walk(conn, buttons) do
    conn =
      evaluate(
        conn,
        "[...document.querySelectorAll('#bar button')].map((b) => b.id)",
        &assert(&1 == buttons)
      )

    # (skip the buttons that open no panel or menu)
    for id <- buttons -- ~w(rb-close rb-bookmark read-btn), key <- ["Enter", " "], reduce: conn do
      conn -> opens_again(conn, id, key)
    end
  end

  defp opens_again(conn, id, key) do
    conn = tab_to(conn, id)

    for _ <- 1..2, reduce: conn do
      conn ->
        conn
        |> keyboard(key)
        |> wait_until(
          "document.activeElement.closest('.panel, .pop') /* #{id} #{inspect(key)} */"
        )
        |> close_all()
        |> focus_is(id)
    end
  end

  # The first Escape may only leave a field.
  defp close_all(conn) do
    open = "!!document.querySelector('.panel, .pop')"

    conn =
      conn
      |> keyboard("Escape")
      |> evaluate(open, &send(self(), {:open, &1}))

    assert_received {:open, open?}
    conn = if open?, do: keyboard(conn, "Escape"), else: conn
    refute_there(conn, ".panel, .pop")
  end

  defp focus_is(conn, id), do: evaluate(conn, "document.activeElement.id", &assert(&1 == id))

  # To whatever has the focus.
  defp keyboard(conn, key) do
    evaluate(conn, "!!document.activeElement?.matches(':not(body)')", &send(self(), {:focus, &1}))
    assert_received {:focus, somewhere?}
    press(conn, if(somewhere?, do: ":focus", else: "body"), key)
  end

  defp mouse_on(conn, selector) do
    conn
    |> evaluate(
      "(() => { const b = document.querySelector('#{selector}').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()",
      &send(self(), {:at, &1})
    )
    |> then(fn conn ->
      assert_received {:at, [x, y]}
      mouse_at(conn, x, y)
    end)
  end

  defp mouse_at(conn, x, y) do
    unwrap(conn, fn %{page_id: page_id} ->
      {:ok, _} = PlaywrightEx.Page.mouse_move(page_id, x: x, y: y, timeout: 10_000)
    end)
  end

  defp open_shelf(conn, count) do
    conn
    |> visit(~p"/")
    |> stop_drawing()
    |> wait_until("folio.shelf.entries.length === #{count}")
  end
end
