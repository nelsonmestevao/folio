defmodule FolioWeb.MessagesTest do
  @moduledoc """
  What the server says about a wrong value. `app/lib/messages.test.ts` reads the
  same list, and checks that the page makes a sentence of each.
  """
  use FolioWeb.ConnCase, async: true

  import Folio.Fixtures

  @list Path.expand("../support/fixtures/messages.json", __DIR__)

  setup %{conn: conn} do
    user = user()
    %{conn: sign_in(conn, user), user: user, book: book(user)}
  end

  test "the list of messages is the one that the server gives", context do
    found =
      Enum.flat_map(rpc(context) ++ uploads(context), fn {from, errors} ->
        assert errors != [], "#{from} was not refused"
        Enum.map(errors, &Map.put(&1, "from", from))
      end)

    if System.get_env("WRITE_MESSAGES"),
      do: File.write!(@list, Jason.encode!(found, pretty: true) <> "\n")

    assert found == @list |> File.read!() |> Jason.decode!(), """
    The server says something else now. Write the list again, and run the tests of app/:

        WRITE_MESSAGES=1 mix test test/folio_web/messages_test.exs
        mix bun.test lib/messages.test.ts
    """
  end

  defp rpc(%{conn: conn, user: user, book: book}) do
    gone = book(user)
    Folio.Library.delete_book!(gone, actor: user)
    long = String.duplicate("x", 1001)
    large = List.duplicate(stroke(%{"t" => String.duplicate("x", 9000)}), 600)

    rename = fn input -> %{"action" => "update_book", "identity" => book.id, "input" => input} end

    mark = fn more ->
      input = %{
        "bookId" => book.id,
        "page" => 1,
        "strokes" => [stroke()],
        "baseVersion" => "none"
      }

      %{"action" => "put_mark", "input" => Map.merge(input, more), "fields" => ["version"]}
    end

    bookmark = fn more ->
      %{
        "action" => "put_bookmark",
        "input" => Map.merge(%{"bookId" => book.id, "page" => 1}, more)
      }
    end

    import = fn more ->
      input = %{"bookId" => book.id, "marks" => [], "bookmarks" => []}
      %{"action" => "import_notes", "input" => Map.merge(input, more)}
    end

    twice = [%{"page" => 1, "strokes" => [stroke()]}, %{"page" => 1, "strokes" => [stroke()]}]

    for {from, path, call} <- [
          {"a title that is too long", ~p"/rpc/run", rename.(%{"title" => long})},
          {"no title", ~p"/rpc/run", rename.(%{"title" => nil})},
          {"an empty title", ~p"/rpc/run", rename.(%{"title" => " "})},
          {"a title with a null byte", ~p"/rpc/run", rename.(%{"title" => "a\0b"})},
          {"an author that is too long", ~p"/rpc/run", rename.(%{"author" => long})},
          {"a name of a bookmark that is too long", ~p"/rpc/run", bookmark.(%{"name" => long})},
          {"a bookmark on no page", ~p"/rpc/run", bookmark.(%{"page" => 99})},
          {"a bookmark on page 0", ~p"/rpc/run", bookmark.(%{"page" => 0})},
          {"a bookmark in a book that is gone", ~p"/rpc/run", bookmark.(%{"bookId" => gone.id})},
          {"marks that are none", ~p"/rpc/notes", mark.(%{"strokes" => [%{"tool" => "axe"}]})},
          {"marks that are too large", ~p"/rpc/notes", mark.(%{"strokes" => large})},
          {"marks on no page", ~p"/rpc/notes", mark.(%{"page" => 99})},
          {"marks in a book that is gone", ~p"/rpc/notes", mark.(%{"bookId" => gone.id})},
          {"marks without a version", ~p"/rpc/notes", mark.(%{"baseVersion" => "x"})},
          {"marks from a backup, twice", ~p"/rpc/notes", import.(%{"marks" => twice})},
          {"marks from a backup, in a book that is gone", ~p"/rpc/notes",
           import.(%{"bookId" => gone.id, "bookmarks" => [%{"page" => 1}]})}
        ] do
      answer =
        conn
        |> put_req_header("content-type", "application/json")
        |> post(path, Jason.encode!(call))
        |> json_response(200)

      assert %{"success" => false, "errors" => errors} = answer, from
      {from, Enum.map(errors, &Map.take(&1, ~w(type message vars fields)))}
    end
  end

  defp uploads(%{conn: conn}) do
    look = %{
      "cloth" => "#7c1d25",
      "ink" => "#efebe2",
      "accent" => "#d9ab5f",
      "coverMode" => "cloth"
    }

    good = %{
      "title" => "A",
      "pages" => 3,
      "aspect" => 0.7,
      "fileName" => "a.pdf",
      "look" => look
    }

    pdf = {"pdf", "%PDF-1.7 #{System.unique_integer([:positive])}"}
    long = String.duplicate("x", 1001)

    for {from, parts} <- [
          {"an upload without a file", [{"meta", good}]},
          {"an upload of something else", [{"meta", good}, {"pdf", "hello"}]},
          {"an upload with an empty text", [{"meta", good}, pdf, {"source", ""}]},
          {"an upload with a cover that is none", [{"meta", good}, pdf, {"cover", "hello"}]},
          {"an upload with nothing about it", [{"meta", []}, pdf]},
          {"an upload with no title and no pages", [{"meta", %{}}, pdf]},
          {"an upload with a wrong title and pages",
           [{"meta", %{good | "title" => long, "pages" => 0, "aspect" => 1000}}, pdf]},
          {"an upload with a wrong look",
           [{"meta", %{good | "look" => %{look | "cloth" => "red", "coverMode" => "a b"}}}, pdf]},
          {"an upload with a field of its own", [{"meta", Map.put(good, "nope", 1)}, pdf]}
        ] do
      {from, conn |> upload(parts) |> json_response(422) |> Map.fetch!("errors")}
    end
  end

  defp upload(conn, parts) do
    edge = "edge"

    body =
      Enum.map(parts, fn {name, content} ->
        content = if is_binary(content), do: content, else: Jason.encode!(content)

        "--#{edge}\r\ncontent-disposition: form-data; name=\"#{name}\"; filename=\"#{name}\"\r\n\r\n#{content}\r\n"
      end)

    conn
    |> put_req_header("content-type", "multipart/form-data; boundary=#{edge}")
    |> post(~p"/books", IO.iodata_to_binary([body, "--#{edge}--\r\n"]))
  end
end
