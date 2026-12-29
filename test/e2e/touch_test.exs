defmodule FolioWeb.E2E.TouchTest do
  @moduledoc "On a phone: every control that React draws can be hit with a finger."
  use FolioWeb.E2ECase, async: true

  import Folio.Fixtures

  @moduletag browser_context_opts: [
               viewport: %{width: 390, height: 844},
               has_touch: true,
               is_mobile: true
             ]

  # How far a tap may be from the middle of each control and still hit it, in px. A finger
  # hits what lies on top there, so a tap area that lies under another is not counted.
  @measure """
  (async () => {
    await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})));
    const all = document.querySelectorAll(
      "#bar :is(a, button), .pop:not([hidden]) :is(a, button, input), " +
      "#book-list :is(button, input), #panel :is(button, input), #tray :is(button, input), #flag-tip, " +
      "#toast.on :is(a, button), #empty button, #uploads :is(a, button, input, summary)");
    const found = [];
    for (const el of all) {
      if (!el.checkVisibility() || !el.closest("WITHIN")) continue;
      el.scrollIntoView({ block: "center" });
      const box = el.getBoundingClientRect();
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      const its = el.closest("label") ?? el;
      const hit = (dx, dy) => its.contains(document.elementFromPoint(x + dx, y + dy));
      const reach = (dx, dy) => {
        let n = 0;
        while (n < 60 && hit(dx * (n + 0.1), dy * (n + 0.1))) n += 0.1;
        return n;
      };
      const round = (n) => Math.round(n * 2) / 2;
      const [w, h] = [round(reach(-1, 0) + reach(1, 0)), round(reach(0, -1) + reach(0, 1))];
      const name = el.id || el.ariaLabel || el.textContent.trim();
      // (up to 60 px each way are looked at)
      const whole = w >= Math.min(box.width, 60) - 1 && h >= Math.min(box.height, 60) - 1;
      const group = el.closest(".cloths, .covers, .swatches, .inks, #tray");
      found.push({ name, w, h, whole, group: group ? `${group.id} ${group.className}` : "" });
    }
    return found;
  })()
  """

  setup %{conn: conn} do
    user = user(name: "Ada Lovelace", picture: "/icons/none.png")
    %{user: user, conn: conn}
  end

  test "it is a phone", %{conn: conn} do
    conn
    |> visit(~p"/")
    |> evaluate(
      "[innerWidth, matchMedia('(pointer: coarse)').matches]",
      &assert(&1 == [390, true])
    )
    |> assert_has("#account a")
    |> assert_targets("signed out", 5, [], "#bar")
    |> assert_has("#empty", text: "Only you can see your notes")
    |> assert_has("#empty a[href^='/auth/user/google']", text: "Sign in to add books")
    |> refute_there("#empty-add")
  end

  test "the bar and its menus", %{conn: conn, user: user} do
    books = for _ <- 1..3, do: real_book(user)

    conn
    |> sign_in(user)
    |> visit(~p"/")
    |> stop_drawing()
    |> wait_until("folio.shelf.entries.length === 3")
    |> on_shelves(Enum.zip(books, ~w(One Two Three)))
    |> assert_has("#bar-name", text: "One")
    |> assert_has(".shelf-tools button", count: 4)
    |> assert_targets("bar", 8, [], "#bar")
    |> click("#bar-name")
    |> assert_has("#shelves-menu", text: "Three")
    |> click("#shelves-menu button", "Three")
    |> assert_has("#panel-name", text: "Three")
    |> click("#panel-close")
    |> assert_has("#bar-name", text: "Three")
    |> click("#more-btn")
    |> assert_targets("more", 2, [], "#more-menu")
    |> click("#settings-btn")
    |> assert_has("#panel-name", text: "Settings")
    |> click("#panel-close")
    |> assert_has("#more-btn:focus")
    |> evaluate("document.querySelector('#sort-btn').click()")
    |> assert_has("#ap-shelves li", count: 3)
    |> assert_targets("arrange menu", 20, [], "#arrange-pop")
    |> evaluate("document.querySelector('#add-btn').click()")
    |> assert_has("#add-menu")
    |> assert_targets("add menu", 2, [], "#add-menu")
    |> evaluate("document.querySelector('#account-btn').click()")
    |> assert_has("#account-menu")
    |> assert_targets("account menu", 1, [], "#account-menu")
    |> evaluate("void (folio.ui.closePopovers(), folio.createShelf('Empty'))")
    |> assert_has("#bar-name", text: "Empty")
    |> refute_has("#details-btn:not([disabled])")
  end

  test "the empty shelf, a message, and an account that is not known", %{conn: conn} do
    conn
    |> before_each_page(cut_rpc(["current_user"], true))
    |> visit(~p"/")
    |> assert_has("#empty-add")
    |> assert_targets("empty shelf", 2, [], "#empty")
    # (once the first answer has failed)
    |> assert_has("#account-btn:not([disabled])")
    |> evaluate("document.querySelector('#account-btn').click()")
    |> assert_has("#account-menu")
    |> assert_targets("account not known", 2, [], "#account-menu")
    |> evaluate("void (folio.ui.closePopovers(), folio.ui.askSignIn('Sign in to add books'))")
    |> assert_has("#toast.on a")
    |> assert_targets("message", 1, [], "#toast")
  end

  # What is cut off or covered while each message shows
  @hidden_words """
  (async () => {
    const title = "The Tide Tables of the Northern Harbours, with Notes on the Moon";
    const found = [];
    for (const words of [
      "This browser has no room for your notes. Stay here until they are sent.",
      `Your marks in “${title}” could not be saved. The book is no longer on the shelf.`,
      "Your books could not be loaded. The server could not be reached.",
      "3 added, 2 already here. The Tide Tables: 1 page has too many marks. The Lamps: The cover is not a JPEG picture.",
    ]) {
      folio.ui.toast(words, 60000);
      await new Promise((resolve) => setTimeout(resolve, 50));
      await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})));
      const toast = document.querySelector("#toast");
      const span = toast.querySelector("span");
      const box = toast.getBoundingClientRect();
      if (span.scrollWidth > span.clientWidth || toast.scrollHeight > toast.clientHeight)
        found.push(`cut off: ${words}`);
      if (box.left < 0 || box.right > innerWidth || box.top < 0) found.push(`outside: ${words}`);
      for (const it of document.querySelectorAll("#tray, #tray canvas, #tray-mini, .phone-shelf #details-btn, .shelf-tools")) {
        if (getComputedStyle(it.closest("#tray, #tray-mini") ?? it).opacity === "0") continue;
        const its = it.getBoundingClientRect();
        if (its.width && box.bottom > its.top && box.top < its.bottom)
          found.push(`over ${it.id || "a tool"}: ${words}`);
      }
    }
    return found;
  })()
  """

  test "every message can be read in full, and none lies over the pen", context do
    %{conn: conn, user: user} = context
    real_book(user)

    conn
    |> sign_in(user)
    |> visit(~p"/")
    |> stop_drawing()
    |> evaluate(@hidden_words, &assert(&1 == []))
    |> open_book()
    |> evaluate(@hidden_words, &assert(&1 == []))
    |> wait_for_notes()
    |> evaluate("void document.querySelector('#rb-pen').click()")
    |> assert_has("#rb-pen[aria-pressed=true]")
    |> evaluate(@hidden_words, &assert(&1 == []))
    |> evaluate("void (document.body.dataset.chrome = 'hidden')")
    |> evaluate(@hidden_words, &assert(&1 == []))
  end

  test "the list of books", %{conn: conn, user: user} do
    real_book(user)

    conn
    |> sign_in(user)
    |> visit(~p"/")
    |> stop_drawing()
    |> assert_has("#now-btn:not([disabled])")
    |> evaluate("document.querySelector('#now-btn').click()")
    |> assert_has("#book-list li")
    |> assert_targets("list", 4, [], "#book-list")
    |> type("#f-books", "zzz")
    |> assert_targets("no matches", 4, [], "#book-list")
    |> click("#book-list .clear-search")
    |> assert_has("#book-list li")
    |> evaluate("document.querySelector('#book-list [aria-label=\"Tick several\"]').click()")
    |> click("#book-list .filter button", "Select 1 book")
    |> assert_targets("list with ticks", 5, [], "#book-list")
    |> assert_has("#book-list li.picked")
    |> evaluate("document.querySelector('#book-list [data-act=delete]').click()")
    |> assert_has("#book-list .confirm")
    |> evaluate(
      """
      (() => {
        const row = document.querySelector("#book-list li");
        const ask = document.querySelector("#book-list .ask");
        return row.getBoundingClientRect().top - ask.getBoundingClientRect().bottom;
      })()
      """,
      &assert(&1 >= 0 and &1 <= 24)
    )
    |> assert_targets("delete question", 2, [], "#book-list .confirm")
  end

  # The bar has no room to spare here: a name may only take what the buttons leave.
  for width <- [390, 320] do
    describe "a shelf with a long name, on a screen of #{width} px:" do
      @describetag browser_context_opts: [
                     viewport: %{width: width, height: 844},
                     has_touch: true,
                     is_mobile: true
                   ]

      setup %{user: user}, do: %{book: real_book(user)}

      test "signed in", %{conn: conn, user: user, book: book} do
        conn
        |> sign_in(user)
        |> visit(~p"/")
        |> stop_drawing()
        |> assert_has("#account-btn")
        |> on_long_shelf(book)
        |> assert_bar_fits(8)
        # A candle's minutes are in More, away from the shelf's name.
        |> evaluate("void (folio.lighting.lightCandle(60), folio.ui.syncLight(folio.lighting))")
        |> click("#more-btn")
        |> wait_until("/60|59/.test(document.querySelector('#light-time').textContent)")
        |> press("#light-btn", "Escape")
        |> assert_bar_fits(8)
      end

      test "signed out", %{conn: conn, book: book} do
        conn
        |> visit(~p"/")
        |> stop_drawing()
        |> assert_has("#sign-in")
        |> on_long_shelf(book)
        |> assert_bar_fits(8)
      end

      test "signed out, with notes that wait", %{conn: conn, user: user, book: book} do
        conn
        |> sign_in(user)
        |> visit(~p"/")
        |> stop_drawing()
        |> open_book()
        |> wait_for_notes()
        |> clear_cookies()
        |> evaluate("document.querySelector('#rb-bookmark').click()")
        |> assert_has("#account-btn .stuck")
        |> visit(~p"/")
        |> stop_drawing()
        |> assert_has("#sign-in", text: "1 change not saved")
        |> on_long_shelf(book)
        |> assert_bar_fits(8)
      end
    end
  end

  describe "in a very low window" do
    @describetag browser_context_opts: [
                   viewport: %{width: 320, height: 480},
                   has_touch: true,
                   is_mobile: true
                 ]

    test "the shelf's name doesn't lie over the book's title", %{conn: conn, user: user} do
      book = real_book(user)

      conn
      |> visit(~p"/")
      |> stop_drawing()
      |> wait_until("folio.shelf.entries.length === 1")
      |> on_shelves([{book, "One"}])
      |> wait_until("document.querySelector('#bar-name')?.textContent === 'One'")
      |> evaluate(
        "document.querySelector('#bar-name').getBoundingClientRect().bottom",
        &assert(&1 <= 60)
      )
      |> assert_bar_fits(8)
      |> evaluate("document.querySelector('#sort-btn').click()")
      |> assert_has("#ap-shelves li", text: "One")
    end
  end

  test "the bar over an open book", %{conn: conn, user: user} do
    real_book(user)

    conn
    |> sign_in(user)
    |> visit(~p"/")
    |> stop_drawing()
    |> open_book()
    |> evaluate("void (folio.ui.restChrome = () => {}, folio.ui.setChrome(true))")
    |> assert_targets("open book", 7, [], "#bar")
    |> assert_has("#rb-pages .page-label", text: "Page")
    |> click("#account-btn")
    |> assert_has("#account-menu .who")
    |> click("#settings-btn")
    |> assert_has("#panel [data-tab=app]", text: "Settings")
    |> press("#panel", "Escape")
    |> evaluate("document.activeElement.id", &assert(&1 == "account-btn"))
  end

  test "a guest can sign in from More or Notes and return to the book", %{conn: conn, user: user} do
    book = real_book(user)

    conn
    |> visit(~p"/")
    |> stop_drawing()
    |> open_book()
    |> press("#account-btn", "Enter")
    |> assert_has("#account-menu a[href*='#{book.id}']", text: "Sign in with Google")
    |> press("#settings-btn", "Escape")
    |> press("#now-btn", "Enter")
    |> click("#panel [data-tab=notes]")
    |> assert_has(".empty-notes", text: "Only you can see them")
    |> assert_has(".empty-notes a[href*='#{book.id}']", text: "Sign in")
  end

  test "the upload dialog", %{conn: conn, user: user} do
    conn
    |> sign_in(user)
    |> visit(~p"/")
    |> stop_drawing()
    |> choose_file("#file-input", ["lamps.pdf", own_text()])
    |> assert_has("#uploads .styles canvas", count: 12)
    |> click("#uploads [role=radio]", "Essay")
    |> evaluate("document.querySelector('#uploads summary').click()")
    |> assert_has("#uploads [role=switch]")
    |> assert_targets("upload dialog", 30, [], "#uploads")
  end

  describe "in the panels, all but these take a tap of 44 px each way:" do
    setup %{conn: conn, user: user} do
      real_book(user)
      %{conn: conn |> sign_in(user) |> visit(~p"/") |> stop_drawing()}
    end

    test "a book's details and the settings", %{conn: conn} do
      conn
      |> wait_until("folio.shelf.entries.length === 1")
      |> evaluate("folio.ui.openDetails(folio.metas[0])")
      |> assert_small("details", "#panel", %{})
      |> click("#panel [data-tab=book]")
      |> assert_has("#panel .covers canvas", count: 5)
      # Eight colours in a row, and three spines side by side as thick as they are.
      |> assert_small("details, book", "#panel", %{"cloths" => {42, 42}, "covers" => {25, 44}})
      |> evaluate("folio.ui.openSettings()")
      |> assert_has("#panel .papers")
      |> assert_small("settings", "#panel", %{})
      |> evaluate("void folio.ui.closePanel()")
      |> click("#more-btn")
      |> click("#light-btn")
      |> assert_has("#light-pop")
      |> assert_small("light", "#light-pop", %{"swatches" => {42, 44}})
      |> click("#lp-lights [data-light=candle]")
      |> assert_has("#lp-more", text: "Brightness")
      |> assert_has("#lp-more", text: "Warmth")
      |> assert_has("#lp-more", text: "Flicker")
      |> assert_small("candle", "#light-pop", %{"swatches" => {42, 44}})
      |> evaluate(
        "new Set([...document.querySelectorAll('#lp-lights button')].map(b => b.offsetTop)).size",
        &assert(&1 == 1)
      )
    end

    test "an open book's", %{conn: conn} do
      conn = conn |> open_book() |> wait_for_notes()

      conn =
        evaluate(conn, "void (folio.ui.restChrome = () => {}, folio.reader.toggleBookmark())")

      conn =
        for part <- ~w(contents pages notes), reduce: conn do
          conn ->
            conn
            |> evaluate("void (folio.reader.outline = [{ title: 'One', page: 2, depth: 0 }])")
            |> evaluate("void folio.ui.openBook('#{part}')")
            |> assert_has("#panel [data-tab=#{part}][aria-selected=true]")
            |> assert_small(part, "#panel", %{})
        end

      conn =
        conn
        |> evaluate("void (folio.ui.closePanel(), document.querySelector('#rb-pages').click())")
        |> assert_has("#goto")
        |> assert_small("go to a page", "#goto", %{})
        # Six tools side by side, and what they leave.
        |> assert_small("tray", "#tray", %{"tray" => {41, 44}})

      for tool <- ~w(pen pencil yellow pink under type eraser), reduce: conn do
        conn ->
          conn
          |> evaluate("void folio.ui.tools.hold('#{tool}')")
          |> assert_has("#rb-#{tool}[aria-expanded=true]")
          # (a marker has six colours in a row)
          |> assert_small(tool, "#ink-pop", %{"inks" => {43, 44}})
      end
      |> evaluate("void (folio.ui.closePopovers(), folio.ui.tools.putBack())")
      |> wait_until("folio.reader.text.words(1)?.lines.length > 0")
      |> evaluate("folio.reader.selectWords()")
      |> assert_has("#picked")
      |> assert_small("picked words", "#picked", %{})
      |> click("#picked [data-turn=more]")
      |> assert_has("#picked [data-act=copy]")
      |> assert_small("picked words, more", "#picked", %{})
      |> evaluate("void (folio.ui.showPicked(), folio.reader.underlinePicked())")
      |> assert_has("#line-bar")
      |> assert_small("a line", "#line-bar", %{})
      |> click("#line-bar [data-turn=dyes]")
      |> assert_small("a line's colours", "#line-bar", %{"inks" => {43, 44}})
      |> evaluate("void folio.reader.newNoteHere()")
      |> assert_has("#typed-note")
      |> assert_small("typed note", "#typed-note", %{})
      |> click("#typed-note [aria-label=Letters]")
      |> assert_small("a note's letters", "#typed-note", %{})
      |> press("#typed-note textarea", "Escape")
      |> press("#typed-note textarea", "Escape")
      |> evaluate("folio.reader.selectWords()")
      |> click("#picked [data-act=post]")
      |> assert_has("#typed-note [aria-label=Colour]")
      |> assert_small("post-it", "#typed-note", %{})
      |> click("#typed-note [aria-label=Colour]")
      |> assert_small("a post-it's papers", "#typed-note", %{"inks" => {43, 44}})
      |> click("#typed-note [data-act=back]")
      |> click("#typed-note [data-view=more]")
      |> assert_has("#typed-note [data-act=resize]")
      |> assert_small("post-it, more", "#typed-note", %{})
    end
  end

  # `small`: the least width and height in a group, by the class of the group.
  defp assert_small(conn, what, within, small) do
    measure = String.replace(@measure, "WITHIN", within)

    evaluate(conn, measure, fn found ->
      if System.get_env("TAP_SIZES"), do: IO.puts("TAP #{what}: #{sizes(found)}")

      too_small? = fn it ->
        {w, h} = least(it, small)
        it["w"] < w or it["h"] < h
      end

      assert [] ==
               found
               |> Enum.filter(too_small?)
               |> Enum.map(&"#{&1["name"]} #{&1["w"]}x#{&1["h"]}"),
             what
    end)
  end

  defp least(%{"group" => group}, small) do
    Enum.find_value(small, {44, 44}, fn {name, size} -> group =~ name && size end)
  end

  defp on_long_shelf(conn, book) do
    name = String.duplicate("Mountains", 7) |> String.slice(0, 60)

    conn
    |> wait_until("folio.shelf.entries.length === 1")
    |> on_shelves([{book, name}])
    |> assert_has("#bar-name", text: name)
  end

  # Everything in the bar is on the screen, takes a tap over its whole box, and no two tap areas (with what `::after`
  # adds to them) lie over each other.
  defp assert_bar_fits(conn, count) do
    evaluate(
      conn,
      """
      (() => {
        const all = [...document.querySelectorAll("#bar :is(a, button)")].map((el) => {
          const { left, right, top, bottom } = el.getBoundingClientRect();
          const more = getComputedStyle(el, "::after");
          const add = (side) => (more.content === "none" ? 0 : Math.max(0, -parseFloat(more[side]) || 0));
          const taps = [[left + 1, (top + bottom) / 2], [(left + right) / 2, (top + bottom) / 2], [right - 1, (top + bottom) / 2]];
          return {
            name: el.id,
            width: right - left,
            out: left < 0 || top < 0 || right > innerWidth || bottom > innerHeight,
            missed: !taps.every(([x, y]) => el.contains(document.elementFromPoint(x, y))),
            area: [left - add("left"), right + add("right"), top - add("top"), bottom + add("bottom")],
          };
        });
        const over = (a, b) =>
          Math.min(a[1], b[1]) - Math.max(a[0], b[0]) > 0.1 && Math.min(a[3], b[3]) - Math.max(a[2], b[2]) > 0.1;
        const overlaps = all.flatMap((a, i) => all.slice(i + 1).filter((b) => over(a.area, b.area)).map((b) => a.name + " " + b.name));
        return { all, overlaps, scrolls: document.documentElement.scrollWidth > innerWidth, inner: innerWidth };
      })()
      """,
      fn %{"all" => all} = bar ->
        assert length(all) == count
        assert [] == for(%{"out" => true, "name" => name} <- all, do: name), "off the screen"
        assert [] == for(%{"missed" => true, "name" => name} <- all, do: name), "can't be tapped"
        assert [] == for(%{"width" => w, "name" => name} <- all, w < 42, do: name), "too narrow"
        assert bar["overlaps"] == []
        refute bar["scrolls"]
      end
    )
  end

  # `small`: those that stay narrower than 44 px, and are at least 42.
  defp assert_targets(conn, what, at_least, small, within) do
    measure = String.replace(@measure, "WITHIN", within)

    evaluate(conn, measure, fn found ->
      if System.get_env("TAP_SIZES"), do: IO.puts("TAP #{what}: #{sizes(found)}")

      assert length(found) >= at_least, inspect(found)
      assert [] == Enum.reject(found, & &1["whole"])

      assert Enum.sort(small) ==
               found
               |> Enum.filter(&(&1["w"] < 44 or &1["h"] < 44))
               |> Enum.map(& &1["name"])
               |> Enum.sort(),
             inspect(found)

      assert Enum.all?(found, &(&1["w"] >= 42 and &1["h"] >= 44)), inspect(found)
    end)
  end

  defp sizes(found), do: Enum.map_join(found, ", ", &"#{&1["name"]} #{&1["w"]}x#{&1["h"]}")
end
