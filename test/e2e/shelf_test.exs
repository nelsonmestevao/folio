defmodule FolioWeb.E2E.ShelfTest do
  @moduledoc """
  The shelf and the reader: books come in from files and stand on the shelf,
  and an open book turns its pages.
  """
  use FolioWeb.E2ECase, async: true

  test "the shelf is drawn, and offers to add books", %{conn: conn} do
    conn
    |> visit(~p"/")
    |> assert_has("canvas#stage[aria-label=Bookshelf]")
    |> assert_has("button[aria-label='Add books']")
    |> wait_until("window.folio?.renderer.info.render.frame > 0")
  end

  test "a PDF becomes a book", %{conn: conn} do
    conn
    |> visit(~p"/")
    |> add_file("lamps.pdf")
    |> click("button[aria-label='All books']")
    |> assert_has("#panel li", text: "The Lamp Keeper")
  end

  test "a text is typeset into a book", %{conn: conn} do
    conn
    |> visit(~p"/")
    |> add_file("harbour.txt")
    |> click("button[aria-label='All books']")
    |> assert_has("#panel li", text: "The Quiet Harbour")
    |> assert_everything_loaded()
  end

  test "an open book turns its pages", %{conn: conn} do
    conn
    |> visit(~p"/")
    |> add_file("lamps.pdf")
    |> open_book()
    |> assert_has("#rb-left", text: "1", exact: true)
    |> press("body", "ArrowRight")
    |> let_it_play()
    |> assert_has("#rb-left", text: "2", exact: true)
    |> assert_has("#rb-right", text: "3", exact: true)
    |> assert_everything_loaded()
  end

  test "an open book shows small pictures of its pages", %{conn: conn} do
    conn
    |> visit(~p"/")
    |> add_file("lamps.pdf")
    |> open_book()
    |> stop_drawing()
    # Not a click: the bars over an open book fade after three seconds, and then the
    # mouse goes through them. On a slow computer that is before the click.
    |> press("button[aria-label='Contents and notes']", "Enter")
    |> click("#panel button[aria-label=Pages]")
    |> assert_has("#panel button[aria-label='Page 2'] i[style*='blob:']")
  end

  test "nothing registers a service worker", %{conn: conn} do
    conn
    |> visit(~p"/")
    |> assert_has("canvas#stage")
    |> evaluate(
      "navigator.serviceWorker.getRegistrations().then((all) => all.length)",
      &assert(&1 == 0)
    )
  end

  defp add_file(conn, name) do
    conn
    # The buttons are on until the engine has counted its books, and then off until
    # there is one. Without this wait, open_book/1 can take that first moment for a
    # book that has arrived, and press Enter at an empty shelf.
    |> assert_has("#details-btn[disabled]")
    # The button opens the system's file window, which a test can't use.
    |> unwrap(fn %{frame_id: frame_id} ->
      {:ok, _} =
        PlaywrightEx.Frame.set_input_files(frame_id,
          selector: "#file-input",
          local_paths: [Path.expand("../support/fixtures/#{name}", __DIR__)],
          timeout: 10_000
        )
    end)
  end

  defp open_book(conn) do
    conn
    |> assert_has("#details-btn:not([disabled])")
    # While a book still turns, Enter only asks for it to open later.
    |> let_it_play()
    |> press("body", "Enter")
    |> assert_has("body[data-mode=reading]")
    |> let_it_play()
  end

  defp wait_until(conn, expression) do
    unwrap(conn, fn %{frame_id: frame_id} ->
      {:ok, _} =
        PlaywrightEx.Frame.wait_for_function(frame_id, expression: expression, timeout: 10_000)
    end)
  end

  # A picture that is missing leaves a plain colour, which no other test notices.
  defp assert_everything_loaded(conn) do
    evaluate(
      conn,
      "performance.getEntriesByType('resource').filter((r) => r.responseStatus >= 400).map((r) => r.name)",
      &assert(&1 == [])
    )
  end

  # From here on the canvas stays as it is. Without a graphics chip, drawing it takes
  # most of the time that the page has for anything else.
  defp stop_drawing(conn), do: evaluate(conn, "void (window.folio.draw = () => {})")

  # Without a graphics chip a frame takes long to draw, and an animation moves a
  # little each frame. This takes the steps without drawing them.
  defp let_it_play(conn), do: evaluate(conn, "window.folio.advance(5)")
end
