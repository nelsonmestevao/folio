defmodule FolioWeb.E2E.ToolsTest do
  @moduledoc "The tray and its tools, the light and the room, and the settings."
  use FolioWeb.E2ECase, async: true

  import Folio.Fixtures

  setup %{conn: conn} do
    user = user()
    %{user: user, conn: sign_in(conn, user)}
  end

  describe "the tray" do
    setup %{conn: conn, user: user} do
      real_book(user)
      %{conn: conn |> open_shelf(1) |> open_book() |> wait_for_notes()}
    end

    test "a tool's settings are seen at once, and kept", %{conn: conn} do
      conn
      |> evaluate("document.querySelector('#rb-pen').click()")
      |> assert_has("#rb-pen[aria-pressed=true]")
      |> evaluate("""
      void document.querySelector('#rb-pen')
        .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
      """)
      |> assert_has("#ink-pop[aria-label=Pen]")
      |> assert_has("#rb-pen[aria-expanded=true]")
      |> evaluate(
        "document.querySelector('#ink-pop').contains(document.activeElement)",
        &assert/1
      )
      |> evaluate("document.querySelectorAll('#ink-pop .dot')[1].click()")
      |> evaluate(
        "document.querySelectorAll('#ink-pop .dot')[1].ariaChecked",
        &assert(&1 == "true")
      )
      |> press("#ink-pop [aria-label=Thickness]", "End")
      # A tap on another tool shows that one's.
      |> evaluate("document.querySelector('#rb-yellow').click()")
      |> assert_has("#ink-pop[aria-label=Highlighter]")
      |> press("#ink-pop [aria-label=Thickness]", "Escape")
      |> refute_there("#ink-pop")
      |> evaluate("document.activeElement.id", &assert(&1 == "rb-yellow"))
      |> evaluate(
        "JSON.parse(localStorage.getItem('folio.ink.v1'))",
        fn kept ->
          assert %{"pen" => %{"size" => size, "color" => colour}} = kept
          assert size > 1
          assert is_binary(colour)
        end
      )
    end

    test "an invalid page never turns to the last valid choice", %{conn: conn} do
      conn
      |> evaluate("document.querySelector('#rb-pages').click()")
      |> type("#goto-num", "4x")
      |> press("#goto-num", "Enter")
      |> assert_has("#goto-num[aria-invalid=true]")
      |> assert_has("#goto-error", text: "1 to 12")
      |> refute_there(".goto-preview")
      |> assert_has("#goto button[disabled]")
      |> press("#goto-num", "Control+a")
      |> type("#goto-num", "13")
      |> press("#goto-num", "Enter")
      |> assert_has("#goto-error")
      |> press("#goto-num", "Control+a")
      |> type("#goto-num", "4")
      |> refute_there("#goto-error")
      |> click("#goto button", "Go")
      |> refute_there("#goto")
      |> let_it_play()
      |> assert_has("#rb-left", text: "4", exact: true)
    end

    test "changing a printed label keeps the chosen PDF page", %{conn: conn} do
      conn
      |> evaluate("document.querySelector('#rb-pages').click()")
      |> press("#goto-num", "Tab")
      |> assert_has("#goto button:focus", text: "Go")
      |> type("#goto-num", "5")
      |> press("#goto-own", "Control+a")
      |> type("#goto-own", "1")
      |> press("#goto-own", "Enter")
      |> wait_until("folio.reader.pageName(5) === '1'")
      |> evaluate("document.querySelector('#goto-range').value", &assert(&1 == "5"))
      |> evaluate("document.querySelector('#goto-num').value", &assert(&1 == "1"))
    end

    test "the preview follows the slider before turning the page", %{conn: conn} do
      conn
      |> evaluate("document.querySelector('#rb-bookmark').click()")
      |> evaluate("document.querySelector('#rb-pages').click()")
      |> assert_has(".goto-preview", text: "Bookmarked")
      |> press("#goto-range", "End")
      |> assert_has(".goto-preview", text: "Page 12")
      |> refute_there(".goto-preview .flagged")
      |> press("#goto-range", "Escape")
      |> assert_has("#rb-bookmark[aria-pressed=true]")
    end

    test "leads to a page, and back", %{conn: conn} do
      conn
      |> evaluate("document.querySelector('#rb-next').click()")
      |> let_it_play()
      |> evaluate("document.querySelector('#rb-pages').click()")
      |> type("#goto-num", "7")
      |> assert_has(".goto-preview", text: "Page 7")
      |> assert_has(".goto-preview", text: "The storm")
      |> wait_until(
        "document.querySelector('.goto-preview i').style.backgroundImage.includes('blob:')"
      )
      |> evaluate("document.querySelector('#goto-range').value", &assert(&1 == "7"))
      |> press("#goto-num", "Enter")
      |> refute_there("#goto")
      |> let_it_play()
      |> assert_has("#rb-right", text: "7", exact: true)
      |> evaluate("document.activeElement.id", &assert(&1 == "rb-pages"))
      |> assert_has("#rb-back", text: "2")
      |> evaluate("document.querySelector('#rb-back').click()")
      |> let_it_play()
      |> assert_has("#rb-left", text: "2", exact: true)
      |> refute_there("#rb-back")
      # With the keys the slider only moves. Enter goes there.
      |> evaluate("document.querySelector('#rb-pages').click()")
      |> press("#goto-range", "End")
      |> assert_has("#goto")
      |> press("#goto-range", "Enter")
      |> refute_there("#goto")
      |> let_it_play()
      |> assert_has("#rb-left", text: "12", exact: true)
    end
  end

  describe "the light and the room" do
    test "are seen at once, and are still there after a reload", %{conn: conn, user: user} do
      real_book(user)

      conn
      |> open_shelf(1)
      |> evaluate("document.querySelector('#light-btn').click()")
      |> evaluate("document.querySelector('[data-light=desk]').click()")
      |> assert_has("[data-light=desk][aria-pressed=true]")
      |> press("#lp-more [aria-label=Warmth]", "Home")
      |> press("#lp-more [aria-label=Dimmer]", "End")
      |> evaluate(
        "document.querySelector('#lp-more [aria-label=Side] [data-value=\"-1\"]').click()"
      )
      |> evaluate("document.querySelector('#lp-dark').click()")
      |> evaluate("document.querySelector('#lp-board [data-value=oak]').click()")
      |> assert_has("#lp-board [data-value=oak][aria-checked=true]")
      |> visit(~p"/")
      |> wait_until("folio.metas.length === 1")
      |> evaluate(
        """
        (() => {
          const { lighting: l, plank } = folio;
          const { warmth, brightness, side } = l.settings("desk");
          return [l.room, warmth, brightness, side, l.dark, plank];
        })()
        """,
        fn now -> assert ["desk", 2400, 1.3, -1, true, "oak"] = now end
      )
    end

    test "a candle says how long it burns", %{conn: conn, user: user} do
      real_book(user)

      conn
      |> open_shelf(1)
      |> evaluate("document.querySelector('#light-btn').click()")
      |> evaluate("document.querySelector('[data-light=candle]').click()")
      |> evaluate("document.querySelector('#lp-more [data-value=\"10\"]').click()")
      |> assert_has("#light-time", text: "10′")
      |> assert_has("#lp-left", text: "9:")
      |> evaluate("document.querySelector('#lp-more [data-more]').click()")
      |> assert_has("#light-time", text: "15′")
      |> press("#light-pop", "Escape")
      |> refute_there("#light-pop")
      |> evaluate("document.activeElement.id", &assert(&1 == "light-btn"))
    end
  end

  describe "the settings" do
    test "every book's paper, seen at once and kept", %{conn: conn, user: user} do
      real_book(user)

      conn
      |> open_shelf(1)
      |> evaluate("document.querySelector('#settings-btn').click()")
      |> click("#panel .papers [data-value=laid]")
      |> press("#panel [aria-label=Age]", "End")
      |> evaluate("[folio.libraryPaper.type, folio.libraryPaper.age]", &assert(&1 == ["laid", 1]))
      |> click("#panel [role=switch] >> nth=0")
      |> assert_has("#panel [role=switch][aria-checked=true]")
      |> click("#panel .kinds [data-value=leather]")
      |> assert_has("#panel #st-storage", text: "B")
      |> visit(~p"/")
      |> wait_until("folio.metas.length === 1")
      |> evaluate(
        """
        [folio.libraryPaper.type, folio.libraryPaper.age, folio.livingWear, localStorage["folio.binding"]]
        """,
        &assert(&1 == ["laid", 1, true, "leather"])
      )
      |> evaluate("document.querySelector('#settings-btn').click()")
      |> click("#panel [data-tab=help]")
      |> assert_has("#panel .how", text: "Swipe, tap a side")
      |> press("#panel", "Escape")
      |> refute_there(".panel")
      |> evaluate("document.activeElement.id", &assert(&1 == "settings-btn"))
    end

    test "a paper slider moves on with the keys from the paper's own value", context do
      %{conn: conn, user: user} = context
      real_book(user)

      conn
      |> open_shelf(1)
      |> evaluate("document.querySelector('#settings-btn').click()")
      |> then(
        &Enum.reduce(1..6, &1, fn _, conn ->
          press(conn, "#panel [aria-label=Shade]", "ArrowRight")
        end)
      )
      |> evaluate("folio.libraryPaper.shade", &assert(&1 == 0.53))
    end
  end

  defp open_shelf(conn, count) do
    conn
    |> visit(~p"/")
    |> stop_drawing()
    |> wait_until("folio.shelf.entries.length === #{count}")
    |> assert_has("#now-btn:not([disabled])")
  end
end
