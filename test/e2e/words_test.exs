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

  defp open(conn) do
    conn
    |> visit(~p"/")
    |> stop_drawing()
    |> open_book()
    |> wait_for_notes()
    |> wait_until("folio.reader.text.words(1)?.lines.length > 0")
  end
end
